<script setup lang="ts">
import { CalendarDays, Check, Edit3, Plus, Printer, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-vue-next'
import Swal from 'sweetalert2'
import { formatDate } from '../../shared/date'
import { cloneIpcPayload, cloneRecordItems } from '../../shared/record-payload'
import { SECURITY_QUESTIONS } from '../../shared/security-questions'
import AppSidebar, { type Page } from '../components/AppSidebar.vue'
import BillingView from '../components/BillingView.vue'
import DatePicker from '../components/DatePicker.vue'
import ExpensesView from '../components/ExpensesView.vue'
import OrderDeliveryFormsView from '../components/OrderDeliveryFormsView.vue'
import ProformaInvoicesView from '../components/ProformaInvoicesView.vue'

type Row = Record<string, any>

const page = ref<Page>('dashboard')
const user = ref<any>(null)
const auth = ref<'setup' | 'login' | 'recover'>('login')
const busy = ref(false)
const search = ref('')
const recordFilter = ref('')
const recordDateFrom = ref('')
const recordDateTo = ref('')
const recordStatus = ref('')
const recordPage = ref(1)
const recordPageSize = ref(10)
const recordTotal = ref(0)
const recordTotalPages = ref(1)
const rows = ref<Row[]>([])
const statuses = ref<any[]>([])
const dashboard = ref<any>(null)
const dashboardMonth = ref(new Date().toISOString().slice(0, 7))
const dashboardDeliveryDay = ref(new Date().toISOString().slice(0, 10))

const modal = ref(false)
const viewModal = ref(false)
const viewDetail = ref<{ record: Record<string, any>; items: Record<string, any>[] } | null>(null)
const step = ref(1)
const editId = ref<number | null>(null)
const showPassword = ref(false)
const confirmPassword = ref('')
const legacyPrompt = ref(false)

const credentials = reactive({
  username: '',
  displayName: '',
  password: '',
  recoveryKey: '',
  newPassword: '',
  securityQ1: SECURITY_QUESTIONS[0] as string,
  securityA1: '',
  securityQ2: SECURITY_QUESTIONS[1] as string,
  securityA2: '',
})

const recoverMode = ref<'questions' | 'key'>('questions')
const loadedQuestions = reactive<{ checked: boolean; hasQuestions: boolean; q1: string; q2: string }>({
  checked: false,
  hasQuestions: false,
  q1: '',
  q2: '',
})

const securityModal = ref(false)
const securityForm = reactive({
  q1: SECURITY_QUESTIONS[0] as string,
  a1: '',
  q2: SECURITY_QUESTIONS[1] as string,
  a2: '',
})

const password = computed({
  get: () => (auth.value === 'recover' ? credentials.newPassword : credentials.password),
  set: v => (auth.value === 'recover' ? (credentials.newPassword = v) : (credentials.password = v)),
})

const needsConfirmation = computed(() => auth.value === 'setup' || auth.value === 'recover')

const empty = () => ({
  recordDate: new Date().toISOString().slice(0, 10),
  recordNumber: '',
  clientName: '',
  contacts: '',
  location: '',
  sourceOfInfo: '',
  eventDate: '',
  proformaNo: '',
  invoiceNo: '',
  orderFormNo: '',
  deliveryFormNo: '',
  statusId: 0,
  discountMinor: 0,
  notes: '',
  items: [{ description: '', quantity: 1, unitPrice: 0 }],
})

const form = reactive(empty())
const subtotal = computed(() =>
  form.items.reduce((sum, item) => sum + Math.round(Number(item.quantity || 0) * Number(item.unitPrice || 0)), 0),
)
const discount = computed(() => Math.max(0, Math.min(subtotal.value, Math.round(Number(form.discountMinor || 0)))))
const total = computed(() => Math.max(0, subtotal.value - discount.value))

const money = (n: number) => `${new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 }).format(Number(n) || 0)} TZS`
const date = (value?: string) => formatDate(value, '—')
const todayLabel = computed(() => formatDate(new Date()))

const pageMeta = computed(() => {
  if (page.value === 'dashboard') {
    return {
      eyebrow: 'EXECUTIVE OVERVIEW',
      title: `Good day, ${user.value?.displayName?.split(' ')[0] || 'there'}`,
      subtitle: 'Track revenue, monthly event schedule, and client balances at a glance.',
    }
  }
  if (page.value === 'orders') {
    return {
      eyebrow: 'ORDER MANAGEMENT',
      title: 'Orders Register',
      subtitle: 'Create, view, print item lists, edit, or delete client orders.',
    }
  }
  if (page.value === 'proformas') {
    return {
      eyebrow: 'PROFORMA & INVOICING',
      title: 'Proforma Invoices',
      subtitle: 'Generate numbered M&S Decorations Proforma Invoices and raise amended Invoices.',
    }
  }
  if (page.value === 'order-forms') {
    return {
      eyebrow: 'ORDER CONFIRMATION',
      title: 'Customer Order Forms',
      subtitle: 'Generate branded M&S Decorations Customer Order Forms with automatic numbering.',
    }
  }
  if (page.value === 'deliveries') {
    return {
      eyebrow: 'DISPATCH & HANDOVER',
      title: 'Delivery Notes',
      subtitle: 'Generate branded M&S Decorations Delivery Notes with bilingual handover sign-off.',
    }
  }
  if (page.value === 'billing') {
    return {
      eyebrow: 'BILLING & PAYMENTS',
      title: 'Billing & Accounts',
      subtitle: 'Record client payments and monitor outstanding balances.',
    }
  }
  if (page.value === 'expenses') {
    return {
      eyebrow: 'EXPENSE TRACKING',
      title: 'Monthly Expenses',
      subtitle: 'Record monthly operating expenses and monitor Net Profit.',
    }
  }
  return {
    eyebrow: 'REPORTING CENTRE',
    title: 'Reports & Exports',
    subtitle: 'Generate, print, and export formal PDF or Excel statements.',
  }
})

const stepLabels = ['Order details', 'Items & totals', 'Documents & notes', 'Review & save']

const fail = (message?: string) => {
  const text = message || 'Something went wrong. Please try again.'
  void Swal.fire({ icon: 'error', title: 'Error', text, confirmButtonColor: '#76453B' })
  return text
}

function changeAuth(next: 'setup' | 'login' | 'recover') {
  auth.value = next
  confirmPassword.value = ''
  showPassword.value = false
  if (next === 'recover') {
    recoverMode.value = 'questions'
    loadedQuestions.checked = false
    loadedQuestions.hasQuestions = false
    loadedQuestions.q1 = ''
    loadedQuestions.q2 = ''
    credentials.securityA1 = ''
    credentials.securityA2 = ''
  }
}

async function showRecoveryKeyDialog(title: string, username: string, recoveryKey: string) {
  const res = await Swal.fire({
    icon: 'success',
    title,
    html: `<p style="margin:0 0 8px">Save this recovery key in a safe place:</p><code style="display:block;padding:10px 12px;background:#F8FAE5;border:1px solid #E5DEC9;border-radius:8px;font-size:15px;font-weight:800;color:#43766C;letter-spacing:0.06em">${recoveryKey}</code>`,
    showCancelButton: true,
    confirmButtonText: 'Save Recovery Key (.txt)',
    cancelButtonText: 'Done',
    confirmButtonColor: '#43766C',
  })
  if (res.isConfirmed) {
    const saved: any = await window.api!.auth.saveRecoveryKey({ username, recoveryKey })
    if (!saved.ok) {
      fail(saved.error?.message)
      return
    }
    await Swal.fire({
      icon: 'success',
      title: 'Recovery key saved',
      text: `Saved to ${saved.data.path}`,
      confirmButtonColor: '#43766C',
    })
  }
}

async function loadRecoveryQuestions() {
  const uname = credentials.username.trim()
  if (!uname) return
  const r: any = await window.api!.auth.getSecurityQuestions(uname)
  if (!r.ok) return fail(r.error?.message)
  loadedQuestions.checked = true
  loadedQuestions.hasQuestions = Boolean(r.data.hasQuestions)
  loadedQuestions.q1 = r.data.q1 || ''
  loadedQuestions.q2 = r.data.q2 || ''
}

async function openSecurityModal() {
  if (!user.value) return
  const r: any = await window.api!.auth.getSecurityQuestions(user.value.username)
  if (r.ok && r.data?.hasQuestions) {
    securityForm.q1 = r.data.q1 || SECURITY_QUESTIONS[0]
    securityForm.q2 = r.data.q2 || SECURITY_QUESTIONS[1]
  } else {
    securityForm.q1 = SECURITY_QUESTIONS[0]
    securityForm.q2 = SECURITY_QUESTIONS[1]
  }
  securityForm.a1 = ''
  securityForm.a2 = ''
  securityModal.value = true
}

async function saveSecurityQuestions() {
  if (!securityForm.a1.trim() || !securityForm.a2.trim()) {
    return fail('Please answer both security questions.')
  }
  if (securityForm.q1 === securityForm.q2) {
    return fail('Please choose two different security questions.')
  }
  busy.value = true
  try {
    const r: any = await window.api!.auth.setSecurityQuestions({
      q1: securityForm.q1,
      a1: securityForm.a1,
      q2: securityForm.q2,
      a2: securityForm.a2,
    })
    if (!r.ok) return fail(r.error?.message)
    securityModal.value = false
    notify('Security questions saved')
  } finally {
    busy.value = false
  }
}

const notify = (message: string) => {
  void Swal.fire({ icon: 'success', title: message, timer: 2200, showConfirmButton: false })
}

async function promptSavedFile(title: string, filePath: string) {
  const result = await Swal.fire({
    icon: 'success',
    title,
    text: `Saved to ${filePath}`,
    showCancelButton: true,
    confirmButtonText: 'Open folder',
    cancelButtonText: 'Done',
    confirmButtonColor: '#43766C',
  })
  if (result.isConfirmed) {
    const openRes: any = await window.api!.reports!.openFolder(filePath)
    if (!openRes.ok) fail(openRes.error.message)
  }
}

async function timed<T>(name: string, operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${name} is taking longer than 10 seconds.`)), 10000)
  })
  try {
    return await Promise.race([operation, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function load() {
  const tasks = [
    window.api!.statuses.list().then((r: any) => {
      if (!r.ok) throw new Error(r.error.message)
      statuses.value = r.data
    }),
    window.api!.records
      .list({
        search: search.value,
        filter: recordFilter.value,
        dateFrom: recordDateFrom.value,
        dateTo: recordDateTo.value,
        status: recordStatus.value,
        page: recordPage.value,
        pageSize: recordPageSize.value,
      })
      .then((r: any) => {
        if (!r.ok) throw new Error(r.error.message)
        rows.value = r.data.rows
        recordTotal.value = r.data.total
        recordTotalPages.value = r.data.totalPages
        recordPage.value = r.data.page
      }),
    window.api!.dashboard.data({ month: dashboardMonth.value, deliveryDay: dashboardDeliveryDay.value }).then((r: any) => {
      if (!r.ok) throw new Error(r.error.message)
      dashboard.value = r.data
    }),
  ]
  const results = await Promise.allSettled(tasks)
  const rejected = results.find((item): item is PromiseRejectedResult => item.status === 'rejected')
  if (rejected) fail(rejected.reason?.message)
}

async function checkLegacy() {
  const r: any = await window.api!.records.legacyStatus()
  if (r.ok && r.data.count > 0 && !r.data.decided) legacyPrompt.value = true
}

async function boot() {
  const r: any = await window.api?.auth.status()
  if (!r?.ok) return fail(r?.error?.message)
  user.value = r.data.user
  auth.value = r.data.hasUser ? 'login' : 'setup'
  if (user.value) {
    await load()
    await checkLegacy()
  }
}

async function signIn() {
  if (needsConfirmation.value && password.value !== confirmPassword.value) return fail('Passwords do not match.')
  busy.value = true
  try {
    let r: any
    if (auth.value === 'setup') {
      const status: any = await window.api!.auth.status()
      if (status.data.hasUser) {
        changeAuth('login')
        await Swal.fire({
          icon: 'info',
          title: 'Workspace exists',
          text: 'A workspace already exists. Sign in to continue.',
          confirmButtonColor: '#43766C',
        })
        return
      }
      if (credentials.securityQ1 === credentials.securityQ2) {
        return fail('Please select two different security questions.')
      }
      r = await timed(
        'Workspace creation',
        window.api!.auth.setup({
          username: credentials.username,
          displayName: credentials.displayName,
          password: credentials.password,
          securityQ1: credentials.securityQ1,
          securityA1: credentials.securityA1,
          securityQ2: credentials.securityQ2,
          securityA2: credentials.securityA2,
        }),
      )
    } else if (auth.value === 'login') {
      r = await timed('Sign in', window.api!.auth.login({ username: credentials.username, password: credentials.password }))
    } else if (recoverMode.value === 'questions') {
      r = await timed(
        'Password reset',
        window.api!.auth.recoverByQuestions({
          username: credentials.username,
          answer1: credentials.securityA1,
          answer2: credentials.securityA2,
          newPassword: credentials.newPassword,
        }),
      )
    } else {
      r = await timed(
        'Password reset',
        window.api!.auth.recover({
          username: credentials.username,
          recoveryKey: credentials.recoveryKey,
          newPassword: credentials.newPassword,
        }),
      )
    }
    if (!r.ok) return fail(r.error.message)
    if (auth.value === 'recover') {
      const uname = credentials.username.trim()
      changeAuth('login')
      await showRecoveryKeyDialog('Password reset', uname, r.data.recoveryKey)
      return
    }
    user.value = auth.value === 'setup' ? r.data.user : r.data
    if (auth.value === 'setup') {
      await showRecoveryKeyDialog('Workspace created', credentials.username.trim(), r.data.recoveryKey)
    }
    await load()
    await checkLegacy()
  } catch (reason) {
    fail(reason instanceof Error ? reason.message : 'Could not complete your request.')
  } finally {
    busy.value = false
  }
}

async function logout() {
  try {
    await window.api?.auth.logout()
  } finally {
    busy.value = false
    user.value = null
    credentials.password = ''
    credentials.newPassword = ''
    changeAuth('login')
  }
}

async function newOrder() {
  Object.assign(form, empty())
  const number: any = await window.api!.records.nextNumber()
  form.recordNumber = number.ok ? number.data : 'ORD-0001'
  form.statusId = statuses.value.find(s => s.is_default)?.id || statuses.value[0]?.id || 0
  editId.value = null
  step.value = 1
  modal.value = true
}

async function viewOrder(row: Row) {
  const r: any = await window.api!.records.get(row.id)
  if (!r.ok || !r.data) return fail(r.error?.message)
  viewDetail.value = {
    record: {
      ...r.data.record,
      status_name: row.status_name || statuses.value.find(s => s.id === r.data.record.status_id)?.name || 'Pending',
      payment_status: row.payment_status || 'Pending',
      paid_minor: row.paid_minor || 0,
    },
    items: r.data.items || [],
  }
  viewModal.value = true
}

async function printOrder(rowOrId: Row | number) {
  const id = typeof rowOrId === 'number' ? rowOrId : Number(rowOrId.id)
  if (!id) return
  try {
    const r: any = await (window.api!.records as any).printItems(id)
    if (!r.ok) return fail(r.error.message)
    if (r.data?.path) {
      await promptSavedFile('Order item list saved as PDF', r.data.path)
    }
  } catch (reason) {
    fail(reason instanceof Error ? `Order items PDF could not be saved: ${reason.message}` : 'Order items PDF could not be saved.')
  }
}

async function removeOrder(row: Row) {
  const confirmResult = await Swal.fire({
    title: `Delete order ${row.record_number || `#${row.id}`}?`,
    text: `Client: ${row.client_name} (${money(row.grand_total_minor)}). This will remove the order from your register.`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Delete order',
    confirmButtonColor: '#76453B',
  })
  if (!confirmResult.isConfirmed) return
  const r: any = await window.api!.records.remove(row.id)
  if (!r.ok) return fail(r.error?.message)
  viewModal.value = false
  notify('Order deleted.')
  await load()
}

async function edit(row: Row) {
  viewModal.value = false
  const r: any = await window.api!.records.get(row.id)
  if (!r.ok || !r.data) return fail(r.error?.message)
  const x = r.data.record
  Object.assign(form, {
    recordDate: x.record_date,
    recordNumber: x.record_number || '',
    clientName: x.client_name,
    contacts: x.contacts || '',
    location: x.location || '',
    sourceOfInfo: x.source_of_info || '',
    proformaNo: x.proforma_no || '',
    invoiceNo: x.invoice_no || '',
    eventDate: x.event_date || '',
    orderFormNo: x.order_form_no || '',
    deliveryFormNo: x.delivery_form_no || '',
    statusId: x.status_id,
    discountMinor: Number(x.discount_minor || 0),
    notes: x.notes || '',
    items: r.data.items.map((i: any) => ({
      description: i.description,
      quantity: i.quantity_x100 / 100,
      unitPrice: i.unit_price_minor,
    })),
  })
  editId.value = row.id
  step.value = 1
  modal.value = true
}

function validStep() {
  if (step.value === 1 && !form.clientName.trim()) {
    fail('Enter a client name to continue.')
    return false
  }
  if (
    step.value === 2 &&
    form.items.some(item => !item.description.trim() || Number(item.quantity) <= 0 || Number(item.unitPrice) < 0)
  ) {
    fail('Each item needs a name, a quantity, and a price.')
    return false
  }
  return true
}

function next() {
  if (validStep()) step.value = Math.min(4, step.value + 1)
}

async function save() {
  if (!validStep()) return
  busy.value = true
  const record = {
    recordDate: form.recordDate,
    recordNumber: form.recordNumber,
    clientName: form.clientName,
    contacts: form.contacts,
    location: form.location,
    sourceOfInfo: form.sourceOfInfo,
    eventDate: form.eventDate,
    proformaNo: form.proformaNo,
    invoiceNo: form.invoiceNo,
    orderFormNo: form.orderFormNo,
    deliveryFormNo: form.deliveryFormNo,
    statusId: Number(form.statusId),
    currency: 'TZS',
    discountMinor: Number(form.discountMinor || 0),
    notes: form.notes,
  }
  const items = cloneRecordItems(form.items)
  try {
    const r: any =
      editId.value === null
        ? await window.api!.records.create({ record, items })
        : await window.api!.records.update({ id: editId.value, record, items })
    if (!r.ok) return fail(r.error.message)
    modal.value = false
    notify('Order saved.')
    await load()
    page.value = 'orders'
    recordFilter.value = ''
  } catch (reason) {
    fail(reason instanceof Error ? reason.message : 'Could not save this order. Please try again.')
  } finally {
    busy.value = false
  }
}

async function freshStart() {
  busy.value = true
  const r: any = await window.api!.records.clearLegacy()
  busy.value = false
  if (!r.ok) return fail(r.error.message)
  legacyPrompt.value = false
  notify('Test orders were cleared. You can start with the corrected TZS model.')
  await load()
}

async function keepLegacy() {
  await window.api!.records.keepLegacy()
  legacyPrompt.value = false
}

const reportType = ref<
  | 'general'
  | 'daily'
  | 'monthly'
  | 'cashflow'
  | 'expenses'
  | 'upcoming-events'
  | 'unpaid-invoices'
  | 'delivery-due'
  | 'status-summary'
  | 'client-summary'
>('monthly')
const report = ref<any>(null)
const reportDay = ref(new Date().toISOString().slice(0, 10))
const reportMonth = ref(new Date().toISOString().slice(0, 7))
const reportDays = ref(7)
const reportMode = ref<'summary' | 'detailed'>('summary')
const reportBusy = ref('')
const savedReportPath = ref('')
const savedReportBytes = ref(0)

async function previewReport() {
  reportBusy.value = 'preview'
  savedReportPath.value = ''
  savedReportBytes.value = 0
  try {
    const params =
      reportType.value === 'daily'
        ? { day: reportDay.value }
        : reportType.value === 'cashflow'
          ? { month: reportMonth.value, mode: reportMode.value }
          : reportType.value === 'monthly' || reportType.value === 'expenses'
            ? { month: reportMonth.value }
            : { days: reportDays.value }
    const r: any = await window.api!.reports!.data(reportType.value, params)
    if (!r.ok) return fail(r.error.message)
    report.value = r.data
  } finally {
    reportBusy.value = ''
  }
}

async function exportExcel() {
  if (!report.value) return
  reportBusy.value = 'excel'
  try {
    const r: any = await window.api!.reports!.exportExcel(cloneIpcPayload(report.value))
    if (!r.ok) return fail(r.error.message)
    if (r.data) {
      await promptSavedFile('Excel report saved', r.data)
    }
  } catch (reason) {
    fail(
      reason instanceof Error
        ? `Excel could not be saved: ${reason.message}`
        : 'Excel could not be saved. Please try again.',
    )
  } finally {
    reportBusy.value = ''
  }
}

async function exportPdf() {
  if (!report.value) return
  reportBusy.value = 'pdf'
  try {
    const r: any = await window.api!.reports!.exportPdf(cloneIpcPayload(report.value))
    if (!r.ok) {
      fail(r.error.message)
      return
    }
    if (!r.data) return
    savedReportPath.value = r.data.path
    savedReportBytes.value = r.data.bytes
    await promptSavedFile('PDF report saved', r.data.path)
  } catch (reason) {
    fail(
      reason instanceof Error ? `PDF could not be saved: ${reason.message}` : 'PDF could not be saved. Please try again.',
    )
  } finally {
    reportBusy.value = ''
  }
}

async function printReport() {
  if (!report.value) return
  reportBusy.value = 'print'
  try {
    const r: any = await window.api!.reports!.print(cloneIpcPayload(report.value))
    if (!r.ok) return fail(r.error.message)
    if (!r.data) return
    savedReportPath.value = r.data.path
    savedReportBytes.value = r.data.bytes
    await promptSavedFile('PDF report saved', r.data.path)
  } catch (reason) {
    fail(
      reason instanceof Error
        ? `Report PDF could not be saved: ${reason.message}`
        : 'Report PDF could not be saved. Please try again.',
    )
  } finally {
    reportBusy.value = ''
  }
}

async function openReportFolder() {
  if (!savedReportPath.value) return
  const r: any = await window.api!.reports!.openFolder(savedReportPath.value)
  if (!r.ok) fail(r.error.message)
}

async function handleDashboardMonthChange(month: string) {
  dashboardMonth.value = month
  const r: any = await window.api!.dashboard.data({ month, deliveryDay: dashboardDeliveryDay.value })
  if (r.ok) dashboard.value = r.data
}

async function handleDeliveryDayChange(day: string) {
  dashboardDeliveryDay.value = day
  const r: any = await window.api!.dashboard.data({ month: dashboardMonth.value, deliveryDay: day })
  if (r.ok) dashboard.value = r.data
}

async function handleMarkDelivered(payload: { id: number; enabled: boolean }) {
  const r: any = await window.api!.records.workflow({ id: payload.id, stage: 'delivered', enabled: payload.enabled })
  if (!r.ok) return fail(r.error?.message)
  await load()
  notify('Order marked as delivered')
}

async function addOrderItem() {
  form.items.unshift({ description: '', quantity: 1, unitPrice: 0 })
  await nextTick()
  const el = document.querySelector<HTMLInputElement>('.items-list .item:first-child input')
  el?.focus()
}

function handleNavigate(target: Page) {
  page.value = target
  if (target === 'reports' && !report.value) {
    void previewReport()
  }
}

async function openFiltered(filter: string) {
  recordFilter.value = filter
  recordPage.value = 1
  page.value = 'orders'
  await load()
}

async function updateRecords(value: Record<string, any>) {
  if ('search' in value) search.value = value.search
  if ('filter' in value) recordFilter.value = value.filter
  if ('dateFrom' in value) recordDateFrom.value = value.dateFrom
  if ('dateTo' in value) recordDateTo.value = value.dateTo
  if ('status' in value) recordStatus.value = value.status
  if ('page' in value) recordPage.value = value.page
  if ('pageSize' in value) {
    recordPageSize.value = Number(value.pageSize) || 10
    recordPage.value = 1
  }
  await load()
}

onMounted(boot)
</script>

<template>
  <main v-if="user" class="app">
    <AppSidebar
      :page="page"
      :user="user"
      :unpaid-count="dashboard?.unpaidCount || 0"
      :delivery-count="dashboard?.deliveryCount || 0"
      @navigate="handleNavigate"
      @logout="logout"
      @new-record="newOrder"
      @open-security="openSecurityModal"
    />

    <section class="content">
      <!-- Top Navigation / Header Bar -->
      <header class="topbar">
        <div class="topbar-title">
          <p class="eyebrow">{{ pageMeta.eyebrow }}</p>
          <h1>{{ pageMeta.title }}</h1>
          <span>{{ pageMeta.subtitle }}</span>
        </div>

        <div class="topbar-actions">
          <span class="date-pill">
            <CalendarDays :size="15" />
            {{ todayLabel }}
          </span>
          <button type="button" class="icon-action" title="Refresh data" aria-label="Refresh data" @click="load">
            <RefreshCw :size="16" />
          </button>
        </div>
      </header>

      <DashboardView
        v-if="page === 'dashboard'"
        :dashboard="dashboard"
        :selected-month="dashboardMonth"
        :delivery-day="dashboardDeliveryDay"
        :money="money"
        :date="date"
        @filter="openFiltered"
        @refresh="load"
        @month-change="handleDashboardMonthChange"
        @delivery-day-change="handleDeliveryDayChange"
        @mark-delivered="handleMarkDelivered"
        @view-order="viewOrder"
      />
      <RecordsView
        v-else-if="page === 'orders'"
        :rows="rows"
        :statuses="statuses"
        :search="search"
        :date-from="recordDateFrom"
        :date-to="recordDateTo"
        :status="recordStatus"
        :filter="recordFilter"
        :page="recordPage"
        :page-size="recordPageSize"
        :total="recordTotal"
        :total-pages="recordTotalPages"
        @update="updateRecords"
        @new-order="newOrder"
        @view="viewOrder"
        @print="printOrder"
        @edit="edit"
        @remove="removeOrder"
      />
      <ProformaInvoicesView v-else-if="page === 'proformas'" @refresh="load" />
      <OrderDeliveryFormsView v-else-if="page === 'order-forms'" key="order-forms" kind="order_form" @refresh="load" />
      <OrderDeliveryFormsView v-else-if="page === 'deliveries'" key="deliveries" kind="delivery_note" @refresh="load" />
      <BillingView v-else-if="page === 'billing'" @refresh="load" />
      <ExpensesView v-else-if="page === 'expenses'" @refresh="load" />
      <ReportsView
        v-else
        :report="report"
        :type="reportType"
        :day="reportDay"
        :month="reportMonth"
        :days="reportDays"
        :mode="reportMode"
        :busy-action="reportBusy"
        :saved-path="savedReportPath"
        :saved-bytes="savedReportBytes"
        @update:type="
          value => {
            reportType = value as any
            void previewReport()
          }
        "
        @update:day="value => (reportDay = value)"
        @update:month="value => (reportMonth = value)"
        @update:days="value => (reportDays = value)"
        @update:mode="value => (reportMode = value)"
        @preview="previewReport"
        @excel="exportExcel"
        @pdf="exportPdf"
        @print="printReport"
        @open-folder="openReportFolder"
      />
    </section>
  </main>

  <!-- Auth View -->
  <main v-else class="auth">
    <section class="intro">
      <div class="brand">
        <b>TP</b>
        <div>
          <small>DESKTOP WORKSPACE</small>
          <strong>TRACKPAD</strong>
        </div>
      </div>
      <div class="intro-copy">
        <p>OFFLINE ORDER MANAGEMENT</p>
        <h1>Your orders,<br />organized.</h1>
        <span>
          Securely manage client orders, event schedules, invoices, and payments from one private desktop workspace.
        </span>
      </div>
      <div class="intro-footer">
        <ShieldCheck :size="16" />
        <small>Local SQLite storage · Private by design</small>
      </div>
    </section>

    <form @submit.prevent="signIn">
      <p>{{ auth === 'setup' ? 'WELCOME' : auth === 'recover' ? 'ACCOUNT RECOVERY' : 'WELCOME BACK' }}</p>
      <h2>
        {{ auth === 'setup' ? 'Create your workspace' : auth === 'recover' ? 'Reset your password' : 'Sign in to continue' }}
      </h2>
      <label v-if="auth === 'setup'">
        Your name
        <input v-model="credentials.displayName" placeholder="e.g. Amina Nyerere" required />
      </label>
      <label>
        Username
        <input
          v-model="credentials.username"
          placeholder="Enter your username"
          required
          @blur="auth === 'recover' && recoverMode === 'questions' ? loadRecoveryQuestions() : undefined"
        />
      </label>

      <!-- Recovery Method Switcher -->
      <div v-if="auth === 'recover'" class="recover-tabs">
        <button type="button" :class="{ active: recoverMode === 'questions' }" @click="recoverMode = 'questions'">
          Security Questions
        </button>
        <button type="button" :class="{ active: recoverMode === 'key' }" @click="recoverMode = 'key'">
          Recovery Key
        </button>
      </div>

      <!-- Recover via Security Questions -->
      <template v-if="auth === 'recover' && recoverMode === 'questions'">
        <button type="button" class="secondary load-q-btn" @click="loadRecoveryQuestions">
          Load my security questions
        </button>
        <p v-if="loadedQuestions.checked && !loadedQuestions.hasQuestions" class="q-missing">
          No security questions are saved for this username. Switch to <strong>Recovery Key</strong> above.
        </p>
        <template v-if="loadedQuestions.hasQuestions">
          <label>
            {{ loadedQuestions.q1 }}
            <input v-model="credentials.securityA1" placeholder="Your answer" required />
          </label>
          <label>
            {{ loadedQuestions.q2 }}
            <input v-model="credentials.securityA2" placeholder="Your answer" required />
          </label>
        </template>
      </template>

      <!-- Recover via Recovery Key -->
      <label v-if="auth === 'recover' && recoverMode === 'key'">
        Recovery key
        <input v-model="credentials.recoveryKey" placeholder="Paste your recovery key" required />
      </label>

      <label>
        {{ auth === 'recover' ? 'New password' : 'Password' }}
        <span class="password">
          <input v-model="password" :type="showPassword ? 'text' : 'password'" minlength="6" required />
          <button type="button" @click="showPassword = !showPassword">{{ showPassword ? 'Hide' : 'Show' }}</button>
        </span>
      </label>
      <label v-if="needsConfirmation">
        Confirm password
        <input v-model="confirmPassword" :type="showPassword ? 'text' : 'password'" minlength="6" required />
      </label>

      <!-- Initial Setup Security Questions -->
      <template v-if="auth === 'setup'">
        <div class="setup-sq-box">
          <small>PASSWORD RECOVERY QUESTIONS</small>
          <label>
            Question 1
            <select v-model="credentials.securityQ1">
              <option v-for="q in SECURITY_QUESTIONS" :key="q" :value="q">{{ q }}</option>
            </select>
          </label>
          <label>
            Answer 1
            <input v-model="credentials.securityA1" placeholder="Answer to question 1" required />
          </label>
          <label>
            Question 2
            <select v-model="credentials.securityQ2">
              <option v-for="q in SECURITY_QUESTIONS" :key="q" :value="q">{{ q }}</option>
            </select>
          </label>
          <label>
            Answer 2
            <input v-model="credentials.securityA2" placeholder="Answer to question 2" required />
          </label>
        </div>
      </template>
      <button class="primary auth-submit" :disabled="busy">
        {{
          busy
            ? 'Please wait…'
            : auth === 'setup'
              ? 'Create workspace'
              : auth === 'recover'
                ? 'Reset password'
                : 'Sign in'
        }}
      </button>
      <button v-if="auth !== 'login'" type="button" class="link" @click="changeAuth('login')">Back to sign in</button>
      <button v-if="auth === 'login'" type="button" class="link" @click="changeAuth('recover')">Forgot password?</button>
    </form>
  </main>

  <!-- Account Security Questions Modal -->
  <div v-if="securityModal" class="shade" @mousedown.self="securityModal = false">
    <section class="dialog">
      <p>ACCOUNT RECOVERY</p>
      <h2>Security Questions</h2>
      <span>
        Set two personal questions so you can reset your password offline on the "Forgot password?" screen without needing a recovery key.
      </span>
      <div class="sq-modal-fields">
        <label>
          Question 1
          <select v-model="securityForm.q1">
            <option v-for="q in SECURITY_QUESTIONS" :key="q" :value="q">{{ q }}</option>
          </select>
        </label>
        <label>
          Answer 1
          <input v-model="securityForm.a1" placeholder="Enter answer (not case-sensitive)" />
        </label>
        <label>
          Question 2
          <select v-model="securityForm.q2">
            <option v-for="q in SECURITY_QUESTIONS" :key="q" :value="q">{{ q }}</option>
          </select>
        </label>
        <label>
          Answer 2
          <input v-model="securityForm.a2" placeholder="Enter answer (not case-sensitive)" />
        </label>
      </div>
      <footer>
        <button type="button" class="secondary" @click="securityModal = false">Cancel</button>
        <button type="button" class="primary" :disabled="busy" @click="saveSecurityQuestions">
          {{ busy ? 'Saving…' : 'Save Security Questions' }}
        </button>
      </footer>
    </section>
  </div>

  <!-- Legacy Prompt -->
  <div v-if="legacyPrompt" class="shade">
    <section class="dialog">
      <p>CALCULATION UPDATE</p>
      <h2>Start with corrected TZS orders?</h2>
      <span>
        The previous test orders used an incorrect amount model. Starting fresh deletes orders and their items, but
        keeps your account and settings.
      </span>
      <footer>
        <button type="button" class="secondary" @click="keepLegacy">Keep existing orders</button>
        <button type="button" class="danger" :disabled="busy" @click="freshStart">Start fresh</button>
      </footer>
    </section>
  </div>

  <!-- View Order & Item List Modal -->
  <div v-if="viewModal && viewDetail" class="shade" @mousedown.self="viewModal = false">
    <section class="modal">
      <header class="modal-header">
        <div>
          <p>ORDER SPECIFICATION · {{ date(viewDetail.record.record_date) }}</p>
          <h2>Order {{ viewDetail.record.record_number || `#${viewDetail.record.id}` }} — {{ viewDetail.record.client_name }}</h2>
        </div>
        <button type="button" class="close-btn" aria-label="Close modal" @click="viewModal = false">
          <X :size="18" />
        </button>
      </header>

      <div class="body">
        <div class="review-summary-grid">
          <div>
            <small>CLIENT & CONTACTS</small>
            <strong>{{ viewDetail.record.client_name }}</strong>
            <p class="meta-line">{{ viewDetail.record.contacts || 'No contact provided' }}</p>
          </div>
          <div>
            <small>EVENT & LOCATION</small>
            <strong>Event: {{ date(viewDetail.record.event_date) }}</strong>
            <p class="meta-line">{{ viewDetail.record.location || 'Location not specified' }}</p>
          </div>
          <div class="highlight">
            <small>FINANCIAL SUMMARY</small>
            <strong>{{ money(viewDetail.record.grand_total_minor) }}</strong>
            <p class="meta-line">
              Paid: {{ money(viewDetail.record.paid_minor || 0) }} · Status: {{ viewDetail.record.status_name }}
            </p>
          </div>
        </div>

        <div class="review-summary-grid" style="margin-top: 12px">
          <div>
            <small>INVOICE / PROFORMA</small>
            <strong>Invoice: {{ viewDetail.record.invoice_no || '—' }}</strong>
            <p class="meta-line">Proforma: {{ viewDetail.record.proforma_no || '—' }}</p>
          </div>
          <div>
            <small>ORDER & DELIVERY FORMS</small>
            <strong>Order Form: {{ viewDetail.record.order_form_no || '—' }}</strong>
            <p class="meta-line">Delivery Form: {{ viewDetail.record.delivery_form_no || '—' }}</p>
          </div>
          <div>
            <small>SOURCE OF INFO</small>
            <strong>{{ viewDetail.record.source_of_info || '—' }}</strong>
            <p class="meta-line">Order Date: {{ date(viewDetail.record.record_date) }}</p>
          </div>
        </div>

        <div class="review-items-card" style="margin-top: 16px">
          <div class="review-items-head">
            <span>ORDER ITEMS ({{ viewDetail.items.length }})</span>
            <span>QUANTITY × UNIT PRICE = LINE TOTAL</span>
          </div>
          <div v-for="(item, idx) in viewDetail.items" :key="idx" class="review-item">
            <span>
              <b>{{ Number(idx) + 1 }}.</b> {{ item.description }}
            </span>
            <span>
              {{ item.quantity_x100 / 100 }} × {{ money(item.unit_price_minor) }} =
              <b>{{ money(item.line_total_minor ?? (item.quantity_x100 / 100) * item.unit_price_minor) }}</b>
            </span>
          </div>
          <div class="review-item total-bar">
            <span>Subtotal: {{ money(viewDetail.record.subtotal_minor) }} · Discount: {{ money(viewDetail.record.discount_minor || 0) }}</span>
            <strong>GRAND TOTAL: {{ money(viewDetail.record.grand_total_minor) }}</strong>
          </div>
        </div>

        <div v-if="viewDetail.record.notes" class="notes-box">
          <small>REMARKS & NOTES</small>
          <p>{{ viewDetail.record.notes }}</p>
        </div>
      </div>

      <footer class="modal-footer">
        <button type="button" class="danger" @click="removeOrder(viewDetail.record)">
          <Trash2 :size="15" /> Delete
        </button>
        <button type="button" class="secondary" @click="edit(viewDetail.record)">
          <Edit3 :size="15" /> Edit order
        </button>
        <button type="button" class="primary" @click="printOrder(viewDetail.record.id)">
          <Printer :size="15" /> Print item list
        </button>
      </footer>
    </section>
  </div>

  <!-- 4-Step Order Modal -->
  <div v-if="modal" class="shade" @mousedown.self="modal = false">
    <section class="modal">
      <header class="modal-header">
        <div>
          <p>{{ editId === null ? 'NEW ORDER' : 'EDIT ORDER' }} · STEP {{ step }} OF 4</p>
          <h2>{{ stepLabels[step - 1] }}</h2>
        </div>
        <button type="button" class="close-btn" aria-label="Close modal" @click="modal = false">
          <X :size="18" />
        </button>
      </header>

      <!-- Stepper Bar -->
      <div class="stepper">
        <div
          v-for="(labelText, index) in stepLabels"
          :key="labelText"
          class="step-item"
          :class="{ active: step === index + 1, done: step > index + 1 }"
        >
          <span class="step-circle">
            <Check v-if="step > index + 1" :size="13" />
            <template v-else>{{ index + 1 }}</template>
          </span>
          <b>{{ labelText }}</b>
        </div>
      </div>

      <form @submit.prevent="step === 4 ? save() : next()">
        <div class="body">
          <!-- Step 1 -->
          <fieldset v-if="step === 1">
            <div class="fields">
              <div class="field-block"><span>Order date *</span><DatePicker v-model="form.recordDate" :required="true" /></div>
              <label>Order number<input v-model="form.recordNumber" readonly class="readonly-input" /></label>
              <label>Client name *<input v-model="form.clientName" placeholder="Client or organization" required /></label>
              <label>Contacts<input v-model="form.contacts" placeholder="Phone or email" /></label>
              <label>Location<input v-model="form.location" placeholder="Event or delivery venue" /></label>
              <label>Source of information<input v-model="form.sourceOfInfo" placeholder="Referral, walk-in, etc." /></label>
            </div>
          </fieldset>

          <!-- Step 2 -->
          <fieldset v-if="step === 2">
            <div class="items-step-header">
              <span>ORDER LINE ITEMS ({{ form.items.length }})</span>
              <button type="button" class="add add-top" @click="addOrderItem">
                <Plus :size="15" /> Add another item
              </button>
            </div>
            <div class="item head">
              <span>ITEM DESCRIPTION</span>
              <span>QUANTITY</span>
              <span>UNIT PRICE (TZS)</span>
              <span>LINE AMOUNT</span>
              <span></span>
            </div>
            <div class="items-list">
              <div v-for="(item, index) in form.items" :key="index" class="item">
                <input v-model="item.description" placeholder="Item or service description" required />
                <input v-model.number="item.quantity" type="number" min="1" step="1" />
                <input v-model.number="item.unitPrice" type="number" min="0" step="1" />
                <strong>{{ money(item.quantity * item.unitPrice) }}</strong>
                <button
                  type="button"
                  class="remove-item"
                  title="Remove item"
                  :disabled="form.items.length === 1"
                  @click="form.items.splice(index, 1)"
                >
                  <Trash2 :size="15" />
                </button>
              </div>
            </div>
            <div class="totals">
              <label>
                Discount (TZS)
                <input
                  v-model.number="form.discountMinor"
                  type="number"
                  min="0"
                  :max="subtotal"
                  step="1"
                  placeholder="0"
                />
              </label>
              <div>
                <small>Subtotal</small>
                <b>{{ money(subtotal) }}</b>
              </div>
              <div v-if="discount > 0">
                <small>Discount</small>
                <b>- {{ money(discount) }}</b>
              </div>
              <div class="grand-box">
                <small>Grand Total</small>
                <b>{{ money(total) }}</b>
              </div>
            </div>
          </fieldset>

          <!-- Step 3 -->
          <fieldset v-if="step === 3">
            <div class="fields">
              <div class="field-block"><span>Event date</span><DatePicker v-model="form.eventDate" :clearable="true" placeholder="Select event date…" /></div>
              <label>Proforma invoice number<input v-model="form.proformaNo" /></label>
              <label>Invoice number<input v-model="form.invoiceNo" /></label>
              <label>Order form number<input v-model="form.orderFormNo" /></label>
              <label>Delivery form number<input v-model="form.deliveryFormNo" /></label>
              <label>
                Status
                <select v-model.number="form.statusId">
                  <option v-for="s in statuses" :key="s.id" :value="s.id">{{ s.name }}</option>
                </select>
              </label>
            </div>
            <label class="notes">
              Remarks & notes
              <textarea v-model="form.notes" rows="4" placeholder="Add special instructions or notes…"></textarea>
            </label>
          </fieldset>

          <!-- Step 4 -->
          <fieldset v-if="step === 4" class="review">
            <div class="review-summary-grid">
              <div>
                <small>ORDER</small>
                <strong>{{ form.recordNumber }} · {{ date(form.recordDate) }}</strong>
              </div>
              <div>
                <small>CLIENT</small>
                <strong>{{ form.clientName }}</strong>
              </div>
              <div class="highlight">
                <small>GRAND TOTAL</small>
                <strong>{{ money(total) }}</strong>
              </div>
            </div>
            <div class="review-items-card">
              <div class="review-items-head">
                <span>ITEM SUMMARY</span>
                <span>AMOUNT</span>
              </div>
              <div v-for="(item, idx) in form.items" :key="idx" class="review-item">
                <span>{{ item.description }} × {{ item.quantity }}</span>
                <b>{{ money(item.quantity * item.unitPrice) }}</b>
              </div>
            </div>
          </fieldset>
        </div>

        <footer class="modal-footer">
          <button v-if="editId !== null" type="button" class="secondary" @click="printOrder(editId)">
            <Printer :size="15" /> Print item list
          </button>
          <button v-if="step > 1" type="button" class="secondary" @click="step--">Back</button>
          <button type="button" class="secondary" @click="modal = false">Cancel</button>
          <button class="primary" :disabled="busy">
            {{ step === 4 ? (busy ? 'Saving…' : 'Save order') : 'Continue' }}
          </button>
        </footer>
      </form>
    </section>
  </div>
</template>

<style scoped>
.app {
  display: flex;
  height: 100vh;
  overflow: hidden;
  background: var(--cream);
}

.content {
  flex: 1;
  min-width: 0;
  height: 100vh;
  overflow-y: auto;
  overflow-x: clip;
  padding: 0 38px 44px;
}

/* Sticky Topbar */
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
  margin: 0 -38px 24px;
  padding: 18px 38px 16px;
  background: rgba(248, 250, 229, 0.94);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--border);
  box-shadow: 0 4px 16px rgba(38, 33, 29, 0.04);
}

