<script setup lang="ts">
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import { formatDate } from '../../shared/date'

const props = defineProps<{
  from: string
  to: string
  placeholder?: string
}>()

const emit = defineEmits<{
  change: [range: { from: string; to: string }]
}>()

const rootRef = ref<HTMLElement | null>(null)
const open = ref(false)
const draftStart = ref('')
const hoverDate = ref('')

const parseIso = (iso?: string) => {
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m] = iso.split('-').map(Number)
    return new Date(y!, (m || 1) - 1, 1)
  }
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), 1)
}

const cursor = ref(parseIso(props.from))

watch(
  () => props.from,
  next => {
    if (next && /^\d{4}-\d{2}-\d{2}$/.test(next)) {
      cursor.value = parseIso(next)
    }
  },
)

const weekDays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

const monthLabel = computed(() =>
  cursor.value.toLocaleDateString('en-TZ', { month: 'long', year: 'numeric' }),
)

const displayText = computed(() => {
  if (props.from && props.to) {
    if (props.from === props.to) return formatDate(props.from)
    return `${formatDate(props.from)} – ${formatDate(props.to)}`
  }
  if (props.from) return `From ${formatDate(props.from)}`
  if (props.to) return `Up to ${formatDate(props.to)}`
  return props.placeholder || 'Select date range…'
})

const hasValue = computed(() => Boolean(props.from || props.to))

