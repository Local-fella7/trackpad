<script setup lang="ts">
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Edit3,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-vue-next'
import Swal from 'sweetalert2'
import { formatDate } from '../../shared/date'
import { EXPENSE_TYPES, PAYMENT_MODES, type ExpenseRecord } from '../../shared/expense-types'
import DatePicker from './DatePicker.vue'

const emit = defineEmits<{ refresh: [] }>()

const selectedMonth = ref(new Date().toISOString().slice(0, 7))
const search = ref('')
const expenseTypeFilter = ref('')
const paymentModeFilter = ref('')
const loading = ref(false)
const busy = ref(false)

const rows = ref<ExpenseRecord[]>([])
const totalExpenses = ref(0)

const pad2 = (n: number) => String(n).padStart(2, '0')
const todayIso = computed(() => {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
})

// Pagination
const page = ref(1)
const pageSize = ref(10)
const totalPages = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize.value)))
const visibleRows = computed(() => {
  const start = (page.value - 1) * pageSize.value
  return rows.value.slice(start, start + pageSize.value)
})
const pages = computed(() =>
  Array.from(
    { length: Math.min(totalPages.value, 5) },
    (_, index) => Math.max(1, Math.min(totalPages.value - 4, page.value - 2)) + index,
  ),
)

watch([totalPages, pageSize], () => {
  if (page.value > totalPages.value) page.value = totalPages.value
})

const modalOpen = ref(false)
const editId = ref<number | null>(null)

const form = reactive({
  title: '',
  expenseDate: new Date().toISOString().slice(0, 10),
  amountMinor: 0,
  expenseTypeSelect: 'Transport',
  expenseTypeCustom: '',
  paymentModeSelect: 'Cash',
  paymentModeCustom: '',
  description: '',
})

const money = (n: unknown) =>
  `${new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 }).format(Number(n) || 0)} TZS`
const date = (v?: string | null) => formatDate(v, '—')

const monthLabel = computed(() => {
  if (!/^\d{4}-\d{2}$/.test(selectedMonth.value)) return selectedMonth.value
  const [y, m] = selectedMonth.value.split('-').map(Number)
  return new Date(y!, (m || 1) - 1, 1).toLocaleDateString('en-TZ', { month: 'long', year: 'numeric' })
})

async function load() {
  loading.value = true
  try {
    const expRes = await window.api!.expenses.list({
      month: selectedMonth.value,
      search: search.value,
      expenseType: expenseTypeFilter.value,
      paymentMode: paymentModeFilter.value,
    })
    if (expRes.ok && expRes.data) {
      rows.value = expRes.data.rows || []
      totalExpenses.value = Number(expRes.data.totalMinor || 0)
    }
  } finally {
    loading.value = false
  }
}

watch([selectedMonth, search, expenseTypeFilter, paymentModeFilter], () => {
  page.value = 1
  void load()
})

function resetFilters() {
  selectedMonth.value = new Date().toISOString().slice(0, 7)
  search.value = ''
  expenseTypeFilter.value = ''
  paymentModeFilter.value = ''
  page.value = 1
}

function openCreate() {
  editId.value = null
  const today = todayIso.value
  const candidate = today.startsWith(selectedMonth.value) ? today : `${selectedMonth.value}-01`
  const defaultDate = candidate > today ? today : candidate
  Object.assign(form, {
    title: '',
    expenseDate: defaultDate,
    amountMinor: 0,
    expenseTypeSelect: 'Transport',
    expenseTypeCustom: '',
    paymentModeSelect: 'Cash',
    paymentModeCustom: '',
    description: '',
  })
  modalOpen.value = true
}

function openEdit(row: ExpenseRecord) {
  editId.value = row.id
  const isKnownType = (EXPENSE_TYPES as readonly string[]).includes(row.expense_type) && row.expense_type !== 'Other'
  const isKnownMode = (PAYMENT_MODES as readonly string[]).includes(row.payment_mode) && row.payment_mode !== 'Other'
  Object.assign(form, {
    title: row.title,
    expenseDate: row.expense_date,
    amountMinor: Number(row.amount_minor || 0),
    expenseTypeSelect: isKnownType ? row.expense_type : 'Other',
    expenseTypeCustom: isKnownType ? '' : row.expense_type,
    paymentModeSelect: isKnownMode ? row.payment_mode : 'Other',
    paymentModeCustom: isKnownMode ? '' : row.payment_mode,
    description: row.description || '',
  })
  modalOpen.value = true
}

