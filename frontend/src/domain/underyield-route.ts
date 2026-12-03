/**
 * 欠产核查路线领域引擎（收割测产 → 田间巡检接续）。
 *
 * 业务约定（来自现场核查流程）：
 * 1. 欠产筛选只比较「同一茬」且确有理论亩产的测产记录；理论亩产缺失的记录
 *    （如南垄尚未填理论值）不参与比较，只在排除清单中留痕。
 * 2. 欠产线取同茬理论亩产：实际亩产低于理论值即在线的欠产一侧。
 *    同一份称重的原始值与校秤后补报值可能分处线两侧（北垄 420 < 450 < 470）。
 * 3. 辨认一条结果以「原样方」为准（样方编号 → 称重单号 → 登记编号）；
 *    同一原样方/同一笔称重的重复上传合并为一个待查点。
 * 4. 补记不覆盖原过磅依据：修订链保留补记前数值与过磅单，重开可看出候选变化。
 * 5. 路线被领班领取（已经接手）后到达的迟到修订，在田间巡检「准备开工」时
 *    做交接核对：跨线修订必须由领班选择「按修订交接销项/改基线」或
 *    「确认仍按领取时依据开工」，系统不静默替换称重记录。
 */
import type { EntryRow, WeighingBasis, WeighingRevision } from '@/data/types'

export const ROUTE_STATUSES = ['待领取', '已领取', '进行中', '已完成', '已关闭'] as const
export type RouteStatus = (typeof ROUTE_STATUSES)[number]

export type YieldSide = 'under' | 'on-line' | 'above' | 'unknown'
export type HandoffDecision = 'pending' | 'adopt-revision' | 'keep-claimed'
export type PointDisposition =
  | 'ready'
  | 'unchanged-ready'
  | 'crossed-closed'
  | 'rebased-ready'
  | 'proceed-claimed'
  | 'missing'

/** 欠产筛选条件：地块、茬口、已确认亩产区间（默认只取已确认记录）。 */
export interface UnderYieldFilter {
  plot: string
  stubble: string
  yieldMin: string
  yieldMax: string
  confirmedOnly: boolean
}

export const DEFAULT_FILTER: UnderYieldFilter = {
  plot: '',
  stubble: '',
  yieldMin: '',
  yieldMax: '',
  confirmedOnly: true,
}

export type ExclusionCode =
  | 'PLOT_MISMATCH'
  | 'STUBBLE_MISMATCH'
  | 'NOT_CONFIRMED'
  | 'MISSING_THEORETICAL'
  | 'INVALID_THEORETICAL'
  | 'MISSING_ACTUAL'
  | 'INVALID_ACTUAL'
  | 'YIELD_RANGE'

export interface ExcludedRecord {
  identityKey: string
  harvestId: number
  sourceIds: number[]
  plot: string
  stubble: string
  quadrat: string
  recordNo: string
  status: string
  actual: number | null
  theoretical: number | null
  codes: ExclusionCode[]
  reasons: string[]
}

export interface DuplicateMerge {
  identityKey: string
  plot: string
  quadrat: string
  keptHarvestId: number
  mergedIds: number[]
  count: number
}

/** 一条可生成核查路线的欠产候选样点（每个原样方至多一条）。 */
export interface UnderYieldCandidate {
  identityKey: string
  sampleKey: string
  harvestId: number
  sourceIds: number[]
  plot: string
  stubble: string
  quadrat: string
  recordNo: string
  status: string
  confirmed: boolean
  actual: number
  theoretical: number
  line: number
  /** 欠产线与实际值之差：正值表示低于理论值多少公斤/亩 */
  gap: number
  ratio: number
  side: YieldSide
  underLine: boolean
  revisionCount: number
  changed: boolean
  latestRevision?: WeighingRevision
  weighingNo: string
  source: string
  basis: WeighingBasis | null
  recordedAt: string
  duplicateCount: number
  duplicateMerged: boolean
}

export interface CandidateBundle {
  /** 当前位于欠产线一侧的候选（用于生成路线），按缺口从大到小排序 */
  candidates: UnderYieldCandidate[]
  /** 满足比较前提但当前不在欠产侧的记录（例如补记后已过线） */
  inLine: UnderYieldCandidate[]
  /** 未进入本轮的记录及原因（南垄缺理论值在此留痕） */
  excluded: ExcludedRecord[]
  duplicatesMerged: DuplicateMerge[]
  totalHarvestRows: number
}

export interface RouteWeighingSnapshot {
  actual: number
  theoretical: number
  line: number
  ratio: number
  weighingNo: string
  source: string
  revisionId?: string
  basis: WeighingBasis | null
  recordedAt: string
  operator?: string
  capturedAt: string
}

