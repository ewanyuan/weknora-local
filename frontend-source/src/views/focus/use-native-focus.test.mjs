import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import ts from 'typescript';
import {computed,ref,watch,effectScope} from 'vue';

const compile=file=>ts.transpileModule(fs.readFileSync(new URL(file,import.meta.url),'utf8').replace(/^import .*$/gm,''),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const commandContext={exports:{}};vm.runInNewContext(compile('./focus-command.ts'),commandContext);
const flush=()=>new Promise(setImmediate);
const snapshot=(revision=1,extra={})=>({version:1,revision,enabled:true,lists:[{id:'inbox',name:'收件箱'}],tasks:[],sessions:[],active:null,settings:{focusMinutes:25,breakMinutes:5,longBreakMinutes:15,longBreakEvery:4},serverNow:Date.now(),...extra});
function fixture(){
 const reads=[],writes=[],timers=[],mount=[],unmount=[],values=new Map();
 const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};
 const context={exports:{},computed,ref,watch,crypto,focusCommand:commandContext.exports.focusCommand,
  onMounted:fn=>mount.push(fn),onUnmounted:fn=>unmount.push(fn),
  get:(url)=>{const value=deferred();reads.push({url,...value});return value.promise},
  post:(url,action)=>{const value=deferred();writes.push({url,action,...value});return value.promise},
  setInterval:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearInterval:()=>{},
  localStorage:{getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)},
  document:{hidden:false,addEventListener:()=>{},removeEventListener:()=>{}},window:{addEventListener:()=>{},removeEventListener:()=>{}}
 };
 vm.runInNewContext(compile('./use-native-focus.ts'),context);
 const identity=ref('owner-one'),base=ref('base-one'),scope=effectScope();
 const model=scope.run(()=>context.exports.useNativeFocus(computed(()=>base.value),computed(()=>identity.value)));
 for(const fn of mount)fn();
 return {model,reads,writes,identity,base,poll:()=>timers.find(t=>t.ms===2000).fn(),dispose:()=>{for(const fn of unmount)fn();scope.stop()}};
}
test('背景读取保持按钮可用；相同版本保留任务和计时对象，更新仍会生效',async()=>{
 const f=fixture();try{
  f.reads[0].resolve(snapshot());await flush();const current=f.model.snapshot.value;
  f.poll();assert.equal(f.reads.length,2);assert.equal(f.model.busy.value,false);assert.equal(f.model.pending.value,null);
  f.poll();assert.equal(f.reads.length,2);
  f.reads[1].resolve(snapshot());await flush();assert.equal(f.model.snapshot.value,current);assert.equal(f.model.busy.value,false);
  f.poll();f.reads[2].resolve(snapshot(2,{tasks:[{id:'new-task',title:'另一页面新增'}]}));await flush();assert.equal(f.model.snapshot.value.tasks[0].title,'另一页面新增');assert.equal(f.model.busy.value,false);
 }finally{f.dispose()}
});
test('读取期间点击开始：只提交一次，使用读回的新版本，写入期间才禁用按钮',async()=>{
 const f=fixture();try{
  f.reads[0].resolve(snapshot());await flush();f.poll();
  const action=f.model.act({type:'start',mode:'focus'});assert.equal(f.model.busy.value,true);assert.equal(f.writes.length,0);
  assert.equal(await f.model.act({type:'start',mode:'focus'}),false);
  f.reads[1].resolve(snapshot(3));await flush();assert.equal(f.writes.length,1);assert.equal(f.writes[0].action.expectedRevision,3);assert.equal(f.model.busy.value,true);
  f.poll();assert.equal(f.reads.length,2);
  f.writes[0].resolve(snapshot(4,{active:{id:'session-one',mode:'focus',status:'running',endsAt:Date.now()+60000,remainingMs:60000}}));
  assert.equal(await action,true);assert.equal(f.model.busy.value,false);assert.equal(f.model.pending.value,null);assert.equal(f.model.snapshot.value.active.id,'session-one');
 }finally{f.dispose()}
});
test('编辑草稿保留打开时的版本；切换账号时旧读取不会替换新账号状态',async()=>{
 const f=fixture();try{
  f.reads[0].resolve(snapshot());await flush();f.poll();
  const draft={type:'task-update',id:'task-one',notes:'保留草稿',expectedRevision:1},action=f.model.act(draft);
  f.reads[1].resolve(snapshot(3));await flush();assert.equal(f.writes[0].action.expectedRevision,1);assert.equal(draft.notes,'保留草稿');
  f.writes[0].resolve(snapshot(4));await action;
  f.poll();f.base.value='base-two';f.identity.value='owner-two';assert.equal(f.reads.length,4);
  f.reads[3].resolve(snapshot(8));await flush();f.reads[2].resolve(snapshot(99));await flush();assert.equal(f.model.snapshot.value.revision,8);
 }finally{f.dispose()}
});
