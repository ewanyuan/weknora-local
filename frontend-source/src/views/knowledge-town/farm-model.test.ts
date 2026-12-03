import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newFarm, completedRecords, applyFocus, actOnFarm, cropStage, validFarm } from './farm-model'
const pomo=(id:string,endDate:number,extra={})=>({id,state:0,isManual:false,interval:1500,pomodoroInterval:1500,endDate,...extra})
test('只有已完成的计时专注有效；补记、删除、未来、未完成和休息排除',()=>{
 const rows=[pomo('ok',1000),pomo('ok',1000),pomo('manual',1000,{isManual:true}),pomo('deleted',1000,{state:-1}),pomo('partial',1000,{interval:60}),pomo('rest',1000,{pomodoroInterval:0}),pomo('future',10000),pomo('unknown',1000,{state:9})]
 assert.deepEqual(completedRecords(rows,2000),[{id:'ok',endDate:1000,seconds:1500}])
})
test('首连建立基线；后续专注一次增长所有已经播种的田，重读不再计入',()=>{
 const state=newFarm(1000);assert.equal(applyFocus(state,'account',completedRecords([pomo('old',500)],2000),2000),0)
 const records=completedRecords([pomo('old',500),pomo('new',4000)],5000)
 assert.equal(applyFocus(state,'account',records,5000),1500);assert.deepEqual(state.plots.slice(0,2).map(p=>p.seconds),[1500,1500]);assert.equal(state.totalFocusSeconds,1500)
 assert.equal(applyFocus(state,'account',records,6000),0);assert.equal(state.totalFocusSeconds,1500)
 assert.throws(()=>applyFocus(state,'other',records,6000));assert.equal(state.focusAccount,'account')
})
test('晚同步不会给随后才播种的作物加成长，成熟不溢出',()=>{
 const s=newFarm(1000);applyFocus(s,'account',[],2000);actOnFarm(s,{type:'buy',crop:'corn',requestId:'buy-0001'},6500);actOnFarm(s,{type:'plant',crop:'corn',plot:2,requestId:'plant-0001'},7000)
 applyFocus(s,'account',completedRecords([pomo('late',6000),pomo('later',8000,{interval:9000,pomodoroInterval:9000})],9000),9000)
 assert.deepEqual(s.plots.slice(0,3).map(p=>p.seconds),[3000,3000,6000]);assert.equal(cropStage(s.plots[0]),3);assert.equal(s.totalFocusSeconds,10500)
})
test('完整收获、出售、买种、播种闭环；请求重播和再次收获不能重复发钱',()=>{
 const s=newFarm(0);applyFocus(s,'account',[],1);assert.throws(()=>actOnFarm(s,{type:'harvest',plot:0,requestId:'harvest-0000'},2))
 applyFocus(s,'account',completedRecords([pomo('done',100,{interval:3000,pomodoroInterval:3000})],200),200)
 const harvest={type:'harvest' as const,plot:0,requestId:'harvest-0001'};actOnFarm(s,harvest,201);actOnFarm(s,harvest,202);assert.equal(s.produce.carrot,1)
 assert.throws(()=>actOnFarm(s,{...harvest,requestId:'harvest-0002'},203))
 const sale={type:'sell' as const,crop:'carrot' as const,requestId:'sell-0001'};actOnFarm(s,sale,204);actOnFarm(s,sale,205);assert.equal(s.coins,32);assert.equal(s.earned,12)
 actOnFarm(s,{type:'buy',crop:'pumpkin',requestId:'buy-0001'},206);actOnFarm(s,{type:'plant',crop:'pumpkin',plot:0,requestId:'plant-0001'},207)
 assert.equal(s.coins,24);assert.equal(s.seeds.pumpkin,0);assert.equal(s.plots[0].crop,'pumpkin');assert.equal(s.plots[0].seconds,0);assert.ok(validFarm(s))
})
test('操作回执不会被后续操作挤出；损坏存档不会被接受',()=>{
 const s=newFarm(0);const first={type:'buy' as const,crop:'carrot' as const,requestId:'first-0001'};actOnFarm(s,first,1);s.coins=1000
 for(let i=0;i<350;i++)actOnFarm(s,{...first,requestId:`later-${String(i).padStart(4,'0')}`},i+2)
 const coins=s.coins;actOnFarm(s,first,400);assert.equal(s.coins,coins)
 assert.equal(validFarm({...s,coins:-1}),false);assert.equal(validFarm({...s,plots:[]}),false)
})

test('非字符串请求编号在修改存档前拒绝',()=>{
 const s=newFarm(0),before=JSON.stringify(s)
 assert.throws(()=>actOnFarm(s,{type:'buy',crop:'carrot',requestId:['buy-12345678']} as any,1));assert.equal(JSON.stringify(s),before);assert.ok(validFarm(s))
})
