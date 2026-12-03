/**
 * 欠产核查路线本地服务：路线持久化（localStorage）+ 收割测产补记 +
 * 开工交接核对的编排。业务判断全部在 `domain/underyield-route.ts`，
 * 这里只负责读写 `local-store` 中的收割记录与路线存储。
 */
import { createEntry } from '@/api/local-service'
import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  DEFAULT_FILTER,
  applyHandoffDecision,
  applyWeighingSupplement,
  buildHandoffText,
  claimRoute,
  createRoute,
  effectiveWeighing,
  identityKeyOf,
  markRouteStarted,
  reconcileRouteStart,
  selectUnderYield,
  type CandidateBundle,
  type CurrentWeighingForHandoff,
  type HandoffDecision,
  type StartCheck,
  type UnderYieldFilter,
  type UnderYieldRoute,
} from '@/domain/underyield-route'

const ROUTE_STORAGE_KEY = 'field-patrol:uy-routes-v1'
const OPERATOR_STORAGE_KEY = 'field-patrol:uy-operator'

let routeCache: UnderYieldRoute[] | null = null

function readRouteStorage(): UnderYieldRoute[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  try {
    const raw = window.localStorage.getItem(ROUTE_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as UnderYieldRoute[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeRouteStorage(routes: UnderYieldRoute[]): void {
  routeCache = routes
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(routes))
  }
}

export function listRoutes(): UnderYieldRoute[] {
  if (routeCache === null) routeCache = readRouteStorage()
  return routeCache
}

export function getRoute(id: string): UnderYieldRoute | undefined {
  return listRoutes().find((route) => route.id === id)
}

export function saveRoute(route: UnderYieldRoute): UnderYieldRoute {
  const routes = listRoutes()
  const index = routes.findIndex((item) => item.id === route.id)
  if (index >= 0) routes[index] = route
  else routes.push(route)
  writeRouteStorage(routes)
  return route
}

/** 测试 / 演示重置：清空路线（收割记录不动）。 */
export function resetRoutes(): void {
  writeRouteStorage([])
}

export interface OperatorIdentity {
  role: '领班' | '称重员' | string
  name: string
}

export function loadOperator(): OperatorIdentity {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(OPERATOR_STORAGE_KEY) : null
    if (raw) return JSON.parse(raw) as OperatorIdentity
  } catch { /* ignore */ }
  return { role: '领班', name: '领班' }
}

export function saveOperator(operator: OperatorIdentity): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(OPERATOR_STORAGE_KEY, JSON.stringify(operator))
  }
}

/** 读取收割测产行（含茬口、原样方、修订链）。 */
export function harvestRows(): EntryRow[] {
  return listRows('harvest')
}

/** 按筛选条件预览候选 / 排除 / 重复合并。 */
export function previewCandidates(filter: UnderYieldFilter = DEFAULT_FILTER): CandidateBundle {
  return selectUnderYield(harvestRows(), filter)
}

export interface GenerateRouteResult {
  ok: boolean
  message: string
  route?: UnderYieldRoute
}

/** 由筛选结果生成一条可接手的欠产核查路线（状态：待领取）。 */
export function generateRoute(
  filter: UnderYieldFilter,
  options: { selectedKeys?: string[]; operator?: string; name?: string } = {},
): GenerateRouteResult {
  const bundle = previewCandidates(filter)
  const selected = options.selectedKeys?.length
    ? bundle.candidates.filter((c) => options.selectedKeys!.includes(c.identityKey))
    : bundle.candidates
  if (!selected.length) {
    return { ok: false, message: '当前筛选条件下没有位于欠产线一侧的已确认样点，无法生成路线' }
  }
  const route = createRoute({
    filter,
    bundle,
    selectedKeys: options.selectedKeys,
    operator: options.operator,
    name: options.name,
  })
  saveRoute(route)
  return {
    ok: true,
    message: `已生成${route.name}：${route.points.length} 个待查点，等待领班领取`,
    route,
  }
}

export function claimRouteById(id: string, foreman: string): GenerateRouteResult {
  const route = getRoute(id)
  if (!route) return { ok: false, message: `没有找到路线 ${id}` }
  try {
    const claimed = claimRoute(route, foreman)
    saveRoute(claimed)
    return { ok: true, message: `${claimed.foreman} 已领取路线 ${claimed.id}，可在田间巡检准备开工`, route: claimed }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '领取失败' }
  }
}

export interface SupplementResult {
  ok: boolean
  message: string
  row?: EntryRow
  revisionId?: string
}

/**
 * 称重员在收割测产页面，把校秤后的复称结果补记到「原样方」。
 * 同一行追加修订链，原实际亩产与过磅依据保留。
 */
