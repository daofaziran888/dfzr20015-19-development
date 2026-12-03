<template>
  <section class="page uy-page" data-testid="uy-page">
    <header class="page-head">
      <div>
        <h2>欠产核查路线</h2>
        <p class="page-desc">
          在手机上按地块、茬口和已确认亩产筛出欠产样点，生成领班可接手的核查路线；
          称重员可在「收割测产」页按原样方补记校秤复称，开工前自动核对迟到修订如何交接。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" data-testid="uy-refresh" @click="refreshAll">刷新数据</button>
      </div>
    </header>

    <!-- ============ 筛选 + 候选 + 路线列表 ============ -->
    <div v-if="!selected" class="uy-list-mode" data-testid="uy-list-mode">
      <form class="filter-bar uy-filter-bar" @submit.prevent="generate">
        <label class="filter-item">
          <span>地块</span>
          <select v-model="filter.plot" data-testid="uy-filter-plot">
            <option value="">全部地块</option>
            <option v-for="plot in plotOptions" :key="plot" :value="plot">{{ plot }}</option>
          </select>
        </label>
        <label class="filter-item">
          <span>茬口</span>
          <select v-model="filter.stubble" data-testid="uy-filter-stubble">
            <option value="">全部茬口</option>
            <option v-for="stubble in stubbleOptions" :key="stubble" :value="stubble">{{ stubble }}</option>
          </select>
        </label>
        <label class="filter-item">
          <span>已确认亩产下限（公斤/亩）</span>
          <input v-model="filter.yieldMin" type="number" min="0" step="0.1" inputmode="decimal" data-testid="uy-filter-yield-min" placeholder="如 400" />
        </label>
        <label class="filter-item">
          <span>已确认亩产上限（公斤/亩）</span>
          <input v-model="filter.yieldMax" type="number" min="0" step="0.1" inputmode="decimal" data-testid="uy-filter-yield-max" placeholder="如 450" />
        </label>
        <label class="uy-check-item">
          <input v-model="filter.confirmedOnly" type="checkbox" data-testid="uy-filter-confirmed" />
          <span>仅比较已确认亩产</span>
        </label>
        <button class="btn ghost" type="button" data-testid="uy-reset" @click="resetFilter">重置条件</button>
      </form>

      <div class="stat-row uy-stats">
        <article class="stat-card"><span class="stat-label">欠产候选样点</span><strong class="stat-value uy-text-danger">{{ bundle.candidates.length }}</strong></article>
        <article class="stat-card"><span class="stat-label">满足前提但已达标</span><strong class="stat-value">{{ bundle.inLine.length }}</strong></article>
        <article class="stat-card"><span class="stat-label">未进入本轮记录</span><strong class="stat-value">{{ bundle.excluded.length }}</strong></article>
        <article class="stat-card"><span class="stat-label">合并重复上传</span><strong class="stat-value">{{ bundle.duplicatesMerged.length }}</strong></article>
      </div>

      <section class="uy-candidate-section">
        <div class="uy-section-head">
          <h3>欠产样点 <small>只比较同一茬确有理论亩产的记录，按缺口排序</small></h3>
          <span class="uy-count" data-testid="uy-candidate-count">{{ bundle.candidates.length }} 个待查点</span>
        </div>

        <p v-if="errorMessage" class="error-text" data-testid="uy-error">{{ errorMessage }}</p>

        <div v-if="!bundle.candidates.length" class="empty-state uy-empty" data-testid="uy-candidate-empty">
          当前筛选条件下没有位于欠产线（同茬理论亩产）一侧的已确认样点。
          <br />若某地块尚未填写理论亩产，会在下方「未进入本轮的记录」中说明原因。
        </div>

        <article
          v-for="(candidate, index) in bundle.candidates"
          :key="candidate.identityKey"
          class="uy-candidate-card"
          :data-testid="`uy-candidate-${candidate.harvestId}`"
          :data-plot="candidate.plot"
        >
          <label class="uy-pick" :aria-label="`选择 ${candidate.plot} 样点`">
            <input
              type="checkbox"
              :checked="picked.includes(candidate.identityKey)"
              :data-testid="`uy-pick-${index}`"
              @change="togglePick(candidate.identityKey)"
            />
          </label>
          <div class="uy-candidate-body">
            <header class="uy-candidate-head">
              <strong class="uy-plot-name">{{ candidate.plot }}</strong>
              <span class="uy-badge uy-badge-danger" data-testid="uy-candidate-status">
                欠产：{{ formatKg(candidate.actual) }} &lt; 线 {{ formatKg(candidate.line) }}
              </span>
              <span v-if="candidate.changed" class="uy-badge uy-badge-warn">
                已有补记 {{ candidate.revisionCount }} 次
              </span>
              <span v-if="candidate.duplicateMerged" class="uy-badge uy-badge-muted">
                合并 {{ candidate.duplicateCount }} 笔重复
              </span>
            </header>
            <dl class="uy-candidate-dl">
              <div><dt>茬口</dt><dd>{{ candidate.stubble }}</dd></div>
              <div><dt>原样方</dt><dd>{{ candidate.quadrat }}</dd></div>
              <div><dt>测产记录</dt><dd>{{ candidate.recordNo }}</dd></div>
              <div><dt>称重单号</dt><dd>{{ candidate.weighingNo }}</dd></div>
              <div><dt>理论亩产（欠产线）</dt><dd>{{ formatKg(candidate.theoretical) }} 公斤/亩</dd></div>
              <div><dt>当前确认亩产</dt><dd>{{ formatKg(candidate.actual) }} 公斤/亩</dd></div>
              <div><dt>缺口</dt><dd class="uy-text-danger">低 {{ formatKg(candidate.gap) }} 公斤/亩</dd></div>
              <div><dt>取值来源</dt><dd>{{ candidate.source }}</dd></div>
            </dl>
            <p v-if="candidate.changed && candidate.latestRevision" class="uy-change-note" data-testid="uy-candidate-change">
              补记变化：{{ formatKg(candidate.latestRevision.previousActual) }} → {{ formatKg(candidate.latestRevision.reportedActual) }}
              公斤/亩（{{ candidate.latestRevision.operator }} · {{ candidate.latestRevision.at }}）；补记前过磅依据已保留。
            </p>
          </div>
        </article>

        <div class="uy-generate-bar">
          <span>已选 <strong data-testid="uy-picked-count">{{ picked.length }}</strong> / {{ bundle.candidates.length }} 个样点</span>
          <button class="btn primary uy-generate-btn" type="button" data-testid="uy-generate" :disabled="!picked.length || generating" @click="generate">
            {{ generating ? '生成中…' : '生成可接手的欠产核查路线' }}
          </button>
        </div>
        <p v-if="actionMessage" class="uy-action-message" :class="{ 'is-error': !actionOk }" data-testid="uy-action-message">{{ actionMessage }}</p>
      </section>

      <section v-if="bundle.inLine.length" class="uy-inline-section" data-testid="uy-inline">
        <h3>满足同一茬理论值比较前提、但当前不在欠产侧（{{ bundle.inLine.length }}）</h3>
        <ul class="uy-inline-list">
          <li v-for="c in bundle.inLine" :key="c.identityKey">
            <strong>{{ c.plot }} · {{ c.quadrat }}</strong>
            现行 {{ formatKg(c.actual) }} / 理论线 {{ formatKg(c.line) }}
            <span class="uy-badge uy-badge-ok">{{ c.side === 'above' ? '已过线' : '在线上' }}</span>
            <span v-if="c.changed" class="uy-badge uy-badge-warn">含校秤补记</span>
          </li>
        </ul>
      </section>

      <section class="uy-excluded-section" data-testid="uy-excluded">
        <h3>未进入本轮的记录及原因（{{ bundle.excluded.length }}）</h3>
        <ul class="uy-excluded-list">
          <li v-for="item in bundle.excluded" :key="item.identityKey" class="uy-excluded-item" data-testid="uy-excluded-item">
            <strong>{{ item.plot }} · {{ item.stubble }} · {{ item.recordNo || `#${item.harvestId}` }}</strong>
            <span class="uy-excluded-reason">{{ item.reasons.join('；') }}</span>
          </li>
          <li v-if="!bundle.excluded.length" class="uy-muted">没有被排除的记录。</li>
        </ul>
      </section>

      <section class="uy-route-list-section" data-testid="uy-route-list">
        <h3>已生成的核查路线（{{ routes.length }}）</h3>
        <div v-if="!routes.length" class="empty-state">还没有路线，选择候选样点后生成。</div>
        <article v-for="item in routes" :key="item.id" class="uy-route-card" :data-testid="`uy-route-card-${item.id}`">
          <div class="uy-route-card-main">
            <strong>{{ item.name }}</strong>
            <span class="uy-badge" :class="statusBadgeClass(item.status)">{{ item.status }}</span>
            <small>{{ item.id }} · {{ item.points.length }} 点 · {{ item.createdAt }} · 领班 {{ item.foreman || '待领取' }}</small>
          </div>
          <button class="btn primary" type="button" :data-testid="`uy-open-route-${item.id}`" @click="openRoute(item.id)">
            打开路线
          </button>
        </article>
      </section>
    </div>

    <!-- ============ 路线详情 / 接手 / 开工核对 ============ -->
    <div v-else class="uy-detail-mode" data-testid="uy-detail-mode">
      <div class="uy-detail-top">
        <button class="btn ghost" type="button" data-testid="uy-back" @click="backToList">← 返回筛选与路线列表</button>
        <RouterLink class="btn" to="/inspection" data-testid="uy-goto-inspection">去田间巡检准备开工</RouterLink>
      </div>

      <section class="uy-route-detail" data-testid="uy-route-detail">
        <header class="uy-detail-head">
          <div>
            <h3>{{ selected.name }}</h3>
            <p class="uy-muted">
              {{ selected.id }} · 生成于 {{ selected.createdAt }} · 创建人 {{ selected.createdBy }}
            </p>
            <p class="uy-filter-line">筛选：{{ filterSummary(selected.filter) }}</p>
          </div>
          <span class="uy-badge uy-badge-lg" :class="statusBadgeClass(selected.status)" data-testid="uy-route-status">{{ selected.status }}</span>
        </header>

        <div class="uy-detail-actions">
          <template v-if="selected.status === '待领取'">
            <label class="uy-operator-field">
              <span>领班姓名（领取人）</span>
              <input v-model="foremanName" data-testid="uy-foreman" placeholder="例如：领班·老李" />
            </label>
            <button class="btn primary" type="button" data-testid="uy-claim" :disabled="claiming" @click="claim">
              {{ claiming ? '领取中…' : '领取核查（接手路线）' }}
            </button>
          </template>
          <span v-if="selected.foreman" class="uy-foreman-line" data-testid="uy-foreman-info">
            已由 <strong>{{ selected.foreman }}</strong> 接手{{ selected.claimedAt ? `（${selected.claimedAt}）` : '' }}
          </span>
          <button class="btn" type="button" data-testid="uy-export" @click="exportHandoff('txt')">导出接手路线单（文本）</button>
          <button class="btn ghost" type="button" data-testid="uy-export-json" @click="exportHandoff('json')">导出路线 JSON</button>
        </div>
        <p v-if="actionMessage" class="uy-action-message" :class="{ 'is-error': !actionOk }" data-testid="uy-detail-message">{{ actionMessage }}</p>

        <section class="uy-points-section">
          <h4>核查点与称重依据（{{ selected.points.length }}）</h4>
          <ol class="uy-point-cards">
            <li v-for="point in selected.points" :key="point.pointId" class="uy-point-card" :data-testid="`uy-point-${point.pointId}`">
              <header>
                <b class="uy-order">#{{ point.order }}</b>
                <strong>{{ point.plot }} · {{ point.stubble }} · 原样方 {{ point.quadrat }}</strong>
                <span class="uy-badge" :class="handoffBadgeClass(point)">{{ handoffLabel(point) }}</span>
              </header>
              <div class="uy-values">
                <div class="uy-value-box">
                  <span>领取时过磅依据（快照）</span>
                  <b>{{ formatKg(point.claimed.actual) }} 公斤/亩</b>
                  <small>欠产线 {{ formatKg(point.claimed.line) }} · {{ point.claimed.weighingNo }} · {{ point.claimed.source }}</small>
                </div>
                <div class="uy-value-arrow">⇄</div>
                <div class="uy-value-box" :class="{ 'uy-value-revised': point.adopted.actual !== point.claimed.actual }">
                  <span>路线当前采用记录</span>
                  <b>{{ formatKg(point.adopted.actual) }} 公斤/亩</b>
                  <small>{{ point.adopted.weighingNo }} · {{ point.adopted.source }}</small>
                </div>
              </div>
            </li>
          </ol>
        </section>

        <section v-if="selected.excluded.length" class="uy-excluded-in-route" data-testid="uy-route-excluded">
          <h4>本轮未进入的记录及原因（{{ selected.excluded.length }}）</h4>
          <ul class="uy-excluded-list">
            <li v-for="item in selected.excluded" :key="item.identityKey" class="uy-excluded-item" data-testid="uy-route-excluded-item">
              <strong>{{ item.plot }} · {{ item.stubble }} · {{ item.recordNo || `#${item.harvestId}` }}</strong>
              <span class="uy-excluded-reason">{{ item.reasons.join('；') }}</span>
            </li>
          </ul>
        </section>

        <section class="uy-check-section">
          <h4>准备开工交接核对（与田间巡检同一套判定）</h4>
          <RouteStartCheck ref="startCheckRef" :route-id="selected.id" @changed="onCheckChanged" />
        </section>

        <section class="uy-events-section">
          <h4>路线流转与交接记录</h4>
          <ol class="uy-event-log" data-testid="uy-events">
            <li v-for="event in selected.events" :key="event.id">
              <time>{{ event.at }}</time>
              <em>{{ event.type }}{{ event.operator ? ` · ${event.operator}` : '' }}</em>
              <span>{{ event.message }}</span>
            </li>
          </ol>
        </section>
      </section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import RouteStartCheck from '@/components/RouteStartCheck.vue'
