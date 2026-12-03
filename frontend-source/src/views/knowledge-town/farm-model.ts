export const CROPS = [
  { id:'carrot', name:'胡萝卜', icon:'🥕', minutes:50, seedPrice:2, sellPrice:12, column:0 },
  { id:'corn', name:'玉米', icon:'🌽', minutes:100, seedPrice:5, sellPrice:28, column:1 },
  { id:'pumpkin', name:'南瓜', icon:'🎃', minutes:150, seedPrice:8, sellPrice:50, column:2 },
] as const
export type CropId = typeof CROPS[number]['id']
export interface Plot { crop:CropId|null; seconds:number; plantedAt:number }
export interface FocusRecord { id:string; endDate:number; seconds:number }
export interface FarmState {
  version:1; coins:number; plots:Plot[]; seeds:Record<CropId,number>; produce:Record<CropId,number>;
  connectedAt:number; focusAccount:string; processed:string[]; totalFocusSeconds:number;
  harvested:number; earned:number; requests:string[]; updatedAt:number;
}
export type FarmAction = { type:'plant'|'harvest'|'buy'|'sell'; crop?:CropId; plot?:number; requestId:string }
export interface FarmSnapshot { farm:FarmState; focus:{ connected:boolean; lastChecked:number; error:string; historyCount:number }; addedSeconds:number }
export const cropInfo=(id:CropId)=>CROPS.find(c=>c.id===id)!
export function cropStage(plot:Plot) {
  if(!plot.crop)return -1
  const fraction=plot.seconds/(cropInfo(plot.crop).minutes*60)
  return fraction>=1?3:fraction>=.5?2:fraction>0?1:0
}
export function newFarm(now:number):FarmState {
  return {version:1,coins:20,plots:Array.from({length:6},(_,i)=>({crop:i<2?'carrot':null,seconds:0,plantedAt:now})),seeds:{carrot:4,corn:0,pumpkin:0},produce:{carrot:0,corn:0,pumpkin:0},connectedAt:0,focusAccount:'',processed:[],totalFocusSeconds:0,harvested:0,earned:0,requests:[],updatedAt:now}
}
export function completedRecords(rows:any[],now:number):FocusRecord[] {
  const records=new Map<string,FocusRecord>()
  for(const p of rows){
    const seconds=Number(p.interval),planned=Number(p.pomodoroInterval),endDate=Number(p.endDate)
    if(typeof p.id!=='string'||p.isDeleted||p.state!==0||p.isManual!==false||!Number.isFinite(seconds)||seconds<=0||seconds>86400||!Number.isFinite(planned)||planned<=0||seconds<planned||!Number.isFinite(endDate)||endDate<=0||endDate>now)continue
    records.set(p.id,{id:p.id,endDate,seconds:Math.floor(seconds)})
  }
  return [...records.values()].sort((a,b)=>a.endDate-b.endDate||a.id.localeCompare(b.id))
}
// The first successful connection establishes a baseline. Historical sessions
// never turn into retroactive crop rewards.
export function applyFocus(state:FarmState,account:string,records:FocusRecord[],now:number):number {
  if(!state.focusAccount){state.focusAccount=account;state.connectedAt=now;state.processed=records.map(r=>r.id);state.updatedAt=now;return 0}
  if(state.focusAccount!==account)throw Error('专注清单账号已改变，农场仍保留原账号的存档。')
  const seen=new Set(state.processed);let added=0
  for(const record of records){
    if(seen.has(record.id)||record.endDate<state.connectedAt)continue
    seen.add(record.id);added+=record.seconds
    for(const plot of state.plots){if(plot.crop&&record.endDate>=plot.plantedAt)plot.seconds=Math.min(cropInfo(plot.crop).minutes*60,plot.seconds+record.seconds)}
  }
  state.processed=[...seen];state.totalFocusSeconds+=added
  if(added)state.updatedAt=now
  return added
}
export function actOnFarm(state:FarmState,action:FarmAction,now:number):string {
  if(typeof action?.requestId!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(action.requestId))throw Error('操作编号不正确')
  if(state.requests.includes(action.requestId))return '这次操作已经完成。'
  const crop=action.crop&&CROPS.find(c=>c.id===action.crop)
  const plot=Number.isInteger(action.plot)?state.plots[action.plot!]:undefined
  let message=''
  if(action.type==='plant'){
    if(!crop||!plot)throw Error('请选择种子和田格')
    if(plot.crop)throw Error('这里已经种着作物')
    if(state.seeds[crop.id]<1)throw Error('这种种子用完了，可以去买一些')
    state.seeds[crop.id]--;plot.crop=crop.id;plot.seconds=0;plot.plantedAt=now;message=`种下了${crop.name}。`
  }else if(action.type==='harvest'){
    if(!plot?.crop||cropStage(plot)<3)throw Error('作物还没有成熟')
    const info=cropInfo(plot.crop);state.produce[plot.crop]++;state.harvested++;plot.crop=null;plot.seconds=0;plot.plantedAt=0;message=`收获了${info.name}。`
  }else if(action.type==='buy'){
    if(!crop)throw Error('请选择种子')
    if(state.coins<crop.seedPrice)throw Error('金币还不够，先出售收获的作物')
    state.coins-=crop.seedPrice;state.seeds[crop.id]++;message=`买到了${crop.name}种子。`
  }else if(action.type==='sell'){
    if(!crop)throw Error('请选择作物')
    const amount=state.produce[crop.id];if(amount<1)throw Error('仓库里还没有这种收获')
    const income=amount*crop.sellPrice;state.produce[crop.id]=0;state.coins+=income;state.earned+=income;message=`卖出${amount}份${crop.name}，收入${income}枚小镇金币。`
  }else throw Error('暂不支持这个操作')
  state.requests.push(action.requestId);state.updatedAt=now
  return message
}

export function validFarm(value:any):value is FarmState {
  const nonnegative=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
  const crop=(id:unknown)=>CROPS.some(c=>c.id===id)
  return value?.version===1&&nonnegative(value.coins)&&nonnegative(value.totalFocusSeconds)&&nonnegative(value.harvested)&&nonnegative(value.earned)&&nonnegative(value.connectedAt)&&nonnegative(value.updatedAt)&&typeof value.focusAccount==='string'
    &&Array.isArray(value.plots)&&value.plots.length===6&&value.plots.every((p:any)=>(p.crop===null||crop(p.crop))&&nonnegative(p.seconds)&&nonnegative(p.plantedAt)&&(p.crop?p.seconds<=cropInfo(p.crop).minutes*60:p.seconds===0))
    &&[value.seeds,value.produce].every(v=>v&&CROPS.every(c=>nonnegative(v[c.id])))
    &&[value.processed,value.requests].every(v=>Array.isArray(v)&&v.every(id=>typeof id==='string'))
}