.items-step-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}

.items-step-header span {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #7c7168;
}

.add-top {
  margin-top: 0 !important;
  margin-bottom: 0 !important;
}

.topbar-title .eyebrow,
.auth form > p,
.intro p,
.modal-header p,
.dialog > p {
  margin: 0 0 4px;
  color: #B19470;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.topbar-title h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: var(--text);
}

.topbar-title span {
  display: block;
  margin-top: 3px;
  font-size: 13px;
  color: var(--muted);
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.date-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 13px;
  border-radius: 99px;
  background: #FFFFFF;
  border: 1px solid var(--border);
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
}

.icon-action {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: #FFFFFF;
  color: #43766C;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.icon-action:hover {
  background: #43766C;
  color: #F8FAE5;
  border-color: #43766C;
}

.primary,
.danger,
.secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border: 1px solid transparent;
  border-radius: 10px;
  padding: 10px 16px;
  font: inherit;
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
  transition: background 0.15s, transform 0.15s;
}

.primary {
  background: #43766C;
  color: #F8FAE5;
}

.primary:hover:not(:disabled) {
  background: #345d55;
}

.secondary {
  background: #F8FAE5;
  border-color: var(--border);
  color: var(--text);
}

.secondary:hover {
  background: #EFECE0;
}

.danger {
  background: #76453B;
  color: #F8FAE5;
}

