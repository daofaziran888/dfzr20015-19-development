<template>
  <div class="modal-backdrop uy-modal-backdrop" data-testid="supplement-modal" @click.self="emit('close')">
    <form class="modal uy-modal" @submit.prevent="submit">
      <h3>补记校秤后复称结果</h3>
      <p class="uy-modal-sub">
        原样方：<strong>{{ row['地块编号'] }} · {{ row['茬口'] || '未填茬口' }} · {{ row['样方编号'] || row['登记编号'] }}</strong>
        ；补记将追加到同一原样方，不覆盖补记前过磅依据。
      </p>

      <div class="uy-basis-box" data-testid="supplement-basis">
        <div><span>补记前实际亩产</span><strong>{{ currentActual ?? '—' }} 公斤/亩</strong></div>
        <div><span>同茬理论亩产（欠产线）</span><strong>{{ row['理论亩产'] || '未填' }} 公斤/亩</strong></div>
        <div><span>原过磅单号</span><strong>{{ basis?.weighingNo || row['登记编号'] || '—' }}</strong></div>
        <div v-if="basis?.scaleNo"><span>原秤号</span><strong>{{ basis.scaleNo }}</strong></div>
        <div v-if="basis?.note" class="uy-basis-note"><span>过磅依据</span><strong>{{ basis.note }}</strong></div>
      </div>

      <div v-if="revisions.length" class="uy-history" data-testid="supplement-history">
        <h4>已补记修订（{{ revisions.length }}）</h4>
        <ol>
          <li v-for="rev in revisions" :key="rev.id">
            <span>{{ rev.at }}</span>
            <em>{{ rev.operator }} · {{ rev.kind }}</em>
            <strong>{{ rev.previousActual }} → {{ rev.reportedActual }} 公斤/亩</strong>
          </li>
        </ol>
      </div>

      <label class="create-field">
        <span>校秤后复称亩产（公斤/亩）*</span>
        <input
          v-model.number="form.reportedActual"
          type="number"
          step="0.1"
          min="0"
          required
          data-testid="supplement-value"
          placeholder="例如：470"
        />
      </label>
      <div class="uy-form-grid">
        <label class="create-field">
          <span>复称称重单号</span>
          <input v-model="form.weighingNo" data-testid="supplement-weighing-no" :placeholder="defaultWeighingNo" />
        </label>
        <label class="create-field">
          <span>秤号</span>
          <input v-model="form.scaleNo" data-testid="supplement-scale" :placeholder="String(basis?.scaleNo ?? '')" />
        </label>
        <label class="create-field">
          <span>称重员</span>
          <input v-model="form.operator" data-testid="supplement-operator" placeholder="称重员姓名" />
        </label>
      </div>
      <label class="create-field">
        <span>校秤与复称说明</span>
        <input v-model="form.note" data-testid="supplement-note" placeholder="例如：校秤后复称同一原样方" />
      </label>

      <p v-if="errorMessage" class="error-text" data-testid="supplement-error">{{ errorMessage }}</p>
      <p v-if="successMessage" class="uy-success" data-testid="supplement-success">{{ successMessage }}</p>

      <div class="page-actions">
        <button class="btn" type="button" data-testid="supplement-cancel" @click="emit('close')">取消</button>
        <button class="btn primary" type="submit" data-testid="supplement-submit" :disabled="saving">
          {{ saving ? '补记中…' : '确认补记到原样方' }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'

import { supplementWeighing, loadOperator } from '@/api/route-service'
import { effectiveWeighing } from '@/domain/underyield-route'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ row: EntryRow }>()
const emit = defineEmits<{
  (event: 'close'): void
  (event: 'saved', row: EntryRow): void
}>()

const operatorIdentity = loadOperator()
const ew = computed(() => effectiveWeighing(props.row))
const currentActual = computed(() => ew.value.actual)
const basis = computed(() => props.row.weighingBasis ?? null)
const revisions = computed(() => props.row.weighingRevisions ?? [])
const defaultWeighingNo = computed(() => `${props.row['登记编号'] ?? `HARV-${props.row.id}`}-校秤复称`)

const form = reactive({
  reportedActual: '' as number | string,
  weighingNo: '',
  scaleNo: '',
  operator: operatorIdentity.role === '称重员' ? operatorIdentity.name || '称重员' : '称重员',
  note: '校秤后复称同一原样方，结果补记',
})
const saving = ref(false)
const errorMessage = ref('')
const successMessage = ref('')

async function submit() {
  errorMessage.value = ''
  successMessage.value = ''
  const value = typeof form.reportedActual === 'number' ? form.reportedActual : parseFloat(String(form.reportedActual))
  if (!Number.isFinite(value) || value < 0) {
    errorMessage.value = '请填写大于等于 0 的复称亩产数字'
    return
  }
  saving.value = true
  try {
    const result = supplementWeighing({
      harvestId: Number(props.row.id),
      reportedActual: value,
      weighingNo: form.weighingNo.trim() || undefined,
      scaleNo: form.scaleNo.trim() || undefined,
      operator: form.operator.trim() || '称重员',
      note: form.note.trim() || undefined,
    })
    if (!result.ok) {
      errorMessage.value = result.message
      return
    }
    successMessage.value = result.message
    if (result.row) emit('saved', result.row)
  } finally {
    saving.value = false
  }
}
</script>
