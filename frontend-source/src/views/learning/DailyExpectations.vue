<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {get,post} from '@/utils/request'
import newSystem from '@/new-system.json'

type Receipt={status:string;actual:string;learning:string;savedAt:string}
type Version={revision:number;expectation:string;action:string;receipt:Receipt|null;updatedAt:string}
type Entry=Version&{date:string;targetDate:string;createdAt:string;versionCount:number}
type View={today:string;day:string;targetDate:string;entry:Entry|null;yesterday:Entry|null;totals:{saved:number;replied:number;pending:number};recent:Entry[]}
type Draft={expectation:string;action:string;status:string;actual:string;learning:string;baseRevision:number;operations:Record<string,{id:string;signature:string}>}
const props=defineProps<{endpoint?:string}>()
const root=props.endpoint||'/api/v1/group-plaza/learning/expectations',kb=newSystem.personalKB||'ddeb2794-5fe1-449f-a765-d7a06f0cb855'
const api=(suffix='')=>root+suffix+(suffix.includes('?')?'&':'?')+'kb='+encodeURIComponent(kb)
const blank=(e:Entry|null):Draft=>({expectation:e?.expectation||'',action:e?.action||'',status:e?.receipt?.status||'',actual:e?.receipt?.actual||'',learning:e?.receipt?.learning||'',baseRevision:e?.revision||0,operations:{}})
const view=ref<View|null>(null),entry=ref<Entry|null>(null),day=ref(''),draft=ref<Draft>(blank(null)),loading=ref(false),saving=ref(false),error=ref(''),notice=ref(''),draftWarning=ref(''),conflict=ref(false),serverCopy=ref<Entry|null>(null)
const receiptDetails=ref<HTMLDetailsElement|null>(null),historyDialog=ref<HTMLDialogElement|null>(null),versionsDialog=ref<HTMLDialogElement|null>(null),historyItems=ref<Entry[]>([]),historyTotal=ref(0),historyLoading=ref(false),historyError=ref(''),query=ref(''),pendingOnly=ref(false),versionItems=ref<Version[]>([]),versionsLoading=ref(false),versionsError=ref(''),exporting=ref(false)
let alive=true,ready=false,loadGeneration=0,statusGeneration=0,historyGeneration=0,timer:ReturnType<typeof setInterval>|undefined,searchTimer:ReturnType<typeof setTimeout>|undefined
const storageKey='weknora-expectation-drafts-v1:'+kb
const planDirty=computed(()=>draft.value.expectation!==(entry.value?.expectation||'')||draft.value.action!==(entry.value?.action||''))
const receiptDirty=computed(()=>draft.value.status!==(entry.value?.receipt?.status||'')||draft.value.actual!==(entry.value?.receipt?.actual||'')||draft.value.learning!==(entry.value?.receipt?.learning||''))
const dirty=computed(()=>planDirty.value||receiptDirty.value)
const canPlan=computed(()=>ready&&!loading.value&&!saving.value&&!conflict.value&&planDirty.value&&!!draft.value.expectation.trim()&&!!draft.value.action.trim())
const canReceipt=computed(()=>ready&&!!entry.value&&!loading.value&&!saving.value&&!conflict.value&&!planDirty.value&&receiptDirty.value&&!!draft.value.status&&!!draft.value.actual.trim())
const targetDate=computed(()=>view.value?.targetDate||'')
const statusLabel=(s:string)=>({done:'已做到',partial:'做到一部分',not_done:'还没做到',adjusted:'调整了期望或做法'} as Record<string,string>)[s]||'待回执'
const timeLabel=(s:string)=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
const message=(e:any,fallback:string)=>e?.error||e?.message||fallback
function cache(){try{const value=JSON.parse(sessionStorage.getItem(storageKey)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {}}}
function remember(){if(!ready||!day.value)return;try{const all=cache();if(dirty.value)all[day.value]=draft.value;else delete all[day.value];sessionStorage.setItem(storageKey,JSON.stringify(all));draftWarning.value=''}catch{draftWarning.value='浏览器暂时无法保留未保存的草稿，请先保存或复制文字。'}}
watch(draft,remember,{deep:true,flush:'sync'})
function validDraft(d:any):d is Draft{return d&&['expectation','action','status','actual','learning'].every(k=>typeof d[k]==='string')&&Number.isSafeInteger(d.baseRevision)&&d.baseRevision>=0&&d.operations&&typeof d.operations==='object'}
function same(d:Draft,e:Entry|null){const v=blank(e);return ['expectation','action','status','actual','learning'].every(k=>(d as any)[k]===(v as any)[k])}
async function selectDay(requested='',keep=false){
 if(saving.value)return;++statusGeneration;remember();const savedDraft=keep?JSON.parse(JSON.stringify(draft.value)):null,generation=++loadGeneration;ready=false;loading.value=true;error.value='';notice.value='';serverCopy.value=null
 try{
  const r=await get<View>(api(requested?'?day='+encodeURIComponent(requested):''));if(!alive||generation!==loadGeneration)return
  view.value=r;day.value=r.day;entry.value=r.entry;const cached=savedDraft||cache()[r.day]
  if(validDraft(cached)&&!same(cached,r.entry)){draft.value=cached;conflict.value=!keep&&cached.baseRevision!==(r.entry?.revision||0);if(keep){draft.value.baseRevision=r.entry?.revision||0;serverCopy.value=r.entry;notice.value='已载入最新记录，你的输入保留；请对照后再保存。'}}else{draft.value=blank(r.entry);conflict.value=false}
  ready=true;remember()
 }catch(e){if(alive&&generation===loadGeneration)error.value=message(e,'记录暂时无法读取，请重试；已保存的内容保留。')}
 finally{if(alive&&generation===loadGeneration)loading.value=false}
}
function chooseDate(event:Event){const wanted=(event.target as HTMLInputElement).value;if(wanted){historyDialog.value?.close();void selectDay(wanted)}}
function requestFor(kind:string,payload:object){const signature=JSON.stringify(payload),prior=draft.value.operations[kind];if(prior?.signature===signature)return prior.id;const id=crypto.randomUUID();draft.value.operations[kind]={id,signature};remember();return id}
async function save(kind:'plan'|'receipt'){
 if(kind==='plan'?!canPlan.value:!canReceipt.value)return
 const fields=kind==='plan'?{expectation:draft.value.expectation,action:draft.value.action}:{status:draft.value.status,actual:draft.value.actual,learning:draft.value.learning}
 const payload={date:day.value,revision:draft.value.baseRevision,kind,...fields},requestId=requestFor(kind,payload);saving.value=true;error.value='';notice.value='';++loadGeneration;++statusGeneration
 try{
  const saved=await post<Entry>(api(),{...payload,requestId});if(!alive)return
  ready=false;entry.value=saved;draft.value.baseRevision=saved.revision;conflict.value=false;serverCopy.value=null;ready=true;remember();notice.value=kind==='plan'?'期望与行动已保存。':'回执已保存。';await refreshStatus(true);if(historyDialog.value?.open)await loadHistory(true)
 }catch(e:any){if(alive){error.value=message(e,'这次保存尚未确认，你的输入保留，请重试。');if(e?.$httpStatus===409||e?.status===409)conflict.value=true}}
 finally{if(alive)saving.value=false}
}
async function refreshStatus(force=false){
 if(!day.value||loading.value||(saving.value&&!force))return;const selected=day.value,generation=loadGeneration,statusRequest=++statusGeneration
 try{const r=await get<View>(api('?day='+selected));if(!alive||selected!==day.value||generation!==loadGeneration||statusRequest!==statusGeneration)return;view.value=r;if((r.entry?.revision||0)!==(entry.value?.revision||0))conflict.value=true}catch{}
}
async function loadHistory(reset=false){
 if(historyLoading.value&&!reset)return;const generation=++historyGeneration;historyLoading.value=true;historyError.value='';const offset=reset?0:historyItems.value.length
 try{const r=await get<{items:Entry[];total:number}>(api('/history?offset='+offset+'&q='+encodeURIComponent(query.value)+'&pending='+(pendingOnly.value?'1':'0')));if(alive&&generation===historyGeneration){historyItems.value=reset?r.items:[...historyItems.value,...r.items];historyTotal.value=r.total}}
 catch(e){if(alive&&generation===historyGeneration)historyError.value=message(e,'历史记录暂时无法读取。')}
 finally{if(alive&&generation===historyGeneration)historyLoading.value=false}
}
async function openHistory(){historyDialog.value?.showModal();await loadHistory(true)}
watch([query,pendingOnly],()=>{clearTimeout(searchTimer);++historyGeneration;searchTimer=setTimeout(()=>{if(historyDialog.value?.open)void loadHistory(true)},220)})
async function openReceiptDay(value:string){await selectDay(value);await nextTick();if(ready&&day.value===value&&receiptDetails.value)receiptDetails.value.open=true}
function openHistoryDay(value:string){historyDialog.value?.close();void openReceiptDay(value)}
async function showVersions(){
 if(!entry.value)return;historyDialog.value?.close();const selected=day.value;versionItems.value=[];versionsError.value='';versionsLoading.value=true;versionsDialog.value?.showModal()
 try{const r=await get<{items:Version[]}>(api('/day/'+selected+'/versions'));if(alive&&selected===day.value)versionItems.value=r.items}catch(e){if(alive)versionsError.value=message(e,'修改记录暂时无法读取。')}finally{if(alive)versionsLoading.value=false}
}
async function exportRecords(){if(exporting.value)return;exporting.value=true;try{const r=await get<{filename:string;text:string}>(api('/export'));const url=URL.createObjectURL(new Blob([r.text],{type:'application/json;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=r.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){const text=message(e,'导出未完成，请重试。');error.value=text;if(historyDialog.value?.open)historyError.value=text}finally{exporting.value=false}}
const onFocus=()=>{void refreshStatus()}
onMounted(()=>{void selectDay().then(()=>{if(location.hash==='#tomorrow')void nextTick(()=>document.getElementById('tomorrow')?.scrollIntoView({block:'start'}))});timer=setInterval(()=>{if(document.visibilityState==='visible')void refreshStatus()},60000);window.addEventListener('focus',onFocus)})
onBeforeUnmount(()=>{remember();alive=false;++loadGeneration;++statusGeneration;++historyGeneration;clearInterval(timer);clearTimeout(searchTimer);window.removeEventListener('focus',onFocus)})
</script>

<template>
 <section id="tomorrow" class="expectation-widget" aria-labelledby="tomorrow-heading">
  <header class="widget-heading"><div><h2 id="tomorrow-heading">明天的自己</h2><p>{{day?day+' 写下 · 期望 '+targetDate+' 的自己':'每天写一点期望，今天迈一步'}}</p></div><div class="tools"><button v-if="day&&view&&day!==view.today" :disabled="saving||loading" @click="selectDay(view.today)">回到今天</button><button @click="openHistory">历史</button></div></header>
  <p v-if="notice" class="success" role="status">{{notice}}</p><p v-if="draftWarning" class="error" role="alert">{{draftWarning}}</p>
  <div v-if="error" class="error" role="alert">{{error}} <button v-if="!ready" :disabled="loading" @click="selectDay(day)">重试</button></div>
  <section v-if="conflict" class="conflict" role="alert"><p>另一页面更新了记录，你的输入仍在。</p><button :disabled="saving||loading" @click="selectDay(day,true)">载入最新记录，保留输入</button></section>
  <details v-if="serverCopy" class="comparison" open><summary>最新已保存记录（供对照）</summary><p>明天的自己：{{serverCopy.expectation}}</p><p>今天的行动：{{serverCopy.action}}</p><p v-if="serverCopy.receipt">回执：{{serverCopy.receipt.actual}}</p></details>
  <p v-if="loading" class="muted" role="status">正在载入…</p>
  <template v-if="ready&&!loading">
   <form @submit.prevent="save('plan')"><fieldset :disabled="saving"><div class="writing-grid"><label>明天，我希望自己是什么样的？<textarea v-model="draft.expectation" maxlength="3000" rows="2" required placeholder="希望自己有怎样的状态、能力或处事方式？"></textarea></label><label>为了这样的自己，今天可以做什么？<textarea v-model="draft.action" maxlength="3000" rows="2" required placeholder="写一两件今天能做的事。"></textarea></label></div><div class="save-row"><span class="muted">{{planDirty?'有未保存的输入':entry?'已保存 · '+timeLabel(entry.updatedAt):'还没写，随时开始'}}</span><button class="primary" :disabled="!canPlan">{{saving?'正在保存…':'保存'}}</button></div></fieldset></form>
   <p v-if="view?.yesterday&&day===view.today" class="yesterday"><span>昨天对今天自己的期望：{{view.yesterday.expectation}}</span><button :disabled="saving" @click="openReceiptDay(view.yesterday.date)">{{view.yesterday.receipt?'回看':'补回执'}} →</button></p>
   <details ref="receiptDetails" class="receipt"><summary>{{entry?.receipt?'查看 / 改回执':'写回执'}}<span v-if="entry?.receipt" class="muted"> · {{statusLabel(entry.receipt.status)}}</span></summary><p v-if="!entry" class="muted">先保存上面的期望和行动。</p><form @submit.prevent="save('receipt')"><fieldset :disabled="saving||!entry"><label>与期望相比<select v-model="draft.status" required><option value="" disabled>选择实际情况</option><option value="done">已做到</option><option value="partial">做到一部分</option><option value="not_done">还没做到</option><option value="adjusted">调整了期望或做法</option></select></label><label>实际的我是什么样的？<textarea v-model="draft.actual" maxlength="3000" rows="2" required placeholder="做到了哪些？还有哪些差距？"></textarea></label><label>新的认识 <span class="muted">可留空</span><textarea v-model="draft.learning" maxlength="2000" rows="2" placeholder="下一次想怎样调整？"></textarea></label><div class="save-row"><span class="muted">{{planDirty&&entry?'先保存上方改动':entry?.receipt?'回执保存于 '+timeLabel(entry.receipt.savedAt):'行动后或明天再来填'}}</span><button class="primary" :disabled="!canReceipt">{{saving?'正在保存…':'保存回执'}}</button></div></fieldset></form></details>
  </template>
  <dialog ref="historyDialog" class="records-dialog" aria-labelledby="expectation-history-title"><header><h2 id="expectation-history-title">期望与行动 · 历史</h2><button aria-label="关闭历史记录" @click="historyDialog?.close()">×</button></header><div class="history-controls"><input v-model="query" type="search" aria-label="查找期望、行动或回执" placeholder="查找期望、行动或回执"><label class="check"><input v-model="pendingOnly" type="checkbox">只看待回执</label></div><label class="date-picker">按日期填写 <input type="date" :value="day" :max="view?.today" :disabled="saving||loading" @change="chooseDate"></label><p v-if="historyError" class="error">{{historyError}} <button @click="loadHistory(true)">重试</button></p><p v-if="historyLoading" class="muted">正在查找…</p><p v-else-if="!historyItems.length" class="muted">{{query||pendingOnly?'没有符合条件的记录。':'还没有记录，从今天开始吧。'}}</p><article v-for="item in historyItems" :key="item.date" class="history-row"><p class="muted">{{item.date}} 写下 · 期望 {{item.targetDate}} 的自己 · {{item.receipt?statusLabel(item.receipt.status):'待回执'}}</p><h3>{{item.expectation}}</h3><p>今天的行动：{{item.action}}</p><p v-if="item.receipt">回执：{{item.receipt.actual}}</p><button @click="openHistoryDay(item.date)">查看 / 补回执 →</button></article><button v-if="historyItems.length<historyTotal" :disabled="historyLoading" @click="loadHistory()">加载更多</button><footer class="history-tools"><button :disabled="exporting" @click="exportRecords">{{exporting?'正在导出…':'导出记录'}}</button><button v-if="entry?.versionCount" @click="showVersions">查看当前记录的修改历史</button></footer></dialog>
  <dialog ref="versionsDialog" class="records-dialog" aria-labelledby="expectation-versions-title"><header><h2 id="expectation-versions-title">{{day}} · 修改前的记录</h2><button aria-label="关闭修改记录" @click="versionsDialog?.close()">×</button></header><p v-if="versionsLoading" class="muted">正在载入…</p><p v-if="versionsError" class="error">{{versionsError}}</p><article v-for="item in versionItems" :key="item.revision" class="history-row"><p class="muted">第{{item.revision}}版 · {{timeLabel(item.updatedAt)}}</p><h3>对明天自己的期望</h3><p>{{item.expectation}}</p><h3>当天的行动</h3><p>{{item.action}}</p><template v-if="item.receipt"><h3>回执 · {{statusLabel(item.receipt.status)}}</h3><p>{{item.receipt.actual}}</p><p>{{item.receipt.learning}}</p></template></article></dialog>
 </section>
</template>

<style scoped>
.expectation-widget{padding:20px 24px;margin:0 0 20px;border:1px solid #d3dfcc;border-radius:15px;background:#fbfcf7;color:var(--td-text-color-primary,#294235);line-height:1.65;scroll-margin-top:18px}.widget-heading,.tools,.save-row,.records-dialog header,.history-tools,.yesterday{display:flex;align-items:center;justify-content:space-between;gap:12px}.widget-heading{margin-bottom:15px;align-items:flex-start}.widget-heading h2{font-size:20px;margin:0}.widget-heading p{font-size:11px;color:#788270;margin:4px 0 0}.tools{flex-wrap:wrap;justify-content:flex-end}.expectation-widget button{font:inherit;cursor:pointer;border:1px solid #d4dfce;border-radius:8px;background:#fff;color:#32644b;padding:6px 12px;font-size:12px}.expectation-widget button:disabled{opacity:.5;cursor:default}.expectation-widget .primary{background:#286448;border-color:#286448;color:#fff;padding:8px 18px}.expectation-widget fieldset{border:0;padding:0;margin:0;min-width:0}.writing-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.expectation-widget label{display:block;font-size:13px}.expectation-widget textarea,.expectation-widget select,.history-controls>input,.date-picker>input{display:block;width:100%;box-sizing:border-box;border:1px solid #d5dfd0;border-radius:8px;background:#fff;color:inherit;font:inherit;font-size:13px;line-height:1.7;padding:9px 11px;margin-top:7px}.expectation-widget textarea{resize:vertical;min-height:72px}.expectation-widget textarea::placeholder{color:#98a18f}.save-row{margin-top:12px}.muted{font-size:11px;color:#788270}.receipt{border-top:1px solid #e1e7d9;margin-top:12px;padding-top:10px;font-size:12px}.receipt summary{color:#356b50;cursor:pointer}.receipt label{margin-top:12px}.receipt select{max-width:240px}.yesterday{font-size:12px;padding:10px 0 0;margin:0;color:#728164}.yesterday span{overflow-wrap:anywhere;white-space:pre-wrap}.yesterday button{flex-shrink:0}.success,.error,.conflict,.comparison{font-size:12px;padding:10px 12px;border-radius:8px;margin-bottom:12px}.success{background:#edf6eb;color:#356247}.error,.conflict{background:#fff4e9;color:#87592e}.conflict p{margin:0 0 8px}.comparison{background:#f3f5eb}.comparison p{white-space:pre-wrap;overflow-wrap:anywhere}.records-dialog{width:min(760px,calc(100vw - 32px));max-height:86vh;overflow:auto;box-sizing:border-box;border:1px solid #d3decc;border-radius:15px;padding:23px;background:var(--td-bg-color-container,#fff);color:inherit}.records-dialog::backdrop{background:#172f2666}.records-dialog header{margin-bottom:16px}.records-dialog header h2{font-size:19px;margin:0}.records-dialog header button{font-size:24px;line-height:1;border:0;padding:0 4px}.history-controls{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px}.history-controls>input{flex:1;min-width:180px;margin-top:0}.history-controls .check{display:flex;align-items:center;gap:6px;white-space:nowrap}.date-picker{display:flex!important;align-items:center;gap:10px}.date-picker>input{display:inline-block;width:auto;margin:0}.history-row{border-top:1px solid #dce4d6;padding:17px 0}.history-row h3{font-size:14px;margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere}.history-row p{font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}.history-row .muted{font-size:11px}.history-tools{justify-content:flex-start;flex-wrap:wrap;border-top:1px solid #dce4d6;padding-top:14px}.expectation-widget :focus-visible{outline:3px solid #b79a61;outline-offset:3px}@media(max-width:650px){.expectation-widget{padding:17px 16px}.writing-grid{grid-template-columns:1fr;gap:12px}.widget-heading h2{font-size:18px}.records-dialog{padding:18px}}
</style>