.primary:disabled,
.danger:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.notice,
.error {
  padding: 12px 16px;
  border-radius: 10px;
  margin: 0 0 18px;
  font-size: 13px;
  font-weight: 600;
}

.notice {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #E9F1EF;
  border: 1px solid #C5DBD6;
  color: #43766C;
}

.notice button {
  border: 0;
  background: transparent;
  color: #43766C;
  cursor: pointer;
}

.error {
  background: #F6ECEA;
  border: 1px solid #E4C8C3;
  color: #76453B;
}

/* Auth Screen */
.auth {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 1.05fr 1fr;
  background: var(--cream);
}

.intro {
  padding: 56px clamp(32px, 7vw, 120px);
  background: linear-gradient(150deg, #43766C 0%, #315951 100%);
  color: #F8FAE5;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.intro .brand {
  display: flex;
  gap: 12px;
  align-items: center;
}

.intro .brand > b {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: #B19470;
  color: #F8FAE5;
  font-size: 14px;
  font-weight: 900;
}

.intro .brand small {
  display: block;
  font-size: 9.5px;
  letter-spacing: 0.14em;
  color: rgba(248, 250, 229, 0.7);
  font-weight: 700;
}

.intro .brand strong {
  font-size: 17px;
  letter-spacing: 0.04em;
}

.intro-copy p {
  color: #B19470;
}

.intro h1 {
  font-size: clamp(38px, 4.6vw, 58px);
  font-weight: 800;
  line-height: 1.04;
  margin: 10px 0 16px;
}

.intro-copy span {
  color: rgba(248, 250, 229, 0.84);
  font-size: 16px;
  line-height: 1.65;
  max-width: 460px;
  display: block;
}

.intro-footer {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: rgba(248, 250, 229, 0.76);
}

.auth form {
  width: min(440px, calc(100% - 48px));
  align-self: center;
  justify-self: center;
  background: #FFFFFF;
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 36px 34px;
  box-shadow: 0 16px 40px rgba(38, 33, 29, 0.06);
  display: grid;
  gap: 14px;
}

.auth form h2 {
  margin: 0 0 6px;
  font-size: 26px;
  font-weight: 800;
  color: var(--text);
}

.recover-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 4px;
  background: #F8FAE5;
  border: 1px solid var(--border);
  border-radius: 10px;
}

