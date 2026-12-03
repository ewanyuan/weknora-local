<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, nextTick } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { get, post } from '@/utils/request'
import ModelField from './ModelField.vue'
import { preserveInput } from './preserveInput'
import { referencesTo, removeRecord } from './recordOps'
import { captureProposalBase, adoptProposal, proposalFailureMessage, type ProposalBase } from './proposalState'
import {toEditorDocs,fromEditorDocs,editorMetadata,editorHistory,editorChanges} from './personal-editor'
import {reviewName,basisName,occurrenceName} from './semantic-api'

const API = '/api/v1/knowledge-model'
const route=useRoute(),router=useRouter(),canonicalDraft=ref<any>(null)
const state = ref<any>(null)
const docs = ref<any>({})
const savedText = ref('')
const selected = ref(route.query.entity?'model/instances.yaml':'model/ontology.yaml')
const search = ref('')
const busy = ref(false)
const error = ref('')
const notice = ref('')
const viewActive = ref(route.query.view==='active')
const confirmation = ref<null | { kind: string; target?: string; title: string; text: string }>(null)
const deletion = ref<null | { path: string; id: string; name: string; references: string[] }>(null)
const assistantOpen = ref(false)
const assistantPath = ref('')
const assistantInput = ref('')
const assistantError = ref('')
const proposal = ref<any>(null)
const proposalBase = ref<ProposalBase | null>(null)
let leaveResolve: ((answer: boolean) => void) | undefined

const dirty = computed(() => !!state.value && JSON.stringify(docs.value) !== savedText.value)
const unpublished = computed(() => !!state.value && JSON.stringify(docs.value) !== JSON.stringify(state.value.active_docs))
const metadata = computed(() => {
  if (!state.value) return null
  return editorMetadata(viewActive.value ? state.value.active_docs : docs.value,String(route.query.entity||''))
})
const files = computed(() => (metadata.value?.files || []).filter((f: any) => !search.value || (f.title + f.description + JSON.stringify((viewActive.value?state.value.active_docs:docs.value)[f.path])).includes(search.value)))
const groups = computed(() => [...new Set<string>(files.value.map((f: any) => f.group))])
const currentFile = computed(() => metadata.value?.files.find((f: any) => f.path === selected.value))
const displayed = computed(() => viewActive.value ? state.value?.active_docs : docs.value)
const changes = computed(() => (metadata.value?.files || []).filter((f: any) => JSON.stringify(docs.value[f.path]) !== JSON.stringify(state.value.active_docs[f.path])))
const entities = computed(() => metadata.value?.references.entity || [])
const relations = computed(() => (viewActive.value ? state.value?.active_docs : docs.value)['model/instances.yaml']?.edges || [])
const canPublish = computed(() => state.value?.can_edit && !dirty.value && state.value.draft_revision && unpublished.value && state.value.runtime_matches && !state.value.publication_pending && !state.value.draft_stale)
const historyVersions = computed(() => [...(state.value?.history || [])].reverse())
const entityName = (id: string) => entities.value.find((e: any) => e.value === id)?.label || '对象未找到'
const relationName = (type: string) => metadata.value?.references.relation_type.find((r: any) => r.value === type)?.label || '关系未找到'
const sourceName = (id: string) => metadata.value?.references.source.find((s: any) => s.value === id)?.label || '来源未找到'
function valueText(value: any): string {
  if (Array.isArray(value)) return value.map(valueText).join('、')
  if (typeof value === 'boolean') return value ? '是' : '否'
  const named = ([...Object.values(metadata.value?.references || {}).flat(),...Object.values(metadata.value?.field_options||{}).flat()] as any[]).find((item: any) => item.value === value)
  return named?.label || String(value ?? '暂无')
}
function describeChanges(before: any, after: any, parent = ''): string[] {
  return editorChanges(before,after,metadata.value?.labels||{},parent,valueText)
}
const changeDetails = computed(() => changes.value.flatMap((file: any) => describeChanges(state.value.active_docs[file.path], docs.value[file.path], file.title)))
const proposalDetails = computed(() => proposal.value && proposalBase.value ? describeChanges(proposalBase.value.before, proposal.value.document, metadata.value?.files.find((f: any) => f.path === assistantPath.value)?.title || '') : [])

