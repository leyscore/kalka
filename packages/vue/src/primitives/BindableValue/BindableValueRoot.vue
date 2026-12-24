<script setup lang="ts" generic="V">
import { watchImmediate } from '@vueuse/core'
import { computed, onBeforeUnmount, onDeactivated, shallowRef } from 'vue'

import { useBindingProvider } from '#vue/controls/binding-provider/context'
import type { BindingProvider } from '#vue/controls/binding-provider/types'
import { presenceAttrs } from '#vue/internal/part-attrs'
import { useRetainedActivity } from '#vue/lifecycle/retention/context'
import { provideBindableValue } from '#vue/primitives/BindableValue/context'
import { createEditSession } from '#vue/primitives/BindableValue/session'
import type {
  BindableValueActions,
  BindableValueRootProps,
  BindableValueRootSlots,
  BindableValueSlotProps,
  BindableValueStateAttrs
} from '#vue/primitives/BindableValue/types'
import { createStableVariableList } from '#vue/primitives/BindableValue/variables'

const {
  provider: ownProvider,
  targets,
  value,
  policy = 'detach-on-edit',
  batchLabel = 'Edit bound value'
} = defineProps<BindableValueRootProps<V>>()
defineSlots<BindableValueRootSlots<V>>()

const provider = requireProvider(ownProvider ?? useBindingProvider<V>())
const active = useRetainedActivity()

function requireProvider(found: BindingProvider<V> | undefined): BindingProvider<V> {
  if (found) return found
  throw new Error('[kalka] BindableValueRoot needs a provider, as a prop or provided above it')
}

/** State read from the provider, again whenever its revision moves. */
const fromProvider = <T>(read: () => T) =>
  computed(() => {
    void provider.revision?.value
    return read()
  })

const open = shallowRef(false)
const searchTerm = shallowRef('')
const state = fromProvider(() => provider.getState(targets))
const variable = fromProvider(() => {
  const first = targets.at(0)
  return first && state.value !== 'mixed' ? provider.getBound(first) : undefined
})
const resolvedValue = fromProvider(() =>
  variable.value && state.value !== 'unresolved'
    ? provider.resolve(variable.value.id, targets.at(0))
    : undefined
)
// Kept while it shows the same, so a keystroke does not re-render the field in the slot.
const stableVariables = createStableVariableList()
const variables = fromProvider(() => stableVariables(provider.filterVariables(searchTerm.value)))
const stateAttrs = computed<BindableValueStateAttrs>(() => ({
  ...presenceAttrs({
    unresolved: state.value === 'unresolved',
    unbound: state.value === 'unbound',
    bound: state.value === 'bound',
    mixed: state.value === 'mixed',
    'picker-open': open.value
  }),
  'data-policy': policy
}))

const session = createEditSession<V>({
  provider,
  targets: () => targets,
  state: () => state.value,
  policy: () => policy,
  label: () => batchLabel
})

const preview = (variableId: string | null) => provider.preview?.(targets, variableId)

/** Changes the bindings in one step to undo, once the hovered variable's preview is gone. */
function rebind(label: string, change: () => void) {
  preview(null)
  const batch = provider.startBatch?.(label)
  try {
    change()
  } catch (error) {
    batch?.drop()
    throw error
  }
  batch?.keep()
}

function closePicker() {
  preview(null)
  open.value = false
}

function openPicker() {
  open.value = true
}

const actions: BindableValueActions<V> = {
  preview,
  bind(variableId) {
    rebind('Bind variable', () => {
      for (const target of targets) provider.bind(target, variableId)
    })
    open.value = false
  },
  unbind() {
    rebind('Unbind variable', () => {
      for (const target of targets) provider.unbind(target)
    })
  },
  create(name) {
    const first = targets.at(0)
    if (!first || !provider.create) return
    rebind('Create and bind variable', () => provider.create?.(first, value, name))
    open.value = false
  },
  openPicker,
  closePicker,
  togglePicker: () => (open.value ? closePicker() : openPicker()),
  setSearchTerm(term) {
    searchTerm.value = term
  },
  // A panel that is put away starts no edit: it could not finish it.
  beginMutation: () => active?.value !== false && session.begin(),
  applyValue: session.apply,
  commitMutation: session.commit,
  cancelMutation: session.cancel
}

const slotProps = computed<BindableValueSlotProps<V>>(() => {
  const first = targets.at(0)
  return {
    state: state.value,
    stateAttrs: stateAttrs.value,
    policy,
    bindingId: first && provider.getBindingId(first),
    variable: variable.value,
    resolvedValue: resolvedValue.value,
    // What the picker shows.
    open: open.value,
    variables: variables.value,
    searchTerm: searchTerm.value,
    actions
  }
})

provideBindableValue<V>({
  provider,
  targets: computed(() => targets),
  value: computed(() => value),
  state,
  variable,
  resolvedValue,
  policy: computed(() => policy),
  open,
  searchTerm,
  variables,
  stateAttrs,
  slotProps,
  actions
})

function abandon() {
  preview(null)
  session.cancel()
}

function putAway() {
  abandon()
  open.value = false
}

watchImmediate(
  () => active?.value === false,
  (inactive) => {
    if (inactive) putAway()
  },
  { flush: 'sync' }
)
onDeactivated(putAway)
onBeforeUnmount(abandon)
</script>

<template>
  <slot v-bind="slotProps" />
</template>