.recover-tabs button {
  border: 0;
  background: transparent;
  color: #5c534c;
  padding: 8px 10px;
  border-radius: 8px;
  font: inherit;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}

.recover-tabs button.active {
  background: #43766C;
  color: #F8FAE5;
}

.load-q-btn {
  width: 100%;
  padding: 8px 12px;
  font-size: 12.5px;
}

.q-missing {
  margin: 0;
  padding: 10px 12px;
  border-radius: 9px;
  background: #F6ECEA;
  color: #76453B;
  font-size: 12.5px;
}

.setup-sq-box {
  display: grid;
  gap: 10px;
  padding: 12px;
  border-radius: 11px;
  background: #F8FAE5;
  border: 1px solid var(--border);
}

.setup-sq-box small {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #43766C;
}

.setup-sq-box select,
.sq-modal-fields select,
.sq-modal-fields input {
  width: 100%;
  border: 1px solid #dcd3bd;
  border-radius: 9px;
  padding: 8px 10px;
  font: inherit;
  font-size: 13px;
  background: #ffffff;
  color: #26211D;
  margin-top: 4px;
}

.sq-modal-fields {
  display: grid;
  gap: 10px;
  margin: 14px 0;
}

.sq-modal-fields label {
  display: grid;
  font-size: 12px;
  font-weight: 700;
  color: #5c534c;
}

