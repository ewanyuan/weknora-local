<script setup lang="ts">
import { computed } from 'vue'
import { basisName, occurrenceName, reviewName, type SemanticEdge, type SemanticNode, type SemanticProjection, type SemanticProof, type SemanticSource, type SemanticWikiRef } from '../knowledge-model/semantic-api'
import { plainText, type TownEntry } from './town-model'
import KnowledgeCards from './KnowledgeCards.vue'

const props = defineProps<{
  kind: 'home' | 'stage'
  projection?: SemanticProjection
  entries: TownEntry[]
  direction: string
  focusLabel: string
  working: boolean
}>()
const emit = defineEmits<{
  inspectEntry: [entry: TownEntry]
  inspectEntity: [id: string]
  direction: []
  focus: []
  inspectSource: [documentId:string]
  place: [id:string]
  wiki: [ref:SemanticWikiRef]
}>()

// This is the stable identity enforced by the semantic model, not a name match.
const SELF = 'person_yuan'
const personalKinds = new Set(['personal_statement', 'personal_understanding', 'practice_record', 'artifact_original'])
interface LinkedRecord { node: SemanticNode; edges: SemanticEdge[] }
interface ProofView extends SemanticProof { source?: SemanticSource; entry?: TownEntry }

const sources = computed(() => new Map((props.projection?.source_definitions || []).map(source => [source.id, source])))
function hasPersonalEvidence(record: SemanticNode | SemanticEdge) {
  return record.review_status !== 'disputed'
    && !['ai_proposal', 'ai_inference'].includes(record.assertion_basis)
    && record.evidence_refs.length > 0
    && record.evidence_refs.every(proof => personalKinds.has(sources.value.get(proof.source_id)?.material_kind || ''))
}
const self = computed(() => props.projection?.entities.find(node => node.id === SELF && node.type === 'person' && hasPersonalEvidence(node)))
function linkedRecords(relation: string, type: string, subtype?: string): LinkedRecord[] {
  if (!self.value) return []
  const nodes = new Map((props.projection?.entities || []).map(node => [node.id, node]))
  const records = new Map<string, LinkedRecord>()
  for (const edge of props.projection?.relations || []) {
    if (edge.from !== SELF || edge.relation !== relation || !hasPersonalEvidence(edge)) continue
    const node = nodes.get(edge.to)
    // The personal relation establishes attribution; the target's identity may
    // be evidenced by an external original (for example, a publisher's page).
    if (!node || node.type !== type || (subtype && node.subtype !== subtype)
      || node.review_status === 'disputed' || ['ai_proposal', 'ai_inference'].includes(node.assertion_basis)
      || !node.evidence_refs.length || !node.evidence_refs.every(proof => sources.value.has(proof.source_id))) continue
    const record = records.get(node.id)
    if (record) record.edges.push(edge)
    else records.set(node.id, { node, edges: [edge] })
  }
  return [...records.values()]
}
const roles = computed(() => linkedRecords('role_in', 'organization'))
const directions = computed(() => linkedRecords('pursues_direction', 'direction'))
const projects = computed(() => linkedRecords('participates_project', 'project'))
const artifacts = computed(() => linkedRecords('creates', 'artifact'))
const channels = computed(() => linkedRecords('controls', 'resource', 'channel'))
const homeGroups = computed(() => [
  { id: 'roles', title: '主职与兼职', records: roles.value, empty: '当前模型还没有给出有本人依据的任职记录。' },
  { id: 'directions', title: '想走的方向', records: directions.value, empty: '当前模型还没有给出有本人依据的方向记录。' },
  { id: 'projects', title: '本人参与的项目', records: projects.value, empty: '当前模型还没有给出有本人参与依据的项目记录。' },
])
const stageGroups = computed(() => [
  { id: 'artifacts', title: '自己的作品与成果', records: artifacts.value, empty: '当前模型还没有给出有本人创作依据的成果线索。' },
  { id: 'channels', title: '自己的表达渠道', records: channels.value, empty: '当前模型还没有给出有本人归属依据的表达渠道。' },
])
const groups = computed(() => props.kind === 'home' ? homeGroups.value : stageGroups.value)
const knowledgeCards=computed(()=>props.projection?.places.find(p=>p.id===props.kind)?.cards?.filter(c=>c.type==='knowledge_unit')||[])

