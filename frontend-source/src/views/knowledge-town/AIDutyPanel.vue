<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  dutyAutomationLabel, dutyExecutionLabel, loadDuties, loadDutyReport,
  type DutiesResponse, type DutyExecution, type DutyJob, type DutyReport,
} from './ai-duty-api'

const props = withDefaults(defineProps<{
  focusJob?: 'ai' | 'automation-7' | 'all'
  visible?: boolean
}>(), { focusJob: 'ai', visible: true })
const emit = defineEmits<{ close: [] }>()

const snapshot = ref<DutiesResponse | null>(null)
const loading = ref(true), refreshing = ref(false), readError = ref('')
const selectedJobId = ref<string>(props.focusJob === 'all' ? 'ai' : props.focusJob)
const reportId = ref(''), report = ref<DutyReport | null>(null)
const reportOpen = ref(false), reportLoading = ref(false), reportError = ref('')
const reportBackButton = ref<HTMLButtonElement>(), latestReportButton = ref<HTMLButtonElement>(), closeButton = ref<HTMLButtonElement>()
let dead = false, requesting = false, reportGeneration = 0
let refreshTimer: ReturnType<typeof setInterval> | undefined

const jobs = computed(() => snapshot.value?.jobs || [])
const selectedJob = computed(() => jobs.value.find(job => job.id === selectedJobId.value))
const displayExecution = computed<DutyExecution>(() => {
  if (readError.value || !selectedJob.value) {
    return { status: 'unknown', started_at: null, finished_at: null, verified_at: null,
      error: null, basis: 'ui_status_read_unavailable' }
  }
  return selectedJob.value.execution
})
const lastConfirmedExecution = computed(() => {
  const job = selectedJob.value
  if (!job || displayExecution.value.status !== 'unknown') return null
  if (job.last_verified_execution) return job.last_verified_execution
  return readError.value && ['completed', 'interrupted', 'failed'].includes(job.execution.status)
    ? job.execution : null
})
const reportChoices = computed(() => {
  const output = selectedJob.value?.output
  if (!output) return []
  const rows = [output.latest, ...(output.reports || [])].filter(row => row !== null)
  return [...new Map(rows.map(row => [row.id, row])).values()]
})
const selectedReport = computed(() => reportChoices.value.find(row => row.id === reportId.value))
const executionError = computed(() => errorText(displayExecution.value.error))

