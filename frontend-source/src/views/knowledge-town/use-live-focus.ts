import { computed, ref, watch, onMounted, onUnmounted, type ComputedRef } from 'vue'
import { get } from '@/utils/request'
import { focusView, type LiveFocus } from './live-focus'

export function useLiveFocus(kb:ComputedRef<string>,session:ComputedRef<string>){
  const status=ref<LiveFocus|null>(null),clock=ref(Date.now())
  let generation=0,dead=false,busy=false,offset=0,timer:ReturnType<typeof setInterval>|undefined,tick:ReturnType<typeof setInterval>|undefined
  const view=computed(()=>focusView(status.value,clock.value+offset))
  async function refresh(){
    if(dead||busy||document.hidden||!kb.value)return
    const g=generation,endpoint='/life-town-api/focus-status?kb='+encodeURIComponent(kb.value);busy=true
    try{
      const value=await get<LiveFocus>(endpoint,{timeout:12000});if(dead||g!==generation)return
      if(!['focusing','idle','unknown'].includes(value?.state)||!Number.isFinite(value.serverNow)||!Number.isFinite(value.checkedAt)||!Number.isFinite(value.endsAt))throw Error('Invalid focus status')
      offset=value.serverNow-Date.now();status.value=value;clock.value=Date.now()
    }catch{if(g===generation&&!dead)status.value={state:'unknown',endsAt:0,checkedAt:Date.now(),serverNow:Date.now(),source:'focus-todo',error:'专注状态暂未连上'}}
    finally{if(g===generation)busy=false}
  }
  function reset(){generation++;busy=false;offset=0;status.value=null;clock.value=Date.now();void refresh()}
  const wake=()=>{clock.value=Date.now();if(!document.hidden)void refresh()}
  watch(session,reset,{flush:'sync'})
  onMounted(()=>{reset();timer=setInterval(()=>void refresh(),4000);tick=setInterval(()=>clock.value=Date.now(),500);document.addEventListener('visibilitychange',wake);window.addEventListener('focus',wake)})
  onUnmounted(()=>{dead=true;generation++;clearInterval(timer);clearInterval(tick);document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake)})
  return {status,view,refresh}
}
