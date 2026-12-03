import { computed, onMounted, onUnmounted, ref, watch, type ComputedRef } from 'vue'
import { get, post } from '@/utils/request'
import { focusCommand } from './focus-command'
export interface FocusTask {id:string;title:string;notes:string;listId:string;priority:number;due:string;done:boolean;archived:boolean;createdAt:number;updatedAt:number}
export interface FocusSession {id:string;taskId:string|null;taskIds?:string[];taskTitles?:string[];taskTitle:string;mode:'focus'|'break';status:'running'|'paused'|'completed'|'cancelled';durationMs:number;remainingMs:number;startedAt:number;endsAt:number;completedAt:number;source?:'focus-todo'|'native-manual';manual?:boolean;partial?:boolean}
export interface FocusSettings {focusMinutes:number;breakMinutes:number;longBreakMinutes:number;longBreakEvery:number}
export interface FocusList {id:string;name:string;folderId?:string|null}
export interface FocusImport {source:string;importedAt:number;counts:{lists:number;tasks:number;pending:number;done:number;history:number;manual:number}}
export interface FocusLedgerDay {date:string;minutes:number;count:number;goalMinutes:number;delta:number;byList:{listId:string;name:string;minutes:number}[]}
export interface FocusLedger {timeZone:string;goalMinutes:number;today:FocusLedgerDay;last7:FocusLedgerDay[];weekMinutes:number;weekGoalMinutes?:number;weekDelta?:number;prev7Minutes?:number;prev7Delta?:number;gapDays:string[];updatedAt:number}
export interface FocusSnapshot {version:1;revision:number;enabled:boolean;lists:FocusList[];folders?:FocusList[];tags?:FocusList[];history?:FocusSession[];imports?:FocusImport[];tasks:(FocusTask&{tagIds?:string[];source?:string})[];sessions:FocusSession[];active:FocusSession|null;settings:FocusSettings;ledger?:FocusLedger;serverNow:number}
export type FocusAction={type:string;[key:string]:unknown}
export function useNativeFocus(kb:ComputedRef<string>,session:ComputedRef<string>){
 const snapshot=ref<FocusSnapshot|null>(null),busy=ref(false),pending=ref<FocusAction|null>(null),clock=ref(Date.now())
 const readError=ref(''),writeError=ref(''),storageError=ref(''),conflict=ref(false)
 const error=computed(()=>storageError.value||writeError.value||readError.value)
 let generation=0,dead=false,offset=0,poll:ReturnType<typeof setInterval>|undefined,tick:ReturnType<typeof setInterval>|undefined
 let reading:Promise<void>|null=null
 const storageOK=ref(true)
 const now=computed(()=>clock.value+offset),key=()=>session.value+':native-focus-action',url=()=>'/life-town-api/focus?kb='+encodeURIComponent(kb.value)
 const seconds=computed(()=>{const active=snapshot.value?.active;return active?Math.max(0,Math.ceil((active.status==='running'?active.endsAt-now.value:active.remainingMs)/1000)):0})
 function accept(value:FocusSnapshot){if(!snapshot.value||snapshot.value.revision!==value.revision)snapshot.value=value;offset=value.serverNow-Date.now();clock.value=Date.now()}
 function persist(){try{if(pending.value)localStorage.setItem(key(),JSON.stringify(pending.value));else localStorage.removeItem(key());return true}catch{storageOK.value=false;storageError.value='浏览器暂时无法保存操作，请先恢复存储权限后重新打开页面。';return false}}
 async function refresh(){
  if(dead||busy.value||document.hidden||!kb.value)return
  if(reading)return reading
  const g=generation
  const request=(async()=>{try{const value=await get<FocusSnapshot>(url(),{timeout:12000});if(g===generation&&!dead){accept(value);readError.value=''}}catch(e:any){if(g===generation&&!dead)readError.value=e.message||'专注页面暂时没有连上。'}})()
  reading=request
  try{await request}finally{if(reading===request)reading=null}
 }
 async function retry(){
  if(dead||busy.value||!pending.value||!storageOK.value)return false
  const g=generation,action={...pending.value},endpoint=url();busy.value=true
  try{if(reading)await reading;if(g!==generation||dead)return false;const value=await post<FocusSnapshot>(endpoint,action,{timeout:12000});if(g!==generation||dead)return false;accept(value);pending.value=null;persist();writeError.value='';conflict.value=false;return true}
  catch(e:any){if(g!==generation)return false;conflict.value=e.status===409;if([400,401,403,409].includes(e.status)){pending.value=null;persist();writeError.value=e.message||'操作未完成。'}else writeError.value='操作结果暂未确认。点「确认上次操作」可以继续，不会重复新增或计时。';return false}
  finally{if(g===generation){busy.value=false;if(!pending.value&&writeError.value)void refresh()}}
 }
 async function act(action:FocusAction){
  if(dead||!snapshot.value||busy.value||pending.value||!storageOK.value)return false
  const g=generation;busy.value=true
  try{
   if(reading)await reading
   if(g!==generation||dead||!snapshot.value)return false
   pending.value=focusCommand(action,snapshot.value.revision,crypto.randomUUID())
   if(!persist()){pending.value=null;return false}
  }finally{if(g===generation)busy.value=false}
  return retry()
 }
 async function reset(){
  generation++;reading=null;snapshot.value=null;pending.value=null;busy.value=false;readError.value='';writeError.value='';storageError.value='';conflict.value=false;offset=0;storageOK.value=true
  try{const raw=localStorage.getItem(key());if(raw){const value=JSON.parse(raw);if(typeof value?.requestId!=='string'||typeof value.type!=='string'||!Number.isSafeInteger(value.expectedRevision))throw Error('invalid');pending.value=value}}
  catch{storageOK.value=false;storageError.value='上次的专注操作记录暂时无法读取，请保留当前浏览器数据。'}
  await refresh();if(pending.value)await retry()
 }
 const wake=()=>{clock.value=Date.now();if(!document.hidden)void refresh()}
 watch(session,()=>void reset(),{flush:'sync'})
 onMounted(()=>{void reset();poll=setInterval(()=>void refresh(),2000);tick=setInterval(()=>clock.value=Date.now(),250);document.addEventListener('visibilitychange',wake);window.addEventListener('focus',wake)})
 onUnmounted(()=>{dead=true;generation++;clearInterval(poll);clearInterval(tick);document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake)})
 return {snapshot,busy,error,pending,now,seconds,storageOK,conflict,refresh,act,retry}
}
