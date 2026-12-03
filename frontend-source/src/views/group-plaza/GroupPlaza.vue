<script setup lang="ts">
import newSystem from '@/new-system.json'
import {ref,computed,onMounted,watch,nextTick} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {useAuthStore} from '@/stores/auth'
import * as api from './plaza-api'
import PlazaImage from './PlazaImage.vue'
import AnnotatedText from './AnnotatedText.vue'
import HighlightEditor from './HighlightEditor.vue'
import JianghuInn from './JianghuInn.vue'
const showRemoved=ref(false)
const highlights=ref<api.Highlight[]>([]),highlighter=ref<InstanceType<typeof HighlightEditor>>(),pageRoot=ref<HTMLElement>()
const notebook=computed(()=>highlights.value.filter(h=>h.archived===showRemoved.value&&(!q.value||[h.title,h.quote,h.note].join(' ').toLowerCase().includes(q.value.toLowerCase()))).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)))
function selectPassage(p:api.Passage){const h=highlights.value.find(h=>!h.archived&&h.target===p.target&&h.start===p.start&&h.end===p.end&&h.quote===p.quote);if(h)highlighter.value?.open(h,p.x,p.y);else highlighter.value?.select(p)}
function highlighted(h:api.Highlight){highlights.value=highlights.value.filter(row=>row.id!==h.id);highlights.value.push(h)}
async function locate(h:api.Highlight){
 const cardId=h.cardId||(h.target.startsWith('card:')?h.target.split(':')[1]:'')
 if(cardId)await inspect(cardId)
 else{selected.value=undefined;mode.value='messages';q.value=h.target.slice(8,h.target.lastIndexOf(':'));page.value=1;await refresh()}
 await nextTick()
 const passage=Array.from(pageRoot.value?.querySelectorAll<HTMLElement>('[data-passage]')||[]).find(el=>el.dataset.passage===h.target)
 if(passage){const details=passage.closest('details');if(details)details.open=true;const mark=passage.querySelector<HTMLElement>('[data-highlight="'+h.id+'"]');const el=mark||passage;el.scrollIntoView({block:'center',behavior:'smooth'});el.classList.add('revisited');setTimeout(()=>el.classList.remove('revisited'),1800)}
 else failure.value='这段原文暂时无法定位，引用和笔记仍保留。'
}
const route=useRoute(),router=useRouter(),auth=useAuthStore(),kb=computed(()=>String(route.params.kbId||''))
const compact=defineProps<{embedded?:boolean}>()
const info=ref<api.Summary>(),mode=ref(String(route.query.mode||'jianghu')),q=ref(String(route.query.q||'')),tag=ref(''),page=ref(1),total=ref(0),items=ref<api.Card[]>([]),originals=ref<api.Message[]>([]),knownTags=ref<string[]>([])
const busy=ref(false),failure=ref(''),notice=ref(''),selected=ref<api.Card>(),editing=ref(false),saving=ref(false),draftNote=ref(''),draftTags=ref<string[]>([]),draftDisposition=ref(''),draftRead=ref(false),tagInput=ref('')
const modes=[{id:'jianghu',name:'江湖客栈'},{id:'reading',name:'待读重点'},{id:'all',name:'全部精选'},{id:'follow',name:'继续关注'},{id:'useful',name:'有用'},{id:'ignored',name:'已忽略'},{id:'messages',name:'原始消息'},{id:'notes',name:'划线与笔记'}]
const pages=computed(()=>Math.max(1,Math.ceil(total.value/(mode.value==='messages'?20:12))))
let generation=0
const stamp=(value:string)=>value.replace('T',' ').slice(0,16)
const sourceText=(m:api.Message)=>m.text.replace(/^wxid_[A-Za-z0-9_]+:\r?\n/,'').split('\n[本机图片识字，可能有误]')[0]
const ocrText=(m:api.Message)=>m.text.split('\n[本机图片识字，可能有误]')[1]||''
const pendingKey=(id:string)=>`weknora:plaza:pending:${auth.currentUserId}:${auth.effectiveTenantId}:${kb.value}:${id}`
async function refresh(){
 const g=++generation;busy.value=true;failure.value=''
 if(mode.value==='jianghu'){items.value=[];originals.value=[];total.value=0;try{info.value=await api.summary(kb.value)}catch(e){failure.value=(e as Error).message}finally{busy.value=false}return}
 if(mode.value==='notes'){try{highlights.value=(await api.highlights(kb.value)).items;total.value=notebook.value.length;items.value=[];originals.value=[]}catch(e){failure.value=(e as Error).message}finally{busy.value=false}return}
 try{
  const result=mode.value==='messages'?await api.messages(kb.value,q.value,page.value):await api.cards(kb.value,mode.value,q.value,tag.value,page.value)
  if(g!==generation)return
  total.value=result.total
  if(mode.value==='messages'){originals.value=result.items as api.Message[];items.value=[]}else{items.value=result.items as api.Card[];originals.value=[]}
  if(page.value>pages.value){page.value=pages.value;return refresh()}
  info.value=await api.summary(kb.value)
 }catch(e){if(g===generation)failure.value=(e as Error).message||'广场暂未打开，请重试'}finally{if(g===generation)busy.value=false}
}
function choose(value:string){mode.value=value;page.value=1;selected.value=undefined;void refresh()}
function search(){page.value=1;void refresh()}
function turn(step:number){page.value+=step;void refresh()}
async function inspect(id:string){
 failure.value=''
 try{selected.value=await api.card(kb.value,id);editing.value=false;if(!compact.embedded)void router.replace({query:{...route.query,card:id}})}catch(e){failure.value=(e as Error).message}
}
function closeDetail(){selected.value=undefined;editing.value=false;if(!compact.embedded){const query={...route.query};delete query.card;void router.replace({query})}}
function edit(){
 if(!selected.value)return
 const c=selected.value;draftNote.value=c.note||'';draftTags.value=[...(c.tags||[])];draftDisposition.value=c.disposition||'';draftRead.value=!!c.read;tagInput.value='';editing.value=true
 try{const raw=localStorage.getItem(pendingKey(c.id));if(raw){const p=JSON.parse(raw);draftNote.value=p.note;draftTags.value=p.tags;draftDisposition.value=p.disposition;draftRead.value=p.read;notice.value='上次保存尚未确认，保留原输入；再次保存会核对同一操作。'}}catch{failure.value='未确认的输入暂时无法读取，请保留当前文字'}
}
function addTag(){const names=tagInput.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean);draftTags.value=[...new Set([...draftTags.value,...names])].slice(0,16);tagInput.value=''}
async function save(){
 const c=selected.value;if(!c||saving.value)return
 addTag();saving.value=true;failure.value='';notice.value=''
 try{
  const key=pendingKey(c.id),prior=localStorage.getItem(key)
  const payload={requestId:crypto.randomUUID(),revision:c.revision||0,disposition:draftDisposition.value,note:draftNote.value,tags:draftTags.value,read:draftRead.value}
  let request=payload
  if(prior){const p=JSON.parse(prior);if(JSON.stringify([p.disposition,p.note,p.tags,p.read])!==JSON.stringify([payload.disposition,payload.note,payload.tags,payload.read]))throw Error('上次保存结果未确认，请先用保留的输入再次保存，再修改。');request=p}
  else localStorage.setItem(key,JSON.stringify(request))
  const saved=await api.feedback(kb.value,c.id,request);selected.value={...c,...saved,evidence:c.evidence};localStorage.removeItem(key);editing.value=false;notice.value='已保存到知识库';knownTags.value=[...new Set([...knownTags.value,...saved.tags])];void refresh()
 }catch(e){failure.value=(e as Error).message||'保存结果待确认，输入已保留'}finally{saving.value=false}
}
async function mark(c:api.Card,value:string){await inspect(c.id);if(!selected.value)return;edit();draftDisposition.value=value;await save()}
async function read(c:api.Card){await inspect(c.id);if(!selected.value)return;edit();draftRead.value=!c.read;await save()}
function knowledge(c:api.Card){if(c.knowledgeId)void router.push({name:'knowledgeBaseDetail',params:{kbId:newSystem.referenceKB},query:{knowledge_id:c.knowledgeId}})}
watch(kb,()=>{highlights.value=[];void api.highlights(kb.value).then(r=>highlights.value=r.items).catch(e=>failure.value=e.message);selected.value=undefined;items.value=[];originals.value=[];info.value=undefined;page.value=1;void refresh()})
onMounted(async()=>{await refresh();try{highlights.value=(await api.highlights(kb.value)).items}catch(e){failure.value=(e as Error).message};try{knownTags.value=(await api.tags(kb.value)).tags}catch{};if(typeof route.query.card==='string')await inspect(route.query.card)})
</script>
<template>
<section ref="pageRoot" class="plaza-page" :class="{embedded:compact.embedded}">
 <header class="plaza-header"><div><p v-if="!compact.embedded" class="eyebrow">群聊里的发现，留给需要的时候</p><h1 v-if="!compact.embedded">叽叽喳喳广场</h1><p class="subtitle">{{info?.group||'群聊精选'}}<span v-if="info"> · {{info.cards}} 条精选 · {{info.images}} 张图片</span></p></div><div v-if="!compact.embedded" class="header-actions"><button @click="router.push({name:'knowledgeTown',params:{kbId:kb}})">回人生小镇</button><button @click="refresh" :disabled="busy">刷新</button></div></header>
 <p v-if="failure" class="error" role="alert">{{failure}}</p><p v-if="notice" class="saved" role="status">{{notice}}</p>
 <template v-if="!selected">
  <div v-if="info" class="reading-intro"><b>{{info.unreadImportant?'还有 '+info.unreadImportant+' 条重点待读':'当前重点已读完'}}</b><span>全部精选还有 {{info.unread}} 条未读 · {{info.following}} 条继续关注<span v-if="info.latestMessage"> · 消息截至 {{stamp(info.latestMessage)}}</span></span></div>
  <nav class="plaza-tabs" aria-label="广场内容"><button v-for="m in modes" :key="m.id" :class="{active:mode===m.id}" @click="choose(m.id)">{{m.name}}</button></nav>
  <JianghuInn v-if="mode==='jianghu'" :kb="kb" @open-card="inspect" />
  <form v-if="mode!=='jianghu'" class="search-bar" @submit.prevent="search"><input v-model="q" aria-label="搜索广场内容" placeholder="找话题、工具或一段原话" /><select v-if="!['messages','notes'].includes(mode)" v-model="tag" @change="search" aria-label="按标签筛选"><option value="">全部标签</option><option v-for="name in knownTags" :key="name">{{name}}</option></select><button type="submit">搜索</button></form>
  <p v-if="mode!=='jianghu'" class="count">{{busy?'正在读取…':(mode==='notes'?notebook.length:total)+' 条内容'}}<span v-if="mode==='reading'"> · 筛选为值得读的未读内容；点「读过了」后会移到全部精选</span><span v-if="mode==='all'"> · 值得读与可能有用的内容，含已读；已忽略的请到「已忽略」回查</span></p>
  <div class="plaza-cards"><article v-for="c in items" :key="c.id" class="plaza-card"><div class="card-meta"><span>{{c.category}}</span><time>{{stamp(c.last_time)}}</time><span v-if="mode==='all'">{{c.tier==='worth_reading'?'值得读':'可能有用'}}</span><span v-if="c.disposition==='follow'">继续关注</span><span v-if="c.disposition==='useful'">有用</span><span v-if="c.read">已读</span></div><h2><button @click="inspect(c.id)">{{c.title}}</button></h2><AnnotatedText :text="c.summary" :target="'card:'+c.id+':summary'" :card-id="c.id" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /><AnnotatedText class="reason" :text="c.why_keep" :target="'card:'+c.id+':why_keep'" :card-id="c.id" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /><div class="card-pictures"><PlazaImage v-for="m in c.pictures" :key="m.id" :kb="kb" :message="m" /></div><AnnotatedText v-if="c.suggested_action" class="action" :text="c.suggested_action" :target="'card:'+c.id+':suggested_action'" :card-id="c.id" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /><div class="tags"><span v-for="name in c.tags" :key="name">{{name}}</span></div><p v-if="c.note" class="my-note">我的备注：{{c.note}}</p><div class="card-actions"><button @click="inspect(c.id)">原文与图片</button><button :class="{marked:c.disposition==='useful'}" @click="mark(c,c.disposition==='useful'?'':'useful')">有用</button><button :class="{marked:c.disposition==='follow'}" @click="mark(c,c.disposition==='follow'?'':'follow')">继续关注</button><button @click="read(c)">{{c.read?'设为未读':'读过了'}}</button><button @click="mark(c,c.disposition==='ignore'?'':'ignore')">{{c.disposition==='ignore'?'恢复':'忽略'}}</button></div></article>
  <article v-for="m in originals" :key="m.id" class="plaza-card original"><p class="card-meta">{{stamp(m.time)}} · {{m.speaker}}</p><AnnotatedText class="source-text" :text="sourceText(m)" :target="'message:'+m.id+':text'" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /><details v-if="ocrText(m)"><summary>查看图片识字（可能有误）</summary><AnnotatedText class="source-text" :text="ocrText(m)" :target="'message:'+m.id+':ocr'" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /></details><PlazaImage v-if="m.image_path" :kb="kb" :message="m" /><p v-if="m.coverage_gaps.length" class="reason">这条消息含未完整读取的媒体，需回看。</p></article></div>
  <div v-if="mode==='notes'" class="notebook"><label class="card-meta"><input type="checkbox" v-model="showRemoved" /> 查看已移除的划线</label><article v-for="h in notebook" :key="h.id" class="plaza-card"><p class="card-meta">{{h.title}} · {{stamp(h.time||h.updatedAt)}}</p><blockquote :class="h.color">{{h.quote}}</blockquote><p v-if="h.note" class="passage-note">{{h.note}}</p><div class="card-actions"><button @click="locate(h)">回到原文</button><button @click="highlighter?.open(h,350,180)">{{h.archived?'恢复划线':'编辑笔记'}}</button></div></article><p v-if="!notebook.length&&!busy" class="empty">选中正文或原文中的一段话，就能划线、写笔记。</p></div>
  <p v-if="!['notes','jianghu'].includes(mode)&&!busy&&!total" class="empty">{{mode==='reading'?'当前没有待读重点，可以翻阅全部精选。':'这里暂时没有内容。'}}</p><div v-if="!(['notes','jianghu'] as string[]).includes(mode)" class="pagination"><button :disabled="page<=1||busy" @click="turn(-1)">上一页</button><span>{{page}} / {{pages}}</span><button :disabled="page>=pages||busy" @click="turn(1)">下一页</button></div>
 </template>
 <article v-else class="detail"><button @click="closeDetail">← 返回广场</button><p class="card-meta">{{selected.category}} · {{stamp(selected.first_time)}} — {{stamp(selected.last_time)}}</p><h2>{{selected.title}}</h2><AnnotatedText :text="selected.summary" :target="'card:'+selected.id+':summary'" :card-id="selected.id" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /><AnnotatedText class="reason" :text="selected.why_keep" :target="'card:'+selected.id+':why_keep'" :card-id="selected.id" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /><AnnotatedText v-if="selected.suggested_action" class="action" :text="selected.suggested_action" :target="'card:'+selected.id+':suggested_action'" :card-id="selected.id" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /><div class="detail-actions"><button @click="edit">标签与我的备注</button><button v-if="selected.knowledgeId" @click="knowledge(selected)">在知识库查看</button></div>
  <form v-if="editing" class="feedback-form" @submit.prevent="save"><h3>这条信息对我有什么用</h3><div class="feedback-options"><label><input type="radio" v-model="draftDisposition" value="useful" /> 有用</label><label><input type="radio" v-model="draftDisposition" value="follow" /> 继续关注</label><label><input type="radio" v-model="draftDisposition" value="ignore" /> 忽略</label><label><input type="radio" v-model="draftDisposition" value="" /> 暂不判断</label><label><input type="checkbox" v-model="draftRead" /> 已读</label></div><label>我的备注<textarea v-model="draftNote" maxlength="280" rows="3" placeholder="能用在哪件事上，或接下来想核实什么" /></label><div class="tags editable"><button type="button" v-for="name in draftTags" :key="name" @click="draftTags=draftTags.filter(t=>t!==name)">{{name}} ×</button></div><div class="add-tag"><input v-model="tagInput" list="plaza-tag-names" placeholder="输入标签，多个用逗号分开" aria-label="新增标签" @keydown.enter.prevent="addTag" /><button type="button" @click="addTag">添加标签</button></div><datalist id="plaza-tag-names"><option v-for="name in knownTags" :key="name">{{name}}</option></datalist><button type="submit" class="primary" :disabled="saving">{{saving?'正在保存…':'保存标签与反馈'}}</button></form>
  <h3>原文依据</h3><article v-for="m in selected.evidence" :key="m.id" class="evidence"><p class="card-meta">{{stamp(m.time)}} · {{m.speaker}}<span v-if="m.context"> · 附近图片，相关性未确认</span></p><AnnotatedText class="source-text" :text="sourceText(m)" :target="'message:'+m.id+':text'" :card-id="selected?.id" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /><details v-if="ocrText(m)"><summary>查看图片识字（可能有误）</summary><AnnotatedText class="source-text" :text="ocrText(m)" :target="'message:'+m.id+':ocr'" :card-id="selected?.id" :highlights="highlights" @select="selectPassage" @open="highlighter?.open" /></details><PlazaImage v-if="m.image_path" :kb="kb" :message="m" /><p v-if="m.coverage_gaps.length" class="reason">媒体未全部读出，图片与原文保留供回看。</p></article>
 </article>