export interface RoutePoint {
  pointId: string
  order: number
  identityKey: string
  sampleKey: string
  plot: string
  stubble: string
  quadrat: string
  harvestId: number
  sourceIds: number[]
  recordNo: string
  /** 路线当前采用的称重记录（交接后可能切换到修订记录） */
  adopted: RouteWeighingSnapshot
  /** 领取核查时锁定的过磅依据快照 */
  claimed: RouteWeighingSnapshot
  handoffDecision: HandoffDecision
  handoffOperator?: string
  handoffAt?: string
  handoffNote?: string
  disposition: PointDisposition
}

export interface RouteEvent {
  id: string
  at: string
  type: string
  message: string
  operator?: string
}

export interface UnderYieldRoute {
  id: string
  name: string
  status: RouteStatus
  filter: UnderYieldFilter
  createdAt: string
  createdBy: string
  claimedAt?: string
  foreman?: string
  startedAt?: string
  finishedAt?: string
  points: RoutePoint[]
  excluded: ExcludedRecord[]
  events: RouteEvent[]
}

export interface PointHandoff {
  pointId: string
  identityKey: string
  plot: string
  stubble: string
  quadrat: string
  harvestId: number
  claimedActual: number
  claimedLine: number
  adoptedActual: number
  currentActual: number | null
  currentTheoretical: number | null
  currentLine: number | null
  revisionCount: number
  latestRevision?: WeighingRevision
  changedFromClaim: boolean
  sideAtClaim: YieldSide
  sideNow: YieldSide
  crossedLine: boolean
  decision: HandoffDecision
  disposition: PointDisposition
  startable: boolean
  recommendation: 'adopt-revision' | 'keep-claimed' | 'none'
  message: string
}

export interface StartCheck {
  routeId: string
  checkedAt: string
  routeStatus: RouteStatus
  canStart: boolean
  pendingHandoffCount: number
  startablePointCount: number
  closedPointCount: number
  blocking: string[]
  points: PointHandoff[]
  headline: string
}

/* ------------------------------------------------------------------ */
/* 基础解析与身份                                                      */
/* ------------------------------------------------------------------ */

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const cleaned = String(value).replace(/[^\d.\-]/g, '')
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null
  const n = parseFloat(cleaned)
  return Number.isFinite(n) ? n : null
}

export function trimText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

/** 原样方编号（辨认一条结果的首选身份）。 */
export function quadratOf(row: EntryRow): string {
  return trimText(row['样方编号'])
}

/** 同一笔称重的称重单号（过磅单身份）。 */
export function weighingNoOf(row: EntryRow): string {
  return trimText(row['称重单号']) || trimText(row.weighingBasis?.weighingNo)
}

/**
 * 结果身份键：优先原样方，其次称重单号，最后登记编号。
 * 重复上传同一笔称重时这些键相同，候选只保留一个待查点。
 */
export function identityKeyOf(row: EntryRow): string {
  const quadrat = quadratOf(row)
  if (quadrat) return `quadrat:${quadrat}`
  const weighingNo = weighingNoOf(row)
  if (weighingNo) return `weighing:${weighingNo}`
  return `record:${trimText(row['登记编号']) || `id:${String(row.id)}`}`
}

export function distinctFieldValues(rows: EntryRow[], field: string): string[] {
  const values = new Set<string>()
  for (const row of rows) {
    const v = trimText(row[field])
    if (v) values.add(v)
  }
  return [...values].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
}

/** 读取一条测产记录当前生效的过磅结果（有补记则取链尾最新修订）。 */
export function effectiveWeighing(row: EntryRow): {
  actual: number | null
  theoretical: number | null
  weighingNo: string
  source: string
  revisionId?: string
  revision?: WeighingRevision
  basis: WeighingBasis | null
  recordedAt: string
  operator: string
  revisionCount: number
} {
  const revisions = Array.isArray(row.weighingRevisions) ? row.weighingRevisions : []
  const latest = revisions.length ? revisions[revisions.length - 1] : undefined
  const actual = latest ? latest.reportedActual : toNumber(row['实际亩产'])
  const theoretical = toNumber(row['理论亩产'])
  return {
    actual,
    theoretical,
    weighingNo:
      latest?.weighingNo?.trim() ||
      weighingNoOf(row) ||
      trimText(row['登记编号']),
    source: latest ? latest.kind || '校秤补记' : '原始过磅',
    revisionId: latest?.id,
    revision: latest,
    basis: latest?.basis ?? row.weighingBasis ?? null,
    recordedAt: latest?.at || trimText(row['收割日期']),
    operator: latest?.operator || trimText(row['负责人']),
    revisionCount: revisions.length,
  }
}

/** 欠产线：同一茬确有的理论亩产。 */
export function lineValue(theoretical: number | null): number | null {
  return theoretical !== null && theoretical > 0 ? theoretical : null
}