function openAssistant() {
  if (!state.value?.assistant_available || busy.value || viewActive.value || !state.value?.can_edit || !currentFile.value || currentFile.value.readonly) return
  if (assistantPath.value !== selected.value) assistantInput.value = ''
  assistantPath.value = selected.value
  assistantError.value = ''
  proposal.value = null
  proposalBase.value = null
  assistantOpen.value = true
}
function closeAssistant() { if (!busy.value) assistantOpen.value = false }
async function generateProposal() {
  if (busy.value || viewActive.value || !state.value?.can_edit || !assistantInput.value.trim()) return
  busy.value = true
  assistantError.value = ''
  proposal.value = null
  try {
    const base = captureProposalBase(docs.value, versions(), assistantPath.value)
    const result = await post<any>(API + '/propose', { docs: JSON.parse(base.docsText), path: base.path, instruction: assistantInput.value, active_revision: base.active_revision, draft_revision: base.draft_revision }, { timeout: 360000 })
    // Recheck local inputs and scope before displaying any suggested changes.
    adoptProposal(docs.value, versions(), base, result.data)
    if (!result.data.changed) { assistantError.value = '没有生成改动，请换个说法重试。'; return }
    proposalBase.value = base
    proposal.value = result.data
  } catch (e: any) { assistantError.value = proposalFailureMessage(e) }
  finally { busy.value = false }
}
function acceptProposal() {
  if (!proposal.value || !proposalBase.value || busy.value || viewActive.value || !state.value?.can_edit) return
  try {
    docs.value = adoptProposal(docs.value, versions(), proposalBase.value, proposal.value)
    selected.value = proposalBase.value.path
    assistantOpen.value = false
    notice.value = '修改已放入表单，尚未保存或发布。'
  } catch (e: any) { assistantError.value = e.message; proposal.value = null; proposalBase.value = null }
}

