<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import type {SemanticCard,SemanticSource,SemanticWikiRef} from '../knowledge-model/semantic-api'
import {reviewName} from '../knowledge-model/semantic-api'
import {PLACES} from './town-model'

const props=defineProps<{cards:SemanticCard[];sources:SemanticSource[];search?:string;inline?:boolean}>()
const emit=defineEmits<{source:[documentId:string];entity:[id:string];place:[id:string];wiki:[ref:SemanticWikiRef]}>()
const filter=ref('all'),expanded=ref(''),visibleCount=ref(12)
const subtypeNames:Record<string,string>={concept:'概念',framework:'框架',method:'方法',workflow:'流程',principle:'原则',case:'案例',tool:'工具',channel:'渠道',video:'视频成果',book:'书籍'}
const typeNames:Record<string,string>={project:'项目',artifact:'成果',person:'人物',organization:'组织',capability:'能力',direction:'方向',opportunity:'机会',resource:'资源'}
const scopeNames:Record<string,string>={external_digest:'外部群聊整理',owned_artifact:'本人作品中的表达',personal_record:'本人记录',personal_statement:'本人陈述',book_reference:'书籍引用'}
const adoptionNames:Record<string,string>={not_recorded:'尚无本人采用记录',in_use:'本人在用',tested:'已做功能验证',limited:'用途受限',retained:'保留未用'}
const availabilityNames:Record<string,string>={introduced:'仅有外部介绍',local_ready:'本机可调用',operating:'在运营',limited:'有明确限制',unknown:'可用性待确认'}
const sourceMap=computed(()=>new Map(props.sources.map(s=>[s.id,s])))
const kinds=computed(()=>[...new Set(props.cards.filter(c=>c.type==='knowledge_unit').map(c=>c.subtype))])
const matching=computed(()=>{const q=(props.search||'').trim().toLowerCase();return props.cards.filter(c=>(filter.value==='all'||c.subtype===filter.value)&&(!q||[c.name,c.summary,...c.uses.map(u=>u.name)].join(' ').toLowerCase().includes(q)))})
const visible=computed(()=>matching.value.slice(0,visibleCount.value))
const placeName=(id:string)=>PLACES.find(p=>p.id===id)?.name||'知识书屋'
function statusLabel(card:SemanticCard){return card.type==='resource'?availabilityNames[card.availability]:(card.type==='knowledge_unit'?adoptionNames[card.adoption_status]:'')}
function proofs(card:SemanticCard){return card.evidence_refs.map(p=>({...p,source:sourceMap.value.get(p.source_id)})).filter(p=>p.source)}
watch(()=>[props.search,filter.value],()=>{visibleCount.value=12;expanded.value=''})
watch(()=>props.cards,()=>{if(!props.cards.some(c=>c.id===expanded.value))expanded.value=''})
</script>

<template>
 <section class="knowledge-cards" :class="{'inline-cards':inline}" aria-label="按用途关联的知识卡片">
  <nav v-if="kinds.length>1" class="knowledge-filters" aria-label="知识类型筛选"><button :class="{chosen:filter==='all'}" @click="filter='all'">全部</button><button v-for="kind in kinds" :key="kind" :class="{chosen:filter===kind}" @click="filter=kind">{{subtypeNames[kind]||kind}}</button></nav>
  <p class="cards-count">{{matching.length}} 张卡片 · 同一对象共用出处</p>
  <article v-for="card in visible" :key="card.id" class="knowledge-card" :data-entity-id="card.entity_id">
   <div class="card-badges"><span>{{subtypeNames[card.subtype]||typeNames[card.type]||'对象'}}</span><span>{{card.role==='primary'?'主归属':'关联用途'}}</span></div>
   <button class="card-name" :aria-expanded="expanded===card.id" @click="expanded=expanded===card.id?'':card.id"><b>{{card.name}}</b><span>{{expanded===card.id?'−':'＋'}}</span></button>
   <p class="card-summary">{{card.summary}}</p>
   <p v-if="card.role!=='primary'" class="card-reason">{{card.display_reason}} · <button @click="emit('place',card.primary_place)">回到{{placeName(card.primary_place)}} ↗</button></p>
   <ul v-if="card.uses.length" class="card-uses"><li v-for="use in card.uses.slice(0,2)" :key="use.relation_id"><span>{{use.label}}：</span>{{use.name}}</li></ul>
   <p v-else-if="card.usage_pending" class="usage-pending">只有提及线索，尚未整理出具体做法与用途。</p>
   <p class="card-origin">{{card.type==='artifact'&&card.source_scope==='owned_artifact'?'本人成果原件':scopeNames[card.source_scope]||'原件记载'}}<template v-if="statusLabel(card)"> · {{statusLabel(card)}}</template></p>
   <template v-if="expanded===card.id">
    <div v-if="card.wiki_refs?.length" class="card-topics"><b>专题阅读</b><button v-for="topic in card.wiki_refs" :key="topic.slug" @click="emit('wiki',topic)">{{topic.title}} ↗</button><small>比较不同材料的经验、适用条件与局限。</small></div>
    <p v-if="card.topic_notice" class="proof-boundary">{{card.topic_notice}}</p>
    <ol v-if="card.steps.length" class="card-steps"><li v-for="step in card.steps" :key="step">{{step}}</li></ol>
    <p v-if="card.limitations" class="card-limit">{{card.limitations}}</p>
    <p class="proof-boundary">{{reviewName(card.review_status)}} · 引文已与原件核对，效果和本人采用另看证据。</p>
    <details class="card-proof"><summary>查看 {{new Set(card.evidence_refs.map(p=>p.source_id)).size}} 份出处与引文</summary><div v-for="proof in proofs(card)" :key="proof.source_id+'|'+proof.quote"><button @click="emit('source',proof.source!.document_id)">{{proof.source!.title}} ↗</button><blockquote>{{proof.quote}}</blockquote></div></details>
    <button class="card-model-link" @click="emit('entity',card.entity_id)">查看关系与知识模型 ↗</button>
   </template>
  </article>
  <button v-if="matching.length>visibleCount" class="more-cards" @click="visibleCount+=12">再看 12 张（还有 {{matching.length-visibleCount}} 张）</button>
  <p v-if="!matching.length" class="cards-empty">{{search?'没有匹配的用途卡片。':'这里尚未整理出有依据的用途关系。'}}原文可以在知识书屋查看。</p>
 </section>
