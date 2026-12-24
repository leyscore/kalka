<script setup lang="ts">
import { watchImmediate } from '@vueuse/core'
import { computed, nextTick, onBeforeUnmount, onDeactivated, shallowRef, watch } from 'vue'

import type { BoundEditPolicy } from '#vue/controls/binding-provider/types'
import {
  evaluateNumberExpression,
  normalizeDecimalComma,
  normalizeNumberValue,
  stepNumberValue
} from '#vue/controls/number-expression'
import type { NumberExpressionError } from '#vue/controls/number-expression'
import { presenceAttrs } from '#vue/internal/part-attrs'
import { useRetainedActivity } from '#vue/lifecycle/retention/context'
import { useOptionalBindableValue } from '#vue/primitives/BindableValue/context'
import { createNumberChange } from '#vue/primitives/NumberField/change'
import { provideNumberField } from '#vue/primitives/NumberField/context'
import { createScrub } from '#vue/primitives/NumberField/scrub'
import type {
  NumberFieldActions,
  NumberFieldEditPolicy,
  NumberFieldMutationSource,
  NumberFieldRootAttrs,
  NumberFieldRootEmits,
  NumberFieldRootProps,
  NumberFieldRootSlots,
  NumberFieldSlotProps,
  NumberFieldState
} from '#vue/primitives/NumberField/types'
import { inputValue } from '#vue/shared/dom-events'

const {
  modelValue,
  ariaLabel,
  placeholder = 'Mixed',
  step = 1,
  sensitivity = 1,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  editPolicy = 'editable',
  inheritBinding = true,
  bound,
  disabled
} = defineProps<NumberFieldRootProps>()
defineSlots<NumberFieldRootSlots>()
const emit = defineEmits<NumberFieldRootEmits>()

/** What a binding's policy lets this field do to a bound value. */
const BINDING_POLICY: Partial<Record<BoundEditPolicy, NumberFieldEditPolicy>> = {
  'readonly-when-bound': 'readonly',
  'detach-on-edit': 'detach-on-edit'
}