async function saveExpense() {
  const resolvedType =
    form.expenseTypeSelect === 'Other' ? form.expenseTypeCustom.trim() : form.expenseTypeSelect
  const resolvedMode =
    form.paymentModeSelect === 'Other' ? form.paymentModeCustom.trim() : form.paymentModeSelect

  if (!form.title.trim() || !form.expenseDate || Number(form.amountMinor) <= 0 || !resolvedType || !resolvedMode) {
    await Swal.fire({
      icon: 'warning',
      title: 'Missing details',
      text: 'Please enter a title, date, positive amount, expense type, and payment mode.',
      confirmButtonColor: '#76453B',
    })
    return
  }

  busy.value = true
  try {
    const payload = {
      title: form.title.trim(),
      expenseDate: form.expenseDate,
      amountMinor: Math.round(Number(form.amountMinor)),
      expenseType: resolvedType,
      paymentMode: resolvedMode,
      description: form.description.trim(),
    }
    const res = editId.value
      ? await window.api!.expenses.update({ id: editId.value, expense: payload })
      : await window.api!.expenses.create(payload)

    if (!res.ok) {
      await Swal.fire({ icon: 'error', title: 'Could not save expense', text: res.error?.message, confirmButtonColor: '#76453B' })
      return
    }
    modalOpen.value = false
    await load()
    emit('refresh')
    await Swal.fire({
      icon: 'success',
      title: editId.value ? 'Expense updated' : 'Expense recorded',
      timer: 1800,
      showConfirmButton: false,
    })
  } finally {
    busy.value = false
  }
}

async function removeExpense(row: ExpenseRecord) {
  const confirm = await Swal.fire({
    icon: 'warning',
    title: `Delete "${row.title}"?`,
    text: `${money(row.amount_minor)} on ${date(row.expense_date)} will be removed from this month's expenses.`,
    showCancelButton: true,
    confirmButtonText: 'Delete',
    confirmButtonColor: '#76453B',
  })
  if (!confirm.isConfirmed) return
  const res = await window.api!.expenses.remove(row.id)
  if (!res.ok) {
    await Swal.fire({ icon: 'error', title: 'Could not delete expense', text: res.error?.message, confirmButtonColor: '#76453B' })
    return
  }
  await load()
  emit('refresh')
}

onMounted(load)
</script>