</template>

<style scoped>
.card-topics{display:grid;gap:6px;padding:10px;margin:10px 0;background:#eaf0df;border-radius:7px}.card-topics button{border:0;background:none;padding:0;text-align:left;color:#526f4e}.card-topics small{color:#849071}
.knowledge-cards{flex:1;min-height:0;overflow:auto;padding:0 4px 18px 0;color:#52674e;line-height:1.65;font-size:13px;scrollbar-gutter:stable;overflow-wrap:anywhere}.knowledge-cards.inline-cards{flex:none;overflow:visible;padding-bottom:0}.knowledge-cards button{font:inherit;font-size:13px;color:inherit;cursor:pointer;white-space:normal}.knowledge-cards button:focus-visible,.card-proof summary:focus-visible{outline:3px solid #799b7e;outline-offset:2px}.knowledge-filters{display:flex;gap:6px;flex-wrap:wrap;margin:9px 0}.knowledge-filters button{border:1px solid #d4dac2;border-radius:7px;padding:4px 8px;background:#fffaf0}.knowledge-filters .chosen{background:#697f5d;color:#fff9eb}.cards-count{color:#8a8d73;margin:8px 0;font-size:13px}.knowledge-card{padding:12px;border:1px solid #dcdcc5;border-radius:9px;background:#fffdf5;margin-bottom:10px}.card-badges{display:flex;gap:7px;color:#7a815f;font-size:12px}.card-badges span{background:#edf0df;padding:1px 6px;border-radius:4px}.card-name{display:flex;align-items:start;justify-content:space-between;gap:10px;width:100%;border:0;background:transparent;padding:6px 0;text-align:left}.card-name b{font-size:15px;line-height:1.55}.card-name>span{color:#8c9a76;font-size:19px}.card-summary{margin:2px 0 8px;font-size:13px}.card-uses{list-style:none;padding:8px 9px;margin:6px 0;background:#f1f2e4;border-radius:5px;font-size:13px}.card-uses span{color:#869071}.card-origin,.card-reason,.proof-boundary{font-size:12px;color:#8b8c72;margin:8px 0 0}.card-reason button,.card-model-link{border:0;background:transparent;padding:0;color:#668359}.card-limit{background:#f6f0df;padding:9px;border-left:2px solid #baa679;font-size:13px;color:#817354}.card-steps{padding-left:24px;font-size:13px}.card-proof{margin-top:10px;font-size:13px}.card-proof summary{cursor:pointer;color:#66805e}.card-proof>div{padding:10px 0;border-bottom:1px solid #e8e4d2}.card-proof button{border:0;background:none;padding:0;color:#8e7a57;text-align:left}.card-proof blockquote{margin:6px 0 0;padding:8px 10px;background:#f2f1e5;white-space:pre-wrap;font-size:13px}.card-model-link{margin-top:12px;font-size:13px}.more-cards{padding:9px;border:1px solid #d4dac2;background:#f0f1df;border-radius:7px;width:100%}.usage-pending,.cards-empty{font-size:13px;color:#968666;line-height:1.7}
</style>
