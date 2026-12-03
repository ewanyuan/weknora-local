<script setup lang="ts">
import newSystem from '@/new-system.json'
import {loadTownGrowth,flagClassification,type TownGrowth,type GrowthRecord} from './town-api'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { PLACES, freshSave, decodeSave, storageKey, plainText, visit, toggleBag, documentLocation, wikiLocation, type TownEntry } from './town-model'
import { loadTownCatalog, loadOriginal, saveTownNote, confirmTownNote, type TownCatalog } from './town-api'
import type { TownScene } from './TownScene'
import { resolveNote, NotCreatedError } from './note-workflow'
import FarmPanel from './FarmPanel.vue'
import HomeStagePanel from './HomeStagePanel.vue'
import KnowledgeCards from './KnowledgeCards.vue'
import GroupPlaza from '../group-plaza/GroupPlaza.vue'
import {summary as plazaSummary, type Summary as PlazaSummary} from '../group-plaza/plaza-api'
import { useFarm } from './use-farm'
import { cropStage } from './farm-model'
import type { FocusFarmScene } from './FocusFarmScene'
import { useLiveFocus } from './use-live-focus'
import { focusClock } from './live-focus'
import {loadProjection,type SemanticProjection} from '../knowledge-model/semantic-api'
import './semantic-town.css'
import AIDutyPanel from './AIDutyPanel.vue'
import {loadDuties,type DutiesResponse} from './ai-duty-api'

const route=useRoute(),router=useRouter(),auth=useAuthStore()
const kb=computed(()=>newSystem.personalKB)
const sessionKey=computed(()=>storageKey(String(auth.currentUserId),String(auth.effectiveTenantId),kb.value))
const canvasHost=ref<HTMLElement>(),mapReady=ref(false),loading=ref(true),failure=ref(''),notice=ref(''),storageFailure=ref('')
const catalog=ref<TownCatalog|null>(null),save=reactive(freshSave()),placeId=ref(''),selected=ref<TownEntry|null>(null)
const plazaInfo=ref<PlazaSummary>();const growth=ref<TownGrowth>();const growthOpen=ref(false),reviewNote=ref(''),reviewStatus=ref('')
const semantic=ref<SemanticProjection>(),semanticError=ref('')
let semanticRefreshSequence=0
const duties=ref<DutiesResponse>(),dutyOpen=ref(false),dutyError=ref(''),dutyFocus=ref<'ai'|'automation-7'|'all'>('ai')
let dutyBusy=false,dutyReturnFocus:HTMLElement|null=null
const marketDuty=computed(()=>duties.value?.jobs.find(job=>job.id==='ai'))
function shanghaiDay(value?:string|null){return value?new Date(value).toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}):''}
const marketDutyLabel=computed(()=>{
  if(dutyError.value)return '情报连接暂不可用'
  const job=marketDuty.value
  if(!job)return '情报状态待确认'
  const state=job.execution.status
  if(state==='running')return '情报员正在扫描'
  if(state==='failed'||state==='interrupted')return '扫描中断 · 查看说明'
  if(state==='unknown')return '情报状态待确认'
  if(state==='completed')return shanghaiDay(job.execution.finished_at)===shanghaiDay(new Date().toISOString())?'今日扫描已完成':'上次扫描已完成'
  return '情报状态待确认'
})
async function refreshDuties(g=generation){
  if(dead||document.hidden||dutyBusy)return
  dutyBusy=true
  try{const value=await loadDuties();if(g!==generation)return;duties.value=value;dutyError.value='';scene?.duty(marketDutyLabel.value,marketDuty.value?.execution.status==='failed'||marketDuty.value?.execution.status==='interrupted')}
  catch{if(g===generation){dutyError.value='情报连接暂不可用';scene?.duty(marketDutyLabel.value,true)}}
  finally{dutyBusy=false}
}
function openDuty(job:'ai'|'automation-7'|'all'='ai'){
  dutyReturnFocus=document.activeElement instanceof HTMLElement?document.activeElement:null
  dutyFocus.value=job;noteOpen.value=false;compassOpen.value=false;dutyOpen.value=true;scene?.modal(true)
}
function closeDuty(){dutyOpen.value=false;scene?.modal(!!placeId.value||focusMode.value);nextTick(()=>dutyReturnFocus?.isConnected?dutyReturnFocus.focus({preventScroll:true}):game?.canvas.focus({preventScroll:true}))}
const semanticPlace=computed(()=>semantic.value?.places.find(p=>p.id===placeId.value))
const search=ref(''),bagMode=ref(false),noteOpen=ref(false),saving=ref(false),noteStatus=ref(''),noteId=ref('')
const noteHeading=computed({get:()=>save.noteTitle,set:(value:string)=>save.noteTitle=value})
const farmMode=ref(true),focusMode=ref(false),workActivity=ref('坐下休息'),workerFrame=ref('10')
let focusScene:FocusFarmScene|undefined
const {status:focusStatus,view:liveFocus,refresh:refreshLiveFocus}=useLiveFocus(kb,sessionKey)
const position=ref('790,580'),entryLoading=ref(false),compassOpen=ref(false),compassDraft=ref('')
const modalElement=ref<HTMLElement>(),mapFailure=ref('')
let preservedRaw:string|null=null
let game:import('phaser').Game|undefined,scene:TownScene|undefined,dead=false,generation=0,loadedKey='',storeReady=false,toastTimer:ReturnType<typeof setTimeout>|undefined
const activePlace=computed(()=>PLACES.find(p=>p.id===placeId.value))
const counts=computed(()=>Object.fromEntries(PLACES.map(p=>[p.id,p.id==='plaza'?(plazaInfo.value?.cards||0):(catalog.value?.entries.filter(e=>e.kind==='document'&&(p.id==='library'||e.place===p.id)).length||0)])))
const placeLabels=computed(()=>Object.fromEntries(PLACES.map(p=>{const view=semantic.value?.places.find(v=>v.id===p.id);return [p.id,view?.label||(['library','plaza','workshop','farm'].includes(p.id)?`${counts.value[p.id]||0} 份材料`:'待连接')]})))
function belongsToPlace(e:TownEntry,id:string){const view=semantic.value?.places.find(p=>p.id===id);if(id==='library')return true;if(view&&e.kind==='document')return view.sources.some(s=>e.sourceIds.includes(s.id));return e.place===id||!!view?.sources.some(s=>e.sourceIds.includes(s.id))}
const wikiCounts=computed(()=>Object.fromEntries(PLACES.map(p=>[p.id,catalog.value?.entries.filter(e=>e.kind==='wiki'&&belongsToPlace(e,p.id)).length||0])))
const entries=computed(()=>{
  const q=search.value.trim().toLowerCase()
  return (catalog.value?.entries||[]).filter(e=>(bagMode.value?save.bag.includes(e.id):!placeId.value||belongsToPlace(e,placeId.value))&&(!q||`${e.title} ${e.summary}`.toLowerCase().includes(q)))
})
const related=computed(()=>!selected.value?[]:(catalog.value?.entries||[]).filter(e=>e.slug&&selected.value!.relatedSlugs.includes(e.slug)))
const preview=computed(()=>plainText(selected.value?.content||selected.value?.summary||''))
const title=computed(()=>bagMode.value?'我的行囊':activePlace.value?.name||'知识图鉴')
const steps=computed(()=>[
  {name:'拜访一位小镇向导',done:save.visits.length>0},
  {name:'把一条资料放入行囊',done:save.bag.length>0},
  {name:'写下眼前可走的一步',done:!!save.notes.trim()||save.stars>0},
  {name:'把手记存到知识书屋',done:save.stars>0},
])