import {
  claimRouteById,
  generateRoute,
  harvestPlotOptions,
  harvestStubbleOptions,
  listRoutes,
  loadOperator,
  previewCandidates,
  routeHandoffArtifacts,
} from '@/api/route-service'
import {
  DEFAULT_FILTER,
  filterSummary,
  formatKg,
  handoffLabel,
  type UnderYieldFilter,
  type UnderYieldRoute,
  type RoutePoint,
} from '@/domain/underyield-route'

type StartCheckHandle = { refresh: () => Promise<void> }

const routeQuery = useRoute()
const router = useRouter()

const filter = ref<UnderYieldFilter>({ ...DEFAULT_FILTER })
const dataTick = ref(0)
const plotOptions = ref<string[]>([])
const stubbleOptions = ref<string[]>([])
const routes = ref<UnderYieldRoute[]>([])
const selected = ref<UnderYieldRoute | null>(null)
const selectedId = ref('')
const picked = ref<string[]>([])
const generating = ref(false)
const claiming = ref(false)
const startCheckRef = ref<StartCheckHandle | null>(null)
const foremanName = ref(loadOperator().role === '领班' ? loadOperator().name || '领班' : '领班')
const actionMessage = ref('')
const actionOk = ref(true)
const errorMessage = ref('')

const bundle = computed(() => {
  void dataTick.value
  return previewCandidates(filter.value)
})