/** A number typed out in full, which shows at once; `+10` or `50%` wait for the end of the edit. */
const PLAIN_NUMBER = /^\s*(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i

const ARROW_DIRECTIONS: Partial<Record<string, 1 | -1>> = { ArrowUp: 1, ArrowDown: -1 }

const surroundingBinding = useOptionalBindableValue<number>()
const binding = inheritBinding ? surroundingBinding : undefined
const active = useRetainedActivity()

const editing = shallowRef(false)
const scrubbing = shallowRef(false)
const draftValue = shallowRef('')
const inputRef = shallowRef<HTMLInputElement | null>(null)
const invalidReason = shallowRef<NumberExpressionError | null>(null)

const unresolved = computed(() => binding?.state.value === 'unresolved')
const isMixed = computed(() => typeof modelValue === 'symbol' || binding?.state.value === 'mixed')
const isBound = computed(() =>
  binding ? unresolved.value || binding.state.value === 'bound' : bound
)
const policy = computed(() =>
  binding ? (BINDING_POLICY[binding.policy.value] ?? 'editable') : editPolicy
)
const pace = computed(() => (step > 0 && Number.isFinite(step) ? step : 1))

const numericValue = computed(() => {
  const resolved = binding?.state.value === 'bound' ? binding.resolvedValue.value : undefined
  if (typeof resolved === 'number') return resolved
  return typeof modelValue === 'symbol' ? 0 : modelValue
})

const displayValue = computed(() => {
  if (unresolved.value) return '—'
  return isMixed.value ? '' : `${normalizeNumberValue(numericValue.value)}`
})

function canChange() {
  if (disabled || unresolved.value) return false
  return !isBound.value || policy.value !== 'readonly'
}

function allow(source: NumberFieldMutationSource) {
  if (!canChange()) return false
  if (binding) return binding.actions.beginMutation(source)
  if (isBound.value && policy.value === 'detach-on-edit') emit('detach-request', source)
  return true
}

const change = createNumberChange({
  binding,
  read: () => ({ value: numericValue.value, mixed: isMixed.value }),
  model: () => modelValue,
  range: () => ({ min, max }),
  allow,
  update: (value) => emit('update:modelValue', value),
  commit: (value, previous) => emit('commit', value, previous)
})

function begin() {
  change.begin()
  invalidReason.value = null
}

/** Works out what is typed, `+10` and `50%` being relative to the value the edit started from. */
const evaluateDraft = () =>
  evaluateNumberExpression(draftValue.value, {
    current: change.start.value,
    mixed: change.start.mixed,
    max
  })

async function startEdit() {
  if (editing.value || !canChange()) return
  begin()
  const { mixed, value } = change.start
  draftValue.value = mixed ? '' : String(value)
  editing.value = true
  await nextTick()
  const field = inputRef.value
  field?.focus()
  field?.select()
}

function setDraft(typed: string) {
  if (typed !== draftValue.value && !change.request('edit')) return
  draftValue.value = typed
  const number = normalizeDecimalComma(typed)
  if (PLAIN_NUMBER.test(number)) change.set(Number(number))
}

/** Ends the edit or the drag with the value it started from. */
function giveUp() {
  change.cancel()
  editing.value = false
  scrubbing.value = false
  emit('cancel')
}

function commitEdit() {
  if (!editing.value) return
  const result = evaluateDraft()
  if (result.ok) {
    change.set(result.value)
    editing.value = false
    change.commit()
    return
  }
  invalidReason.value = result.error
  giveUp()
  emit('invalid', draftValue.value, result.error)
}

function cancelEdit() {
  if (!editing.value) return
  invalidReason.value = null
  giveUp()
}

/** The value of a drag before it is rounded and kept in range, so slow drags still add up. */
let dragged = 0

const scrub = createScrub({
  start() {
    if (!change.request('scrub')) return false
    scrubbing.value = true
    return true
  },
  move(distance) {
    dragged += distance * pace.value * sensitivity
    change.set(dragged)
  },
  end(how) {
    if (how === 'cancel') return giveUp()
    scrubbing.value = false
    if (how === 'click') startEdit()
    else change.commit()
  }
})

function startScrub(event: PointerEvent) {
  if (!canChange()) return
  event.preventDefault()
  begin()
  dragged = change.start.value
  scrub.press(event)
}

/** One arrow key: part of the edit while the text field is open, else a change of its own. */
function stepBy(direction: 1 | -1, event: KeyboardEvent) {
  if (!editing.value) begin()
  if (!change.request('step')) return
  event.preventDefault()
  const typed = editing.value ? evaluateDraft() : undefined
  const from = typed?.ok ? typed.value : change.current
  change.set(stepNumberValue(from, direction, pace.value, event, min, max))
  draftValue.value = `${change.current}`
  if (!editing.value) change.commit()
}

function onKeydown(event: KeyboardEvent) {
  const direction = ARROW_DIRECTIONS[event.code]
  if (direction) return stepBy(direction, event)
  if (event.code !== 'Enter' && event.code !== 'Escape') return
  event.preventDefault()
  if (event.code === 'Enter') commitEdit()
  else cancelEdit()
}

const actions: NumberFieldActions = {
  startScrub,
  startEdit,
  setDraft,
  commitEdit,
  cancelEdit,
  input: (event) => setDraft(inputValue(event)),
  keydown: onKeydown
}

const state = computed<NumberFieldState>(() => ({
  disabled,
  bound: isBound.value,
  mixed: isMixed.value,
  scrubbing: scrubbing.value,
  editing: editing.value
}))
const stateAttrs = computed(() => presenceAttrs(state.value))

/** The spinbutton role and its values, which move to the text field while it is open. */
const spinbuttonAttrs = computed(() => {
  if (editing.value) return { role: undefined, tabindex: undefined }
  return {
    role: 'spinbutton' as const,
    tabindex: disabled ? (-1 as const) : (0 as const),
    'aria-label': ariaLabel,
    'aria-valuenow': isMixed.value || unresolved.value ? undefined : numericValue.value,
    'aria-valuemin': Number.isFinite(min) ? min : undefined,
    'aria-valuemax': Number.isFinite(max) ? max : undefined,
    'aria-disabled': disabled ? ('true' as const) : undefined
  }
})

const rootAttrs = computed<NumberFieldRootAttrs>(() => ({
  ...stateAttrs.value,
  ...spinbuttonAttrs.value,
  'aria-readonly': unresolved.value || undefined,
  onFocus: startEdit,
  onKeydown
}))

const slotProps = computed<NumberFieldSlotProps>(() => ({
  ...state.value,
  isMixed: state.value.mixed,
  modelValue,
  placeholder,
  draftValue: draftValue.value,
  displayValue: displayValue.value,
  state: state.value,
  attrs: rootAttrs.value,
  actions
}))

provideNumberField({
  modelValue: computed(() => modelValue),
  min: computed(() => min),
  max: computed(() => max),
  step: pace,
  ariaLabel: computed(() => ariaLabel),
  disabled: computed(() => disabled),
  bound: isBound,
  numericValue,
  displayValue,
  draftValue,
  isMixed,
  editing,
  scrubbing,
  inputRef,
  invalidReason,
  state,
  stateAttrs,
  rootAttrs,
  slotProps,
  actions
})

watch(editing, (open) => emit('editing-change', open))

/** Gives up what is under way when the field goes away or is put aside. */
function abandon() {
  scrub.stop()
  if (editing.value || scrubbing.value) giveUp()
}

// Before KeepAlive moves a focused text field: that blurs it at once, and the blur would commit
// the draft before onDeactivated runs.
watchImmediate(
  () => active?.value === false,
  (inactive) => {
    if (inactive) abandon()
  },
  { flush: 'sync' }
)
onDeactivated(abandon)
onBeforeUnmount(abandon)
</script>

<template>
  <slot v-bind="slotProps" />
</template>