.auth label,
.fields label,
.fields .field-block,
.totals label,
.notes {
  display: grid;
  gap: 6px;
  color: var(--text);
  font-size: 12px;
  font-weight: 800;
}

.fields input,
.fields select,
.item input,
.totals input,
textarea,
.auth input {
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 10px 12px;
  font: inherit;
  font-size: 13px;
  background: #FFFFFF;
  color: var(--text);
}

.readonly-input {
  background: #F8FAE5 !important;
  color: #43766C !important;
  font-weight: 800;
}

.password {
  display: flex;
}

.password input {
  min-width: 0;
  flex: 1;
  border-radius: 9px 0 0 9px;
}

.password button {
  border: 1px solid var(--border);
  border-left: 0;
  border-radius: 0 9px 9px 0;
  background: #F8FAE5;
  color: #43766C;
  font-weight: 800;
  padding: 0 14px;
  cursor: pointer;
}

.auth-submit {
  margin-top: 4px;
  padding: 12px;
}

.auth .link {
  border: 0;
  background: transparent;
  color: #43766C;
  text-align: left;
  font: inherit;
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
  padding: 2px 0;
}

/* Modal & Dialog */
.shade {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(38, 33, 29, 0.54);
  backdrop-filter: blur(3px);
  display: grid;
  place-items: center;
  padding: 22px;
}