export function sideOf(actual: number | null, line: number | null): YieldSide {
  if (actual === null || line === null) return 'unknown'
  if (actual < line - 1e-9) return 'under'
  if (actual > line + 1e-9) return 'above'
  return 'on-line'
}

export function sideLabel(side: YieldSide): string {
  switch (side) {
    case 'under':
      return '欠产线一侧（低于理论值）'
    case 'on-line':
      return '正好在线上'
    case 'above':
      return '线另一侧（达到/超过理论值）'
    default:
      return '无法比较'
  }
}

export function formatKg(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, '')
}

/* ------------------------------------------------------------------ */
/* 筛选、去重与候选                                                    */
/* ------------------------------------------------------------------ */

interface RowEvaluation {
  row: EntryRow
  ew: ReturnType<typeof effectiveWeighing>
  plot: string
  stubble: string
  quadrat: string
  codes: ExclusionCode[]
  reasons: string[]
}

function evaluateRow(row: EntryRow, filter: UnderYieldFilter): RowEvaluation {
  const ew = effectiveWeighing(row)
  const plot = trimText(row['地块编号'])
  const stubble = trimText(row['茬口'])
  const quadrat = quadratOf(row)
  const codes: ExclusionCode[] = []
  const reasons: string[] = []

  const plotFilter = filter.plot.trim()
  if (plotFilter && plot !== plotFilter) {
    codes.push('PLOT_MISMATCH')
    reasons.push(`地块「${plot || '未填写'}」不在筛选地块「${plotFilter}」内`)
  }
  const stubbleFilter = filter.stubble.trim()
  if (stubbleFilter && stubble !== stubbleFilter) {
    codes.push('STUBBLE_MISMATCH')
    reasons.push(`茬口「${stubble || '未填写'}」不是筛选茬口「${stubbleFilter}」`)
  }
  if (filter.confirmedOnly && row.status !== '已确认') {
    codes.push('NOT_CONFIRMED')
    reasons.push(`记录状态为「${row.status || '未知'}」，不是已确认亩产`)
  }

  const theory = ew.theoretical
  if (theory === null || trimText(row['理论亩产']) === '') {
    codes.push('MISSING_THEORETICAL')
    reasons.push('未填写同茬理论亩产，缺少比较基准，不参与欠产筛选')
  } else if (theory <= 0) {
    codes.push('INVALID_THEORETICAL')
    reasons.push(`同茬理论亩产「${formatKg(theory)}」需为大于 0 的数字`)
  }

  if (ew.actual === null) {
    codes.push('MISSING_ACTUAL')
    reasons.push('缺少已确认的实际亩产')
  } else if (ew.actual < 0) {
    codes.push('INVALID_ACTUAL')
    reasons.push(`实际亩产「${formatKg(ew.actual)}」不能为负数`)
  }

  const min = toNumber(filter.yieldMin)
  const max = toNumber(filter.yieldMax)
  if (ew.actual !== null) {
    if (min !== null && ew.actual < min) {
      codes.push('YIELD_RANGE')
      reasons.push(`已确认亩产 ${formatKg(ew.actual)} 低于筛选下限 ${formatKg(min)}`)
    }
    if (max !== null && ew.actual > max) {
      codes.push('YIELD_RANGE')
      reasons.push(`已确认亩产 ${formatKg(ew.actual)} 高于筛选上限 ${formatKg(max)}`)
    }
  }

  return { row, ew, plot, stubble, quadrat, codes, reasons }
}

/** 同一身份组里保留信息最全（修订最多）或最新上传的一行作为代表。 */
function pickRepresentative(group: EntryRow[]): EntryRow {
  return [...group].sort((a, b) => {
    const revA = Array.isArray(a.weighingRevisions) ? a.weighingRevisions.length : 0
    const revB = Array.isArray(b.weighingRevisions) ? b.weighingRevisions.length : 0
    if (revB !== revA) return revB - revA
    return Number(b.id) - Number(a.id)
  })[0]
}

function toCandidate(evalution: RowEvaluation, sourceIds: number[], duplicateCount: number): UnderYieldCandidate {
  const { row, ew, plot, stubble, quadrat } = evalution
  const theoretical = ew.theoretical as number
  const actual = ew.actual as number
  const line = lineValue(theoretical) as number
  const ratio = line > 0 ? actual / line : 0
  return {
    identityKey: identityKeyOf(row),
    sampleKey: identityKeyOf(row),
    harvestId: Number(row.id),
    sourceIds,
    plot: plot || '未填地块',
    stubble: stubble || '未填茬口',
    quadrat: quadrat || weighingNoOf(row) || trimText(row['登记编号']) || `样点-${row.id}`,
    recordNo: trimText(row['登记编号']),
    status: String(row.status),
    confirmed: row.status === '已确认',
    actual,
    theoretical,
    line,
    gap: Math.round((line - actual) * 100) / 100,
    ratio: Math.round(ratio * 1000) / 1000,
    side: sideOf(actual, line),
    underLine: sideOf(actual, line) === 'under',
    revisionCount: ew.revisionCount,
    changed: ew.revisionCount > 0,
    latestRevision: ew.revision,
    weighingNo: ew.weighingNo,
    source: ew.source,
    basis: ew.basis,
    recordedAt: ew.recordedAt,
    duplicateCount,
    duplicateMerged: duplicateCount > 1,
  }
}