function message(error: unknown, fallback: string): string {
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message : fallback
}
function errorText(error: DutyExecution['error'] | undefined): string {
  return typeof error === 'string' ? error : error?.message || ''
}
function dateTime(value: string | null | undefined): string {
  if (!value) return '尚未确认'
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '尚未确认' : date.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', hour12: false,
  })
}
function jobLabel(job: DutyJob): string {
  return job.id === 'ai' ? '赛事与机会' : '其他工作 · 痛点雷达'
}
function basisLabel(value: string): string {
  if (value === 'ui_status_read_unavailable') return '本次未能读取最新状态，当前执行情况尚未确认。'
  const evidence = value.split('+')
  if (evidence.includes('native_task_started') && evidence.includes('native_task_complete')) {
    return evidence.includes('automation_heartbeat')
      ? '已匹配这项自动任务的开始、结束与触发记录。' : '已匹配这项自动任务的开始与结束记录。'
  }
  if (evidence.includes('native_task_started')) return '已匹配这项自动任务的开始记录，结束情况另行核对。'
  return /[\u4e00-\u9fff]/.test(value) ? value : '核对依据尚未确认，请结合时间与提示判断。'
}
function scanLabel(job: DutyJob): string {
  const radar = job.radar
  if (!radar) return '以原报告记载的范围为准'
  if (radar.scan_status_label) return radar.scan_status_label
  if (radar.scan_status.startsWith('partial')) return '部分核验'
  return '范围以扫描账本为准'
}
function safeLocator(value: string): string | undefined {
  try {
    const url = new URL(value)
    // Accept only the two local library surfaces used by radar receipts.
    if (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)
      && ['18081', '18181'].includes(url.port) && url.pathname.startsWith('/platform/knowledge-bases/')
      && !url.username && !url.password) return url.href
  } catch { /* Missing or malformed source links remain unavailable. */ }
  return undefined
}
function syncReportChoice(): void {
  if (!reportChoices.value.some(row => row.id === reportId.value)) {
    reportId.value = selectedJob.value?.output.latest?.id || reportChoices.value[0]?.id || ''
  }
}
async function refresh(silent = false): Promise<void> {
  if (dead || !props.visible || requesting || (silent && document.hidden)) return
  requesting = true
  if (!silent) refreshing.value = snapshot.value !== null
  try {
    const next = await loadDuties()
    if (dead || !props.visible) return
    snapshot.value = next
    readError.value = ''
    if (!next.jobs.some(job => job.id === selectedJobId.value)) {
      selectedJobId.value = next.jobs.find(job => job.id === 'ai')?.id || next.jobs[0]?.id || 'ai'
    }
    syncReportChoice()
  } catch (error) {
    if (!dead) readError.value = message(error, '工作记录暂时未能读取。')
  } finally {
    requesting = false
    if (!dead) { loading.value = false; refreshing.value = false }
  }
}
function selectJob(id: string): void {
  if (selectedJobId.value === id) return
  reportGeneration++
  selectedJobId.value = id
  reportOpen.value = false
  reportLoading.value = false
  report.value = null
  reportError.value = ''
  reportId.value = ''
  syncReportChoice()
}
function returnToWork(): void {
  reportGeneration++
  reportOpen.value = false
  reportLoading.value = false
  reportError.value = ''
  void nextTick(() => {
    if (!dead && props.visible) (latestReportButton.value || closeButton.value)?.focus()
  })
}
async function openReport(id = reportId.value): Promise<void> {
  const job = selectedJob.value
  if (!job || !id) return
  reportId.value = id
  const generation = ++reportGeneration
  reportOpen.value = true
  reportLoading.value = true
  reportError.value = ''
  report.value = null
  try {
    await nextTick()
    if (dead || !props.visible || generation !== reportGeneration) return
    reportBackButton.value?.focus()
    const result = await loadDutyReport(job.id, id)
    if (!dead && props.visible && generation === reportGeneration) report.value = result
  } catch (error) {
    if (!dead && generation === reportGeneration) reportError.value = message(error, '原报告暂时未能读取。')
  } finally {
    if (!dead && generation === reportGeneration) reportLoading.value = false
  }
}

watch(() => props.focusJob, value => selectJob(value === 'all' ? 'ai' : value))
watch(() => props.visible, visible => { if (visible) void refresh(true) })
onMounted(() => {
  void refresh()
  refreshTimer = setInterval(() => void refresh(true), 30000)
})
onUnmounted(() => { dead = true; reportGeneration++; clearInterval(refreshTimer) })
</script>