<template>
  <section class="expenses-shell">
    <!-- Register Card -->
    <div class="register-card">
      <header class="register-header">
        <div>
          <span class="eyebrow">MONTHLY EXPENSE LEDGER</span>
          <h2>Expenses — {{ monthLabel }}</h2>
          <p>
            {{ rows.length }} entr{{ rows.length === 1 ? 'y' : 'ies' }} · Total:
            <strong class="rust-text">{{ money(totalExpenses) }}</strong>
          </p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn-outline" @click="resetFilters">
            <RotateCcw :size="15" />
            <span>Reset</span>
          </button>
          <button type="button" class="btn-primary" @click="openCreate">
            <Plus :size="16" />
            <span>Record Expense</span>
          </button>
        </div>
      </header>

      <div class="filters">
        <label class="field">
          <span>Month</span>
          <input v-model="selectedMonth" type="month" />
        </label>
        <label class="field search-field">
          <span>Search</span>
          <div class="search-input">
            <Search :size="15" />
            <input v-model="search" placeholder="Search title, description, type…" />
          </div>
        </label>
        <label class="field">
          <span>Expense Type</span>
          <select v-model="expenseTypeFilter">
            <option value="">All types</option>
            <option v-for="t in EXPENSE_TYPES" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="field">
          <span>Payment Mode</span>
          <select v-model="paymentModeFilter">
            <option value="">All modes</option>
            <option v-for="m in PAYMENT_MODES" :key="m" :value="m">{{ m }}</option>
          </select>
        </label>
      </div>

      <div v-if="!rows.length" class="empty-state">
        <Receipt :size="28" />
        <strong>{{ loading ? 'Loading expenses…' : `No expenses recorded for ${monthLabel}.` }}</strong>
        <span>Click "Record Expense" to add transport, materials, staff, or other monthly costs.</span>
      </div>

      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Title / Name</th>
              <th>Type</th>
              <th>Payment Mode</th>
              <th>Description</th>
              <th class="num">Amount</th>
              <th class="actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in visibleRows" :key="row.id">
              <td>{{ date(row.expense_date) }}</td>
              <td><strong>{{ row.title }}</strong></td>
              <td><span class="pill tan">{{ row.expense_type }}</span></td>
              <td><span class="pill teal">{{ row.payment_mode }}</span></td>
              <td class="desc-cell">{{ row.description || '—' }}</td>
              <td class="num"><strong class="rust-text">{{ money(row.amount_minor) }}</strong></td>
              <td class="actions-col">
                <div class="row-actions">
                  <button type="button" class="icon-btn" title="Edit expense" @click="openEdit(row)">
                    <Edit3 :size="15" />
                  </button>
                  <button type="button" class="icon-btn danger" title="Delete expense" @click="removeExpense(row)">
                    <Trash2 :size="15" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>

        <footer class="pagination-bar">
          <div class="pagination-info">
            <span>
              Showing {{ rows.length ? (page - 1) * pageSize + 1 : 0 }}–{{ Math.min(page * pageSize, rows.length) }} of
              {{ rows.length }}
            </span>
            <label class="page-size-selector">
              <span>Rows per page:</span>
              <select v-model.number="pageSize" @change="page = 1">
                <option :value="10">10</option>
                <option :value="25">25</option>
                <option :value="50">50</option>
                <option :value="100">100</option>
              </select>
            </label>
          </div>
          <div class="pagination-controls">
            <button type="button" :disabled="page <= 1" title="First page" aria-label="First page" @click="page = 1">
              <ChevronsLeft :size="16" />
            </button>
            <button type="button" :disabled="page <= 1" title="Previous page" aria-label="Previous page" @click="page -= 1">
              <ChevronLeft :size="16" />
            </button>
            <button
              v-for="item in pages"
              :key="item"
              type="button"
              :class="{ active: item === page }"
              @click="page = item"
            >
              {{ item }}
            </button>
            <button
              type="button"
              :disabled="page >= totalPages"
              title="Next page"
              aria-label="Next page"
              @click="page += 1"
            >
              <ChevronRight :size="16" />
            </button>
            <button
              type="button"
              :disabled="page >= totalPages"
              title="Last page"
              aria-label="Last page"
              @click="page = totalPages"
            >
              <ChevronsRight :size="16" />
            </button>
          </div>
        </footer>
      </div>
    </div>

    <!-- Add / Edit Expense Modal -->
    <div v-if="modalOpen" class="shade" @mousedown.self="modalOpen = false">
      <section class="dialog-card">
        <header class="dialog-header">
          <div>
            <p class="eyebrow">{{ editId ? 'EDIT EXPENSE' : 'NEW EXPENSE' }}</p>
            <h3>{{ editId ? 'Update Expense Entry' : 'Record Monthly Expense' }}</h3>
          </div>
          <button type="button" class="close-btn" @click="modalOpen = false"><X :size="18" /></button>
        </header>

        <div class="dialog-body">
          <label class="field">
            <span>Title / Name *</span>
            <input v-model="form.title" placeholder="e.g. Fuel for delivery truck" />
          </label>

          <div class="two-col">
            <div class="field">
              <span>Date * (today or earlier)</span>
              <DatePicker v-model="form.expenseDate" :required="true" :max-date="todayIso" />
            </div>
            <label class="field">
              <span>Amount (TZS) *</span>
              <input v-model.number="form.amountMinor" type="number" min="0" step="500" placeholder="0" />
            </label>
          </div>

          <div class="two-col">
            <label class="field">
              <span>Type of Expense *</span>
              <select v-model="form.expenseTypeSelect">
                <option v-for="t in EXPENSE_TYPES" :key="t" :value="t">{{ t }}</option>
              </select>
            </label>
            <label class="field">
              <span>Payment Mode *</span>
              <select v-model="form.paymentModeSelect">
                <option v-for="m in PAYMENT_MODES" :key="m" :value="m">{{ m }}</option>
              </select>
            </label>
          </div>

          <div v-if="form.expenseTypeSelect === 'Other' || form.paymentModeSelect === 'Other'" class="two-col">
            <label v-if="form.expenseTypeSelect === 'Other'" class="field">
              <span>Custom Expense Type *</span>
              <input v-model="form.expenseTypeCustom" placeholder="Enter custom type" />
            </label>
            <label v-if="form.paymentModeSelect === 'Other'" class="field">
              <span>Custom Payment Mode *</span>
              <input v-model="form.paymentModeCustom" placeholder="Enter custom mode" />
            </label>
          </div>

          <label class="field">
            <span>Description</span>
            <textarea v-model="form.description" rows="3" placeholder="Optional details, vendor, receipt number…" />
          </label>
        </div>

        <footer class="dialog-footer">
          <button type="button" class="btn-outline" @click="modalOpen = false">Cancel</button>
          <button type="button" class="btn-primary" :disabled="busy" @click="saveExpense">
            {{ busy ? 'Saving…' : editId ? 'Save Changes' : 'Save Expense' }}
          </button>
        </footer>
      </section>
    </div>
  </section>