.modal,
.dialog {
  width: min(940px, 100%);
  max-height: calc(100vh - 44px);
  display: flex;
  flex-direction: column;
  background: #FFFFFF;
  border: 1px solid var(--border);
  border-radius: 18px;
  overflow: hidden;
  box-shadow: 0 24px 64px rgba(38, 33, 29, 0.24);
  position: static;
}

.dialog {
  width: min(480px, 100%);
  padding: 26px;
  gap: 10px;
}

.dialog h2,
.modal-header h2 {
  margin: 0;
  font-weight: 800;
  font-size: 21px;
}

.dialog > span {
  color: var(--muted);
  line-height: 1.55;
}

.modal-header {
  padding: 20px 26px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--border);
}

.close-btn {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: #F8FAE5;
  color: #43766C;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.close-btn:hover {
  background: #76453B;
  color: #F8FAE5;
  border-color: #76453B;
}

/* Stepper */
.stepper {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  padding: 12px 26px;
  background: #F8FAE5;
  border-bottom: 1px solid var(--border);
}

.step-item {
  display: flex;
  align-items: center;
  gap: 9px;
  color: var(--muted);
  font-size: 12px;
}

.step-circle {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #FFFFFF;
  border: 1px solid var(--border);
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 800;
  flex-shrink: 0;
}