<HighlightEditor ref="highlighter" :kb="kb" @saved="highlighted" />
</section>
</template>
<style scoped>
.plaza-page{box-sizing:border-box;flex:1;min-width:0;height:100%;overflow:auto;background:#f7f7f2;padding:30px max(24px,calc((100% - 1060px)/2));color:#283c32;font-family:'Microsoft YaHei',sans-serif}.plaza-page.embedded{padding:20px;height:100%;background:#fffaf0}button,input,select,textarea{font:inherit}button{border:1px solid #d8dfd5;background:white;border-radius:8px;color:#42624d;padding:8px 13px;cursor:pointer}button:disabled{opacity:.45;cursor:default}button:hover:not(:disabled){background:#edf3e9}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #87ad90;outline-offset:2px}.plaza-header{display:flex;justify-content:space-between;align-items:center;gap:20px;margin-bottom:22px}.eyebrow{font-size:12px;color:#82907f;margin:0 0 8px}h1{font-size:28px;margin:0}.subtitle{font-size:13px;color:#6c7b67;margin:10px 0 0}.header-actions{display:flex;gap:8px}.reading-intro{display:flex;gap:18px;align-items:center;margin-bottom:20px;font-size:14px}.reading-intro span{font-size:12px;color:#788672}.plaza-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:18px}.plaza-tabs button{border:0;background:transparent}.plaza-tabs .active,.primary{background:#486e51;color:white}.search-bar{display:flex;gap:8px}input:not([type=radio]):not([type=checkbox]),select,textarea{min-width:0;border:1px solid #dce1d5;border-radius:8px;background:#fff;padding:10px;color:#314535}.search-bar input{flex:1}.search-bar select{max-width:200px}.count{font-size:12px;color:#7c8777;margin:16px 0}.plaza-card{background:white;border:1px solid #e0e5da;border-radius:13px;padding:22px;margin:15px 0;line-height:1.8}.card-meta{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:#7a8774;margin:0 0 10px}.card-meta>span:first-child{color:#8a784b}h2{font-size:20px;line-height:1.5;margin:8px 0 16px}h2 button{border:0;background:none;padding:0;text-align:left;color:#2a4331;font:inherit;font-weight:650}h2 button:hover{background:none!important;color:#598567}.reason{font-size:13px;color:#75816f}.action{padding:10px 12px;background:#f6f7ee;border-radius:7px;font-size:14px}.card-pictures{display:flex;gap:16px;flex-wrap:wrap}.card-pictures>*{max-width:300px}.card-actions,.detail-actions{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0 0}.card-actions button{font-size:12px}.marked{background:#e4efdf;border-color:#91b28e}.tags{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}.tags>span{background:#f1f3e9;color:#6a775e;border-radius:5px;padding:3px 8px;font-size:12px}.my-note{font-size:13px;padding-left:12px;border-left:3px solid #becfae}.source-text{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.8}.evidence{margin:18px 0;padding:18px;border:1px solid #dfe5d8;border-radius:10px;background:white}.feedback-form{padding:20px;background:#edf2e5;border-radius:12px;margin:22px 0}.feedback-form>label{display:block;font-size:13px}.feedback-form textarea{display:block;width:100%;box-sizing:border-box;margin-top:8px}.feedback-options{display:flex;gap:12px;flex-wrap:wrap;font-size:13px;margin-bottom:18px}.feedback-options label{display:flex;gap:4px;align-items:center}.add-tag{display:flex;gap:8px;margin-bottom:16px}.add-tag input{flex:1}.pagination{display:flex;gap:15px;justify-content:center;align-items:center;font-size:13px;margin:24px 0}.empty{text-align:center;padding:55px 10px;color:#87937e}.error{background:#fff0e9;color:#9a5535;border-radius:8px;padding:13px}.saved{color:#416641;font-size:13px}.detail{line-height:1.8;max-width:100%}h3{font-size:17px}@media(max-width:650px){.plaza-page{padding:18px}.plaza-header{align-items:flex-start}.header-actions{flex-direction:column}.reading-intro{display:block}.reading-intro span{display:block;margin-top:8px}.search-bar{flex-wrap:wrap}.search-bar input{flex-basis:100%}.plaza-card{padding:16px}.card-pictures>*{max-width:100%}}
.notebook blockquote{margin:12px 0;padding:12px 15px;white-space:pre-wrap;border-left:3px solid #c5b46f;border-radius:4px}.notebook .yellow{background:#fff6c9}.notebook .green{background:#e4f2d3}.notebook .blue{background:#e2effb}.notebook .pink{background:#fbe7ed}.passage-note{white-space:pre-wrap}.revisited{animation:revisit 1.8s ease}@keyframes revisit{0%,40%{outline:3px solid #bba04c}100%{outline-color:transparent}}
.plaza-tabs .active:hover:not(:disabled){background:#486e51;color:white}
</style>