/**
 * 按地块 / 茬口 / 已确认亩产筛选欠产样点。
 * 返回欠产候选、当前不欠产但可比较的记录、排除清单与重复合并记录。
 */
export function selectUnderYield(rows: EntryRow[], filter: UnderYieldFilter = DEFAULT_FILTER): CandidateBundle {
  const groups = new Map<string, EntryRow[]>()
  for (const row of rows) {
    const key = identityKeyOf(row)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }

  const candidates: UnderYieldCandidate[] = []
  const inLine: UnderYieldCandidate[] = []
  const excluded: ExcludedRecord[] = []
  const duplicatesMerged: DuplicateMerge[] = []

  for (const [identityKey, group] of groups) {
    const representative = pickRepresentative(group)
    const sourceIds = group.map((r) => Number(r.id))
    const evaluation = evaluateRow(representative, filter)

    if (group.length > 1) {
      duplicatesMerged.push({
        identityKey,
        plot: evaluation.plot,
        quadrat: evaluation.quadrat || evaluation.ew.weighingNo,
        keptHarvestId: Number(representative.id),
        mergedIds: sourceIds,
        count: group.length,
      })
    }

    if (evaluation.codes.length > 0) {
      excluded.push({
        identityKey,
        harvestId: Number(representative.id),
        sourceIds,
        plot: evaluation.plot || '未填地块',
        stubble: evaluation.stubble || '未填茬口',
        quadrat: evaluation.quadrat || evaluation.ew.weighingNo,
        recordNo: trimText(representative['登记编号']),
        status: String(representative.status),
        actual: evaluation.ew.actual,
        theoretical: evaluation.ew.theoretical,
        codes: evaluation.codes,
        reasons: evaluation.reasons,
      })
      continue
    }

    const candidate = toCandidate(evaluation, sourceIds, group.length)
    if (candidate.underLine) candidates.push(candidate)
    else inLine.push(candidate)
  }

  const byGap = (a: UnderYieldCandidate, b: UnderYieldCandidate) =>
    b.gap - a.gap || a.plot.localeCompare(b.plot, 'zh-Hans-CN') || a.quadrat.localeCompare(b.quadrat, 'zh-Hans-CN')
  candidates.sort(byGap)
  inLine.sort((a, b) => a.actual - b.actual)
  excluded.sort((a, b) => a.plot.localeCompare(b.plot, 'zh-Hans-CN') || a.harvestId - b.harvestId)

  return { candidates, inLine, excluded, duplicatesMerged, totalHarvestRows: rows.length }
}

/** 便捷封装：只取欠产候选（路线生成使用）。 */
export function selectUnderYieldCandidates(rows: EntryRow[], filter: UnderYieldFilter = DEFAULT_FILTER): UnderYieldCandidate[] {
  return selectUnderYield(rows, filter).candidates
}

export function filterSummary(filter: UnderYieldFilter): string {
  const parts: string[] = []
  parts.push(`地块=${filter.plot.trim() || '全部'}`)
  parts.push(`茬口=${filter.stubble.trim() || '全部'}`)
  const min = toNumber(filter.yieldMin)
  const max = toNumber(filter.yieldMax)
  parts.push(`已确认亩产=${filter.confirmedOnly ? '仅已确认' : '不限状态'}`)
  if (min !== null || max !== null) parts.push(`区间=${formatKg(min)}~${formatKg(max)}`)
  return parts.join('；')
}

/* ------------------------------------------------------------------ */
/* 路线生成与领取                                                      */
/* ------------------------------------------------------------------ */