function toast(text:string){notice.value=text;clearTimeout(toastTimer);toastTimer=setTimeout(()=>notice.value='',3600)}
const {snapshot:farmSnapshot,busy:farmBusy,error:farmError,pending:farmPending,refresh:refreshFarm,act:farmAct,retry:retryFarm}=useFarm(kb,sessionKey,text=>{toast(text);scene?.feedback('farm',text)})
const matureCount=computed(()=>farmSnapshot.value?.farm.plots.filter(p=>cropStage(p)===3).length||0)
watch(farmSnapshot,value=>{if(value){scene?.farm(value.farm);focusScene?.farm(value.farm)}})
function showFocus(value:boolean){
  focusMode.value=value
  if(!game||!mapReady.value)return
  if(value){scene?.modal(true);game.scene.sleep('life-town');if(!game.scene.isActive('life-focus-farm')){if(game.scene.isSleeping('life-focus-farm'))game.scene.wake('life-focus-farm');else game.scene.run('life-focus-farm')}focusScene?.focus(liveFocus.value.working,save.reducedMotion)}
  else{game.scene.sleep('life-focus-farm');game.scene.wake('life-town');scene?.modal(!!placeId.value||noteOpen.value||compassOpen.value||dutyOpen.value)}
  game.canvas.setAttribute('aria-label',value?'专注牧场，角色跟随正在进行的专注计时劳动':'人生小镇地图，方向键或WASD行走，E与附近角色互动')
}
watch(()=>liveFocus.value.working,(working,previous)=>{
  focusScene?.focus(working,save.reducedMotion)
  if(working&&!previous)showFocus(true)
  if(previous&&!working)void refreshFarm()
})
watch(()=>save.reducedMotion,()=>focusScene?.focus(liveFocus.value.working,save.reducedMotion))