</template>

<style scoped>
.expenses-shell {
  display: grid;
  gap: 18px;
}

.kpi-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.kpi-card {
  background: #ffffff;
  border: 1px solid #e5dec9;
  border-radius: 14px;
  padding: 18px 20px;
  display: grid;
  gap: 6px;
  box-shadow: 0 6px 18px rgba(38, 33, 29, 0.04);
}

.kpi-card.teal-border {
  border-top: 3px solid #43766c;
}

.kpi-card.rust-border {
  border-top: 3px solid #76453b;
}

.kpi-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #7c7168;
}

.kpi-icon {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  display: grid;
  place-items: center;
}

.kpi-icon.teal {
  background: rgba(67, 118, 108, 0.12);
  color: #43766c;
}

.kpi-icon.rust {
  background: rgba(118, 69, 59, 0.12);
  color: #76453b;
}

.kpi-card strong {
  font-size: 22px;
  font-weight: 800;
  color: #26211d;
}

.kpi-card small {
  font-size: 12px;
  color: #7c7168;
}

.teal-text {
  color: #43766c !important;
}

.rust-text {
  color: #76453b !important;
}

.register-card {
  background: #ffffff;
  border: 1px solid #e5dec9;
  border-radius: 16px;
  box-shadow: 0 10px 28px rgba(38, 33, 29, 0.05);
  overflow: hidden;
}

.register-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  padding: 22px 24px 16px;
  flex-wrap: wrap;
}

.eyebrow {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #b19470;
}

.register-header h2 {
  font-size: 21px;
  margin: 4px 0;
  color: #26211d;
  font-weight: 800;
}

.register-header p {
  margin: 0;
  font-size: 13px;
  color: #7c7168;
}

.header-actions {
  display: flex;
  gap: 10px;
}

.filters {
  display: grid;
  grid-template-columns: 160px 1fr 180px 180px;
  gap: 12px;
  padding: 14px 24px;
  background: #f8fae5;
  border-top: 1px solid #e5dec9;
  border-bottom: 1px solid #e5dec9;
}

.field {
  display: grid;
  gap: 5px;
}

.field span {
  font-size: 11px;
  font-weight: 700;
  color: #5c534c;
}

.field input,
.field select,
.field textarea {
  border: 1px solid #dcd3bd;
  border-radius: 9px;
  padding: 8px 11px;
  font: inherit;
  font-size: 13px;
  background: #ffffff;
  color: #26211d;
}