let routeSeq = 0
export function makeRouteId(at: string = new Date().toISOString()): string {
  const d = new Date(at)
  const ymd = Number.isNaN(d.getTime())
    ? new Date().toISOString().slice(0, 10).replace(/-/g, '')
    : `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  routeSeq += 1
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase()
  return `UY-${ymd}-${String(routeSeq).padStart(2, '0')}${rand}`
}

export function routeNameFor(filter: UnderYieldFilter, candidates: UnderYieldCandidate[]): string {
  const plots = [...new Set(candidates.map((c) => c.plot))]
  const stubbles = [...new Set(candidates.map((c) => c.stubble))]
  const plotScope = filter.plot.trim() || plots.join('、') || '全部地块'
  const stubbleScope = filter.stubble.trim() || stubbles.join('、') || '全部茬口'
  return `${plotScope}·${stubbleScope}欠产核查路线`
}

function snapshotFromCandidate(c: UnderYieldCandidate, capturedAt: string): RouteWeighingSnapshot {
  return {
    actual: c.actual,
    theoretical: c.theoretical,
    line: c.line,
    ratio: c.ratio,
    weighingNo: c.weighingNo,
    source: c.source,
    revisionId: c.latestRevision?.id,
    basis: c.basis ? JSON.parse(JSON.stringify(c.basis)) : null,
    recordedAt: c.recordedAt,
    operator: undefined,
    capturedAt,
  }
}

export interface CreateRouteInput {
  filter: UnderYieldFilter
  bundle: CandidateBundle
  selectedKeys?: string[]
  operator?: string
  at?: string
  id?: string
  name?: string
}

export function createRoute(input: CreateRouteInput): UnderYieldRoute {
  const at = input.at ?? new Date().toISOString()
  const selected = input.selectedKeys && input.selectedKeys.length
    ? input.bundle.candidates.filter((c) => input.selectedKeys!.includes(c.identityKey))
    : input.bundle.candidates
  if (!selected.length) {
    throw new Error('没有选择任何欠产样点，无法生成核查路线')
  }

  const points: RoutePoint[] = selected.map((c, index) => {
    const snapshot = snapshotFromCandidate(c, at)
    return {
      pointId: `P${index + 1}`,
      order: index + 1,
      identityKey: c.identityKey,
      sampleKey: c.sampleKey,
      plot: c.plot,
      stubble: c.stubble,
      quadrat: c.quadrat,
      harvestId: c.harvestId,
      sourceIds: c.sourceIds,
      recordNo: c.recordNo,
      adopted: JSON.parse(JSON.stringify(snapshot)),
      claimed: JSON.parse(JSON.stringify(snapshot)),
      handoffDecision: 'pending',
      disposition: 'ready',
    }
  })

  const route: UnderYieldRoute = {
    id: input.id ?? makeRouteId(at),
    name: input.name ?? routeNameFor(input.filter, selected),
    status: '待领取',
    filter: { ...input.filter },
    createdAt: at,
    createdBy: input.operator?.trim() || '领班',
    points,
    excluded: JSON.parse(JSON.stringify(input.bundle.excluded)),
    events: [
      {
        id: `EV-${Date.now()}-0`,
        at,
        type: '生成路线',
        operator: input.operator?.trim() || '领班',
        message: `按条件（${filterSummary(input.filter)}）筛出 ${points.length} 个欠产样点，生成可接手核查路线；另有 ${input.bundle.excluded.length} 条记录未进入本轮（原因留痕）`,
      },
    ],
  }
  return route
}

export function claimRoute(route: UnderYieldRoute, foreman: string, at: string = new Date().toISOString()): UnderYieldRoute {
  if (route.status !== '待领取') {
    throw new Error(`路线当前状态为「${route.status}」，不能重复领取`)
  }
  const name = foreman.trim() || '领班'
  const next: UnderYieldRoute = JSON.parse(JSON.stringify(route))
  next.status = '已领取'
  next.claimedAt = at
  next.foreman = name
  next.events.push({
    id: `EV-${Date.now()}-claim`,
    at,
    type: '领取核查',
    operator: name,
    message: `${name} 领取（接手）欠产核查路线，共 ${next.points.length} 个原样方核查点；各点按领取时过磅依据交接`,
  })
  return next
}

/* ------------------------------------------------------------------ */
/* 校秤补记（同一原样方上的迟到修订）                                  */
/* ------------------------------------------------------------------ */

export interface SupplementInput {
  harvestId: number
  reportedActual: number
  weighingNo?: string
  scaleNo?: string
  operator?: string
  note?: string
  at?: string
  revisionId?: string
}

/** 在测产行上追加一条校秤补记修订，保留补记前数值与原始过磅依据。 */
export function applyWeighingSupplement(row: EntryRow, input: SupplementInput): EntryRow {
  const at = input.at ?? new Date().toISOString()
  const previous = effectiveWeighing(row).actual
  if (previous === null) {
    throw new Error('原测产记录缺少有效亩产，不能补记校秤结果')
  }
  if (!Number.isFinite(input.reportedActual) || input.reportedActual < 0) {
    throw new Error('校秤后复称亩产需为非负数字')
  }
  const operator = input.operator?.trim() || '称重员'
  const weighingNo =
    input.weighingNo?.trim() ||
    weighingNoOf(row) ||
    `${trimText(row['登记编号']) || `HARV-${row.id}`}-复称`
  const scaleNo = input.scaleNo?.trim() || trimText(row.weighingBasis?.scaleNo) || undefined

  const revision: WeighingRevision = {
    id: input.revisionId ?? `REV-${row.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at,
    operator,
    kind: '校秤补记',
    previousActual: previous,
    reportedActual: input.reportedActual,
    previousTheory: toNumber(row['理论亩产']) ?? undefined,
    weighingNo,
    scaleNo,
    reason: '校秤后复称补记',
    note: input.note?.trim() || undefined,
    basis: {
      weighingNo,
      scaleNo,
      weigher: operator,
      weighedAt: at,
      scaleState: '校秤后',
      note: input.note?.trim() || '校秤后的复称结果补记到原 样方',
    },
  }

  return {
    ...row,
    ['实际亩产']: String(input.reportedActual),
    weighingRevisions: [...(Array.isArray(row.weighingRevisions) ? row.weighingRevisions : []), revision],
  }
}