function persist(){
  if(!storeReady||loadedKey!==sessionKey.value||storageFailure.value)return false
  try{localStorage.setItem(loadedKey,JSON.stringify(save));return true}catch{storageFailure.value='这次的小镇状态暂时无法保存，请导出一份存档。';return false}
}
function closePanel(){placeId.value='';bagMode.value=false;selected.value=null;search.value='';scene?.modal(focusMode.value);scene?.relations([]);nextTick(()=>game?.canvas.focus({preventScroll:true}))}
function openPlace(id:string){
  placeId.value=id;farmMode.value=true;bagMode.value=false;selected.value=null;search.value='';scene?.modal(true)
  const first=visit(save,id);const p=PLACES.find(p=>p.id===id)
  if(first&&p)toast(`${p.guide}向你打招呼。${p.category}的资料在这里。`)
}
function goPlace(id:string){showFocus(false);closePanel();openPlace(id);scene?.highlight(id)}
function openBag(){closePanel();bagMode.value=true;placeId.value='library';scene?.modal(true)}
function openCatalog(){openPlace('library')}
async function inspect(entry:TownEntry){
  reviewNote.value='';reviewStatus.value=''
  selected.value=entry;entryLoading.value=true
  scene?.relations((catalog.value?.entries||[]).filter(e=>e.slug&&entry.relatedSlugs.includes(e.slug)).map(e=>e.place),entry.place)
  const g=generation
  try{if(entry.kind==='document'){const full=await loadOriginal(entry.knowledgeBaseId||kb.value,entry.sourceIds[0]);if(g===generation&&selected.value?.id===entry.id)selected.value=full}}
  catch{if(g===generation)toast('暂时无法读回原文，可从文档页继续查看。')}
  finally{if(g===generation)entryLoading.value=false}
}
function pack(entry:TownEntry){
  try{const added=toggleBag(save,entry.id);scene?.plantBag(save.bag.length);if(added)scene?.feedback(entry.place,'收进了行囊');toast(added?`已收进：${entry.title}`:'已从小镇行囊移出；原资料保留。')}
  catch(e){toast((e as Error).message)}
}
function openSource(id:string){router.push(documentLocation(catalog.value?.entries.find(e=>e.sourceIds.includes(id))?.knowledgeBaseId||kb.value,id))}
function openCardTopic(topic:{knowledge_base_id:string;slug:string}){router.push(wikiLocation(topic.knowledge_base_id,topic.slug))}
function openCardSource(id:string){const source=semantic.value?.source_definitions.find(s=>s.document_id===id);if(source)router.push(documentLocation(source.knowledge_base_id,id))}
function openWiki(entry:TownEntry){if(entry.slug)router.push(wikiLocation(entry.knowledgeBaseId||kb.value,entry.slug))}
function openNote(){noteOpen.value=true;scene?.modal(true);if(!save.notes.trim()&&!save.pendingNote&&save.noteTitle==='今天的新想法')noteHeading.value=selected.value?.title||'今天的新想法';noteStatus.value='';noteId.value=''}
function closeNote(){noteOpen.value=false;scene?.modal(!!placeId.value||focusMode.value)}
async function writeNote(){
  if(saving.value||(!save.notes.trim()&&!save.pendingNote))return
  if(storageFailure.value){noteStatus.value='本机存档暂不可用，请先导出原稿，或从知识库文档页记录。';return}
  saving.value=true;noteStatus.value='';const g=generation,kbId=kb.value,key=sessionKey.value
  const alreadyPending=!!save.pendingNote
  if(!save.pendingNote){
    const stamp=new Date().toISOString()
    const source=selected.value?`\n关联资料：${selected.value.title}\n${selected.value.kind==='wiki'?`Wiki：${selected.value.slug}`:`文档编号：${selected.value.sourceIds[0]}`}\n`:''
    save.pendingNote={title:`小镇手记｜${noteHeading.value.trim().slice(0,80)||'今天的新想法'}｜${stamp}`,content:`# ${noteHeading.value.trim()||'今天的新想法'}\n\n记录日期：${stamp}。来源：人生小镇页面，由用户输入。${source}\n## 我的记录\n\n${save.notes.trim()}`}
    if(!persist()){save.pendingNote=null;saving.value=false;noteStatus.value='原稿暂时无法在本机保存，请先导出存档；这次尚未入库。';return}
  }
  const pending={...save.pendingNote!}
  try{
    const isCurrent=()=>!dead&&g===generation&&key===sessionKey.value
    const requireCurrent=()=>{if(!isCurrent())throw Error('账号或知识库已改变')}
    const result=await resolveNote(pending,alreadyPending,{create:(title,content)=>saveTownNote(kbId,title,content,isCurrent),confirm:(title,content)=>{requireCurrent();return confirmTownNote(kbId,title,content)},read:(id)=>{requireCurrent();return loadOriginal(kbId,id)}})
    if(g!==generation)return
    save.pendingNote=null;save.notes='';save.noteTitle='今天的新想法';save.stars++;noteId.value=result.id
    noteStatus.value=result.parse_status==='draft'?'已保存为讨论草案，尚未作为本人理解或实践。':result.parse_status==='completed'?'已保存，解析完成。':result.parse_status==='failed'?'已保存，但解析失败，可到文档页重试。':'已保存，正在解析。'
    scene?.feedback('library','书屋收到了新手记');toast('知识书屋收到了你的手记。');void reloadCatalog(g)
  }catch(e){
    if(g!==generation)return
    if(e instanceof NotCreatedError)save.pendingNote=null
    noteStatus.value=(e as Error).message||'保存结果暂未确认，请检查文档列表。'
  }finally{if(g===generation)saving.value=false}
}
function exportSave(){
  const exported={...save,farm:farmSnapshot.value?.farm}
  const text=JSON.stringify(preservedRaw?{save:exported,preservedOriginal:preservedRaw}:exported,null,2)
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`人生小镇存档-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function compass(){compassDraft.value=save.direction;compassOpen.value=true;scene?.modal(true)}
function closeCompass(){compassOpen.value=false;scene?.modal(!!placeId.value||focusMode.value)}
function handleKeys(event:KeyboardEvent){
  if(event.defaultPrevented)return
  if(event.key==='Escape'){if(dutyOpen.value)closeDuty();else if(noteOpen.value)closeNote();else if(compassOpen.value)closeCompass();else if(placeId.value)closePanel();return}
  if(event.key!=='Tab'||(!noteOpen.value&&!compassOpen.value&&!dutyOpen.value))return
  const fields=Array.from(modalElement.value?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href]')||[]).filter(field=>field.getClientRects().length>0)
  const first=fields[0],last=fields[fields.length-1]
  if(first&&!modalElement.value?.contains(document.activeElement)){event.preventDefault();(event.shiftKey?last:first).focus()}
  else if(first&&event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
  else if(last&&!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
}
function finishCompass(){save.direction=compassDraft.value.trim().slice(0,180)||'发现值得走的路';compassOpen.value=false;scene?.modal(!!placeId.value||focusMode.value);toast('罗盘方向已更新。')}
function inspectGrowth(record:GrowthRecord){const entry=catalog.value?.entries.find(e=>e.id===`document:${record.id}`);if(entry){openPlace('library');void inspect(entry)}}
async function markWrong(){if(!selected.value||selected.value.kind!=='document')return;reviewStatus.value='';try{await flagClassification(selected.value.sourceIds[0],reviewNote.value.trim()||'这条材料的归类需要重新核对');reviewStatus.value='已标为待核对，原文保留。';await reloadCatalog()}catch{reviewStatus.value='尚未保存，请保留说明后重试。'}}
function growthLabel(record:GrowthRecord){const names:Record<string,string>={external_reference:'外部资料',personal_statement:'本人陈述',personal_understanding:'本人理解',practice_record:'实践记录',artifact_original:'成果原件',discussion_draft:'讨论草案',unclassified:'待识别'};return(record.review==='needs_review'?'待核对 · ':'')+(record.role==='artifact_index'?'成果档案':names[record.kind]||'待识别')}
function date(text:string){return text?new Date(text).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'}):'日期未记录'}
async function reloadCatalog(g=generation){
  loading.value=true;failure.value=''
  void refreshSemantic(g)
  void loadTownGrowth().then(result=>{if(g===generation){growth.value=result;scene?.growth(result.counts)}}).catch(()=>{if(g===generation)growth.value=undefined})
  void plazaSummary(newSystem.referenceKB).then(result=>{if(g===generation){plazaInfo.value=result;scene?.counts(placeLabels.value)}}).catch(()=>{})
  try{const result=await loadTownCatalog(kb.value);if(g!==generation)return;catalog.value=result;scene?.counts(placeLabels.value)}
  catch{if(g===generation)failure.value='暂时无法读取这个知识库。请检查连接与访问权限，再刷新资料。'}
  finally{if(g===generation)loading.value=false}
}
async function refreshSemantic(g=generation){const sequence=++semanticRefreshSequence;try{const value=await loadProjection();if(g!==generation||sequence!==semanticRefreshSequence)return;semantic.value=value;semanticError.value='';scene?.counts(placeLabels.value)}catch{if(g===generation&&sequence===semanticRefreshSequence){semantic.value=undefined;semanticError.value='语义关联暂未确认；原文仍可查看。';scene?.counts(placeLabels.value)}}}
function inspectEntity(id:string){router.push({name:'knowledgeModel',query:{entity:id,view:'active',revision:semantic.value?.model_revision}})}
async function initialize(){
  semantic.value=undefined;semanticError.value=''
  duties.value=undefined;dutyOpen.value=false;dutyError.value=''
  clearTimeout(toastTimer);notice.value='';noteStatus.value='';noteId.value='';search.value='';entryLoading.value=false
  const g=++generation;storeReady=false;game?.destroy(true);scene?.destroyAudio();game=undefined;scene=undefined;focusScene=undefined;focusMode.value=false;mapReady.value=false;catalog.value=null;placeId.value='';selected.value=null;noteOpen.value=false;compassOpen.value=false;bagMode.value=false;saving.value=false;storageFailure.value=''
  loadedKey=sessionKey.value;mapFailure.value='';preservedRaw=null
  try{const raw=localStorage.getItem(loadedKey);preservedRaw=raw;Object.assign(save,decodeSave(raw));preservedRaw=null}catch{Object.assign(save,freshSave());storageFailure.value='存档暂不可用。本次暂用临时状态，可以导出原存档与当前原稿。'}
  storeReady=true;void refreshDuties(g);await nextTick()
  let createTown:typeof import('./TownScene')['createTown']
  try{({createTown}=await import('./TownScene'))}catch{if(g===generation)mapFailure.value='小镇画面暂时未打开，请刷新页面重试。';return}
  if(dead||g!==generation||!canvasHost.value)return
  const instance=createTown(canvasHost.value,{open:openPlace,ready:()=>{mapReady.value=true;scene?.settings(save.quiet,save.reducedMotion);scene?.plantBag(save.bag.length);scene?.counts(placeLabels.value);if(growth.value)scene?.growth(growth.value.counts);if(farmSnapshot.value)scene?.farm(farmSnapshot.value.farm);scene?.modal(!!placeId.value||noteOpen.value||compassOpen.value);if(farmSnapshot.value)focusScene?.farm(farmSnapshot.value.farm);if(focusMode.value||liveFocus.value.working)showFocus(true)},failure:message=>mapFailure.value=message,position:(x,y)=>position.value=`${Math.round(x)},${Math.round(y)}`},{open:()=>openPlace('farm'),activity:(text,frame)=>{workActivity.value=text;workerFrame.value=frame}})
  game=instance.game;scene=instance.scene;focusScene=instance.focusScene
  await reloadCatalog(g)
}
watch(()=>JSON.stringify(save),persist,{flush:'post'})
watch(()=>[save.quiet,save.reducedMotion],()=>scene?.settings(save.quiet,save.reducedMotion))
watch(mapReady,ready=>{if(ready)scene?.duty(marketDutyLabel.value)})
watch(()=>noteOpen.value||compassOpen.value||dutyOpen.value,async(open)=>{if(open){await nextTick();modalElement.value?.querySelector<HTMLElement>('input:not(:disabled),textarea:not(:disabled),button:not(:disabled)')?.focus()}})
watch(sessionKey,()=>{if(!dead)void initialize()},{flush:'sync'})
let growthTimer:ReturnType<typeof setInterval>|undefined
async function refreshGrowth(){
 if(dead||document.hidden||loading.value)return
 const g=generation
 void refreshSemantic(g)
 try{const result=await loadTownGrowth();if(g!==generation)return
  const changed=JSON.stringify(result.records)!==JSON.stringify(growth.value?.records)
  growth.value=result;scene?.growth(result.counts)
  if(changed)await reloadCatalog()
 }catch{/* Existing evidence stays visible until a later refresh succeeds. */}
}
function handleModalKeys(event:KeyboardEvent){if(dutyOpen.value||noteOpen.value||compassOpen.value)handleKeys(event)}
onMounted(()=>{void initialize();growthTimer=setInterval(()=>{void refreshGrowth();void refreshDuties()},30000);document.addEventListener('keydown',handleModalKeys)})
onUnmounted(()=>{dead=true;generation++;storeReady=false;clearTimeout(toastTimer);clearInterval(growthTimer);document.removeEventListener('keydown',handleModalKeys);scene?.destroyAudio();game?.destroy(true)})
</script>

<template>
  <main class="town-page" @keydown="handleKeys">
    <header class="town-header">
      <div class="town-brand"><span class="brand-leaf">✦</span><div><p class="eyebrow">WEKNORA · 一张可以走进去的知识地图</p><h1>人生小镇 <span>LIFE TOWN</span></h1></div></div>
      <div class="header-actions"><button @click="router.push({name:'nativeFocus',params:{kbId:kb}})">专注计时 ↗</button><button @click="router.push({name:'knowledgeBaseDetail',params:{kbId:kb}})">返回知识库 ↗</button><button :disabled="loading" @click="reloadCatalog()" aria-label="刷新小镇资料">↻ 刷新资料</button></div>
    </header>
    <div class="town-stats"><span class="season">☀ 初秋 · 小镇晴天</span><span><b>{{ catalog?.documentCount ?? '—' }}</b> 份文档</span><span><b>{{ catalog?.wikiCount ?? '—' }}</b> 个Wiki页面</span><span class="live-dot">{{ loading ? '正在连接书屋…' : catalog ? catalog.name : '等待连接' }}</span><span class="spacer"></span><span class="coin-stat">🪙 <b>{{ farmSnapshot?.farm.coins ?? '—' }}</b> 金币</span><span>行囊 <b>{{ save.bag.length }}</b></span><span>来访 <b>{{ save.visits.length }}/{{ PLACES.length }}</b></span></div>
    <section class="growth-strip" aria-label="小镇成长依据" v-if="growth">
      <button @click="growthOpen=!growthOpen"><b>成长账本</b><span>收藏 {{ growth.counts.external_reference||0 }} · 本人陈述 {{growth.counts.personal_statement||0}} · 本人理解 {{growth.counts.personal_understanding||0}} · 实践 {{growth.counts.practice_activity||0}} · 成果档案 {{growth.counts.artifact_index||0}} · 已入库成果原件 {{growth.counts.artifact_original||0}} · 待核对 {{growth.counts.needs_review||0}}</span><span>{{growthOpen?'收起':'查看依据'}}</span></button>
      <p>小镇灯标随记录增加；能力提升看实际运用与反馈。收藏链接不代表读过，成果档案不替代原件。</p>
      <div v-if="growthOpen" class="growth-details"><p>{{growth.basis}}</p><p v-for="item in growth.history" :key="item.at">{{new Date(item.at).toLocaleString()}} · {{item.added}} 条新增 · {{item.removed}} 条减少 / 归类变化也保留在账本</p><button v-for="record in growth.records" :key="record.id" @click="inspectGrowth(record)"><span>{{record.title}}</span><small>{{growthLabel(record)}}{{record.depth==='share_stub'?' · 只有收藏链接':''}}</small></button></div>
    </section>
    <section class="semantic-strip" aria-label="共用语义关联"><template v-if="semantic"><span>{{semantic.graph?.backend==='neo4j'?'Neo4j 已连接 · ':''}}共用模型 · {{semantic.coverage.inspected_materials}} / {{semantic.coverage.total_materials}} 份已整理 · {{semantic.entities.length}} 个对象 · {{semantic.relations.length}} 条关系</span><span v-if="semantic.coverage.unprocessed_materials">{{semantic.coverage.unprocessed_materials}} 份待整理</span><button @click="router.push({name:'knowledgeModel'})">查看定义与出处 ↗</button><button v-if="semantic.graph" @click="router.push({path:`/platform/knowledge-bases/${kb}`,query:{tab:'neo4j'}})">查看用途图谱 ↗</button></template><span v-else>{{semanticError||'正在核对语义关联…'}}</span></section>
    <p v-if="failure || storageFailure" role="alert" class="town-warning">{{ failure || storageFailure }} <button v-if="failure" @click="reloadCatalog()">重新读取</button><button v-else @click="exportSave">导出存档</button></p>
    <div class="town-layout">
      <section class="map-shell" :class="{'focus-farm':focusMode}" :aria-label="focusMode?'专注牧场':'小镇地图'">
        <div ref="canvasHost" class="town-canvas" data-testid="town-canvas" :data-player-position="position" :data-focus-state="liveFocus.working?'focusing':'resting'" :data-worker-frame="workerFrame"></div>
        <div v-if="!mapReady" class="map-loading"><span class="loading-sprout">🌱</span>{{ mapFailure || '正在打开小镇…' }}</div>
        <div v-if="!focusMode" class="map-caption"><span class="caption-seal">☷</span><div><b>把世界放进一座小镇</b><span>拜访角色，看看一条线索还能通往哪里</span></div></div>
        <div class="map-controls"><button :class="{active:focusMode}" @click="showFocus(!focusMode)">{{ focusMode?'小镇地图':'专注牧场' }}</button><template v-if="!focusMode"><button @click="scene?.zoom(.15)" aria-label="放大地图">＋</button><button @click="scene?.zoom(-.15)" aria-label="缩小地图">－</button><button @click="scene?.overview()">俯瞰</button></template></div>
        <div v-if="!focusMode" class="map-hint"><kbd>WASD</kbd> / <kbd>↑↓←→</kbd> 行走 · <kbd>E</kbd> 互动 · 点击地面移动</div>
        <div v-if="!focusMode" class="touch-pad" aria-label="方向控制"><button @click="scene?.step(0,-1)" aria-label="向上走">↑</button><button @click="scene?.step(-1,0)" aria-label="向左走">←</button><button @click="scene?.step(0,1)" aria-label="向下走">↓</button><button @click="scene?.step(1,0)" aria-label="向右走">→</button></div>
        <div v-if="focusMode" class="focus-overlay" data-testid="focus-overlay">
          <span class="focus-kicker">专注牧场 · {{ liveFocus.label }}</span>
          <strong v-if="liveFocus.working" class="focus-clock">{{ focusClock(liveFocus.seconds) }}</strong>
          <strong v-else class="focus-rest-title">{{ liveFocus.label==='休息中'?'歇一会儿，等你回来':'等专注状态连上' }}</strong>
          <p>{{ liveFocus.working?`小农夫正在${workActivity}，你安心做眼前的事。`:liveFocus.label==='休息中'?'在「专注」页面开始计时，小农夫就会继续照看农田。':'当前状态未确认，小农夫先坐下休息。' }}</p>
          <small>完成专注后作物成长 · 点击农田可种植、收获</small>
          <button v-if="liveFocus.label==='专注状态暂未连上'" @click="refreshLiveFocus">重新连接</button>
        </div>
        <Transition name="toast"><p v-if="notice" class="town-toast" role="status">✦ {{ notice }}</p></Transition>
        <aside v-if="placeId" class="town-drawer" :class="{'plaza-drawer':placeId==='plaza'}" aria-label="小镇资料">
          <div class="drawer-heading"><span class="place-icon">{{ bagMode?'🎒':activePlace?.icon }}</span><div><p>{{ bagMode?'你带在身边的线索':activePlace?.category }}</p><h2>{{ title }}</h2></div><button @click="closePanel" aria-label="关闭资料面板">×</button></div>
          <GroupPlaza v-if="placeId==='plaza'&&!bagMode" embedded />
          <div v-if="placeId==='farm'&&!bagMode" class="farm-tabs"><button :class="{active:farmMode}" @click="farmMode=true">农田与小铺</button><button :class="{active:!farmMode}" @click="farmMode=false">项目资料</button></div>
          <FarmPanel v-if="placeId==='farm'&&!bagMode&&farmMode" :snapshot="farmSnapshot" :busy="farmBusy" :error="farmError" :pending="!!farmPending" @act="farmAct" @refresh="refreshFarm" @retry="retryFarm" />
          <HomeStagePanel v-else-if="!bagMode&&!selected&&(placeId==='home'||placeId==='stage')" :kind="placeId==='home'?'home':'stage'" :projection="semantic" :entries="entries" :direction="save.direction" :focus-label="liveFocus.label" :working="liveFocus.working" @inspect-entry="inspect" @inspect-entity="inspectEntity" @inspect-source="openCardSource" @wiki="openCardTopic" @place="goPlace" @direction="compass" @focus="router.push({name:'nativeFocus',params:{kbId:kb}})" />
          <template v-else-if="placeId!=='plaza'||bagMode">
          <div v-if="!selected" class="guide-bubble"><b>{{ bagMode?'行囊':activePlace?.guide }}：</b>{{ bagMode?'这里保留的是小镇书签，原资料都在知识库里。':activePlace?.greeting }}</div>
          <button v-if="placeId==='market'&&!bagMode&&!selected" class="market-intelligence" data-testid="market-intelligence" @click="openDuty('ai')"><span>小满 · 情报员工作台</span><b>{{marketDutyLabel}}</b><small>{{marketDuty?.output?.latest?`最新报告：${marketDuty.output.latest.date}`:'查看赛事与机会扫描、报告和提醒'}} ↗</small></button>
          <template v-if="!selected">
            <input v-model="search" aria-label="查找小镇资料" placeholder="找人物、方法、活动或项目…" class="town-search" />
            <KnowledgeCards v-if="!bagMode&&semanticPlace?.mode==='relations'" :key="placeId" :cards="semanticPlace.cards||[]" :sources="semantic?.source_definitions||[]" :search="search" @source="openCardSource" @wiki="openCardTopic" @entity="inspectEntity" @place="goPlace" />
            <template v-else>
            <p class="result-count">{{ entries.length }} 条资料 <span v-if="loading">· 更新中</span></p>
            <div class="entry-list"><button v-for="entry in entries" :key="entry.id" class="entry-card" @click="inspect(entry)"><span class="entry-kind">{{ entry.kind==='wiki'?'W':'文' }}</span><span><b>{{ entry.title }}</b><small>{{ entry.origin }}</small><p>{{ entry.summary.slice(0,82) || '打开看看这条资料。' }}</p></span><span class="entry-arrow">›</span></button><div v-if="!entries.length" class="empty-bag">{{ loading?'正在搬来书籍…':bagMode?'遇到值得留下的资料，点「放入行囊」。':'这里暂时没有匹配资料。可以去知识书屋看看。' }}</div></div>
            </template>
          </template>
          <template v-else>
            <button class="text-back" @click="selected=null;scene?.relations([])">← 回到资料列表</button>
            <article class="entry-detail"><p class="entry-origin">{{ selected.origin }} · 资料更新时间 {{ date(selected.updatedAt) }}</p><h3>{{ selected.title }}</h3><p v-if="entryLoading">正在读回原文…</p><p v-else class="entry-body">{{ preview || '暂无可读取正文，可通过下方入口查看来源。' }}</p><div v-if="related.length" class="related-list"><h4>这条线索通向</h4><button v-for="item in related" :key="item.id" @click="inspect(item)">{{ item.title }} ↗</button></div><div v-if="selected.sourceIds.length" class="source-list"><h4>回到原文</h4><button v-for="(id,i) in selected.sourceIds" :key="id" @click="openSource(id)">来源文档 {{ i+1 }} ↗</button></div></article>
            <div v-if="selected.kind==='document'" class="review-box"><textarea v-model="reviewNote" aria-label="归类问题说明" placeholder="这条应该放哪？或哪里混淆了本人和外部资料？" maxlength="300"></textarea><button @click="markWrong">标记归类有问题</button><small role="status">{{reviewStatus}}</small></div>
            <div class="detail-actions"><button class="primary" @click="pack(selected)">{{ save.bag.includes(selected.id)?'已在行囊 · 移出':'✦ 放入行囊' }}</button><button @click="openNote">写下用途</button><button v-if="selected.slug" @click="openWiki(selected)">在Wiki中查看 ↗</button></div>
          </template>
          </template>
        </aside>
      </section>
      <aside class="journey-sidebar">
        <button class="compass-card" @click="compass"><span>✧ 我的罗盘</span><b>{{ save.direction }}</b><small>方向可以模糊，下一步可以具体。 ↗</small></button>
        <button class="focus-card" :class="{working:liveFocus.working}" @click="showFocus(true)"><span>{{ liveFocus.working?'正在专注 · '+focusClock(liveFocus.seconds):'专注牧场' }}</span><b>{{ liveFocus.working?'小农夫在'+workActivity:'去牧场看看' }}</b><small>{{ liveFocus.working?(focusStatus?.source==='weknora'?'跟随 WeKnora 内置计时':'跟随专注清单计时'):'开始专注，农场就动起来' }} ↗</small></button>
        <button class="farm-card" @click="openPlace('farm')"><span>🌱 专注农场</span><b>{{ matureCount?`${matureCount} 格成熟，去收获！`:'下一段专注，种出变化' }}</b><small>{{ farmSnapshot?.focus.connected?'专注计时已连接':'正在连接专注计时' }} · 🪙 {{ farmSnapshot?.farm.coins ?? '—' }} 金币</small></button>
        <section class="journey-card"><p class="card-kicker">一段小小的旅程</p><h2>今天，从这里出发</h2><div v-for="step in steps" :key="step.name" class="journey-step" :class="{done:step.done}"><span>{{ step.done?'✓':'○' }}</span>{{ step.name }}</div><div class="journey-meter"><i :style="{width:`${steps.filter(s=>s.done).length/steps.length*100}%`}"></i></div><small>这是小镇使用进度，不代表现实项目完成度。</small></section>
        <section class="places-card"><div class="card-title"><h2>镇上有什么</h2><span>{{ PLACES.length }} 处</span></div><button v-for="place in PLACES" :key="place.id" @click="goPlace(place.id)" :disabled="!mapReady"><span class="mini-icon">{{ place.icon }}</span><span><b>{{ place.name }}</b><small>{{ place.category }}</small></span><span class="place-count">{{ placeLabels[place.id] }}<small v-if="wikiCounts[place.id]">+ {{wikiCounts[place.id]}} 入口页</small></span><span class="visit-dot" :class="{visited:save.visits.includes(place.id)}"></span></button></section>
      </aside>
    </div>
    <footer class="town-toolbar"><button @click="openPlace('farm')">🌱 农场 <span v-if="matureCount">{{ matureCount }} 可收获</span></button><button @click="openCatalog">📖 知识图鉴</button><button @click="openBag">🎒 行囊 <span>{{ save.bag.length }}</span></button><button @click="openNote">✎ 手记 <span>{{ save.stars }}</span></button><span class="spacer"></span><button @click="save.quiet=!save.quiet">{{ save.quiet?'♫ 开启音效':'♫ 音效已开' }}</button><button :aria-pressed="save.reducedMotion" @click="save.reducedMotion=!save.reducedMotion">{{ save.reducedMotion?'轻动效':'完整动效' }}</button><button @click="exportSave">导出存档</button></footer>
    <div v-if="noteOpen || compassOpen || dutyOpen" ref="modalElement" class="town-modal-backdrop">
      <section v-if="dutyOpen" class="town-modal duty-modal" role="dialog" aria-modal="true" aria-label="情报员工作台"><AIDutyPanel :focus-job="dutyFocus" @close="closeDuty" /></section>
      <section v-else-if="compassOpen" class="town-modal" role="dialog" aria-modal="true" aria-labelledby="compass-title"><button class="modal-close" @click="closeCompass" aria-label="关闭罗盘">×</button><span class="modal-symbol">✧</span><h2 id="compass-title">让罗盘指向你想靠近的地方</h2><p>可以是一句话，也可以只是一个模糊的方向。</p><input v-model="compassDraft" maxlength="180" aria-label="罗盘方向" placeholder="我希望靠近什么…" /><button class="primary" @click="finishCompass">更新方向</button></section>
      <section v-else class="town-modal note-modal" role="dialog" aria-modal="true" aria-labelledby="note-title"><button class="modal-close" @click="closeNote" aria-label="关闭手记">×</button><span class="modal-symbol">✎</span><h2 id="note-title">把眼前的一步写下来</h2><p>记下用途、行动想法或真实反馈，保存到 {{ catalog?.name || '当前知识库' }}。</p><label>手记标题<input v-model="noteHeading" maxlength="80" :disabled="!!save.pendingNote" /></label><label>我的记录<textarea v-model="save.notes" maxlength="20000" rows="7" :disabled="!!save.pendingNote" placeholder="这条资料能帮我做什么？下一步想尝试什么？实际发生了什么？"></textarea></label><p v-if="noteStatus" role="status" class="note-status">{{ noteStatus }}</p><button v-if="noteId" @click="openSource(noteId)">打开已保存的手记 ↗</button><div class="note-actions"><small>输入会保留在本机小镇存档。</small><button class="primary" :disabled="saving || (!save.notes.trim() && !save.pendingNote) || !catalog" @click="writeNote">{{ saving?'正在保存…':save.pendingNote?'检查保存结果':'保存到WeKnora' }}</button></div></section>
    </div>
  </main>
</template>

<style scoped>
.market-intelligence{display:flex;flex-direction:column;gap:7px;text-align:left;padding:14px!important;margin-bottom:14px;background:#edf0dc;border:1px solid #c6cbaa!important;flex-shrink:0}.market-intelligence span{font-size:13px;color:#67774f}.market-intelligence b{font-size:15px;color:#466042}.market-intelligence small{font-size:13px;color:#7d805f;line-height:1.5}.town-modal.duty-modal{width:min(1060px,calc(100vw - 40px));padding:20px;max-height:90vh;overflow:auto}
.town-drawer.plaza-drawer{width:min(850px,96%);max-width:none;padding-bottom:0}.plaza-drawer :deep(.plaza-page){flex:1;min-height:0}.plaza-drawer :deep(.plaza-header h1){font-size:23px}
.town-drawer:has(.knowledge-cards){width:410px;max-width:95%}.town-drawer:has(.knowledge-cards) .guide-bubble,.town-drawer:has(.knowledge-cards) .town-search{font-size:13px;flex-shrink:0}
.town-page{--ink:#526045;--wood:#957b55;--paper:#fffaf0;--green:#638065;flex:1;min-width:0;height:100%;box-sizing:border-box;padding:22px 26px 16px;display:flex;flex-direction:column;background:#f5f1e6;color:var(--ink);font-family:'Microsoft YaHei','PingFang SC',sans-serif;overflow:auto}
button{font:inherit;cursor:pointer;border:1px solid #dcd6c3;background:#fffaf0;color:var(--ink);border-radius:8px;padding:8px 12px;transition:background .15s,transform .15s}button:hover{background:#f0ead8}button:active{transform:translateY(1px)}button:disabled{cursor:default;opacity:.5}button:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #7fa89a;outline-offset:2px}.spacer{flex:1}.town-header{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:15px}.town-brand{display:flex;align-items:center;gap:12px}.brand-leaf{display:grid;place-items:center;background:#6e8971;color:#fff0c5;width:47px;height:47px;border-radius:15px;font-size:28px;box-shadow:0 4px 0 #536b56}.eyebrow{font-size:10px;letter-spacing:1.8px;color:#89917c;margin:0 0 3px}h1{font-size:27px;margin:0;font-weight:750;letter-spacing:1px}h1 span{font-size:10px;letter-spacing:3px;color:#aaa792;margin-left:12px}.header-actions{display:flex;gap:8px;font-size:12px}.town-stats{display:flex;gap:20px;align-items:center;padding:0 2px 14px;font-size:12px;color:#8a8e79;flex-wrap:wrap}.town-stats b{font-weight:700;color:#6b775c}.season{color:#a88546;background:#ede5c8;padding:5px 10px;border-radius:18px}.live-dot:before{content:'';display:inline-block;background:#82a184;width:6px;height:6px;border-radius:50%;margin-right:7px}.town-layout{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:18px;flex:0 0 auto;height:calc(100vh - 192px);min-height:520px}.map-shell{position:relative;min-width:0;min-height:520px;border:7px solid #ede5ce;border-radius:18px;overflow:hidden;box-shadow:0 4px 0 #c9bea2;background:#a9bd78}.town-canvas{width:100%;height:100%;min-height:0;position:absolute;inset:0}.town-canvas:deep(canvas){display:block;outline:none}.map-caption{position:absolute;top:18px;left:18px;display:flex;gap:11px;padding:11px 16px;background:#fff9e8ed;box-shadow:0 3px 10px #66714c15;border-radius:11px;pointer-events:none}.caption-seal{font-size:27px;color:#9ea77b}.map-caption b{display:block;font-size:14px}.map-caption span:not(.caption-seal){display:block;font-size:10px;color:#8e967c;margin-top:4px}.map-controls{position:absolute;top:18px;right:18px;display:flex;gap:3px}.map-controls button{border:none;box-shadow:0 2px 0 #929b6b55;font-size:13px;background:#fff9e8ed}.map-hint{position:absolute;bottom:15px;left:17px;font-size:10px;color:#657154;background:#fff9e8dd;padding:7px 11px;border-radius:7px;pointer-events:none}kbd{font-family:inherit;font-size:9px;background:#ece9d5;border:1px solid #d0d2b6;border-radius:3px;padding:1px 3px}.touch-pad{position:absolute;bottom:14px;right:15px;display:flex;gap:3px}.touch-pad button{width:30px;padding:5px;background:#fff9e8dd}.map-loading{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:15px;background:#d6dec0;font-size:14px}.loading-sprout{font-size:36px}.journey-sidebar{display:flex;flex-direction:column;gap:14px;min-width:0;min-height:0;overflow:auto;padding-right:2px}.compass-card{display:flex;flex-direction:column;gap:10px;padding:17px;background:#6b846b;color:#fff5d9;border:0;text-align:left;box-shadow:0 3px 0 #566c55}.compass-card:hover{background:#617b61}.compass-card>span{font-size:11px;letter-spacing:1px;color:#d7e0c1}.compass-card b{font-size:16px;line-height:1.55}.compass-card small{font-size:10px;color:#d7dfc8}.journey-card,.places-card{background:#fffaf0;border:1px solid #e5dfcd;border-radius:12px;padding:16px}.card-kicker{margin:0 0 5px;font-size:10px;letter-spacing:1.4px;color:#ada187}.journey-card h2,.places-card h2{font-size:14px;margin:0 0 12px}.journey-step{display:flex;gap:10px;align-items:center;font-size:11px;margin:11px 0;color:#9d9f8d}.journey-step span{font-size:15px;color:#c1bca5}.journey-step.done,.journey-step.done span{color:#6f9168}.journey-meter{height:4px;border-radius:4px;background:#eae6d5;margin:14px 0 9px;overflow:hidden}.journey-meter i{height:100%;display:block;background:#9cab7a;transition:width .3s}.journey-card small{font-size:9px;line-height:1.65;color:#b0aa96;display:block}.places-card{padding:14px 10px;flex:1}.card-title{display:flex;justify-content:space-between;align-items:center;padding:0 6px}.card-title span{color:#b3aa92;font-size:10px}.places-card button{display:flex;gap:9px;align-items:center;width:100%;border:0;background:transparent;padding:6px 8px;text-align:left}.places-card button:hover{background:#f1efdf}.places-card .mini-icon{display:grid;place-items:center;background:#eeeddf;width:29px;height:29px;border-radius:7px;font-size:16px}.places-card b{display:block;font-size:11px;font-weight:600}.places-card small{display:block;margin-top:2px;font-size:9px;color:#aba58e}.place-count{margin-left:auto;font-size:11px;color:#9c9f88}.visit-dot{width:5px;height:5px;border-radius:50%;background:#dedbc9}.visit-dot.visited{background:#89a57b}.town-toolbar{display:flex;gap:7px;margin-top:15px;align-items:center;font-size:11px;flex-wrap:wrap}.town-toolbar button{padding:8px 13px}.town-toolbar button span{font-size:10px;color:#99a484;margin-left:8px}.town-toolbar button:nth-last-child(-n+3){font-size:10px;background:transparent;border-color:transparent}.town-toast{position:absolute;bottom:65px;left:50%;transform:translateX(-50%);margin:0;max-width:85%;width:max-content;background:#526c54ef;color:#fff5cf;box-shadow:0 4px 12px #59614b33;border:1px solid #a1b087;border-radius:10px;padding:12px 18px;font-size:12px;z-index:40}.toast-enter-active,.toast-leave-active{transition:opacity .25s}.toast-enter-from,.toast-leave-to{opacity:0}.town-warning{margin:0 0 12px;padding:10px 13px;background:#faf0ce;border-radius:8px;font-size:12px}.town-warning button{margin-left:12px;font-size:10px}
.coin-stat{color:#a48440}.farm-card{display:flex;flex-direction:column;gap:9px;text-align:left;background:#eee7cc;padding:14px!important;box-shadow:0 2px 0 #d0c49c}.farm-card>span{font-size:11px;color:#8a986d}.farm-card b{font-size:13px}.farm-card small{font-size:9px;color:#9d9272}.farm-tabs{display:flex;gap:7px;margin:-3px 0 13px}.farm-tabs button{flex:1;font-size:10px}.farm-tabs button.active{background:#738a64;color:#fff9e7}.town-drawer{position:absolute;top:0;right:0;bottom:0;width:360px;max-width:100%;z-index:30;background:#fffaf1f7;box-shadow:-6px 0 28px #4a614029;border-left:3px solid #e7dcc0;display:flex;flex-direction:column;padding:18px;box-sizing:border-box}.drawer-heading{display:flex;gap:12px;align-items:center;margin-bottom:15px}.place-icon{font-size:27px;display:grid;place-items:center;width:44px;height:44px;border-radius:11px;background:#e9e8d5}.drawer-heading p{margin:0;font-size:10px;color:#a3977c}.drawer-heading h2{margin:3px 0 0;font-size:19px}.drawer-heading>button{margin-left:auto;border:0;background:transparent;font-size:24px;padding:1px 8px}.guide-bubble{background:#f0efdf;border-radius:11px;padding:12px;font-size:11px;line-height:1.8;margin-bottom:12px}.guide-bubble b{color:#709069}.town-search{box-sizing:border-box;width:100%;border:1px solid #dfddca;border-radius:7px;padding:10px 12px;background:#fffdf6;font:inherit;font-size:11px;color:#526045}.result-count{font-size:10px;color:#aaa48f;margin:10px 0}.entry-list{min-height:0;overflow:auto;flex:1}.entry-card{display:flex;gap:10px;text-align:left;border:0;border-bottom:1px solid #e9e5d6;border-radius:0;background:transparent;width:100%;padding:12px 2px}.entry-kind{border:1px solid #ddd9c4;flex-shrink:0;border-radius:5px;width:23px;height:27px;text-align:center;line-height:27px;font-size:10px;color:#9b987e;margin-top:2px}.entry-card b{font-size:12px;line-height:1.6;display:block}.entry-card small{font-size:9px;color:#aaa38d}.entry-card p{font-size:10px;line-height:1.7;color:#919680;margin:5px 0 0}.entry-arrow{margin-left:auto;color:#aaa18a;font-size:21px;align-self:center}.empty-bag{padding:40px 20px;text-align:center;line-height:1.8;color:#969b83;font-size:12px}.text-back{align-self:flex-start;padding:5px 0;border:0;background:transparent;font-size:11px;color:#8c9577;margin-bottom:8px}.entry-detail{flex:1;min-height:0;overflow:auto;padding-right:5px}.entry-origin{font-size:9px;color:#aaa18a;line-height:1.7}.entry-detail h3{font-size:18px;line-height:1.65;margin:9px 0 15px}.entry-body{font-size:12px;line-height:1.9;white-space:pre-wrap;overflow-wrap:anywhere;color:#67715b}.entry-detail h4{font-size:11px;margin-bottom:9px}.related-list,.source-list{margin-top:18px;padding-top:12px;border-top:1px solid #e8e2ce}.related-list button,.source-list button{display:block;margin:5px 0;font-size:10px;text-align:left}.detail-actions{display:flex;flex-wrap:wrap;gap:7px;border-top:1px solid #e6dfcc;padding-top:13px;margin-top:12px;font-size:11px}.primary{background:#6b8769!important;color:#fff9e6;border:1px solid #627e62}.primary:hover{background:#5d795d!important}.town-modal-backdrop{position:fixed;inset:0;z-index:2000;background:#2d423866;display:grid;place-items:center;padding:20px;backdrop-filter:blur(3px)}.town-modal{background:#fff9ec;border:5px solid #e5dbbd;border-radius:17px;padding:30px;width:480px;max-width:100%;box-sizing:border-box;position:relative;box-shadow:0 15px 70px #283c3540;max-height:90vh;overflow:auto}.modal-symbol{font-size:32px;color:#b59a5e}.town-modal h2{font-size:20px;margin:12px 0}.town-modal p{font-size:12px;line-height:1.8;color:#91927a}.town-modal label{font-size:11px;display:block;color:#899078;margin:16px 0}.town-modal input,.town-modal textarea{display:block;box-sizing:border-box;width:100%;background:#fffdf6;border:1px solid #dcd9c3;border-radius:7px;padding:11px;font:inherit;font-size:12px;color:#526045;margin-top:6px}.town-modal textarea{resize:vertical;line-height:1.8}.town-modal>button.primary{margin-top:16px}.modal-close{position:absolute;right:16px;top:12px;font-size:24px;border:0;background:transparent}.note-actions{display:flex;gap:14px;align-items:center;justify-content:space-between;margin-top:15px}.note-actions small{font-size:9px;color:#aaa18b}.note-status{background:#e9efd9;padding:10px;border-radius:6px}
@media(max-width:1200px){.town-page{padding:18px}.town-layout{grid-template-columns:minmax(0,1fr) 230px;gap:12px}.town-stats{gap:13px}.town-header h1 span{display:none}.town-drawer{width:325px}.header-actions button{font-size:10px}}
@media(max-width:900px){:global(.main:has(.town-page)){min-width:0}.town-brand,.town-brand>div{min-width:0}.map-shell.focus-farm{height:auto;min-height:0;display:flex;flex-direction:column}.map-shell.focus-farm .town-canvas{position:relative;inset:auto;height:max(350px,65vw);flex:none}.map-shell.focus-farm .focus-overlay{position:relative;left:auto;bottom:auto;max-width:none;margin:0;border-width:2px 0 0;border-radius:0;padding:13px 17px;box-shadow:none}.map-shell.focus-farm .focus-clock{font-size:29px}.map-shell.focus-farm .focus-rest-title{font-size:17px}.town-layout{display:flex;flex-direction:column;height:auto}.journey-sidebar{display:grid;grid-template-columns:1fr 1fr;overflow:visible}.places-card{grid-column:1/-1}.places-card button{display:inline-flex;width:33%}.town-page{height:auto;min-height:100%;padding:12px}.map-shell{height:590px;flex-shrink:0}.town-header{flex-wrap:wrap}.town-stats{font-size:10px;gap:10px}.town-toolbar .spacer{display:none}.map-caption{padding:8px;left:10px;top:10px}.map-caption span:not(.caption-seal){display:none}.map-hint{font-size:8px;max-width:65%}.town-drawer{width:340px}}

.map-controls button.active{background:#6b846b;color:#fff9df}.focus-overlay{position:absolute;left:22px;bottom:24px;max-width:calc(100% - 44px);box-sizing:border-box;background:#fff9e9ee;border:2px solid #b9bc8b;border-radius:15px;padding:17px 21px;box-shadow:0 4px 0 #526c4b22;pointer-events:none}.focus-kicker{display:block;font-size:11px;letter-spacing:1px;color:#7f9064}.focus-clock{display:block;font-size:36px;line-height:1.4;letter-spacing:2px;color:#5e7854;font-variant-numeric:tabular-nums}.focus-rest-title{display:block;font-size:18px;margin-top:8px}.focus-overlay p{font-size:11px;margin:6px 0 8px;line-height:1.7}.focus-overlay small{display:block;font-size:9px;color:#9c987b;line-height:1.6}.focus-overlay button{pointer-events:auto;margin-top:8px;font-size:11px}.focus-card{padding:15px;text-align:left;display:flex;flex-direction:column;gap:8px;background:#fff8e5}.focus-card.working{background:#6b846b;color:#fff5dc;border-color:#617c5c}.focus-card span{font-size:11px;letter-spacing:1px}.focus-card b{font-size:13px}.focus-card small{font-size:9px;opacity:.75}
.growth-strip{background:#f7f2df;border:1px solid #d6d2b6;border-radius:10px;padding:9px 13px;margin:8px 0;color:#586a4b}.growth-strip>button{display:flex;gap:12px;width:100%;text-align:left;border:0;background:none;color:inherit;font-size:12px;align-items:center;flex-wrap:wrap}.growth-strip p{font-size:11px;margin:5px 0}.growth-details{max-height:240px;overflow:auto}.growth-details button{display:flex;justify-content:space-between;gap:12px;width:100%;border:0;border-top:1px solid #ded9c3;background:none;text-align:left;padding:8px 0;color:inherit;font-size:12px}.growth-details small{white-space:nowrap}.review-box{margin:12px 0}.review-box textarea{width:100%;min-height:55px;box-sizing:border-box}.review-box small{display:block}.place-count small{display:block;font-size:10px;font-weight:normal;color:#7b8570;white-space:nowrap} </style>