export function supplementWeighing(input: {
  harvestId: number
  reportedActual: number
  weighingNo?: string
  scaleNo?: string
  operator?: string
  note?: string
  at?: string
}): SupplementResult {
  const rows = harvestRows()
  const index = rows.findIndex((row) => Number(row.id) === input.harvestId)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${input.harvestId} 的测产记录` }
  try {
    const updated = applyWeighingSupplement(rows[index], input)
    const next = [...rows]
    next[index] = updated
    saveRows('harvest', next)
    const revision = updated.weighingRevisions?.[updated.weighingRevisions.length - 1]
    return {
      ok: true,
      message: `校秤复称 ${input.reportedActual} 公斤/亩已补记到原样方「${updated['样方编号'] ?? updated['地块编号']}」，补记前过磅依据已保留`,
      row: updated,
      revisionId: revision?.id,
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '补记失败' }
  }
}

/**
 * 上传一笔称重记录时的幂等入口：同一原样方 / 同一称重单号重复上传，
 * 直接识别为重复，不新增测产行，也就不会产生第二个待查点。
 */
export function uploadWeighingRecord(values: Record<string, string>): {
  ok: boolean
  duplicated: boolean
  message: string
  row?: EntryRow
} {
  const rows = harvestRows()
  const incomingIdentity =
    (values['样方编号']?.trim() ? `quadrat:${values['样方编号'].trim()}` : '') ||
    (values['称重单号']?.trim() ? `weighing:${values['称重单号'].trim()}` : '') ||
    (values['登记编号']?.trim() ? `record:${values['登记编号'].trim()}` : '')
  if (incomingIdentity) {
    const existing = rows.find((row) => identityKeyOf(row) === incomingIdentity)
    if (existing) {
      return {
        ok: true,
        duplicated: true,
        row: existing,
        message: `同一原样方/称重单（${incomingIdentity}）已存在，重复上传已合并，不新增待查点`,
      }
    }
  }
  const result = createEntry('harvest', values)
  if (!result.ok) return { ok: false, duplicated: false, message: result.message }
  const created = harvestRows().at(-1)
  return {
    ok: true,
    duplicated: false,
    row: created,
    message: '称重记录已上传',
  }
}

/** 准备开工核对：返回最新路线与逐条交接判定。 */
export function checkRouteStart(id: string, at?: string): { route?: UnderYieldRoute; check?: StartCheck; message?: string } {
  const route = getRoute(id)
  if (!route) return { message: `没有找到路线 ${id}` }
  const check = reconcileRouteStart(route, harvestRows(), at)
  return { route, check }
}

function currentHandoffWeighing(route: UnderYieldRoute, pointId: string): CurrentWeighingForHandoff | null {
  const point = route.points.find((p) => p.pointId === pointId)
  if (!point) return null
  const row = harvestRows().find((r) => Number(r.id) === point.harvestId) ??
    harvestRows().find((r) => identityKeyOf(r) === point.identityKey)
  if (!row) return null
  const ew = effectiveWeighing(row)
  if (ew.actual === null) return null
  return {
    actual: ew.actual,
    theoretical: ew.theoretical,
    weighingNo: ew.weighingNo,
    source: ew.source,
    revision: ew.revision,
    basis: ew.basis,
    recordedAt: ew.recordedAt,
  }
}

/** 领班对迟到修订点做出交接决定。 */
export function decideRouteHandoff(
  routeId: string,
  pointId: string,
  decision: Exclude<HandoffDecision, 'pending'>,
  operator: string,
  note?: string,
): { ok: boolean; message: string; route?: UnderYieldRoute; check?: StartCheck } {
  const route = getRoute(routeId)
  if (!route) return { ok: false, message: `没有找到路线 ${routeId}` }
  const current = currentHandoffWeighing(route, pointId)
  if (!current) return { ok: false, message: '找不到该样方当前的称重记录，无法交接' }
  try {
    const updated = applyHandoffDecision(route, pointId, decision, current, operator, new Date().toISOString(), note)
    saveRoute(updated)
    const check = reconcileRouteStart(updated, harvestRows())
    return {
      ok: true,
      message:
        decision === 'adopt-revision'
          ? '已按校秤修订记录完成交接'
          : '已记录领班决定：按领取时依据开工',
      route: updated,
      check,
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '交接失败' }
  }
}

/** 开工：核对通过后把路线置为进行中。 */
export function startRouteById(routeId: string, operator: string): {
  ok: boolean
  message: string
  route?: UnderYieldRoute
  check?: StartCheck
} {
  const route = getRoute(routeId)
  if (!route) return { ok: false, message: `没有找到路线 ${routeId}` }
  const check = reconcileRouteStart(route, harvestRows())
  if (!check.canStart) {
    return {
      ok: false,
      message: `暂不能开工：${check.blocking.join('；') || check.headline}`,
      check,
      route,
    }
  }
  const started = markRouteStarted(route, operator)
  saveRoute(started)
  return { ok: true, message: `路线 ${started.id} 已开工，共 ${check.startablePointCount} 个核查点`, route: started, check }
}

/** 生成交接文档（纯文本 + JSON），供导出 / 接手。 */
export function routeHandoffArtifacts(id: string): { filename: string; text: string; json: string } | null {
  const route = getRoute(id)
  if (!route) return null
  const safeName = route.name.replace(/[\\/:*?"<>|\s]+/g, '-')
  return {
    filename: `${route.id}-${safeName}.txt`,
    text: buildHandoffText(route),
    json: JSON.stringify(route, null, 2),
  }
}

/** 供 UI 复用：列出收割模块筛选字段选项。 */
export function harvestPlotOptions(): string[] {
  const values = new Set<string>()
  for (const row of harvestRows()) {
    const v = String(row['地块编号'] ?? '').trim()
    if (v) values.add(v)
  }
  return [...values].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
}

export function harvestStubbleOptions(): string[] {
  const values = new Set<string>()
  for (const row of harvestRows()) {
    const v = String(row['茬口'] ?? '').trim()
    if (v) values.add(v)
  }
  return [...values].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
}