async function load() {
  const response = await get<any>(API)
  canonicalDraft.value=JSON.parse(JSON.stringify(response.data.docs))
  docs.value=toEditorDocs(response.data.docs)
  state.value={...response.data,docs:JSON.parse(JSON.stringify(docs.value)),active_docs:toEditorDocs(response.data.active_docs),history:editorHistory(response.data.history),assistant_available:false}
  savedText.value = JSON.stringify(docs.value)
  if(route.query.revision&&route.query.revision!==state.value.active_revision)notice.value='生效模型已更新；当前显示最新生效版，请重新核对这条对象。'
  await nextTick()
  if(route.query.entity)document.querySelector(`[data-record-id="${CSS.escape(String(route.query.entity))}"]`)?.scrollIntoView({block:'center'})
}
async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try { await action() } catch (e: any) { error.value = e?.message || e?.error?.message || '操作未完成，输入仍保留。请重试。' }
  finally { busy.value = false }
}
function updateFile(key: string, value: any) { docs.value = { ...docs.value, [selected.value]: { ...docs.value[selected.value], [key]: value } } }
function askDelete(record: {path: string; id: string; name: string}) {
  if (busy.value || viewActive.value || !state.value?.can_edit) return
  const m=metadata.value;if(!m)return
  deletion.value = { ...record, references: referencesTo(docs.value, record.id, record.path, m.labels, m.files) }
}
function confirmDelete() {
  const pending = deletion.value
  if (!pending || busy.value || viewActive.value || !state.value?.can_edit) return
  const m=metadata.value;if(!m)return
  const references = referencesTo(docs.value, pending.id, pending.path, m.labels, m.files)
  if (references.length) { deletion.value = { ...pending, references }; return }
  try { docs.value = removeRecord(docs.value, pending.path, pending.id); notice.value = '已从草稿移除「' + pending.name + '」，发布后才生效。'; deletion.value = null }
  catch (e: any) { error.value = e.message; deletion.value = null }
}
function versions() { return { active_revision: state.value.active_revision, draft_revision: state.value.draft_revision } }
function save() {
  run(async () => {
    const runtime=fromEditorDocs(docs.value,canonicalDraft.value)
    const result = await post<any>(API + '/draft', { docs: runtime, ...versions() })
    canonicalDraft.value=runtime
    state.value.draft_revision = result.data.draft_revision
    state.value.draft_base_revision = state.value.active_revision
    state.value.draft_stale = false
    state.value.docs = JSON.parse(JSON.stringify(docs.value))
    savedText.value = JSON.stringify(docs.value)
    notice.value = result.data.message
  })
}
function check() { run(async () => { const result = await post<any>(API + '/validate', { docs: fromEditorDocs(docs.value,canonicalDraft.value) }); notice.value = result.data.message }) }
function openSource(id:string){const s=metadata.value?.source_documents.find((s:any)=>s.id===id);if(s)router.push({name:'knowledgeBaseDetail',params:{kbId:s.knowledge_base_id},query:{knowledge_id:s.document_id}})}
function ask(kind: string, target?: string) {
  const messages: Record<string, [string, string]> = {
    publish: ['发布当前草稿？', '发布后，后续任务会使用这些改动。系统会再次检查配置，并保留上一版以供恢复。'],
    restore: ['恢复这个历史版本？', '恢复后，后续任务会使用此版本；未发布的草稿会保留，需在新生效版上重新核对。已有发布记录仍会保留。'],
    refresh: ['载入最新版本？', dirty.value ? '当前未保存的输入将丢弃。若要保留，请先取消并保存草稿。' : '将重新读取服务器上的生效版和共享草稿。'],
    leave: ['离开管理页面？', '当前输入尚未保存，离开后会丢失。选择取消可回到表单保存。'],
    recover: ['恢复发布状态？', '系统会核对服务实际使用的版本，完成上次发布或恢复到上一版；不会丢弃未发布的草稿。'],
  }
  const [title, text] = messages[kind]
  confirmation.value = { kind, target, title, text }
}
function cancel() {
  confirmation.value = null
  leaveResolve?.(false)
  leaveResolve = undefined
}
async function confirm() {
  const pending = confirmation.value
  if (!pending) return
  confirmation.value = null
  const unsavedInput = pending.kind === 'recover' && dirty.value ? JSON.parse(JSON.stringify(docs.value)) : null
  const previousSaved = unsavedInput ? JSON.parse(savedText.value) : null
  if (pending.kind === 'leave') { leaveResolve?.(true); leaveResolve = undefined; return }
  await run(async () => {
    if (pending.kind === 'refresh') { await load(); notice.value = '已载入最新版本。'; return }
    const operation = pending.kind === 'recover' ? 'recover' : pending.kind === 'restore' ? 'restore' : 'publish'
    const result = await post<any>(API + '/' + operation, { ...versions(), target_revision: pending.target }, { timeout: 90000 })
    await load()
    if (unsavedInput) {
      docs.value = preserveInput(previousSaved, unsavedInput, docs.value)
      notice.value = result.data.message + ' 未保存的输入仍在页面，请核对后保存。'
    } else notice.value = result.data.message
  })
}
function download() {
  run(async () => {
    if (dirty.value) { error.value = '下载的是服务器草稿；请先保存当前输入。'; return }
    const response = await get<any>(API + '/export')
    const content=new Blob([JSON.stringify(response.data,null,2)],{type:'application/json'})
    const url = URL.createObjectURL(content)
    const link = document.createElement('a')
    link.href = url; link.download = '个人知识模型备份.json'; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    notice.value = '备份已下载，包含当前已保存的配置。'
  })
}
function beforeUnload(event: BeforeUnloadEvent) { if (dirty.value) { event.preventDefault(); event.returnValue = '' } }
onBeforeRouteLeave(() => {
  if (busy.value) return false
  if (!dirty.value) return true
  ask('leave')
  return new Promise<boolean>(resolve => { leaveResolve = resolve })
})
onMounted(() => { window.addEventListener('beforeunload', beforeUnload); run(load) })
onBeforeUnmount(() => { window.removeEventListener('beforeunload', beforeUnload); leaveResolve?.(false) })
</script>