const cells = computed(() => {
  const y = cursor.value.getFullYear()
  const m = cursor.value.getMonth()
  const first = new Date(y, m, 1)
  const startOffset = (first.getDay() + 6) % 7
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const pad = (n: number) => String(n).padStart(2, '0')
  const todayStr = (() => {
    const d = new Date()
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })()

  const list: Array<{ key: string; day: number | null; iso?: string; isToday?: boolean }> = []
  for (let i = 0; i < startOffset; i++) list.push({ key: `e-${i}`, day: null })
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${y}-${pad(m + 1)}-${pad(day)}`
    list.push({ key: iso, day, iso, isToday: iso === todayStr })
  }
  return list
})

const rangeBounds = computed(() => {
  if (draftStart.value) {
    const end = hoverDate.value || draftStart.value
    return draftStart.value <= end
      ? { start: draftStart.value, end }
      : { start: end, end: draftStart.value }
  }
  if (props.from && props.to) {
    return props.from <= props.to ? { start: props.from, end: props.to } : { start: props.to, end: props.from }
  }
  if (props.from) return { start: props.from, end: props.from }
  return { start: '', end: '' }
})

function isEndpoint(iso?: string) {
  if (!iso) return false
  return iso === rangeBounds.value.start || iso === rangeBounds.value.end
}

function isInRange(iso?: string) {
  if (!iso || !rangeBounds.value.start || !rangeBounds.value.end) return false
  return iso > rangeBounds.value.start && iso < rangeBounds.value.end
}

function toggleOpen() {
  open.value = !open.value
  if (open.value) {
    draftStart.value = ''
    hoverDate.value = ''
    cursor.value = parseIso(props.from)
  }
}

function shiftMonth(delta: number) {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + delta, 1)
}

function pickDay(iso?: string) {
  if (!iso) return
  if (!draftStart.value) {
    draftStart.value = iso
    hoverDate.value = iso
    return
  }
  const [start, end] = draftStart.value <= iso ? [draftStart.value, iso] : [iso, draftStart.value]
  draftStart.value = ''
  hoverDate.value = ''
  emit('change', { from: start, to: end })
  open.value = false
}

function clearRange() {
  draftStart.value = ''
  hoverDate.value = ''
  emit('change', { from: '', to: '' })
  open.value = false
}

function onDocClick(event: MouseEvent) {
  if (!open.value || !rootRef.value) return
  if (!rootRef.value.contains(event.target as Node)) {
    open.value = false
    draftStart.value = ''
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    open.value = false
    draftStart.value = ''
  }
}

onMounted(() => {
  document.addEventListener('mousedown', onDocClick)
  document.addEventListener('keydown', onKeyDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocClick)
  document.removeEventListener('keydown', onKeyDown)
})
</script>

<template>
  <div ref="rootRef" class="drp">
    <div class="drp-trigger" :class="{ open, empty: !hasValue }" role="button" tabindex="0" @click="toggleOpen" @keyup.enter="toggleOpen">
      <CalendarDays :size="15" class="drp-icon" />
      <span class="drp-label">{{ displayText }}</span>
      <button
        v-if="hasValue"
        type="button"
        class="drp-clear"
        title="Clear date range"
        aria-label="Clear date range"
        @click.stop="clearRange"
      >
        <X :size="13" />
      </button>
    </div>

    <div v-if="open" class="drp-popover">
      <div class="drp-head">
        <button type="button" class="drp-nav" aria-label="Previous month" @click="shiftMonth(-1)">
          <ChevronLeft :size="15" />
        </button>
        <strong>{{ monthLabel }}</strong>
        <button type="button" class="drp-nav" aria-label="Next month" @click="shiftMonth(1)">
          <ChevronRight :size="15" />
        </button>
      </div>

      <p class="drp-hint">
        {{ draftStart ? `Start: ${formatDate(draftStart)} — click end date` : 'Click start date, then end date' }}
      </p>

      <div class="drp-weekdays">
        <span v-for="w in weekDays" :key="w">{{ w }}</span>
      </div>

      <div class="drp-grid">
        <button
          v-for="cell in cells"
          :key="cell.key"
          type="button"
          class="drp-day"
          :disabled="!cell.day"
          :class="{
            empty: !cell.day,
            today: cell.isToday,
            endpoint: isEndpoint(cell.iso),
            'in-range': isInRange(cell.iso),
          }"
          @click="pickDay(cell.iso)"
          @mouseenter="draftStart && cell.iso ? (hoverDate = cell.iso) : undefined"
        >
          {{ cell.day ?? '' }}
        </button>
      </div>

      <div class="drp-footer">
        <button type="button" class="drp-link" @click="clearRange">Clear</button>
        <button type="button" class="drp-link primary" @click="open = false">Close</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.drp {
  position: relative;
  width: 100%;
}

.drp-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 6px 11px;
  border: 1px solid #dcd3bd;
  border-radius: 9px;
  background: #ffffff;
  color: #26211d;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.drp-trigger:hover,
.drp-trigger.open {
  border-color: #43766c;
  box-shadow: 0 0 0 3px rgba(67, 118, 108, 0.12);
}

.drp-trigger.empty .drp-label {
  color: #8c8177;
  font-weight: 500;
}

.drp-icon {
  color: #43766c;
  flex-shrink: 0;
}

.drp-label {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.drp-clear {
  border: 0;
  background: rgba(118, 69, 59, 0.1);
  color: #76453b;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}

.drp-clear:hover {
  background: #76453b;
  color: #f8fae5;
}

.drp-popover {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 80;
  width: 280px;
  background: #ffffff;
  border: 1px solid #e5dec9;
  border-radius: 14px;
  padding: 12px;
  box-shadow: 0 18px 42px rgba(38, 33, 29, 0.16);
}

.drp-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}

.drp-head strong {
  font-size: 13.5px;
  font-weight: 800;
  color: #26211d;
}

.drp-nav {
  border: 1px solid #e5dec9;
  background: #f8fae5;
  color: #43766c;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.drp-nav:hover {
  background: #43766c;
  color: #f8fae5;
}

.drp-hint {
  margin: 0 0 8px;
  font-size: 11px;
  color: #7c7168;
  text-align: center;
}

.drp-weekdays,
.drp-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
}

.drp-weekdays span {
  text-align: center;
  font-size: 10.5px;
  font-weight: 800;
  color: #b19470;
  padding: 4px 0;
}

.drp-day {
  border: 0;
  background: transparent;
  color: #26211d;
  height: 32px;
  border-radius: 8px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.drp-day:hover:not(.empty):not(.endpoint) {
  background: #f8fae5;
}

.drp-day.empty {
  cursor: default;
}

.drp-day.today {
  box-shadow: inset 0 0 0 1.5px #b19470;
}

.drp-day.in-range {
  background: rgba(67, 118, 108, 0.14);
  color: #26211d;
  border-radius: 4px;
}

.drp-day.endpoint {
  background: #43766c;
  color: #f8fae5;
  font-weight: 800;
}

.drp-footer {
  display: flex;
  justify-content: space-between;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid #efe9d8;
}

.drp-link {
  border: 0;
  background: transparent;
  color: #76453b;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 6px;
}

.drp-link.primary {
  color: #43766c;
}

.drp-link:hover {
  background: #f8fae5;
}
</style>