/* ------------------------------------------------------------------ */
/* 开工前交接核对                                                      */
/* ------------------------------------------------------------------ */

export interface CurrentWeighingForHandoff {
  actual: number
  theoretical: number | null
  weighingNo: string
  source: string
  revision?: WeighingRevision
  basis: WeighingBasis | null
  recordedAt: string
}

function shortPointLabel(p: RoutePoint): string {
  return `${p.plot}·${p.quadrat}（${p.recordNo}）`
}

function handoffPointLabel(p: PointHandoff): string {
  return `${p.plot}·${p.quadrat}（测产记录#${p.harvestId}）`
}

/**
 * 重新打开田间巡检、准备开工时，把已接手路线的领取快照与该原样方当前
 * 过磅记录逐条核对，判定迟到修订如何交接。
 */
export function reconcileRouteStart(
  route: UnderYieldRoute,
  rows: EntryRow[],
  checkedAt: string = new Date().toISOString(),
): StartCheck {
  const points: PointHandoff[] = route.points.map((p) => {
    const row =
      rows.find((r) => Number(r.id) === p.harvestId) ??
      rows.find((r) => identityKeyOf(r) === p.identityKey) ??
      null
    const ew = row ? effectiveWeighing(row) : null

    const claimedActual = p.claimed.actual
    const claimedLine = p.claimed.line > 0 ? p.claimed.line : p.claimed.theoretical
    const currentActual = ew?.actual ?? null
    const currentTheoretical = ew?.theoretical ?? p.claimed.theoretical
    const currentLine = lineValue(currentTheoretical) ?? claimedLine

    const sideAtClaim = sideOf(claimedActual, claimedLine)
    const sideNow = sideOf(currentActual, currentLine)
    const changedFromClaim =
      currentActual !== null && Math.abs(currentActual - claimedActual) > 1e-9
    const crossedLine =
      changedFromClaim && sideAtClaim === 'under' && sideNow !== 'under' && sideNow !== 'unknown'

    const base: PointHandoff = {
      pointId: p.pointId,
      identityKey: p.identityKey,
      plot: p.plot,
      stubble: p.stubble,
      quadrat: p.quadrat,
      harvestId: p.harvestId,
      claimedActual,
      claimedLine,
      adoptedActual: p.adopted.actual,
      currentActual,
      currentTheoretical,
      currentLine: currentLine === null ? null : currentLine,
      revisionCount: ew?.revisionCount ?? 0,
      latestRevision: ew?.revision,
      changedFromClaim,
      sideAtClaim,
      sideNow,
      crossedLine,
      decision: p.handoffDecision,
      disposition: p.disposition,
      startable: false,
      recommendation: 'none',
      message: '',
    }

    if (!row || currentActual === null) {
      return {
        ...base,
        disposition: 'missing',
        startable: false,
        recommendation: 'none',
        message: `${shortPointLabel(p)}：找不到原样方对应的测产记录或有效亩产，需先核对数据`,
      }
    }

    if (p.handoffDecision === 'keep-claimed') {
      return {
        ...base,
        startable: p.disposition === 'proceed-claimed',
        recommendation: 'keep-claimed',
        message: `领班已确认按领取时过磅依据 ${formatKg(claimedActual)} 公斤/亩开工；迟到修订现值 ${formatKg(currentActual)} 公斤/亩仅留档备查`,
      }
    }

    if (p.handoffDecision === 'adopt-revision') {
      if (p.disposition === 'crossed-closed') {
        return {
          ...base,
          startable: false,
          recommendation: 'adopt-revision',
          message: `已按校秤补记记录 ${formatKg(currentActual)} 公斤/亩交接：该值已不低于欠产线 ${formatKg(currentLine)}，欠产前提消失，样点销项、不安排开工`,
        }
      }
      return {
        ...base,
        startable: p.disposition === 'rebased-ready',
        recommendation: 'adopt-revision',
        message: `已按最新过磅记录 ${formatKg(currentActual)} 公斤/亩重新基线，仍低于欠产线 ${formatKg(currentLine)}，可按修订记录开工核查`,
      }
    }

    // 交接决定仍为 pending
    if (!changedFromClaim) {
      return {
        ...base,
        disposition: 'unchanged-ready',
        startable: true,
        recommendation: 'none',
        message: `领取依据与当前过磅一致（${formatKg(claimedActual)} 公斤/亩，欠产线 ${formatKg(claimedLine)}），可按原路线开工`,
      }
    }

    if (crossedLine) {
      return {
        ...base,
        startable: false,
        recommendation: 'adopt-revision',
        message:
          `迟到的过磅修订：${formatKg(claimedActual)} → ${formatKg(currentActual)} 公斤/亩，` +
          `跨过欠产线 ${formatKg(currentLine)}（${sideLabel(sideNow)}）。已接手路线需交接：` +
          `可按校秤后记录交接并将该点销项，或由领班确认仍按领取时 ${formatKg(claimedActual)} 依据进场核查`,
      }
    }

    return {
      ...base,
      startable: false,
      recommendation: 'adopt-revision',
      message:
        `领取后到达过磅修订：${formatKg(claimedActual)} → ${formatKg(currentActual)} 公斤/亩，` +
        `当前${sideLabel(sideNow)}（欠产线 ${formatKg(currentLine)}）。需领班确认采用哪张称重记录后再开工`,
    }
  })

  const blocking: string[] = []
  if (route.status === '待领取') blocking.push('路线还停留在「待领取」，领班需先领取核查路线')
  if (route.status === '进行中') blocking.push('路线已经开工')
  if (route.status === '已完成' || route.status === '已关闭') blocking.push(`路线状态为「${route.status}」`)

  const pendingHandoffCount = points.filter((p) => p.decision === 'pending' && p.changedFromClaim && !p.startable).length
  const startablePointCount = points.filter((p) => p.startable).length
  const closedPointCount = points.filter((p) => p.disposition === 'crossed-closed').length

  for (const p of points) {
    if (!p.startable && route.status === '已领取') {
      blocking.push(`${handoffPointLabel(p)}：${p.message.split('。')[0]}`)
    }
  }
  if (route.status === '已领取' && startablePointCount === 0) {
    blocking.push('路线内没有可开工的欠产核查点（修订过线销项或交接未完成）')
  }

  const canStart =
    route.status === '已领取' && points.length > 0 && points.every((p) => p.startable) && startablePointCount > 0

  const headline = canStart
    ? `开工核对通过：${startablePointCount} 个原样方核查点可进场`
    : `开工前交接核对未通过：${blocking.length} 项需要处理（可开工点 ${startablePointCount}/${points.length}）`

  return {
    routeId: route.id,
    checkedAt,
    routeStatus: route.status,
    canStart,
    pendingHandoffCount,
    startablePointCount,
    closedPointCount,
    blocking,
    points,
    headline,
  }
}