<template>
  <main class="knowledge-model">
    <header class="model-header">
      <div><span class="model-eyebrow">个人 · 共用知识模型</span><h1>知识模型管理</h1><p>用中文维护对象、关系和工作规则。无需编写配置代码。</p></div>
      <div class="model-actions">
        <button class="secondary" :disabled="busy" @click="router.push({name:'knowledgeTown',params:{kbId:'ddeb2794-5fe1-449f-a765-d7a06f0cb855'}})">回到小镇</button>
        <button :disabled="busy" class="secondary" @click="state ? ask('refresh') : run(load)">刷新</button>
        <button :disabled="busy || !state || dirty" class="secondary" @click="download">下载备份</button>
        <button :disabled="busy || !state || !state.can_edit || viewActive" class="secondary" @click="check">检查配置</button>
        <button :disabled="busy || !state || !state.can_edit || viewActive || (!dirty && !state.draft_stale) || state.publication_pending" class="secondary" @click="save">保存草稿</button>
        <button :disabled="busy || !canPublish || viewActive" class="primary" @click="ask('publish')">发布生效</button>
      </div>
    </header>
    <p v-if="error" class="model-message error" role="alert">{{ error }}</p>
    <p v-if="notice" class="model-message success" role="status">{{ notice }}</p>
    <p v-if="busy" role="status" class="model-message">正在处理，请稍候。已输入的内容会保留。</p>
    <section v-if="!state && !busy" class="model-empty"><h2>配置尚未载入</h2><p>需要登录本机个人工作空间的所有者账号。</p><button class="primary" @click="run(load)">重新载入</button></section>
    <template v-if="state">
      <div class="model-status">
        <span class="status-dot" :class="{ warning: !state.runtime_matches }"></span>
        <strong>{{ state.runtime_matches ? '正在使用已发布配置' : '运行版本尚未确认' }}</strong>
        <span>{{state.active_revision.slice(0,8)}} · {{entities.length}} 个对象 · {{relations.length}} 条关系</span>
        <span>{{state.mcp?.registered?'MCP 已接入 · '+state.mcp.tool_count+' 个只读工具':'MCP 接入尚未确认'}}</span>
        <span v-if="state.graph">{{state.graph.connected&&state.graph.revision===state.active_revision?'Neo4j 与生效版一致':'Neo4j 同步待确认'}}</span>
        <span>{{ dirty ? '有未保存的输入' : unpublished ? '有已保存、未发布的草稿' : '草稿与生效版一致' }}</span>
        <button class="text-button" :disabled="busy" @click="viewActive = !viewActive">{{ viewActive ? '回到草稿编辑' : '查看生效版（只读）' }}</button>
      </div>
      <div v-if="state.publication_pending" class="model-message error">上次发布尚未确认，暂时不能继续发布。<button :disabled="busy" class="secondary" @click="ask('recover')">恢复发布状态</button></div>
      <p v-if="state.draft_stale" class="model-message error">草稿基于较早的生效版，不能直接发布。核对改动后，重新保存草稿再发布；也可查看生效版。</p>
      <div class="model-layout">
        <nav class="model-nav" aria-label="知识模型分类">
          <label for="model-search">查找对象或设置</label><input id="model-search" v-model="search" placeholder="例如：项目、机会、方法" />
          <button :aria-current="selected === '@relations' ? 'page' : undefined" @click="selected = '@relations'">关系总览 <small>{{ relations.length }}</small></button>
          <button :aria-current="selected === '@history' ? 'page' : undefined" @click="selected = '@history'">发布历史</button>
          <div v-for="group in groups" :key="group" class="model-nav-group"><h2>{{ group }}</h2><button v-for="file in files.filter((f: any) => f.group === group)" :key="file.path" :aria-current="selected === file.path ? 'page' : undefined" @click="selected = file.path">{{ file.title }}<span v-if="changes.some((f: any) => f.path === file.path)" aria-label="有改动" class="changed-dot"></span></button></div>
          <p v-if="!files.length">没有匹配的设置，换个关键词试试。</p>
        </nav>
        <section class="model-editor" :aria-busy="busy">
          <template v-if="selected === '@relations'">
            <h2>对象之间如何关联</h2><p class="model-description">这里是知识关系，不是每次工作必须走完的步骤。修改关联请进入「对象与关系」。</p>
            <div class="model-relation-list"><article v-for="edge in relations.filter((r: any) => !search || (entityName(r.from) + entityName(r.to) + relationName(r.relation)).includes(search))" :key="edge.id" class="relation-card"><div><strong>{{ entityName(edge.from) }}</strong><span class="relation-verb">{{ relationName(edge.relation) }} →</span><strong>{{ entityName(edge.to) }}</strong><span v-if="edge.qualifier">{{edge.qualifier}}</span></div><p>{{reviewName(edge.review_status)}} · {{basisName(edge.assertion_basis)}} · {{occurrenceName(edge.occurrence_status)}}</p><section v-for="proof in edge.evidence_refs" :key="proof.source_id+proof.quote"><q>{{proof.quote}}</q><button class="secondary source-link" @click="openSource(proof.source_id)">{{sourceName(proof.source_id)}} ↗</button></section></article></div>
          </template>
          <template v-else-if="selected === '@history'">
            <h2>发布历史</h2><p class="model-description">保存草稿不会出现在发布历史里。恢复历史版也会留下一条记录。</p>
            <div v-for="entry in historyVersions" :key="entry.event_key" class="history-entry"><div><strong>{{ entry.revision === state.active_revision ? '当前生效版' : '历史版本' }}</strong><p>{{ new Date(entry.completed_at || entry.started_at).toLocaleString() }} · {{ entry.operation === 'restore' ? '恢复' : entry.operation === 'seed' ? '初始配置' : '发布' }}</p><small>{{ entry.revision }}</small></div><button class="secondary" :disabled="busy || dirty || !state.can_edit || entry.revision === state.active_revision || state.publication_pending || !state.runtime_matches" @click="ask('restore', entry.revision)">恢复此版</button></div>
            <p v-if="!historyVersions.length">当前是初始配置，尚无发布记录。</p>
          </template>
          <template v-else-if="currentFile">
            <div class="editor-heading"><h2>{{ currentFile.title }} <small v-if="viewActive">生效版 · 只读</small></h2><button v-if="!viewActive && state.can_edit && !currentFile.readonly" class="wand-button" :disabled="!state.assistant_available || busy || state.publication_pending || state.draft_stale" aria-label="用一句话修改（本地服务尚未接入）" title="本地提案服务尚未接入，当前可手动维护" @click="openAssistant"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 20 12-12 3 3L8 23z" transform="translate(0 -2)"/><path d="m14 7 3 3M5 3v4M3 5h4M19 2v4M17 4h4M20 16v4M18 18h4"/></svg></button></div><p class="model-description">{{ currentFile.description }}</p>
            <fieldset :disabled="busy"><ModelField v-for="(value, key) in displayed[selected]" :key="selected + '/' + key" :field-key="String(key)" :path="selected + '/' + key" :model-value="value" :metadata="metadata" :readonly="viewActive || !state.can_edit || currentFile.readonly" :siblings="displayed[selected]" @update:model-value="updateFile(String(key), $event)" @remove-record="askDelete" @open-source="openSource" /></fieldset>
          </template>
        </section>
        <aside class="model-help" aria-label="修改预览">
          <h2>本次改动</h2><p v-if="!changes.length">尚无改动。先在左侧选择一类设置，再展开记录维护。</p><ul v-else><li v-for="line in changeDetails.slice(0, 20)" :key="line">{{ line }}</li></ul><p v-if="changeDetails.length > 20">另有 {{ changeDetails.length - 20 }} 项修改，发布确认中可展开查看。</p>
          <h3>保存与发布</h3><p>保存草稿：保留修改，不改变运行规则。</p><p>发布生效：检查通过后，MCP 和小镇使用同一版本。</p><h3>范围说明</h3><p>原件与来源绑定只读，初始对象和关系仍是待核对线索。已有 Wiki 不会因改模型自动重写。</p><p>＋新增节点或关系；－只从草稿移除。被引用的节点需先处理引用，本人稳定身份保留。</p><h3>自然语言修改</h3><p>本地提案服务尚未接入，当前可手动维护。没有调用外部模型。</p>
        </aside>
      </div>
    </template>
    <t-dialog :visible="!!confirmation" :header="confirmation?.title" :confirm-btn="confirmation?.kind === 'publish' ? '确认发布' : '确认'" cancel-btn="取消" :close-on-overlay-click="false" @confirm="confirm" @cancel="cancel" @close="cancel">
      <p>{{ confirmation?.text }}</p><details v-if="confirmation?.kind === 'publish'" open class="change-confirm"><summary>本次 {{ changeDetails.length }} 项修改</summary><ul><li v-for="(line, index) in changeDetails" :key="index">{{ line }}</li></ul></details>
    </t-dialog>
    <t-dialog :visible="!!deletion" :header="deletion?.references.length ? '暂时不能删除这个节点' : '删除「' + deletion?.name + '」？'" :confirm-btn="deletion?.references.length ? null : '确认删除'" cancel-btn="返回" :close-on-overlay-click="false" @confirm="confirmDelete" @cancel="deletion = null" @close="deletion = null">
      <template v-if="deletion?.references.length"><p>以下关系或规则仍在使用它，请先移除引用，再点击－删除。</p><ul class="change-confirm"><li v-for="line in deletion.references" :key="line">{{ line }}</li></ul></template>
      <p v-else>只从当前草稿移除；保存并发布后才影响助手。发布历史仍可恢复。</p>
    </t-dialog>
    <t-dialog :visible="assistantOpen" :header="proposal ? '修改预览' : metadata?.files.find((f: any) => f.path === assistantPath)?.title" :confirm-btn="{ content: proposal ? '采用修改' : '生成', loading: busy, disabled: busy || (!proposal && !assistantInput.trim()) }" :cancel-btn="{ content: '取消', disabled: busy }" :close-btn="!busy" :close-on-overlay-click="false" @confirm="proposal ? acceptProposal() : generateProposal()" @cancel="closeAssistant" @close="closeAssistant">
      <textarea v-if="!proposal" v-model="assistantInput" aria-label="修改要求" placeholder="想怎么改？" rows="4" maxlength="6000" :disabled="busy" class="assistant-input"></textarea>
      <ul v-else class="change-confirm"><li v-for="(line, index) in proposalDetails" :key="index">{{ line }}</li></ul>
      <p v-if="assistantError" role="alert" class="assistant-error">{{ assistantError }}</p>
    </t-dialog>
  </main>