<template>
  <section class="duty-panel" aria-label="情报员工作台" @keydown.esc.stop="emit('close')">
    <header class="duty-header">
      <div><p class="duty-kicker">机会集市 · 工作与报告</p><h2>情报员工作台</h2></div>
      <div class="header-actions">
        <button :disabled="loading || refreshing" @click="refresh()">{{ refreshing ? '正在核对…' : '刷新状态' }}</button>
        <button ref="closeButton" aria-label="返回机会集市" @click="emit('close')">关闭</button>
      </div>
    </header>
    <nav v-if="jobs.length > 1" class="duty-tabs" aria-label="工作记录">
      <button v-for="job in jobs" :key="job.id" :aria-pressed="selectedJobId === job.id"
        :class="{ active: selectedJobId === job.id }" @click="selectJob(job.id)">{{ jobLabel(job) }}</button>
    </nav>
    <div class="duty-scroll">
      <p v-if="loading" class="empty-state" role="status">正在读取工作记录…</p>
      <p v-if="readError" class="warning" role="alert">{{ readError }}<span v-if="snapshot"> 本次未能核对最新状态，以下保留上次读取的记录。</span></p>
      <template v-if="selectedJob">
        <template v-if="reportOpen">
          <div class="report-navigation"><button ref="reportBackButton" @click="returnToWork">← 返回工作记录</button><button :disabled="reportLoading" @click="openReport()">重读原报告</button></div>
          <p v-if="reportLoading" class="empty-state" role="status">正在读取原报告…</p>
          <p v-if="reportError" class="warning" role="alert">{{ reportError }}</p>
          <article v-if="report" class="report-paper">
            <p class="report-meta">{{ report.source?.label || '本机原报告' }} · 更新于 {{ dateTime(report.updated_at) }}</p>
            <h3>{{ report.title }}</h3>
            <div class="report-original">{{ report.content }}</div>
          </article>
        </template>
        <template v-else>
          <h3 class="job-heading">{{ selectedJob.name }}</h3>
          <p v-if="selectedJob.id !== 'ai'" class="scope-note">痛点雷达提供外部观察；这里可查看运行记录和资料原件。</p>
          <section class="work-card" aria-label="计划与真实执行">
            <div class="status-row"><b>{{ readError ? '上次读取 · ' : '' }}{{ dutyAutomationLabel(selectedJob.automation) }}</b><span>{{ selectedJob.automation.schedule_label || '周期尚未确认' }}</span></div>
            <p class="execution-status" :class="displayExecution.status">{{ dutyExecutionLabel(displayExecution.status) }}</p>
            <dl class="work-details">
              <div><dt>{{ readError ? '下次计划（上次读取）' : '下次计划' }}</dt><dd>{{ dateTime(selectedJob.automation.next_run_at) }}</dd></div>
              <div><dt>执行开始</dt><dd>{{ dateTime(displayExecution.started_at) }}</dd></div>
              <div><dt>执行结束</dt><dd>{{ dateTime(displayExecution.finished_at) }}</dd></div>
              <div><dt>状态核对</dt><dd>{{ dateTime(displayExecution.verified_at) }}</dd></div>
            </dl>
            <p class="evidence-note">计划启用表示会按周期触发；是否执行、报告是否更新及扫描范围分别核对。</p>
            <p v-if="displayExecution.basis" class="basis">依据：{{ basisLabel(displayExecution.basis) }}</p>
            <p v-if="executionError" class="warning">{{ executionError }}</p>
            <p v-if="lastConfirmedExecution" class="retained-status">
              最近一次确认：{{ dutyExecutionLabel(lastConfirmedExecution.status) }}，核对时间 {{ dateTime(lastConfirmedExecution.verified_at) }}。这条旧记录不能说明现在的执行状态。
            </p>
          </section>
          <section class="work-card" aria-label="报告入口">
            <h4>最近报告</h4>
            <template v-if="selectedJob.output.latest">
              <p class="latest-title">{{ selectedJob.output.latest.title }}</p>
              <p class="report-meta">报告日期 {{ selectedJob.output.latest.date || '尚未确认' }} · 更新于 {{ dateTime(selectedJob.output.latest.updated_at) }}</p>
              <button ref="latestReportButton" class="primary" @click="openReport(selectedJob.output.latest.id)">打开原报告</button>
            </template>
            <p v-else class="scope-note">尚未取得报告入口。执行状态与报告是否存在分别显示。</p>
            <p v-if="selectedJob.output.status === 'partial'" class="warning">结果读取不完整，已取得的报告仍可查看。</p>
            <div v-if="reportChoices.length" class="report-picker">
              <label>报告记录<select v-model="reportId" aria-label="选择报告"><option v-for="item in reportChoices" :key="item.id" :value="item.id">{{ item.date ? `${item.date} · ` : '' }}{{ item.title }}</option></select></label>
              <button :disabled="!selectedReport" @click="openReport()">查看</button>
            </div>
            <div v-if="selectedJob.output.sections?.length" class="report-sections"><p>最新报告包含</p><span v-for="section in selectedJob.output.sections" :key="section.id">{{ section.title }}</span></div>
          </section>
          <section v-if="selectedJob.radar" class="work-card" aria-label="痛点雷达扫描范围">
            <h4>扫描账本 · {{ scanLabel(selectedJob) }}</h4>
            <dl class="work-details">
              <div><dt>最近尝试</dt><dd>{{ dateTime(selectedJob.radar.last_attempt_date) }}</dd></div>
              <div><dt>最近完整扫描</dt><dd>{{ dateTime(selectedJob.radar.last_full_scan_date) }}</dd></div>
              <div><dt>最近部分扫描</dt><dd>{{ dateTime(selectedJob.radar.last_partial_scan_date) }}</dd></div>
            </dl>
            <p class="evidence-note">下列记录保留在原版知识库，尚未自动迁入新版。解析完成和检索核对不代表当天完成全量扫描。</p>
            <ul class="radar-records"><li v-for="record in selectedJob.radar.records" :key="record.record_key || record.knowledge_id">
              <b>{{ record.title }}</b>
              <span>{{ record.parse_status === 'completed' ? '原件解析完成' : record.parse_status === 'draft' ? '原件为草稿' : '解析状态待核对' }} · {{ record.search_verified === true ? '检索已核对' : '检索尚未核对' }}</span>
              <a v-if="safeLocator(record.locator)" :href="safeLocator(record.locator)" target="_blank" rel="noopener noreferrer">打开资料原件 ↗</a>
              <small v-else>原件入口暂未确认</small>
            </li></ul>
          </section>
          <p v-if="selectedJob.result_sync?.label" class="sync-note">结果位置：{{ selectedJob.result_sync.label }}</p>
          <ul v-if="selectedJob.warnings?.length" class="warnings" aria-label="需要留意的情况"><li v-for="(warning, index) in selectedJob.warnings" :key="index">{{ warning }}</li></ul>
        </template>
      </template>
      <p v-else-if="!loading && !readError" class="empty-state">尚未找到这项工作的记录，请刷新后再看。</p>
    </div>
    <footer v-if="snapshot" class="duty-footer">{{ readError ? '上次读取于' : '记录读取于' }} {{ dateTime(snapshot.checked_at) }} · 窗口显示时每 30 秒核对状态</footer>
  </section>