/** 领班对某个迟到修订点做出交接决定，返回更新后的路线。 */
export function applyHandoffDecision(
  route: UnderYieldRoute,
  pointId: string,
  decision: Exclude<HandoffDecision, 'pending'>,
  current: CurrentWeighingForHandoff,
  operator: string,
  at: string = new Date().toISOString(),
  note?: string,
): UnderYieldRoute {
  const next: UnderYieldRoute = JSON.parse(JSON.stringify(route))
  const point = next.points.find((p) => p.pointId === pointId)
  if (!point) throw new Error(`路线中没有 ${pointId} 核查点`)
  const name = operator.trim() || next.foreman || '领班'
  const line = current.theoretical && current.theoretical > 0 ? current.theoretical : point.adopted.line
  const nowSide = sideOf(current.actual, line)

  point.handoffDecision = decision
  point.handoffOperator = name
  point.handoffAt = at
  point.handoffNote = note?.trim() || undefined

  if (decision === 'adopt-revision') {
    point.adopted = {
      actual: current.actual,
      theoretical: current.theoretical ?? point.adopted.theoretical,
      line,
      ratio: line > 0 ? Math.round((current.actual / line) * 1000) / 1000 : 0,
      weighingNo: current.weighingNo || point.adopted.weighingNo,
      source: current.source || '校秤补记',
      revisionId: current.revision?.id,
      basis: current.basis ? JSON.parse(JSON.stringify(current.basis)) : point.adopted.basis,
      recordedAt: current.recordedAt || at,
      operator: name,
      capturedAt: at,
    }
    if (nowSide !== 'under') {
      point.disposition = 'crossed-closed'
      next.events.push({
        id: `EV-${Date.now()}-close-${point.pointId}`,
        at,
        type: '交接销项',
        operator: name,
        message: `${shortPointLabel(point)}：按校秤后称重记录 ${formatKg(current.actual)} 公斤/亩交接，已跨过欠产线 ${formatKg(line)}（领取依据 ${formatKg(point.claimed.actual)}），该欠产核查点销项`,
      })
    } else {
      point.disposition = 'rebased-ready'
      next.events.push({
        id: `EV-${Date.now()}-rebase-${point.pointId}`,
        at,
        type: '交接改基线',
        operator: name,
        message: `${shortPointLabel(point)}：按迟到修订记录 ${formatKg(current.actual)} 公斤/亩重新基线（仍低于欠产线 ${formatKg(line)}），以修订记录为开工依据`,
      })
    }
  } else {
    point.disposition = 'proceed-claimed'
    next.events.push({
      id: `EV-${Date.now()}-keep-${point.pointId}`,
      at,
      type: '交接维持原依据',
      operator: name,
      message: `${shortPointLabel(point)}：领班确认仍按领取时过磅依据 ${formatKg(point.claimed.actual)} 公斤/亩开工；迟到修订现值 ${formatKg(current.actual)} 公斤/亩与原过磅依据一并留档`,
    })
  }
  return next
}

