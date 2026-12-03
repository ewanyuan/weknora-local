<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {useAuthStore} from '@/stores/auth'
import * as api from './plaza-api'
const props=defineProps<{kb:string}>(),emit=defineEmits<{saved:[highlight:api.Highlight]}>(),auth=useAuthStore()
const passage=ref<api.Passage>(),existing=ref<api.Highlight>(),note=ref(''),color=ref<api.Highlight['color']>('yellow'),writing=ref(false),saving=ref(false),error=ref(''),pending=ref<Record<string,any>>()
const helping=ref(false),help=ref<api.ReadingHelp>(),helpError=ref(''),activeAction=ref<api.ReaderAction>(),helpSaving=ref(false)
const shortcuts=[{id:'explain',name:'这是什么？'},{id:'concepts',name:'值得注意的概念名词'},{id:'example',name:'举个例子'},{id:'verify',name:'哪里需要核实'}] as const
let helpVersion=0
const colors=[{id:'yellow',label:'黄色'},{id:'green',label:'绿色'},{id:'blue',label:'蓝色'},{id:'pink',label:'粉色'}] as const
const key=computed(()=>`weknora:plaza:highlight-pending:${auth.currentUserId}:${auth.effectiveTenantId}:${props.kb}`)
const expanded=computed(()=>writing.value||help.value||helping.value||helpError.value)
const position=computed(()=>{
 const reading=!!(help.value||helping.value||helpError.value),side=reading&&window.innerWidth>=900
 const top=side?24:Math.max(12,Math.min((passage.value?.y||120)+10,window.innerHeight-(expanded.value?460:160)))
 const left=side?window.innerWidth-364:Math.max(12,Math.min((passage.value?.x||200)-170,window.innerWidth-352))
 return {left:left+'px',top:top+'px',maxHeight:Math.max(100,window.innerHeight-top-12)+'px'}
})
function resetHelp(){helpVersion++;helping.value=false;help.value=undefined;helpError.value='';activeAction.value=undefined;helpSaving.value=false}
function select(p:api.Passage){if(pending.value||saving.value)return;resetHelp();passage.value=p;existing.value=undefined;note.value='';color.value='yellow';writing.value=false;error.value=''}
function open(h:api.Highlight,x:number,y:number){if(pending.value||saving.value)return;resetHelp();passage.value={...h,x,y};existing.value=h;note.value=h.note;color.value=h.color;writing.value=true;error.value=''}
function close(){if(saving.value||pending.value)return;resetHelp();passage.value=undefined;window.getSelection()?.removeAllRanges()}
async function ask(action:api.ReaderAction){
 if(!passage.value||helping.value)return
 const version=++helpVersion,p={...passage.value};helping.value=true;helpError.value='';help.value=undefined;activeAction.value=action;helpSaving.value=false
 try{const result=await api.reader(props.kb,{...p,action});if(version===helpVersion)help.value=result}catch(e){if(version===helpVersion)helpError.value=(e as Error).message||'暂时无法解释，请重试'}finally{if(version===helpVersion)helping.value=false}
}
function keepHelp(){if(!help.value)return;const label=shortcuts.find(s=>s.id===help.value?.action)?.name||'阅读解释';const addition='【AI阅读解释 · '+label+'】\n'+help.value.text;const combined=note.value?note.value+'\n\n'+addition:addition;if(combined.length>2000){helpError.value='加入后超过2000字，请先精简笔记。';return}note.value=combined;writing.value=true;helpSaving.value=true}
async function save(archived=false){
 if(!passage.value||saving.value)return
 saving.value=true;error.value=''
 try{
  let request=pending.value
  if(!request){const p=passage.value;request={id:existing.value?.id||crypto.randomUUID(),requestId:crypto.randomUUID(),revision:existing.value?.revision||0,target:p.target,start:p.start,end:p.end,quote:p.quote,cardId:p.cardId,color:color.value,note:note.value,archived};localStorage.setItem(key.value,JSON.stringify(request));pending.value=request}
  const result=await api.highlight(props.kb,String(request.id),request)
  localStorage.removeItem(key.value);pending.value=undefined;emit('saved',result);close()
 }catch(e){const failure=e as {message?:string;status?:number};error.value=failure.message||'保存尚未确认，笔记已在本机保留，请重试';if(failure.status===409||failure.status===400){pending.value=undefined;localStorage.removeItem(key.value)}}finally{saving.value=false;if(!pending.value&&!error.value){passage.value=undefined;window.getSelection()?.removeAllRanges()}}
}
function restore(){try{const raw=localStorage.getItem(key.value);if(raw){const p=JSON.parse(raw);pending.value=p;passage.value={...p,x:window.innerWidth/2,y:100};note.value=p.note;color.value=p.color;writing.value=true;error.value='上次保存尚未确认，输入已保留，请重试确认。'}}catch{error.value='本机暂存无法读取'}}
function outside(event:PointerEvent){if(!(event.target as Element)?.closest('.passage-editor'))close()}
function escape(event:KeyboardEvent){if(event.key==='Escape')close()}
onMounted(()=>{restore();document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape)})
onBeforeUnmount(()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)})
watch(()=>props.kb,()=>{resetHelp();passage.value=undefined;existing.value=undefined;pending.value=undefined;error.value='';restore()})
defineExpose({select,open})
</script>
<template>
<Teleport to="body"><div v-if="passage" class="passage-editor" :style="position" role="dialog" aria-label="划线与笔记" @keydown.esc="close" @mousedown.stop>
 <div class="toolbar"><button v-for="c in colors" :key="c.id" :class="['swatch',c.id,{chosen:color===c.id}]" :aria-label="c.label+'高亮'" :disabled="saving||!!pending" @click="color=c.id;writing?undefined:save()"></button><button v-if="!writing" class="write" @click="writing=true">写笔记</button><button class="close" aria-label="关闭划线菜单" :disabled="saving||!!pending" @click="close">×</button></div>
 <div class="reading-shortcuts"><button v-for="s in shortcuts" :key="s.id" :class="{active:activeAction===s.id}" :disabled="helping||saving||!!pending" @click="ask(s.id)">{{s.name}}</button></div>
 <section v-if="helping||help||helpError" class="reading-help" aria-label="选段阅读解释"><blockquote>{{passage.quote}}</blockquote><p v-if="helping" role="status">正在结合这段话解释…</p><p v-if="helpError" class="editor-error" role="alert">{{helpError}}<button v-if="activeAction&&!helping" @click="ask(activeAction)">重试</button></p><template v-if="help"><div class="help-answer">{{help.text}}</div><p class="help-boundary">AI阅读解释 · 未联网核验</p><button v-if="!helpSaving" @click="keepHelp" :disabled="saving||!!pending">放进这句话的笔记</button></template></section>
 <form v-if="writing" @submit.prevent="save()"><blockquote v-if="!help&&!helping&&!helpError">{{passage.quote}}</blockquote><textarea v-model="note" rows="4" maxlength="2000" aria-label="这段话的笔记" placeholder="写下你对这段话的想法…" :disabled="saving||!!pending" autofocus></textarea><div class="editor-actions"><button v-if="existing&&!existing.archived&&!pending" type="button" @click="save(true)" :disabled="saving">移除划线</button><button type="submit" class="primary" :disabled="saving">{{saving?'正在保存…':pending?'重试保存':existing?.archived?'恢复划线':'保存'}}</button></div></form>
 <p v-if="error" class="editor-error" role="alert">{{error}}<button v-if="pending&&!writing" @click="save()">重试</button></p>