.step-item.active {
  color: #43766C;
}

.step-item.active .step-circle {
  background: #43766C;
  border-color: #43766C;
  color: #F8FAE5;
  box-shadow: 0 0 0 3px rgba(177, 148, 112, 0.32);
}

.step-item.done {
  color: var(--text);
}

.step-item.done .step-circle {
  background: #B19470;
  border-color: #B19470;
  color: #F8FAE5;
}

.modal form {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.modal .body,
.body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 26px 24px;
}

.items-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 340px;
  overflow-y: auto;
  padding-right: 6px;
  margin-top: 8px;
}

.items-list .item {
  margin-top: 0;
}

.items-list::-webkit-scrollbar,
.modal .body::-webkit-scrollbar {
  width: 7px;
}

.items-list::-webkit-scrollbar-track,
.modal .body::-webkit-scrollbar-track {
  background: #F8FAE5;
  border-radius: 4px;
}

.items-list::-webkit-scrollbar-thumb,
.modal .body::-webkit-scrollbar-thumb {
  background: #B19470;
  border-radius: 4px;
}

.items-list::-webkit-scrollbar-thumb:hover,
.modal .body::-webkit-scrollbar-thumb:hover {
  background: #43766C;
}

fieldset {
  border: 0;
  padding: 6px 0;
  margin: 0;
}