watch(
  bundle,
  (value) => {
    picked.value = value.candidates.map((candidate) => candidate.identityKey)
  },
  { immediate: true },
)

function refreshOptions() {
  plotOptions.value = harvestPlotOptions()
  stubbleOptions.value = harvestStubbleOptions()
}

function refreshRoutes() {
  routes.value = listRoutes()
}

function refreshAll() {
  dataTick.value += 1
  refreshOptions()
  refreshRoutes()
  if (selectedId.value) loadSelected(selectedId.value)
}

function loadSelected(id: string) {
  const found = listRoutes().find((item) => item.id === id) ?? null
  selected.value = found
  selectedId.value = found ? found.id : ''
  void nextTick(() => {
    void startCheckRef.value?.refresh()
  })
}

function resetFilter() {
  filter.value = { ...DEFAULT_FILTER }
}

function togglePick(key: string) {
  if (picked.value.includes(key)) {
    picked.value = picked.value.filter((item) => item !== key)
  } else {
    picked.value = [...picked.value, key]
  }
}

async function generate() {
  actionMessage.value = ''
  errorMessage.value = ''
  generating.value = true
  try {
    const result = generateRoute(filter.value, {
      selectedKeys: picked.value,
      operator: foremanName.value || '领班',
    })
    actionOk.value = result.ok
    actionMessage.value = result.message
    if (!result.ok || !result.route) {
      errorMessage.value = result.message
      return
    }
    refreshRoutes()
    openRoute(result.route.id)
  } finally {
    generating.value = false
  }
}