</template>

<style scoped>
.duty-panel{--duty-ink:#526045;--duty-green:#6b846b;--duty-wood:#957b55;display:flex;flex-direction:column;min-height:0;min-width:0;height:100%;max-height:calc(100dvh - 120px);overflow:hidden;background:#fffaf0;color:var(--duty-ink);font-family:'Microsoft YaHei','PingFang SC',sans-serif;font-size:14px;line-height:1.7;border:1px solid #ded7c2;border-radius:12px;box-sizing:border-box}
.duty-header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:17px 18px 13px;border-bottom:1px solid #e6dfcc;flex:none}.duty-kicker{margin:0 0 3px;font-size:13px;color:#8f805e}.duty-header h2{font-size:21px;line-height:1.4;margin:0}.header-actions{display:flex;gap:7px;flex-wrap:wrap;justify-content:flex-end}button,select{font:inherit;font-size:14px;color:inherit;border:1px solid #dcd6c3;border-radius:7px;background:#fffdf6;padding:7px 11px;cursor:pointer}button:hover{background:#f0ead8}button:disabled{cursor:default;opacity:.55}button:focus-visible,select:focus-visible,a:focus-visible{outline:3px solid #7fa89a;outline-offset:2px}.primary{background:var(--duty-green);color:#fff9e6;border-color:#627e62}.primary:hover{background:#5d795d}.duty-tabs{display:flex;gap:7px;padding:12px 18px 0;flex:none;flex-wrap:wrap}.duty-tabs button.active{background:#e8eddd;border-color:#8b9c78;color:#536b4f}.duty-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:16px 18px 20px;overflow-wrap:anywhere}.job-heading{font-size:18px;line-height:1.55;margin:0 0 10px}.work-card{border:1px solid #e1dcc7;border-radius:9px;padding:14px;margin:14px 0;background:#fffdf6}.work-card h4{font-size:16px;margin:0 0 10px}.status-row{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}.status-row b{color:#647b58}.status-row span{color:#867957;font-size:13px}.execution-status{font-size:17px;font-weight:700;margin:12px 0}.execution-status.running{color:#6e7850}.execution-status.failed,.execution-status.interrupted{color:#946447}.execution-status.unknown{color:#82795f}.work-details{margin:10px 0}.work-details>div{display:grid;grid-template-columns:106px minmax(0,1fr);gap:10px;margin:6px 0}.work-details dt{font-size:13px;color:#8e856c}.work-details dd{margin:0;font-size:14px;font-variant-numeric:tabular-nums}.basis,.evidence-note,.scope-note,.retained-status,.sync-note{font-size:13px;line-height:1.8;margin:10px 0}.basis{color:#81836c}.evidence-note{padding-top:10px;border-top:1px solid #ece6d4;color:#8b8167}.scope-note{color:#847b61}.retained-status{padding:10px;background:#f4f0df;border-radius:7px}.latest-title{font-size:16px;font-weight:600;margin:5px 0}.report-meta{font-size:13px;color:#8e856c;margin:6px 0 12px}.report-picker{display:flex;gap:9px;align-items:flex-end;margin-top:17px}.report-picker label{display:flex;flex:1;min-width:0;flex-direction:column;gap:5px;font-size:13px}.report-picker select{width:100%;min-width:0;max-width:100%;text-overflow:ellipsis}.report-sections{margin-top:16px}.report-sections p{margin:0 0 7px;font-size:13px;color:#8e856c}.report-sections span{display:inline-block;margin:0 6px 6px 0;border:1px solid #e6decb;background:#f5f0df;padding:3px 8px;border-radius:5px;font-size:13px}.warning,.warnings{padding:11px 13px;background:#faf0d8;border:1px solid #e9d7b8;border-radius:7px;font-size:13px;line-height:1.8;color:#85673e}.warnings{padding-left:29px}.warnings li+li{margin-top:7px}.empty-state{padding:18px 0;font-size:14px;color:#84836c}.radar-records{list-style:none;margin:12px 0 0;padding:0}.radar-records li{display:flex;flex-direction:column;gap:5px;padding:12px 0;border-top:1px solid #e7e1cf}.radar-records b{font-size:14px}.radar-records span,.radar-records small{font-size:13px;color:#8e856c}.radar-records a{font-size:14px;color:#627a56;text-decoration:underline;text-underline-offset:3px;align-self:flex-start}.report-navigation{display:flex;justify-content:space-between;gap:9px;flex-wrap:wrap;margin-bottom:15px}.report-paper{padding:16px;border:1px solid #e3dcc4;border-radius:8px;background:#fffdf7}.report-paper h3{font-size:19px;line-height:1.6;margin:10px 0 18px}.report-original{white-space:pre-wrap;font-size:15px;line-height:1.95;overflow-wrap:anywhere;tab-size:2}.duty-footer{flex:none;border-top:1px solid #e6dfcc;padding:9px 18px;font-size:13px;color:#8a846c;background:#f5f1e5}
@media(max-width:600px){.duty-header{align-items:flex-start;flex-wrap:wrap;padding:14px}.duty-header h2{font-size:19px}.duty-tabs{padding-left:14px;padding-right:14px}.duty-scroll{padding:13px 14px 17px}.work-card,.report-paper{padding:12px}.work-details>div{grid-template-columns:94px minmax(0,1fr);gap:7px}.report-picker{flex-wrap:wrap}.report-picker label{flex-basis:100%}.duty-footer{padding:9px 14px}}
</style>