function proofViews(proofs: SemanticProof[]): ProofView[] {
  const unique = new Map<string, ProofView>()
  for (const proof of proofs) {
    const source = sources.value.get(proof.source_id)
    const entry = source ? props.entries.find(item => item.kind === 'document' && item.sourceIds.includes(source.document_id)) : undefined
    unique.set(`${proof.source_id}:${proof.quote}`, { ...proof, source, entry })
  }
  return [...unique.values()]
}
const selfProofs = computed(() => proofViews(self.value?.evidence_refs || []))
function recordProofs(record: LinkedRecord) {
  return proofViews([...record.node.evidence_refs, ...record.edges.flatMap(edge => edge.evidence_refs)])
}
function inspectProof(proof: ProofView, entityId: string) {
  if (proof.entry) emit('inspectEntry', proof.entry)
  else emit('inspectEntity', entityId)
}
function entryLabel(entry: TownEntry) {
  if (entry.kind === 'wiki') return '整理入口'
  if (entry.recordRole === 'artifact_index') return '成果档案'
  if (entry.materialKind === 'artifact_original') return '成果原件'
  if (entry.materialKind === 'discussion_draft') return '讨论草案'
  return entry.origin || '关联原文'
}
const materials = computed(() => [...new Map(props.entries.map(entry => [entry.id, entry])).values()])
const coverageNote = computed(() => {
  if (!props.projection) return '个人记录尚未载入，待连接后再看本人线索。'
  const { unprocessed_materials, stale_source_ids } = props.projection.coverage
  const notes: string[] = []
  if (unprocessed_materials > 0) notes.push(`本批还有 ${unprocessed_materials} 份材料未检查`)
  if (stale_source_ids.length > 0) notes.push(`${stale_source_ids.length} 份来源已变化，相关线索等待重新核对`)
  return notes.join('；') || '以下线索来自本次整理范围，记录时间与事实核实仍需查看原文。'
})
</script>

