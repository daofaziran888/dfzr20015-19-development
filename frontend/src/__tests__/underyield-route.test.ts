/**
 * 欠产核查路线端到端规则测试：
 * 北垄 420/理论450 领取核查 → 校秤补记 470 到原样方 → 重开田间巡检准备开工，
 * 核对开工判定、采用的称重记录、南垄排除原因，以及去重与依据保留规则。
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { resetModule } from '@/api/local-service'
import {
  checkRouteStart,
  decideRouteHandoff,
  generateRoute,
  previewCandidates,
  resetRoutes,
  routeHandoffArtifacts,
  startRouteById,
  supplementWeighing,
  uploadWeighingRecord,
  claimRouteById,
} from '@/api/route-service'
import { saveRows } from '@/data/local-store'
import { SEED_ROWS } from '@/data/seed'
import type { EntryRow } from '@/data/types'
import {
  DEFAULT_FILTER,
  selectUnderYield,
  type UnderYieldFilter,
} from '@/domain/underyield-route'

const BEILONG_KEY = 'quadrat:BL-QF-01'
const NANLONG_ID = 7
const BEILONG_ID = 6

function freshHarvest(): EntryRow[] {
  return JSON.parse(JSON.stringify(SEED_ROWS.harvest)) as EntryRow[]
}

function resetScenario() {
  localStorage.clear()
  resetRoutes()
  resetModule('harvest')
}

describe('欠产筛选：地块 / 茬口 / 已确认亩产 / 同茬理论值', () => {
  beforeEach(resetScenario)

  it('北垄 420 低于同茬理论 450，是欠产候选；南垄未填理论值被排除并说明原因', () => {
    const bundle = previewCandidates({ ...DEFAULT_FILTER })
    const beilong = bundle.candidates.find((c) => c.harvestId === BEILONG_ID)
    expect(beilong, '北垄应出现在欠产候选中').toBeTruthy()
    expect(beilong?.plot).toBe('北垄')
    expect(beilong?.stubble).toBe('冬小麦茬')
    expect(beilong?.quadrat).toBe('BL-QF-01')
    expect(beilong?.actual).toBe(420)
    expect(beilong?.theoretical).toBe(450)
    expect(beilong?.line).toBe(450)
    expect(beilong?.gap).toBe(30)
    expect(beilong?.underLine).toBe(true)

    const nanlong = bundle.excluded.find((e) => e.harvestId === NANLONG_ID)
    expect(nanlong, '南垄应在排除清单中').toBeTruthy()
    expect(nanlong?.codes).toContain('MISSING_THEORETICAL')
    expect(nanlong?.reasons.join('；')).toContain('理论亩产')
    // 南垄绝不能成为候选点
    expect(bundle.candidates.some((c) => c.harvestId === NANLONG_ID)).toBe(false)
  })

  it('按地块筛选北垄时只有北垄一个候选', () => {
    const bundle = previewCandidates({ ...DEFAULT_FILTER, plot: '北垄' })
    expect(bundle.candidates.map((c) => c.harvestId)).toEqual([BEILONG_ID])
  })

  it('按茬口筛选冬小麦茬：北垄入选、南垄因缺理论值排除', () => {
    const filter: UnderYieldFilter = { ...DEFAULT_FILTER, stubble: '冬小麦茬' }
    const bundle = previewCandidates(filter)
    const plots = bundle.candidates.map((c) => c.plot).sort()
    expect(plots).toContain('北垄')
    const nanlong = bundle.excluded.find((e) => e.plot === '南垄')
    expect(nanlong?.codes).not.toContain('STUBBLE_MISMATCH')
    expect(nanlong?.codes).toContain('MISSING_THEORETICAL')
    expect(nanlong?.reasons.some((r) => r.includes('同茬理论'))).toBe(true)
  })

  it('已确认亩产区间过滤生效；非已确认记录默认不比较', () => {
    const inRange = previewCandidates({ ...DEFAULT_FILTER, yieldMin: '410', yieldMax: '430' })
    expect(inRange.candidates.some((c) => c.harvestId === BEILONG_ID)).toBe(true)
    const outRange = previewCandidates({ ...DEFAULT_FILTER, yieldMax: '400' })
    expect(outRange.candidates.some((c) => c.harvestId === BEILONG_ID)).toBe(false)

    const allStatus = previewCandidates({ ...DEFAULT_FILTER, confirmedOnly: false })
    // HARV-0004 待确认 380/550 在不限状态时成为候选
    expect(allStatus.candidates.some((c) => c.recordNo === 'HARV-0004')).toBe(true)
  })
})

describe('原样方身份与重复上传去重', () => {
  it('同一原样方的重复上传只产生一个待查点', () => {
    const rows = freshHarvest()
    const original = rows.find((r) => r.id === BEILONG_ID)!
    const duplicate: EntryRow = {
      ...JSON.parse(JSON.stringify(original)),
      id: 8,
      登记编号: 'HARV-0008-重复上传',
      status: '已确认',
    }
    const withDuplicate = [...rows, duplicate]
    saveRows('harvest', withDuplicate)

    const bundle = selectUnderYield(withDuplicate, DEFAULT_FILTER)
    const beilongGroups = bundle.candidates.filter((c) => c.identityKey === BEILONG_KEY)
    expect(beilongGroups).toHaveLength(1)
    expect(beilongGroups[0].sourceIds.sort()).toEqual([BEILONG_ID, 8])
    expect(beilongGroups[0].duplicateCount).toBe(2)
    expect(bundle.duplicatesMerged.some((m) => m.identityKey === BEILONG_KEY && m.count === 2)).toBe(true)
  })

  it('同一称重单号重复上传（无样方编号）也合并为一个点', () => {
    const rows: EntryRow[] = [
      {
        id: 1, status: '已确认', pending: false, abnormal: false,
        地块编号: '西垄', 茬口: '水稻茬', 样方编号: '',
        称重单号: 'WB-DUP-1', 理论亩产: '600', 实际亩产: '500', 登记编号: 'H-1',
      },
      {
        id: 2, status: '已确认', pending: false, abnormal: false,
        地块编号: '西垄', 茬口: '水稻茬', 样方编号: '',
        称重单号: 'WB-DUP-1', 理论亩产: '600', 实际亩产: '500', 登记编号: 'H-2',
      },
    ]
    const bundle = selectUnderYield(rows, DEFAULT_FILTER)
    expect(bundle.candidates).toHaveLength(1)
    expect(bundle.candidates[0].sourceIds).toEqual([1, 2])
  })

  it('上传服务幂等：同一原样方重复上传不新增记录、不产生第二个待查点', () => {
    resetScenario()
    const before = listHarvest().length
    const payload = {
      地块编号: '北垄', 茬口: '冬小麦茬', 样方编号: 'BL-QF-01',
      理论亩产: '450', 实际亩产: '420', 登记编号: 'HARV-DUP-9',
    }
    const first = uploadWeighingRecord(payload)
    expect(first.duplicated).toBe(true)
    const second = uploadWeighingRecord(payload)
    expect(second.duplicated).toBe(true)
    expect(listHarvest().length).toBe(before)
    const bundle = previewCandidates({ ...DEFAULT_FILTER, plot: '北垄' })
    expect(bundle.candidates).toHaveLength(1)
  })
})

describe('北垄核查路线完整交接脚本', () => {
  beforeEach(resetScenario)

  function setupBeilongRoute() {
    const filter: UnderYieldFilter = { ...DEFAULT_FILTER, plot: '北垄' }
    const preview = previewCandidates(filter)
    const key = preview.candidates[0].identityKey
    const generated = generateRoute(filter, { selectedKeys: [key], operator: '领班·老李' })
    expect(generated.ok).toBe(true)
    const route = generated.route!
    expect(route.status).toBe('待领取')
    expect(route.points).toHaveLength(1)
    expect(route.points[0].plot).toBe('北垄')
    expect(route.points[0].claimed.actual).toBe(420)
    expect(route.points[0].claimed.line).toBe(450)
    // 路线排除清单保留南垄未进入原因
    const nanlong = route.excluded.find((e) => e.plot === '南垄')
    expect(nanlong?.codes).toContain('MISSING_THEORETICAL')

    const claimed = claimRouteById(route.id, '领班·老李')
    expect(claimed.ok).toBe(true)
    expect(claimed.route!.status).toBe('已领取')
    expect(claimed.route!.foreman).toBe('领班·老李')
    return claimed.route!
  }

  it('领取后、补记前：开工核对通过，采用 420 领取依据', () => {
    const route = setupBeilongRoute()
    const result = checkRouteStart(route.id)
    expect(result.check?.canStart).toBe(true)
    expect(result.check?.points[0].startable).toBe(true)
    expect(result.check?.points[0].claimedActual).toBe(420)
    expect(result.check?.points[0].currentActual).toBe(420)
  })

  it('补记 470 到原样方后重开巡检：判定跨线、保留 420 依据、现行记录为 470', () => {
    const route = setupBeilongRoute()

    const supplement = supplementWeighing({
      harvestId: BEILONG_ID,
      reportedActual: 470,
      operator: '称重员·周敏',
      weighingNo: 'WB-BL-20260612-R1',
      scaleNo: 'SC-07（已校秤）',
      note: '校秤后对同一原样方复称',
    })
    expect(supplement.ok).toBe(true)
    expect(supplement.row?.['实际亩产']).toBe('470')

    // 原过磅依据与补记前数值保留在修订链
    const updated = listHarvest().find((r) => r.id === BEILONG_ID)!
    expect(updated.weighingBasis?.weighingNo).toBe('WB-BL-20260612-01')
    expect(updated.weighingRevisions).toHaveLength(1)
    expect(updated.weighingRevisions?.[0].previousActual).toBe(420)
    expect(updated.weighingRevisions?.[0].reportedActual).toBe(470)
    expect(updated.weighingRevisions?.[0].operator).toBe('称重员·周敏')

    // 持久化到 localStorage，重开浏览器仍在
    const stored = JSON.parse(localStorage.getItem('field-patrol:entries') ?? '{}') as Record<string, EntryRow[]>
    expect(stored.harvest.find((r) => r.id === BEILONG_ID)?.['实际亩产']).toBe('470')

    // 重新打开田间巡检 → 准备开工核对
    const reopened = checkRouteStart(route.id)
    const check = reopened.check!
    expect(check.canStart, '存在未交接的跨线修订时不应直接可开工').toBe(false)
    const point = check.points[0]
    expect(point.claimedActual).toBe(420)
    expect(point.currentActual).toBe(470)
    expect(point.claimedLine).toBe(450)
    expect(point.crossedLine).toBe(true)
    expect(point.decision).toBe('pending')
    expect(point.startable).toBe(false)
    expect(point.recommendation).toBe('adopt-revision')
    expect(point.message).toContain('420')
    expect(point.message).toContain('470')
    expect(point.message).toContain('跨过欠产线')
    expect(check.blocking.join(' ')).toContain('北垄')

    // 重新筛选时北垄已移到「当前不欠产」桶，候选变化可见
    const rescreen = previewCandidates({ ...DEFAULT_FILTER, stubble: '冬小麦茬' })
    expect(rescreen.candidates.some((c) => c.harvestId === BEILONG_ID)).toBe(false)
    const nowAbove = rescreen.inLine.find((c) => c.harvestId === BEILONG_ID)
    expect(nowAbove?.actual).toBe(470)
    expect(nowAbove?.changed).toBe(true)

    // 南垄本轮未进入的原因仍然是缺理论值
    const nanlong = previewCandidates({ ...DEFAULT_FILTER, stubble: '冬小麦茬' }).excluded.find(
      (e) => e.plot === '南垄',
    )
    expect(nanlong?.reasons.join('；')).toContain('未填写同茬理论亩产')
  })

  it('交接方式一：领班按校秤 470 记录交接 → 北垄过线销项，路线不能按欠产开工', () => {
    const route = setupBeilongRoute()
    supplementWeighing({
      harvestId: BEILONG_ID,
      reportedActual: 470,
      operator: '称重员·周敏',
      weighingNo: 'WB-BL-20260612-R1',
    })

    const decision = decideRouteHandoff(route.id, 'P1', 'adopt-revision', '领班·老李')
    expect(decision.ok).toBe(true)
    const point = decision.route!.points[0]
    expect(point.adopted.actual).toBe(470)
    expect(point.adopted.weighingNo).toContain('R1')
    expect(point.disposition).toBe('crossed-closed')
    expect(decision.check?.canStart).toBe(false)
    expect(decision.check?.closedPointCount).toBe(1)

    const start = startRouteById(route.id, '领班·老李')
    expect(start.ok).toBe(false)
    expect(start.message).toContain('没有可开工的欠产核查点')

    // 交接单同时包含北垄新旧值与南垄排除原因，可接手
    const artifacts = routeHandoffArtifacts(route.id)!
    expect(artifacts.text).toContain('北垄')
    expect(artifacts.text).toContain('420')
    expect(artifacts.text).toContain('470')
    expect(artifacts.text).toContain('南垄')
    expect(artifacts.text).toContain('理论亩产')
  })

  it('交接方式二：领班确认仍按领取时 420 依据进场 → 采用原称重记录并可开工', () => {
    const route = setupBeilongRoute()
    supplementWeighing({ harvestId: BEILONG_ID, reportedActual: 470, operator: '称重员·周敏' })

    const decision = decideRouteHandoff(route.id, 'P1', 'keep-claimed', '领班·老李')
    expect(decision.ok).toBe(true)
    const point = decision.route!.points[0]
    expect(point.adopted.actual).toBe(420)
    expect(point.claimed.actual).toBe(420)
    expect(point.disposition).toBe('proceed-claimed')
    expect(decision.check?.canStart).toBe(true)

    const start = startRouteById(route.id, '领班·老李')
    expect(start.ok).toBe(true)
    expect(start.route!.status).toBe('进行中')
    expect(start.route!.startedAt).toBeTruthy()
  })
})

function listHarvest(): EntryRow[] {
  // 直接走持久层读取，保证与服务同一份缓存
  return JSON.parse(localStorage.getItem('field-patrol:entries') ?? '{}').harvest as EntryRow[]
}