/** 核对通过后正式开工。 */
export function markRouteStarted(
  route: UnderYieldRoute,
  operator: string,
  at: string = new Date().toISOString(),
): UnderYieldRoute {
  if (route.status !== '已领取') {
    throw new Error(`路线状态为「${route.status}」，只有已领取路线可以开工`)
  }
  const next: UnderYieldRoute = JSON.parse(JSON.stringify(route))
  next.status = '进行中'
  next.startedAt = at
  next.events.push({
    id: `EV-${Date.now()}-start`,
    at,
    type: '开工',
    operator: operator.trim() || next.foreman || '领班',
    message: `田间巡检准备开工：路线开始执行，按交接核对后的称重记录逐点核查`,
  })
  return next
}

/* ------------------------------------------------------------------ */
/* 可接手交接文档                                                      */
/* ------------------------------------------------------------------ */

export function buildHandoffText(route: UnderYieldRoute): string {
  const lines: string[] = []
  lines.push('欠产核查路线交接单')
  lines.push('='.repeat(36))
  lines.push(`路线编号：${route.id}`)
  lines.push(`路线名称：${route.name}`)
  lines.push(`当前状态：${route.status}`)
  lines.push(`筛选条件：${filterSummary(route.filter)}`)
  lines.push(`生成时间：${route.createdAt}`)
  lines.push(`生成人：${route.createdBy}`)
  lines.push(`领取领班：${route.foreman ?? '（待领取）'}`)
  lines.push(`领取时间：${route.claimedAt ?? '—'}`)
  lines.push('')
  lines.push(`核查样点（${route.points.length} 个，按路线顺序）：`)
  for (const p of route.points) {
    lines.push(
      [
        `  ${p.order}. ${p.plot} / ${p.stubble} / 原样方 ${p.quadrat}（${p.recordNo}）`,
        `     领取依据：${formatKg(p.claimed.actual)} 公斤/亩；同茬理论（欠产线）${formatKg(p.claimed.line)} 公斤/亩；过磅单 ${p.claimed.weighingNo}（${p.claimed.source}）`,
        `     现行采用：${formatKg(p.adopted.actual)} 公斤/亩（${p.adopted.source} ${p.adopted.weighingNo}）；交接状态：${handoffLabel(p)}`,
      ].join('\n'),
    )
  }
  if (route.excluded.length) {
    lines.push('')
    lines.push(`本轮未进入的记录（${route.excluded.length} 条）：`)
    for (const e of route.excluded) {
      lines.push(`  - ${e.plot} / ${e.stubble} / ${e.recordNo}：${e.reasons.join('；')}`)
    }
  }
  lines.push('')
  lines.push('路线事件：')
  for (const ev of route.events) {
    lines.push(`  [${ev.at}] ${ev.type}${ev.operator ? ` · ${ev.operator}` : ''}：${ev.message}`)
  }
  lines.push('')
  lines.push('交接说明：原样方身份不变；校秤补记保留补记前过磅依据；迟到修订须在田间巡检开工前完成交接确认。')
  return lines.join('\n')
}

export function handoffLabel(p: RoutePoint): string {
  if (p.handoffDecision === 'adopt-revision') {
    return p.disposition === 'crossed-closed' ? '已按修订交接·过线销项' : '已按修订改基线'
  }
  if (p.handoffDecision === 'keep-claimed') return '已确认按领取依据开工'
  return p.disposition === 'ready' ? '待开工核对' : '待交接确认'
}