<template>
  <div class="home-stage-panel" :aria-label="kind === 'home' ? '家与庭院内容' : '表达舞台内容'">
    <header class="panel-intro">
      <span class="place-mark" aria-hidden="true">{{ kind === 'home' ? '⌂' : '✎' }}</span>
      <div>
        <h3>{{ kind === 'home' ? '回到自己的起点' : '看看作品与表达的记录' }}</h3>
        <p>{{ kind === 'home' ? '看看自己的角色、方向和项目，再决定眼前的一步。' : '从已有作品、成果档案和表达渠道进入，查看原件与真实记录。' }}</p>
      </div>
    </header>

    <template v-if="kind === 'home'">
      <section class="self-card" aria-label="本人身份">
        <div class="section-heading"><h4>{{ self?.name || '本人身份待连接' }}</h4><span>本人记录</span></div>
        <template v-if="self">
          <p class="record-note">{{ self.note || '本人身份以原文依据为准。' }}</p>
          <p class="record-state">{{ basisName(self.assertion_basis) }} · {{ reviewName(self.review_status) }}</p>
          <details class="proof-details">
            <summary>本人身份的原文依据</summary>
            <div v-for="proof in selfProofs" :key="`${proof.source_id}:${proof.quote}`" class="proof-item">
              <p class="source-title">{{ proof.source?.title || '来源待连接' }}</p>
              <blockquote>{{ proof.quote }}</blockquote>
              <button @click="inspectProof(proof, self.id)">{{ proof.entry ? '查看原文' : '查看模型与出处' }}</button>
            </div>
          </details>
          <button class="text-button" @click="emit('inspectEntity', self.id)">查看本人关联记录</button>
        </template>
        <p v-else class="empty-note">尚未连接到有本人材料依据的稳定身份。其他作者、外部收藏和上传账号不能代替本人记录。</p>
      </section>

      <section class="today-card" aria-label="眼前的一步">
        <div class="today-row">
          <div><span class="row-label">罗盘手记</span><b>{{ direction.trim() || '罗盘尚未写下方向' }}</b></div>
          <button @click="emit('direction')">打开罗盘</button>
        </div>
        <p class="muted">这段手记提醒眼前想做什么；本人方向的来源看下方记录。</p>
        <div class="today-row focus-row" :class="{ working }">
          <div><span class="row-label">{{ working ? '正在专注' : '当前未显示进行中的专注' }}</span><b>{{ focusLabel.trim() || (working ? '专注任务待确认' : '到计时页查看状态') }}</b></div>
          <button @click="emit('focus')">{{ working ? '查看专注' : '进入专注' }}</button>
        </div>
        <p class="muted">专注状态以计时页为准，时长不代表项目完成或能力等级。</p>
      </section>
    </template>

    <section v-else class="stage-boundary" aria-label="成果与发表证据说明">
      <h4>草稿、成果档案、发表和回应，分别看证据</h4>
      <p>作品的创作阶段看记录；档案用于找到作品；真实发表看发布入口或回执；读者与用户的回应看有来源的反馈。</p>
      <p class="muted">同一作品引用已有原件与档案，在这里查看入口。归属本人、有成果记录，都不能单独证明已经发表或获得回应。</p>
    </section>

    <p class="coverage-note" role="status">{{ coverageNote }}</p>
    <section v-for="group in groups" :key="group.id" class="record-section" :aria-label="group.title">
      <div class="section-heading"><h4>{{ group.title }}</h4><span v-if="group.records.length">{{ group.records.length }} 条已有线索</span></div>
      <p v-if="!group.records.length" class="empty-note">{{ group.empty }}缺少记录时先留待整理。</p>
      <article v-for="record in group.records" :key="record.node.id" class="linked-record">
        <button class="entity-link" @click="emit('inspectEntity', record.node.id)"><b>{{ record.node.name }}</b><span aria-hidden="true">↗</span></button>
        <p v-for="edge in record.edges" :key="edge.id" class="relation-note">{{ edge.qualifier || '本人关联记录' }} <span>· {{ occurrenceName(edge.occurrence_status) }} · {{ reviewName(edge.review_status) }}</span></p>
        <p v-if="record.node.note" class="record-note">{{ record.node.note }}</p>
        <p class="record-state">{{ basisName(record.node.assertion_basis) }} · 记录阶段：{{ occurrenceName(record.node.occurrence_status) }}</p>
        <details class="proof-details">
          <summary>查看这条线索的原文依据</summary>
          <div v-for="proof in recordProofs(record)" :key="`${proof.source_id}:${proof.quote}`" class="proof-item">
            <p class="source-title">{{ proof.source?.title || '来源待连接' }}</p>
            <blockquote>{{ proof.quote }}</blockquote>
            <button @click="inspectProof(proof, record.node.id)">{{ proof.entry ? '查看原文' : '查看模型与出处' }}</button>
          </div>
        </details>
      </article>
    </section>

    <section v-if="kind==='stage'&&knowledgeCards.length" class="record-section" aria-label="内容制作方法参考"><h4>内容制作方法参考</h4><p class="muted">看这里能怎么用；收藏方法尚不代表本人已经采用。</p><KnowledgeCards :cards="knowledgeCards" :sources="projection?.source_definitions||[]" inline @wiki="emit('wiki',$event)" @source="emit('inspectSource',$event)" @entity="emit('inspectEntity',$event)" @place="emit('place',$event)" /></section>
    <section class="record-section material-section" aria-label="关联原文与档案">
      <div class="section-heading"><h4>{{ kind === 'stage' ? '关联原文与成果档案' : '关联原文' }}</h4><span v-if="materials.length">{{ materials.length }} 份材料</span></div>
      <p class="muted">{{ kind === 'stage' ? '材料归属和发表状态以上方关联与原文为准；整理入口可以继续追到原件。' : '关联材料用于回看上下文；外部资料不作为本人经历的证明。' }}</p>
      <button v-for="entry in materials" :key="entry.id" class="material-link" @click="emit('inspectEntry', entry)">
        <span class="material-kind">{{ entryLabel(entry) }}</span><b>{{ entry.title }}</b>
        <span v-if="entry.summary" class="material-summary">{{ plainText(entry.summary).slice(0, 160) }}</span>
        <span class="material-action">{{ entry.kind === 'wiki' ? '查看整理入口' : '查看原文或档案' }} ↗</span>
      </button>
      <p v-if="!materials.length" class="empty-note">当前没有可打开的关联材料。已有对象可先进入模型查看出处。</p>
    </section>
  </div>
