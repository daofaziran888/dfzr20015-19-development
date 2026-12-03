<template>
  <div class="uy-start-check" data-testid="start-check-panel">
    <div v-if="loading" class="uy-muted">正在核对路线与最新过磅记录…</div>
    <template v-else-if="check && route">
      <div
        class="uy-verdict"
        :class="check.canStart ? 'is-ok' : 'is-blocked'"
        data-testid="start-check-banner"
        :data-can-start="String(check.canStart)"
      >
        <strong>{{ check.headline }}</strong>
        <span>路线状态：{{ check.routeStatus }} · 可开工点 {{ check.startablePointCount }}/{{ check.points.length }} · 销项点 {{ check.closedPointCount }}</span>
      </div>

      <ul v-if="check.blocking.length" class="uy-blocking" data-testid="start-check-blocking">
        <li v-for="(item, index) in check.blocking" :key="index">{{ item }}</li>
      </ul>

      <ol class="uy-handoff-list">
        <li
          v-for="point in viewPoints"
          :key="point.pointId"
          class="uy-handoff-point"
          :class="pointClass(point)"
          :data-testid="`start-check-point-${point.pointId}`"
        >
          <header>
            <strong>{{ point.plot }} · {{ point.stubble }} · 原样方 {{ point.quadrat }}</strong>
            <span class="uy-badge" :class="badgeClass(point)">{{ point.dispositionLabel }}</span>
          </header>
          <div class="uy-values">
            <div><span>领取时采用</span><b>{{ fmt(point.claimedActual) }} 公斤/亩</b><small>欠产线 {{ fmt(point.claimedLine) }}</small></div>
            <div class="uy-arrow">→</div>
            <div><span>当前最新称重</span><b :class="{ 'uy-cross': point.crossedLine }">{{ fmt(point.currentActual) }} 公斤/亩</b><small>欠产线 {{ fmt(point.currentLine) }}</small></div>
            <div><span>称重修订</span><b>{{ point.revisionCount }} 次</b><small>{{ point.latestRevision?.operator || '原始过磅' }}</small></div>
          </div>
          <p class="uy-point-message" data-testid="start-check-message">{{ point.message }}</p>

          <div v-if="point.decision === 'pending' && point.changedFromClaim && !point.startable" class="uy-handoff-actions">
            <input
              v-model="operator"
              class="uy-operator-input"
              data-testid="handoff-operator"
              placeholder="交接领班姓名"
              aria-label="交接领班姓名"
            />
            <button
              class="btn primary"
              type="button"
              :data-testid="`handoff-adopt-${point.pointId}`"
              :disabled="busyPoint === point.pointId"
              @click="decide(point.pointId, 'adopt-revision')"
            >
              按校秤修订 {{ fmt(point.currentActual) }} 交接{{ point.crossedLine ? '（过线销项）' : '并改基线' }}
            </button>
            <button
              class="btn"
              type="button"
              :data-testid="`handoff-keep-${point.pointId}`"
              :disabled="busyPoint === point.pointId"
              @click="decide(point.pointId, 'keep-claimed')"
            >
              确认仍按领取依据 {{ fmt(point.claimedActual) }} 开工
            </button>
          </div>
        </li>
      </ol>

      <div class="uy-start-actions">
        <label class="uy-operator-field">
          <span>开工负责人</span>
          <input v-model="operator" data-testid="start-operator" placeholder="领班姓名" />
        </label>
        <button
          class="btn primary uy-start-btn"
          type="button"
          data-testid="start-route-btn"
          :disabled="!check.canStart || busy"
          @click="start"
        >
          {{ route.status === '进行中' ? '路线已开工' : '核对通过，开始巡检开工' }}
        </button>
        <span v-if="actionMessage" class="uy-action-message" :class="{ 'is-error': !actionOk }" data-testid="start-action-message">{{ actionMessage }}</span>
      </div>
    </template>
    <p v-else class="error-text">未找到路线数据</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  checkRouteStart,
  decideRouteHandoff,
  loadOperator,
  startRouteById,
} from '@/api/route-service'
import { formatKg, type PointHandoff, type StartCheck, type UnderYieldRoute } from '@/domain/underyield-route'

const props = defineProps<{ routeId: string }>()
const emit = defineEmits<{ (event: 'changed'): void }>()

const route = ref<UnderYieldRoute | null>(null)
const check = ref<StartCheck | null>(null)
const loading = ref(true)
const busy = ref(false)
const busyPoint = ref<string | null>(null)
const actionMessage = ref('')
const actionOk = ref(true)
const operator = ref(loadOperator().name || '领班')

const fmt = (value: number | null | undefined) => formatKg(value)

// 给 PointHandoff 补一个展示标签（领域层保持纯数据，标签在视图层派生）。
type ViewPoint = PointHandoff & { dispositionLabel: string }
const viewPoints = computed<ViewPoint[]>(() =>
  (check.value?.points ?? []).map((p) => ({ ...p, dispositionLabel: dispositionLabel(p) })),
)

function dispositionLabel(p: PointHandoff): string {
  if (p.decision === 'adopt-revision') return p.disposition === 'crossed-closed' ? '已交接·过线销项' : '已交接·按修订改基线'
  if (p.decision === 'keep-claimed') return '已确认·按领取依据'
  if (!p.changedFromClaim) return '依据一致'
  if (p.crossedLine) return '迟到修订·已跨线'
  return '迟到修订·待交接'
}

function pointClass(p: PointHandoff): string {
  if (p.disposition === 'crossed-closed') return 'is-closed'
  if (p.startable) return 'is-ready'
  if (p.changedFromClaim) return 'is-handoff'
  return ''
}

function badgeClass(p: PointHandoff): string {
  if (p.disposition === 'crossed-closed') return 'uy-badge-closed'
  if (p.startable) return 'uy-badge-ok'
  if (p.changedFromClaim) return 'uy-badge-warn'
  return 'uy-badge-muted'
}

async function refresh() {
  loading.value = true
  try {
    const result = checkRouteStart(props.routeId)
    route.value = result.route ?? null
    check.value = result.check ?? null
  } finally {
    loading.value = false
  }
}

async function decide(pointId: string, decision: 'adopt-revision' | 'keep-claimed') {
  busyPoint.value = pointId
  actionMessage.value = ''
  try {
    const result = decideRouteHandoff(props.routeId, pointId, decision, operator.value || '领班')
    actionOk.value = result.ok
    actionMessage.value = result.message
    if (result.ok) {
      route.value = result.route ?? route.value
      check.value = result.check ?? check.value
      emit('changed')
      await refresh()
    }
  } finally {
    busyPoint.value = null
  }
}

async function start() {
  busy.value = true
  actionMessage.value = ''
  try {
    const result = startRouteById(props.routeId, operator.value || '领班')
    actionOk.value = result.ok
    actionMessage.value = result.message
    if (result.ok) {
      route.value = result.route ?? route.value
      check.value = result.check ?? check.value
      emit('changed')
      await refresh()
    } else {
      check.value = result.check ?? check.value
      route.value = result.route ?? route.value
    }
  } finally {
    busy.value = false
  }
}

defineExpose({ refresh })
onMounted(refresh)
</script>