</template>

<style scoped>
.knowledge-model { height: 100%; min-height:0; overflow-y: auto; scrollbar-gutter:stable; scrollbar-color:#9aafa3 #edf2ef; padding: 28px 30px; box-sizing: border-box; color: var(--td-text-color-primary, #1f2c25); background: var(--td-bg-color-page, #f6f8f6); }
.relation-card q{display:block;line-height:1.7;color:var(--td-text-color-secondary,#66736b);margin:12px 0;overflow-wrap:anywhere}.source-link{white-space:normal;text-align:left;font-size:12px}
.model-header { display: flex; flex-wrap: wrap; gap: 20px; align-items: center; justify-content: space-between; margin-bottom: 22px; }
h1 { font-size: 25px; line-height: 1.3; margin: 5px 0 9px; letter-spacing: -.03em; } h2 { font-size: 18px; margin: 0 0 12px; } h3 { font-size: 14px; margin-top: 24px; } p { line-height: 1.65; }
.model-eyebrow { font-size: 12px; color: #16805b; letter-spacing: .04em; }.model-header p, .model-description { color: var(--td-text-color-secondary, #66736b); margin: 0; font-size: 14px; }
.model-actions { display: flex; gap: 8px; flex-wrap: wrap; }
button { font: inherit; font-size: 13px; cursor: pointer; border-radius: 7px; padding: 9px 13px; }
button:disabled { opacity: .45; cursor: not-allowed; }
.secondary { border: 1px solid var(--td-component-border, #d7dfd8); background: var(--td-bg-color-container, white); color: inherit; }.primary { color: white; background: #07865b; border: 1px solid #07865b; }.text-button { background: transparent; color: #07865b; border: 0; margin-left: auto; }
.model-status { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; background: var(--td-bg-color-container, white); border: 1px solid var(--td-component-border, #e3e8e4); border-radius: 10px; padding: 10px 16px; font-size: 13px; margin-bottom: 18px; }.status-dot, .changed-dot { width: 7px; height: 7px; background: #13986a; border-radius: 50%; display: inline-block; }.status-dot.warning { background: #d27d15; }.changed-dot { margin-left: auto; background: #d27d15; }
.model-layout { display: grid; grid-template-columns: 190px minmax(280px, 1fr) 215px; gap: 18px; align-items: start; }.model-nav { background: var(--td-bg-color-container, white); border-radius: 12px; padding: 14px 10px; border: 1px solid var(--td-component-border, #e3e8e4); }.model-nav label { font-size: 12px; padding: 0 6px; }.model-nav input { width: 100%; box-sizing: border-box; margin: 8px 0 14px; border: 1px solid var(--td-component-border, #d7dfd8); background: transparent; color: inherit; border-radius: 7px; padding: 8px; font-size: 14px; }.model-nav button { display: flex; gap: 5px; align-items: center; width: 100%; text-align: left; border: 0; background: transparent; color: inherit; margin: 2px 0; padding: 9px 10px; }.model-nav button[aria-current=page] { background: #e8f4ed; color: #087450; font-weight: 600; }.model-nav-group h2 { color: var(--td-text-color-secondary, #66736b); font-size: 11px; font-weight: 600; margin: 16px 10px 5px; }
.model-editor { background: var(--td-bg-color-container, white); padding: 24px; border: 1px solid var(--td-component-border, #e3e8e4); border-radius: 12px; min-width: 0; }.model-editor h2 small { color: var(--td-text-color-secondary, #68716b); font-size: 12px; font-weight: normal; }.model-description { margin-bottom: 24px; }.model-editor fieldset { padding: 0; border: 0; min-width: 0; }.model-help { padding: 17px 8px; font-size: 13px; color: var(--td-text-color-secondary, #66736b); }.model-help h2 { font-size: 14px; color: var(--td-text-color-primary, #24392c); }.model-help ul { padding-left: 18px; line-height: 1.8; }
.editor-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }.wand-button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; margin-top: -3px; padding: 4px; border: 0; background: transparent; color: var(--td-text-color-placeholder, #86918a); }.wand-button:hover { color: #07865b; background: #edf5f0; }.assistant-input { display: block; width: 100%; box-sizing: border-box; resize: vertical; min-height: 110px; padding: 11px 12px; border: 1px solid var(--td-component-border, #d7dfd8); border-radius: 7px; font: inherit; font-size: 14px; line-height: 1.65; color: inherit; background: var(--td-bg-color-container, white); }.assistant-input:focus { outline: 2px solid #07865b; outline-offset: 1px; }.assistant-error { color: #9b3425; font-size: 13px; margin-bottom: 0; }
.model-message { padding: 12px 16px; background: var(--td-bg-color-container, #fff); border-radius: 8px; margin: 12px 0; font-size: 14px; }.error { background: #fff1ed; color: #9b3425; }.success { background: #eaf7ef; color: #186d46; }.model-empty { padding: 50px; text-align: center; }.relation-card { padding: 15px; border: 1px solid var(--td-component-border, #e3e8e4); border-radius: 9px; margin: 10px 0; }.relation-card div { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }.relation-verb { color: #17865e; font-size: 13px; }.relation-card p { color: var(--td-text-color-secondary, #66736b); font-size: 12px; margin-bottom: 0; }.history-entry { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 1px solid var(--td-component-border, #e3e8e4); padding: 18px 0; }.history-entry p { margin: 6px 0; font-size: 13px; }.history-entry small { font-size: 11px; overflow-wrap: anywhere; }
button:focus-visible, input:focus-visible { outline: 2px solid #07865b; outline-offset: 2px; }
.change-confirm { max-height: 320px; overflow: auto; font-size: 13px; line-height: 1.8; }
@media (max-width: 1200px) { .model-layout { grid-template-columns: 180px minmax(280px, 1fr); }.model-help { grid-column: 1 / -1; } }
@media (max-width: 760px) { .knowledge-model { padding: 18px 12px; }.model-layout { display: block; }.model-nav { margin-bottom: 15px; max-height: 220px; overflow: auto; }.model-editor { padding: 18px 15px; }.model-actions { width: 100%; } }
</style>
