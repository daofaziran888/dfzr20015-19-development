/** 工作台的记录、分页结果与操作回执。 */

/** 一笔过磅的依据（校秤前原称或校秤后复称的过磅单信息）。 */
export interface WeighingBasis {
  /** 称重单号：同一份称重的业务身份 */
  weighingNo?: string
  /** 秤号 */
  scaleNo?: string
  /** 毛重（公斤） */
  grossKg?: number | string
  /** 皮重（公斤） */
  tareKg?: number | string
  /** 取样样方面积（亩） */
  sampleAreaMu?: number | string
  /** 过磅时间 */
  weighedAt?: string
  /** 称重员 */
  weigher?: string
  /** 校秤状态，如「校秤前」「校秤后」 */
  scaleState?: string
  /** 备注 */
  note?: string
  [key: string]: unknown
}

/** 同一原样方上的一次过磅修订（校秤后补记 / 复称更正 / 重复上传合并）。 */
export interface WeighingRevision {
  id: string
  /** 补记时间（ISO 字符串或本地时间文本） */
  at: string
  /** 补记人（称重员） */
  operator: string
  /** 修订类型 */
  kind: '校秤补记' | '复称更正' | '重复上传合并' | string
  /** 补记前的生效亩产（公斤/亩）——线上补记前的过磅依据数值 */
  previousActual: number
  /** 后报的亩产（公斤/亩） */
  reportedActual: number
  /** 补记时同茬理论亩产 */
  previousTheory?: number
  /** 复称称重单号 */
  weighingNo?: string
  /** 秤号 */
  scaleNo?: string
  /** 补记原因 / 说明 */
  reason?: string
  note?: string
  /** 本次复称的过磅依据 */
  basis?: WeighingBasis | null
}

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  /** 茬口（如 冬小麦茬、水稻茬、春玉米茬） */
  茬口?: string
  /** 原样方编号：辨认一条测产结果的稳定身份 */
  样方编号?: string
  /** 最初过磅依据（校秤前过磅单），补记不会覆盖它 */
  weighingBasis?: WeighingBasis | null
  /** 同一原样方上的补记 / 复称修订链 */
  weighingRevisions?: WeighingRevision[]
  [field: string]:
    | string
    | number
    | boolean
    | WeighingBasis
    | WeighingRevision[]
    | null
    | undefined
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
