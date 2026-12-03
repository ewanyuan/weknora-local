import { ref, watch, onMounted, onUnmounted, type ComputedRef } from 'vue'
import { get, post } from '@/utils/request'
import type { FarmAction, FarmSnapshot } from './farm-model'

export function useFarm(kb:ComputedRef<string>,session:ComputedRef<string>,feedback:(text:string)=>void){
  const snapshot=ref<FarmSnapshot|null>(null),busy=ref(false),error=ref(''),pending=ref<FarmAction|null>(null)
  let generation=0,dead=false,storageAvailable=true,timer:ReturnType<typeof setInterval>|undefined
  const key=()=>session.value+':farm-action'
  const url=()=>'/life-town-api/farm?kb='+encodeURIComponent(kb.value)
  function persist(){try{if(pending.value)localStorage.setItem(key(),JSON.stringify(pending.value));else localStorage.removeItem(key());return true}catch{storageAvailable=false;error.value='这次操作暂时无法保存，请稍后再试。';return false}}
  function accept(result:FarmSnapshot){snapshot.value=result;if(result.addedSeconds>0)feedback(`完成 ${Math.round(result.addedSeconds/60)} 分钟专注，作物长大了！`)}
  async function refresh(){
    if(dead||busy.value||document.hidden||!kb.value)return
    const g=generation;busy.value=true
    try{
      const result=await get<FarmSnapshot>(url(),{timeout:90000});if(g!==generation||dead)return
      accept(result);error.value=''
      if(pending.value&&result.farm.requests.includes(pending.value.requestId)){pending.value=null;persist();feedback('上次的农场操作已确认完成。')}
    }catch(e){if(g===generation)error.value=(e as Error).message||'农场暂时没有连上，请稍后刷新。'}finally{if(g===generation)busy.value=false}
  }
  async function act(action:Omit<FarmAction,'requestId'>){
    if(busy.value||pending.value||!snapshot.value||!storageAvailable)return
    pending.value={...action,requestId:crypto.randomUUID()};if(!persist()){pending.value=null;return}
    await sendPending()
  }
  async function sendPending(){
    if(busy.value||!pending.value||!storageAvailable)return
    const g=generation,action={...pending.value},endpoint=url();busy.value=true
    try{
      const result=await post<FarmSnapshot & {message:string}>(endpoint,action,{timeout:90000});if(g!==generation||dead)return
      accept(result);pending.value=null;persist();error.value='';feedback(result.message)
    }catch(e:any){
      if(g!==generation)return
      if(e.status===400||e.status===401||e.status===403){pending.value=null;persist();error.value=e.message||'这次操作未完成。'}
      else error.value='操作结果暂未确认。可以刷新查看，或点「确认上次操作」，不会重复扣钱。'
    }finally{if(g===generation)busy.value=false}
  }
  function reset(){
    generation++;snapshot.value=null;pending.value=null;busy.value=false;error.value='';storageAvailable=true
    try{const raw=localStorage.getItem(key());if(raw){const value=JSON.parse(raw);if(typeof value?.requestId!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(value.requestId)||!['plant','harvest','buy','sell'].includes(value.type))throw Error('invalid');pending.value=value}}
    catch{storageAvailable=false;error.value='上次的操作记录暂时无法读取，请保留当前存档。'}
    void refresh()
  }
  const wake=()=>{if(!document.hidden)void refresh()}
  watch(session,reset,{flush:'sync'})
  onMounted(()=>{reset();timer=setInterval(()=>void refresh(),15000);document.addEventListener('visibilitychange',wake);window.addEventListener('focus',wake)})
  onUnmounted(()=>{dead=true;generation++;clearInterval(timer);document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake)})
  return {snapshot,busy,error,pending,refresh,act,retry:sendPending}
}