.fields {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
}

.notes {
  margin-top: 16px;
}

.item {
  display: grid;
  grid-template-columns: 1.7fr 0.65fr 1fr 1fr 34px;
  gap: 10px;
  align-items: center;
  margin-top: 10px;
}

.item.head {
  font-size: 10px;
  font-weight: 800;
  color: var(--muted);
  letter-spacing: 0.06em;
  padding: 6px 2px;
  margin-top: 0;
  border-bottom: 1px solid var(--border);
}

.remove-item {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: #F6ECEA;
  color: #76453B;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.remove-item:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.add {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: #F8FAE5;
  color: #43766C;
  font-weight: 800;
  font-size: 12.5px;
  padding: 8px 14px;
  border-radius: 8px;
  margin: 14px 0;
  cursor: pointer;
}

.totals {
  display: flex;
  gap: 22px;
  justify-content: flex-end;
  align-items: center;
  border-top: 1px solid var(--border);
  padding-top: 16px;
}

.totals div {
  display: grid;
  gap: 2px;
  padding: 10px 14px;
  border-radius: 10px;
  background: #FBFCF4;
  border: 1px solid var(--border);
}

.totals .grand-box {
  background: #F8FAE5;
  border-color: #B19470;
  color: #43766C;
}

.totals b {
  font-size: 17px;
  font-weight: 800;
}

.review {
  display: grid;
  gap: 16px;
}

.review-summary-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.review-summary-grid > div {
  padding: 14px 16px;
  border-radius: 12px;
  background: #FBFCF4;
  border: 1px solid var(--border);
}

.review-summary-grid > div.highlight {
  background: #F8FAE5;
  border-color: #43766C;
  color: #43766C;
}

.review-summary-grid small {
  display: block;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: var(--muted);
  margin-bottom: 4px;
}

.review-summary-grid strong {
  font-size: 15.5px;
  font-weight: 800;
}

.meta-line {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--muted);
}

.review-items-card {
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
}

.review-items-head {
  display: flex;
  justify-content: space-between;
  padding: 10px 16px;
  background: #43766C;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #F8FAE5;
}

.review-item {
  display: flex;
  justify-content: space-between;
  border-top: 1px solid #EFECE0;
  padding: 11px 16px;
  font-size: 13px;
}

.review-item.total-bar {
  background: #F8FAE5;
  border-top: 2px solid #43766C;
  font-weight: 700;
  color: #26211D;
}

.notes-box {
  margin-top: 14px;
  padding: 12px 16px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: #FBFCF4;
}

.notes-box small {
  display: block;
  font-size: 10px;
  font-weight: 800;
  color: #B19470;
  margin-bottom: 4px;
}

.notes-box p {
  margin: 0;
  font-size: 13px;
}

.modal-footer,
.dialog footer {
  flex-shrink: 0;
  padding: 16px 26px;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  border-top: 1px solid var(--border);
  background: #FBFCF4;
}

.dialog footer {
  padding: 14px 0 0;
  border: 0;
  background: transparent;
}

@media (max-width: 900px) {
  .content {
    padding: 22px 18px;
  }
  .fields,
  .review-summary-grid {
    grid-template-columns: 1fr 1fr;
  }
  .stepper {
    grid-template-columns: 1fr 1fr;
  }
  .auth {
    grid-template-columns: 1fr;
  }
  .intro {
    display: none;
  }
}

@media (max-width: 560px) {
  .fields,
  .review-summary-grid {
    grid-template-columns: 1fr;
  }
  .item {
    grid-template-columns: 1fr 1fr 34px;
  }
  .item input:first-child {
    grid-column: span 3;
  }
  .item.head {
    display: none;
  }
  .totals {
    flex-wrap: wrap;
  }
}
</style>
