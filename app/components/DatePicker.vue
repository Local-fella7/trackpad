<script setup lang="ts">
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import { formatDate } from '../../shared/date'

const props = withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    clearable?: boolean
    required?: boolean
    maxDate?: string
  }>(),
  {
    placeholder: 'Select date…',
    clearable: false,
    required: false,
    maxDate: '',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

const triggerRef = ref<HTMLElement | null>(null)
const popoverRef = ref<HTMLElement | null>(null)
const open = ref(false)
const popoverStyle = ref<Record<string, string>>({})

const pad = (n: number) => String(n).padStart(2, '0')
const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const parseMonth = (iso?: string) => {
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m] = iso.split('-').map(Number)
    return new Date(y!, (m || 1) - 1, 1)
  }
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), 1)
}

const cursor = ref(parseMonth(props.modelValue))

watch(
  () => props.modelValue,
  next => {
    if (next && /^\d{4}-\d{2}-\d{2}$/.test(next)) {
      cursor.value = parseMonth(next)
    }
  },
)

const weekDays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

const monthLabel = computed(() =>
  cursor.value.toLocaleDateString('en-TZ', { month: 'long', year: 'numeric' }),
)

const displayText = computed(() =>
  props.modelValue && /^\d{4}-\d{2}-\d{2}$/.test(props.modelValue)
    ? formatDate(props.modelValue)
    : props.placeholder,
)

const hasValue = computed(() => Boolean(props.modelValue && /^\d{4}-\d{2}-\d{2}$/.test(props.modelValue)))

