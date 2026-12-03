import { get } from '@/utils/request'

export interface DutyExecution {
  status: 'completed' | 'running' | 'interrupted' | 'failed' | 'unknown' | string
  started_at: string | null
  finished_at: string | null
  verified_at: string | null
  error: { code?: string; message: string } | string | null
  basis: string
}

export interface DutyReportEntry {
  id: string
  title: string
  date: string | null
  updated_at: string | null
}

export interface DutyRadar {
  last_attempt_date: string | null
  last_full_scan_date: string | null
  last_partial_scan_date: string | null
  scan_status: string
  scan_status_label?: string
  knowledge_base_id?: string
  knowledge_environment?: string
  records: {
    title: string
    knowledge_id: string
    parse_status: string
    search_verified: boolean
    record_key: string
    locator: string
  }[]
}

export interface DutyJob {
  id: string
  name: string
  thread: { id: string; title: string } | null
  automation: {
    status: string
    enabled?: boolean | null
    schedule_label: string
    next_run_at: string | null
  }
  execution: DutyExecution
  last_verified_execution?: DutyExecution | null
  output: {
    status?: 'available' | 'unavailable' | 'partial' | string
    latest: DutyReportEntry | null
    reports: DutyReportEntry[]
    sections?: { id: string; title: string; kind: 'scan_section' }[]
  }
  radar?: DutyRadar
  result_sync: { mode: string; label: string }
  warnings: string[]
}

export interface DutiesResponse {
  checked_at: string
  jobs: DutyJob[]
}

export interface DutyReport {
  job_id?: string
  report_id?: string
  title: string
  content: string
  updated_at: string | null
  date?: string | null
  source?: { kind: 'local_report' | 'radar_state' | string; label: string }
  radar?: DutyRadar
  sources?: unknown[]
}

interface DutyReply<T> {
  success: boolean
  data: T
  message?: string
}

const base = '/api/v1/knowledge-model/duties'

export async function loadDuties(): Promise<DutiesResponse> {
  const reply = await get<DutyReply<DutiesResponse>>(base)
  if (reply.success !== true || !reply.data || !Array.isArray(reply.data.jobs)) {
    throw new Error(reply.message || '尚未取得可核对的工作记录。')
  }
  return reply.data
}

export async function loadDutyReport(jobId: string, reportId: string): Promise<DutyReport> {
  const reply = await get<DutyReply<DutyReport>>(
    `${base}/${encodeURIComponent(jobId)}/reports/${encodeURIComponent(reportId)}`,
  )
  if (reply.success !== true || !reply.data || typeof reply.data.content !== 'string') {
    throw new Error(reply.message || '原报告暂时未能读取。')
  }
  return reply.data
}

export function dutyExecutionLabel(status: string): string {
  return ({
    completed: '最近任务已完成',
    running: '最近任务进行中',
    interrupted: '最近任务已中断',
    failed: '最近任务执行失败',
    unknown: '执行状态未确认',
  } as Record<string, string>)[status] || '执行状态未确认'
}

export function dutyAutomationLabel(automation: DutyJob['automation']): string {
  if (automation.enabled === true) return '计划已启用'
  if (automation.enabled === false) return '计划已暂停'
  const status = automation.status.toUpperCase()
  if (status === 'ACTIVE') return '计划已启用'
  if (status === 'PAUSED') return '计划已暂停'
  return '计划状态未确认'
}