</div></Teleport>
</template>
<style scoped>
.passage-editor{position:fixed;z-index:1200;width:340px;max-width:calc(100vw - 24px);box-sizing:border-box;background:white;color:#314535;border:1px solid #dce1d5;border-radius:12px;box-shadow:0 8px 35px #20382930;padding:12px;font-family:'Microsoft YaHei',sans-serif;font-size:14px;max-height:calc(100vh - 24px);overflow:auto}.toolbar{display:flex;align-items:center;gap:12px}.passage-editor button{font:inherit;cursor:pointer;border:0;border-radius:6px;padding:7px 12px;color:#38543f;background:#f4f6ef}.passage-editor button:disabled{opacity:.5;cursor:default}.toolbar .swatch{width:24px;height:24px;min-width:24px;padding:0;border:2px solid transparent;border-radius:50%}.swatch.yellow{background:#fff0a5}.swatch.green{background:#d7edbc}.swatch.blue{background:#cce5fc}.swatch.pink{background:#fad8e3}.toolbar .chosen{border-color:#6c816b}.toolbar .close{margin-left:auto;font-size:20px;padding:0 8px;background:none}.passage-editor blockquote{font-size:13px;margin:14px 0;padding:6px 10px;border-left:3px solid #d6dcbf;color:#77816f;max-height:85px;overflow:auto;white-space:pre-wrap}.passage-editor textarea{font:inherit;border:1px solid #dce1d5;border-radius:6px;padding:8px;width:100%;box-sizing:border-box;resize:vertical;min-height:95px}.editor-actions{display:flex;justify-content:space-between;margin-top:10px;gap:10px}.editor-actions .primary{margin-left:auto;background:#486e51;color:white}.editor-error{font-size:12px;color:#9a5535;line-height:1.6}.passage-editor button:focus-visible,.passage-editor textarea:focus-visible{outline:2px solid #486e51;outline-offset:2px}
.reading-shortcuts{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:12px;padding-top:10px;border-top:1px solid #edf0e6}.reading-shortcuts button{font-size:12px;padding:8px 4px}.reading-shortcuts .active{color:#2c6541;background:#e7f1df}.reading-help{border-top:1px solid #edf0e6;margin-top:12px;padding-top:2px}.help-answer{white-space:pre-wrap;line-height:1.8;overflow-wrap:anywhere;font-size:13px;max-height:260px;overflow:auto}.help-boundary{font-size:11px;color:#87937d;margin:10px 0}.reading-help>button{font-size:12px}
</style>