.search-input {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid #dcd3bd;
  border-radius: 9px;
  padding: 0 11px;
  background: #ffffff;
  color: #7c7168;
}

.search-input input {
  border: 0;
  outline: 0;
  padding: 8px 0;
  width: 100%;
}

.empty-state {
  padding: 48px 24px;
  text-align: center;
  color: #7c7168;
  display: grid;
  justify-items: center;
  gap: 6px;
}

.empty-state strong {
  color: #26211d;
  font-size: 15px;
}

.table-wrap {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
}

th,
td {
  padding: 13px 16px;
  border-bottom: 1px solid #efe9d8;
  font-size: 13px;
  text-align: left;
  color: #26211d;
}

th {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #7c7168;
  background: #fcfcf6;
}

.num {
  text-align: right;
  white-space: nowrap;
}

.actions-col {
  text-align: right;
  width: 110px;
}

.desc-cell {
  max-width: 260px;
  color: #5c534c;
}

.pill {
  display: inline-block;
  padding: 3px 9px;
  border-radius: 99px;
  font-size: 11.5px;
  font-weight: 700;
}

.pill.tan {
  background: rgba(177, 148, 112, 0.18);
  color: #76453b;
}

.pill.teal {
  background: rgba(67, 118, 108, 0.14);
  color: #43766c;
}

.row-actions {
  display: inline-flex;
  gap: 6px;
}

.icon-btn {
  border: 1px solid #e5dec9;
  background: #ffffff;
  color: #43766c;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.icon-btn:hover {
  background: #f8fae5;
}

.icon-btn.danger {
  color: #76453b;
}

.btn-primary,
.btn-outline {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 15px;
  border-radius: 10px;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.btn-primary {
  border: 0;
  background: #43766c;
  color: #f8fae5;
}

.btn-primary:hover {
  background: #366158;
}

.btn-outline {
  border: 1px solid #dcd3bd;
  background: #ffffff;
  color: #26211d;
}

.shade {
  position: fixed;
  inset: 0;
  background: rgba(38, 33, 29, 0.45);
  display: grid;
  place-items: center;
  z-index: 60;
  padding: 20px;
}

.dialog-card {
  width: 100%;
  max-width: 540px;
  background: #ffffff;
  border-radius: 16px;
  border: 1px solid #e5dec9;
  overflow: hidden;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.22);
}

.dialog-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 18px 22px;
  background: #f8fae5;
  border-bottom: 1px solid #e5dec9;
}

.dialog-header h3 {
  margin: 4px 0 0;
  font-size: 18px;
  font-weight: 800;
  color: #26211d;
}

.close-btn {
  border: 0;
  background: transparent;
  color: #7c7168;
  cursor: pointer;
  padding: 4px;
}

.dialog-body {
  padding: 20px 22px;
  display: grid;
  gap: 14px;
}

.two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 22px;
  border-top: 1px solid #e5dec9;
  background: #fcfcf6;
}

.pagination-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 14px 20px;
  background: #fcfcf6;
  border-top: 1px solid #efe9d8;
}

.pagination-info {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 12.5px;
  color: #5c534c;
  font-weight: 600;
}

.page-size-selector {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.page-size-selector select {
  border: 1px solid #dcd3bd;
  border-radius: 7px;
  padding: 4px 8px;
  font: inherit;
  font-size: 12px;
  background: #ffffff;
  color: #26211d;
}

.pagination-controls {
  display: flex;
  align-items: center;
  gap: 4px;
}

.pagination-controls button {
  min-width: 32px;
  height: 32px;
  padding: 0 8px;
  border: 1px solid #e5dec9;
  border-radius: 8px;
  background: #ffffff;
  color: #26211d;
  font: inherit;
  font-size: 12.5px;
  font-weight: 700;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.pagination-controls button:hover:not(:disabled) {
  background: #f8fae5;
  border-color: #43766c;
}

.pagination-controls button.active {
  background: #43766c;
  border-color: #43766c;
  color: #f8fae5;
}

.pagination-controls button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

@media (max-width: 900px) {
  .kpi-strip,
  .filters,
  .two-col {
    grid-template-columns: 1fr;
  }
}
</style>