const cells = computed(() => {
  const y = cursor.value.getFullYear()
  const m = cursor.value.getMonth()
  const first = new Date(y, m, 1)
  const startOffset = (first.getDay() + 6) % 7
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const today = todayIso()

  const list: Array<{ key: string; day: number | null; iso?: string; isToday?: boolean }> = []
  for (let i = 0; i < startOffset; i++) list.push({ key: `e-${i}`, day: null })
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${y}-${pad(m + 1)}-${pad(day)}`
    list.push({ key: iso, day, iso, isToday: iso === today })
  }
  return list
})

function positionPopover() {
  const el = triggerRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const popW = 276
  const popH = 310
  const spaceBelow = window.innerHeight - rect.bottom
  const top = spaceBelow >= popH || spaceBelow >= rect.top ? rect.bottom + 6 : Math.max(8, rect.top - popH - 6)
  const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - popW - 8))
  popoverStyle.value = {
    position: 'fixed',
    top: `${top}px`,
    left: `${left}px`,
    width: `${popW}px`,
    zIndex: '2000',
  }
}

async function toggleOpen() {
  open.value = !open.value
  if (open.value) {
    cursor.value = parseMonth(props.modelValue)
    await nextTick()
    positionPopover()
  }
}

function shiftMonth(delta: number) {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + delta, 1)
}

function isDisabledDay(iso?: string) {
  if (!iso) return true
  if (props.maxDate && /^\d{4}-\d{2}-\d{2}$/.test(props.maxDate) && iso > props.maxDate) return true
  return false
}

function selectDay(iso?: string) {
  if (!iso || isDisabledDay(iso)) return
  emit('update:modelValue', iso)
  emit('change', iso)
  open.value = false
}

function selectToday() {
  const t = todayIso()
  if (isDisabledDay(t)) return
  selectDay(t)
}

function clearValue() {
  emit('update:modelValue', '')
  emit('change', '')
  open.value = false
}

function onDocClick(event: MouseEvent) {
  if (!open.value) return
  const target = event.target as Node
  if (triggerRef.value?.contains(target) || popoverRef.value?.contains(target)) return
  open.value = false
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) open.value = false
}

function onViewportChange() {
  if (open.value) positionPopover()
}

onMounted(() => {
  document.addEventListener('mousedown', onDocClick)
  document.addEventListener('keydown', onKeyDown)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocClick)
  document.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})
</script>

<template>
  <div class="dp">
    <div
      ref="triggerRef"
      class="dp-trigger"
      :class="{ open, empty: !hasValue }"
      role="button"
      tabindex="0"
      @click="toggleOpen"
      @keyup.enter="toggleOpen"
    >
      <CalendarDays :size="15" class="dp-icon" />
      <span class="dp-label">{{ displayText }}</span>
      <button
        v-if="clearable && hasValue && !required"
        type="button"
        class="dp-clear"
        title="Clear date"
        aria-label="Clear date"
        @click.stop="clearValue"
      >
        <X :size="13" />
      </button>
    </div>

    <Teleport to="body">
      <div v-if="open" ref="popoverRef" class="dp-popover" :style="popoverStyle">
        <div class="dp-head">
          <button type="button" class="dp-nav" aria-label="Previous month" @click="shiftMonth(-1)">
            <ChevronLeft :size="15" />
          </button>
          <strong>{{ monthLabel }}</strong>
          <button type="button" class="dp-nav" aria-label="Next month" @click="shiftMonth(1)">
            <ChevronRight :size="15" />
          </button>
        </div>

        <div class="dp-weekdays">
          <span v-for="w in weekDays" :key="w">{{ w }}</span>
        </div>

        <div class="dp-grid">
          <button
            v-for="cell in cells"
            :key="cell.key"
            type="button"
            class="dp-day"
            :disabled="!cell.day || isDisabledDay(cell.iso)"
            :class="{
              empty: !cell.day,
              disabled: Boolean(cell.day && isDisabledDay(cell.iso)),
              today: cell.isToday,
              selected: Boolean(cell.iso && cell.iso === modelValue),
            }"
            @click="selectDay(cell.iso)"
          >
            {{ cell.day ?? '' }}
          </button>
        </div>

        <div class="dp-footer">
          <button type="button" class="dp-link primary" @click="selectToday">Today</button>
          <div class="dp-footer-right">
            <button v-if="clearable && !required" type="button" class="dp-link" @click="clearValue">Clear</button>
            <button type="button" class="dp-link muted" @click="open = false">Close</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.dp {
  position: relative;
  width: 100%;
}

.dp-trigger {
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

.dp-trigger:hover,
.dp-trigger.open {
  border-color: #43766c;
  box-shadow: 0 0 0 3px rgba(67, 118, 108, 0.12);
}

.dp-trigger.empty .dp-label {
  color: #8c8177;
  font-weight: 500;
}

.dp-icon {
  color: #43766c;
  flex-shrink: 0;
}

.dp-label {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dp-clear {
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

.dp-clear:hover {
  background: #76453b;
  color: #f8fae5;
}
</style>

<style>
.dp-popover {
  background: #ffffff;
  border: 1px solid #e5dec9;
  border-radius: 14px;
  padding: 12px;
  box-shadow: 0 18px 42px rgba(38, 33, 29, 0.18);
  font-family: inherit;
}

.dp-popover .dp-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.dp-popover .dp-head strong {
  font-size: 13.5px;
  font-weight: 800;
  color: #26211d;
}

.dp-popover .dp-nav {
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

.dp-popover .dp-nav:hover {
  background: #43766c;
  color: #f8fae5;
}

.dp-popover .dp-weekdays,
.dp-popover .dp-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
}

.dp-popover .dp-weekdays span {
  text-align: center;
  font-size: 10.5px;
  font-weight: 800;
  color: #b19470;
  padding: 4px 0;
}

.dp-popover .dp-day {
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

.dp-popover .dp-day:hover:not(.empty):not(.selected) {
  background: #f8fae5;
}

.dp-popover .dp-day.empty {
  cursor: default;
}

.dp-popover .dp-day.disabled {
  color: #c5bdb2;
  cursor: not-allowed;
  opacity: 0.55;
}

.dp-popover .dp-day.today {
  box-shadow: inset 0 0 0 1.5px #b19470;
}

.dp-popover .dp-day.selected {
  background: #43766c;
  color: #f8fae5;
  font-weight: 800;
}

.dp-popover .dp-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid #efe9d8;
}

.dp-popover .dp-footer-right {
  display: flex;
  gap: 4px;
}

.dp-popover .dp-link {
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

.dp-popover .dp-link.primary {
  color: #43766c;
}

.dp-popover .dp-link.muted {
  color: #7c7168;
}

.dp-popover .dp-link:hover {
  background: #f8fae5;
}
</style>
