<script setup lang="ts">
import {computed,nextTick,onMounted,onUnmounted,reactive,ref,watch} from 'vue'
import {useFocusContext} from './focus-context'
import {focusTaskTitles} from './focus-session'
import {focusClock} from '../knowledge-town/live-focus'
const {model,openFocus}=useFocusContext(),{snapshot,busy,pending,storageOK,seconds,error,act,retry}=model
const active=computed(()=>snapshot.value?.active),titles=computed(()=>focusTaskTitles(active.value)),disabled=computed(()=>busy.value||!!pending.value||!storageOK.value)
const minimized=ref(false),panel=ref<HTMLElement>(),position=reactive({x:-1,y:-1})
let drag:{pointer:number;x:number;y:number;left:number;top:number}|null=null
const style=computed(()=>position.x<0?{}:{left:position.x+'px',top:position.y+'px',right:'auto',bottom:'auto'})
function grab(event:PointerEvent){if((event.target as HTMLElement).closest('button')||!panel.value)return;const rect=panel.value.getBoundingClientRect();drag={pointer:event.pointerId,x:event.clientX,y:event.clientY,left:rect.left,top:rect.top};(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)}
function move(event:PointerEvent){if(!drag||drag.pointer!==event.pointerId||!panel.value)return;position.x=Math.max(8,Math.min(window.innerWidth-panel.value.offsetWidth-8,drag.left+event.clientX-drag.x));position.y=Math.max(8,Math.min(window.innerHeight-panel.value.offsetHeight-8,drag.top+event.clientY-drag.y))}
function clamp(){if(position.x<0||!panel.value)return;position.x=Math.max(8,Math.min(window.innerWidth-panel.value.offsetWidth-8,position.x));position.y=Math.max(8,Math.min(window.innerHeight-panel.value.offsetHeight-8,position.y))}
watch(()=>active.value?.id,()=>{minimized.value=false;void nextTick(clamp)})
watch(minimized,()=>void nextTick(clamp))
onMounted(()=>window.addEventListener('resize',clamp))
onUnmounted(()=>window.removeEventListener('resize',clamp))
</script>
<template>
 <aside v-if="active" ref="panel" class="focus-float" :style="style" aria-label="专注悬浮框">
  <header @pointerdown="grab" @pointermove="move" @pointerup="drag=null" @pointercancel="drag=null"><span><i :class="{paused:active.status==='paused'}" />{{ active.status==='paused'?'已暂停':active.mode==='break'?'正在休息':'正在专注' }}</span><button :aria-label="minimized?'展开专注悬浮框':'收起专注悬浮框'" @click="minimized=!minimized">{{ minimized?'展开':'收起' }}</button></header>
  <div class="float-clock"><strong>{{ focusClock(seconds) }}</strong><span>{{ active.mode==='break'?'放松一会儿':titles.length>1?titles.length+' 项任务并行':'把时间用在想做的事上' }}</span></div>
  <template v-if="!minimized"><ul v-if="titles.length"><li v-for="(title,index) in titles" :key="index">{{ title }}</li></ul><p v-else>{{ active.taskTitle }}</p><div class="float-actions"><button class="float-primary" :disabled="disabled" @click="act({type:active.status==='running'?'pause':'resume',sessionId:active.id})">{{ active.status==='running'?'暂停':'继续' }}</button><button @click="openFocus">打开专注</button></div><p v-if="error" class="float-error">{{ error }} <button v-if="pending" :disabled="busy" @click="retry">确认上次操作</button></p></template>
 </aside>
</template>
<style scoped>
.focus-float{position:fixed;right:24px;bottom:24px;width:290px;max-width:calc(100vw - 24px);z-index:1500;border:1px solid #dbe5d4;border-radius:18px;background:#f8fbf3;color:#294432;padding:16px;box-shadow:0 12px 42px #203b3028;font-family:inherit;box-sizing:border-box}.focus-float header{display:flex;justify-content:space-between;align-items:center;cursor:grab;touch-action:none;user-select:none;font-size:12px}.focus-float header span{display:flex;align-items:center;gap:7px}.focus-float i{width:6px;height:6px;border-radius:50%;background:#77a261}.focus-float i.paused{background:#b09b6a}.focus-float button{font:inherit;font-size:11px;padding:7px 12px;border:1px solid #dae5d4;background:white;color:#466943;border-radius:8px;cursor:pointer}.focus-float header button{padding:4px 7px;border:0;background:transparent;color:#7f9278}.float-clock{display:flex;align-items:center;gap:14px;margin:12px 0}.float-clock strong{font-size:34px;font-weight:500;line-height:1.2;font-variant-numeric:tabular-nums;letter-spacing:1px}.float-clock span{font-size:10px;color:#8c9b82;line-height:1.6}.focus-float ul{padding:0;margin:0 0 12px;list-style:none;max-height:140px;overflow:auto}.focus-float li{font-size:11px;line-height:1.7;border-top:1px solid #e6ecdf;padding:7px 0;overflow-wrap:anywhere}.focus-float p{font-size:11px;line-height:1.7;margin:0 0 12px}.float-actions{display:flex;gap:8px}.focus-float .float-primary{background:#567e53;border-color:#567e53;color:white}.focus-float button:disabled{opacity:.45;cursor:default}.focus-float button:focus-visible{outline:2px solid #719362;outline-offset:2px}.focus-float .float-error{margin:12px 0 0;color:#a47545;font-size:10px}@media(max-width:640px){.focus-float{right:12px;bottom:12px;width:260px}}
</style>
