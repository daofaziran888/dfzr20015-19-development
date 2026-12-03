<template>
  <section class="uy-inspection-panel" data-testid="inspection-route-panel">
    <header class="uy-panel-head">
      <div>
        <h3>关联欠产核查路线</h3>
        <p>田间巡检接续欠产核查：打开路线做「准备开工」交接核对，识别领取后到达的过磅修订。</p>
      </div>
      <RouterLink class="btn" to="/underyield" data-testid="inspection-goto-route">前往欠产筛选与路线</RouterLink>
    </header>

    <p v-if="!routes.length" class="uy-empty-inline" data-testid="inspection-route-empty">
      还没有欠产核查路线。先到「收割测产 → 欠产核查路线」按地块、茬口、已确认亩产筛选并生成路线，领班领取后回到这里开工。
    </p>

    <div v-for="route in routes" :key="route.id" class="uy-inspection-route" :data-testid="`inspection-route-${route.id}`">
      <div class="uy-route-row">
        <div class="uy-route-meta">
          <strong>{{ route.name }}</strong>
          <span class="uy-badge" :class="statusBadgeClass(route.status)">{{ route.status }}</span>
          <small>{{ route.id }} · {{ route.points.length }} 个原样方点 · 领班 {{ route.foreman || '待领取' }}</small>
        </div>
        <div class="uy-route-actions">
          <button
            class="btn primary"
            type="button"
            :data-testid="`inspection-run-check-${route.id}`"
            @click="toggleCheck(route.id)"
          >
            {{ expandedId === route.id ? '收起开工核对' : '准备开工核对' }}
          </button>
          <RouterLink class="link" :to="`/underyield?id=${encodeURIComponent(route.id)}`">打开路线详情</RouterLink>
        </div>
      </div>
      <RouteStartCheck v-if="expandedId === route.id" :key="`${route.id}-${checkNonce}`" :route-id="route.id" @changed="reload" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import RouteStartCheck from '@/components/RouteStartCheck.vue'
import { listRoutes } from '@/api/route-service'
import type { UnderYieldRoute } from '@/domain/underyield-route'

const routes = ref<UnderYieldRoute[]>([])
const expandedId = ref<string | null>(null)
const checkNonce = ref(0)

function reload() {
  routes.value = listRoutes()
}

function toggleCheck(id: string) {
  if (expandedId.value === id) {
    expandedId.value = null
    return
  }
  expandedId.value = id
  checkNonce.value += 1
}

function statusBadgeClass(status: string): string {
  if (status === '进行中') return 'uy-badge-ok'
  if (status === '已领取') return 'uy-badge-warn'
  if (status === '待领取') return 'uy-badge-muted'
  return 'uy-badge-closed'
}

onMounted(reload)

defineExpose({ reload })
</script>