</template>

<style scoped>
.home-stage-panel{--panel-ink:#4f654e;--panel-muted:#74806a;--panel-wood:#977b54;--panel-line:#ded9c3;display:flex;flex:1;min-height:0;flex-direction:column;gap:14px;overflow:auto;padding:0 3px 18px 0;color:var(--panel-ink);font-size:13px;line-height:1.7;scrollbar-gutter:stable;overflow-wrap:anywhere}
.home-stage-panel p{margin:6px 0;font-size:13px}.home-stage-panel h3{font-size:17px;line-height:1.5;margin:0}.home-stage-panel h4{font-size:15px;line-height:1.6;margin:0}.home-stage-panel button{font:inherit;font-size:13px;line-height:1.55;color:var(--panel-ink);background:#fffaf0;border:1px solid #d6d1ba;border-radius:7px;padding:7px 10px;cursor:pointer;white-space:normal;text-align:left}.home-stage-panel button:hover{background:#f0eedf}.home-stage-panel button:focus-visible,.proof-details summary:focus-visible{outline:3px solid #799b7e;outline-offset:2px}
.panel-intro{display:flex;align-items:flex-start;gap:10px;flex:none}.place-mark{display:grid;place-items:center;flex:none;width:38px;height:38px;background:#ece6ce;border:1px solid #d0c29e;color:var(--panel-wood);font-size:25px;border-radius:8px}.panel-intro p{color:var(--panel-muted)}.self-card,.today-card,.stage-boundary{flex:none;padding:13px;background:#f3f1df;border:1px solid var(--panel-line);border-radius:9px}.section-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.section-heading>span{font-size:13px;color:var(--panel-muted);flex:none;padding-top:1px}.record-note{color:#65715c}.record-state,.muted,.empty-note{color:var(--panel-muted);font-size:13px}.coverage-note{flex:none;margin:0!important;padding:9px 11px;background:#f6efd9;border-left:3px solid #bca677;border-radius:3px;color:#796d50}
.today-row{display:flex;align-items:center;justify-content:space-between;gap:10px}.today-row>div{min-width:0}.today-row b,.row-label{display:block}.row-label{color:var(--panel-muted);font-size:13px;margin-bottom:3px}.today-row button{flex:none;max-width:105px}.focus-row{border-top:1px solid var(--panel-line);padding-top:12px;margin-top:12px}.focus-row.working .row-label{color:#466d48}.stage-boundary p{color:#65715c}
.record-section{flex:none;border-top:1px solid var(--panel-line);padding-top:12px}.linked-record{margin-top:10px;padding:10px;background:#fffcf4;border:1px solid #e6e0cb;border-radius:7px}.entity-link{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;width:100%;padding:0!important;border:0!important;background:transparent!important}.entity-link b{font-size:14px;line-height:1.6}.entity-link span{color:var(--panel-wood)}.relation-note{color:#5a7057}.relation-note span{color:var(--panel-muted)}.text-button{margin-top:8px}
.proof-details{margin-top:8px}.proof-details summary{cursor:pointer;color:#5e7759;font-size:13px;list-style-position:inside}.proof-item{padding:8px 0;border-top:1px solid #e8e3d2;margin-top:7px}.source-title{color:var(--panel-wood)}.proof-item blockquote{white-space:pre-wrap;margin:7px 0;padding:7px 10px;background:#f4f2e6;border-left:2px solid #bcc4a6;font-size:13px;color:#66735e}.proof-item button{margin-top:3px}
.material-link{display:flex;flex-direction:column;gap:5px;width:100%;margin-top:10px;background:#fffcf4!important}.material-link:hover{background:#f0eedf!important}.material-kind{align-self:flex-start;color:#897854;font-size:13px}.material-link b{font-size:14px;line-height:1.6}.material-summary{color:var(--panel-muted);font-size:13px}.material-action{color:#587657;font-size:13px}
@media(max-width:480px){.section-heading{flex-wrap:wrap;gap:3px}.today-row{align-items:flex-start}.self-card,.today-card,.stage-boundary{padding:11px}.home-stage-panel{padding-right:0}}
</style>