function openRoute(id: string) {
  selectedId.value = id
  router.replace({ path: '/underyield', query: { id } })
  loadSelected(id)
  window.scrollTo({ top: 0 })
}

function backToList() {
  selected.value = null
  selectedId.value = ''
  router.replace({ path: '/underyield' })
  refreshRoutes()
}

function claim() {
  if (!selected.value) return
  claiming.value = true
  actionMessage.value = ''
  const result = claimRouteById(selected.value.id, foremanName.value || '领班')
  actionOk.value = result.ok
  actionMessage.value = result.message
  claiming.value = false
  if (result.ok) {
    refreshRoutes()
    loadSelected(selected.value.id)
  }
}

function onCheckChanged() {
  refreshRoutes()
  if (selectedId.value) loadSelected(selectedId.value)
}

function download(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

function exportHandoff(kind: 'txt' | 'json') {
  if (!selected.value) return
  const artifacts = routeHandoffArtifacts(selected.value.id)
  if (!artifacts) return
  if (kind === 'txt') {
    download(artifacts.filename, `﻿${artifacts.text}`, 'text/plain;charset=utf-8')
  } else {
    download(`${selected.value.id}-route.json`, artifacts.json, 'application/json;charset=utf-8')
  }
  actionOk.value = true
  actionMessage.value = '接手路线单已导出，可交给领班与田间巡检人员'
}

function statusBadgeClass(status: string): string {
  if (status === '进行中') return 'uy-badge-ok'
  if (status === '已领取') return 'uy-badge-warn'
  if (status === '待领取') return 'uy-badge-muted'
  return 'uy-badge-closed'
}

function handoffBadgeClass(point: RoutePoint): string {
  if (point.disposition === 'crossed-closed') return 'uy-badge-closed'
  if (point.handoffDecision === 'keep-claimed' || point.disposition === 'rebased-ready') return 'uy-badge-ok'
  if (point.adopted.actual !== point.claimed.actual) return 'uy-badge-warn'
  return 'uy-badge-muted'
}

onMounted(() => {
  refreshOptions()
  refreshRoutes()
  const queryId = typeof routeQuery.query.id === 'string' ? routeQuery.query.id : ''
  if (queryId) loadSelected(queryId)
})
</script>
