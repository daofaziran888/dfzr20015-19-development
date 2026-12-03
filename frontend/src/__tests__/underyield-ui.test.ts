/**
 * 组件级验收：在挂载真实 Vue 页面的情况下走一遍手机流程——
 * 收割测产页补记 → 欠产路线页筛选/生成/领取 → 开工核对跨线交接；
 * 以及田间巡检页关联路线面板的「准备开工核对」。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import WorkbenchView from '@/views/WorkbenchView.vue'
import UnderYieldView from '@/views/UnderYieldView.vue'
import { resetModule } from '@/api/local-service'
import {
  claimRouteById,
  generateRoute,
  previewCandidates,
  resetRoutes,
  supplementWeighing,
} from '@/api/route-service'
import { DEFAULT_FILTER } from '@/domain/underyield-route'

function makeRouter(path = '/') {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/underyield', component: { template: '<div />' } },
      { path: '/inspection', component: { template: '<div />' } },
    ],
  })
}

async function flush(times = 3) {
  for (let i = 0; i < times; i++) await flushPromises()
}

function resetScenario() {
  localStorage.clear()
  resetRoutes()
  resetModule('harvest')
}

describe('收割测产页：校秤补记弹窗', () => {
  beforeEach(resetScenario)

  it('在北垄记录上补记 470，行数据与修订链更新且原依据保留', async () => {
    const router = makeRouter('/harvest')
    const wrapper = mount(WorkbenchView, {
      props: { moduleKey: 'harvest' },
      global: { plugins: [router] },
    })
    await flush()

    const supplementButton = wrapper.find('[data-testid="supplement-6"]')
    expect(supplementButton.exists()).toBe(true)
    await supplementButton.trigger('click')
    await flush()

    const modal = wrapper.find('[data-testid="supplement-modal"]')
    expect(modal.exists()).toBe(true)
    expect(modal.text()).toContain('北垄')
    expect(modal.text()).toContain('420')
    expect(modal.text()).toContain('WB-BL-20260612-01')

    await wrapper.find('[data-testid="supplement-value"]').setValue('470')
    await wrapper.find('[data-testid="supplement-operator"]').setValue('称重员·周敏')
    await wrapper.find('[data-testid="supplement-weighing-no"]').setValue('WB-BL-20260612-R1')
    await wrapper.find('[data-testid="supplement-submit"]').trigger('submit')
    await flush()

    expect(wrapper.find('[data-testid="supplement-success"]').text()).toContain('470')
    // 表格行按钮出现补记次数
    expect(wrapper.find('[data-testid="supplement-6"]').text()).toContain('（1）')

    const stored = JSON.parse(localStorage.getItem('field-patrol:entries') ?? '{}') as {
      harvest: Array<Record<string, unknown>>
    }
    const beilong = stored.harvest.find((r) => r.id === 6)
    expect(beilong?.['实际亩产']).toBe('470')
    const revisions = beilong?.weighingRevisions as Array<{ previousActual: number; reportedActual: number }>
    expect(revisions[0]).toMatchObject({ previousActual: 420, reportedActual: 470 })
    expect((beilong?.weighingBasis as { weighingNo: string }).weighingNo).toBe('WB-BL-20260612-01')
    wrapper.unmount()
  })
})

describe('欠产核查路线页：筛选 → 生成 → 领取 → 迟到修订开工核对', () => {
  beforeEach(resetScenario)

  it('完整 UI 脚本：北垄 420 领取后补记 470，重开核对显示跨线阻断与交接按钮', async () => {
    const router = makeRouter('/underyield')
    await router.push('/underyield')
    const wrapper = mount(UnderYieldView, { global: { plugins: [router] } })
    await flush()

    // 筛选地块 = 北垄
    await wrapper.find('[data-testid="uy-filter-plot"]').setValue('北垄')
    await flush(2)
    expect(wrapper.find('[data-testid="uy-candidate-6"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="uy-candidate-6"]').text()).toContain('420')
    expect(wrapper.find('[data-testid="uy-candidate-6"]').text()).toContain('450')
    // 南垄原因在筛选页排除清单可见（默认/全量口径下的规则由服务测试覆盖，
    // 这里地块筛选后南垄仍带理论值缺失原因）
    expect(wrapper.find('[data-testid="uy-excluded"]').text()).toContain('南垄')
    expect(wrapper.find('[data-testid="uy-excluded"]').text()).toContain('理论亩产')

    // 生成路线（默认勾选北垄）
    await wrapper.find('[data-testid="uy-generate"]').trigger('click')
    await flush(2)
    expect(wrapper.find('[data-testid="uy-route-detail"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="uy-route-status"]').text()).toBe('待领取')

    // 领班领取
    await wrapper.find('[data-testid="uy-foreman"]').setValue('领班·老李')
    await wrapper.find('[data-testid="uy-claim"]').trigger('click')
    await flush(3)
    expect(wrapper.find('[data-testid="uy-route-status"]').text()).toBe('已领取')
    // 领取后核对自动运行：依据一致 → 可开工
    const bannerBefore = wrapper.find('[data-testid="start-check-banner"]')
    expect(bannerBefore.attributes('data-can-start')).toBe('true')

    // 称重员在收割测产页补记 470（同一部手机、同一原样方）
    const supplement = supplementWeighing({
      harvestId: 6,
      reportedActual: 470,
      operator: '称重员·周敏',
      weighingNo: 'WB-BL-20260612-R1',
    })
    expect(supplement.ok).toBe(true)

    // 重新打开 / 刷新路线页数据
    await wrapper.find('[data-testid="uy-refresh"]').trigger('click')
    await flush(4)

    const bannerAfter = wrapper.find('[data-testid="start-check-banner"]')
    expect(bannerAfter.attributes('data-can-start')).toBe('false')
    expect(bannerAfter.classes()).toContain('is-blocked')
    const pointPanel = wrapper.find('[data-testid="start-check-point-P1"]')
    expect(pointPanel.text()).toContain('420')
    expect(pointPanel.text()).toContain('470')
    expect(pointPanel.text()).toContain('跨过欠产线')
    // 交接按钮出现，且开工按钮禁用
    expect(wrapper.find('[data-testid="handoff-adopt-P1"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="handoff-keep-P1"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="start-route-btn"]').attributes('disabled')).toBeDefined()

    // 路线详情内保留南垄未进入原因
    expect(wrapper.find('[data-testid="uy-route-excluded"]').text()).toContain('南垄')
    expect(wrapper.find('[data-testid="uy-route-excluded"]').text()).toContain('理论亩产')

    // 领班选择按校秤修订交接 → 销项，开工仍不可用
    await wrapper.find('[data-testid="handoff-adopt-P1"]').trigger('click')
    await flush(4)
    expect(wrapper.find('[data-testid="start-check-point-P1"]').text()).toContain('销项')
    expect(wrapper.find('[data-testid="start-route-btn"]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })
})

describe('田间巡检页：关联欠产路线并准备开工', () => {
  beforeEach(resetScenario)

  it('巡检页面板列出已领取路线，核对展示跨线交接阻断', async () => {
    const filter = { ...DEFAULT_FILTER, plot: '北垄' }
    const key = previewCandidates(filter).candidates[0].identityKey
    const generated = generateRoute(filter, { selectedKeys: [key], operator: '领班·老李' })
    const routeId = generated.route!.id
    claimRouteById(routeId, '领班·老李')
    supplementWeighing({ harvestId: 6, reportedActual: 470, operator: '称重员·周敏' })

    const router = makeRouter('/inspection')
    const wrapper = mount(WorkbenchView, {
      props: { moduleKey: 'inspection' },
      global: { plugins: [router] },
    })
    await flush()

    const panel = wrapper.find('[data-testid="inspection-route-panel-host"]')
    expect(panel.exists()).toBe(true)
    const runButton = wrapper.find(`[data-testid="inspection-run-check-${routeId}"]`)
    expect(runButton.exists()).toBe(true)
    await runButton.trigger('click')
    await flush(4)

    const banner = wrapper.find('[data-testid="start-check-banner"]')
    expect(banner.exists()).toBe(true)
    expect(banner.attributes('data-can-start')).toBe('false')
    expect(wrapper.find('[data-testid="start-check-point-P1"]').text()).toContain('470')
    wrapper.unmount()
  })
})
