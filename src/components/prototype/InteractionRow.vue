<script setup lang="ts">
import {
  createNodeAction,
  type PrototypeAction,
  type PrototypeReaction,
  type PrototypeTrigger,
  type PrototypeTriggerType
} from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import { changeTrigger, keyCodesLabel, pressedKeyCodes } from '@/app/prototype/edit'
import NumberField from '@/components/inputs/NumberField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { prototypePanel } from '@/theme/prototype/panel'

import ActionEditor from './action/ActionEditor.vue'
import { triggerOptions } from './options'

/**
 * One interaction, as Figma's interaction editor shows it: the trigger, then its actions, run in
 * order, each with its own editor. Every change replaces the whole interaction.
 */
const { reaction } = defineProps<{ reaction: PrototypeReaction }>()
const emit = defineEmits<{ update: [reaction: PrototypeReaction]; remove: [] }>()
const m = usePrototypeMessages()
const theme = prototypePanel()

/** Triggers that wait: After delay, and the mouse triggers' optional delay. */
const DELAYED: ReadonlySet<PrototypeTriggerType> = new Set([
  'AFTER_TIMEOUT',
  'MOUSE_ENTER',
  'MOUSE_LEAVE',
  'MOUSE_DOWN',
  'MOUSE_UP'
])

function setTrigger(changes: Partial<PrototypeTrigger>) {
  emit('update', { ...reaction, trigger: { ...reaction.trigger, ...changes } })
}

function setActions(actions: PrototypeAction[]) {
  emit('update', { ...reaction, actions })
}

/** Takes the keys pressed in the field; Tab still leaves it. */
function recordKeys(event: KeyboardEvent) {
  if (event.key === 'Tab') return
  event.preventDefault()
  setTrigger({ keyCodes: pressedKeyCodes(event) })
}
</script>

<template>
  <div data-test-id="prototype-interaction" :class="theme.interaction()">
    <PanelItemRow>
      <AppSelect
        data-property="prototype-trigger"
        :label="m.trigger"
        :options="triggerOptions(m)"
        :ui="{ trigger: theme.shared() }"
        :model-value="reaction.trigger.type"
        @update:model-value="emit('update', changeTrigger(reaction, $event))"
      />
      <template #rail="{ removeClass }">
        <IconButton
          :label="m.removeInteraction"
          :class="[removeClass, 'shrink-0']"
          @click="emit('remove')"
        >
          <icon-hugeicons-minus class="size-3.5" />
        </IconButton>
      </template>
    </PanelItemRow>
    <NumberField
      v-if="DELAYED.has(reaction.trigger.type)"
      suffix="ms"
      data-property="prototype-delay"
      :aria-label="m.delay"
      :min="0"
      :step="100"
      :model-value="Math.round(reaction.trigger.delay * 1000)"
      @commit="(ms: number) => setTrigger({ delay: Math.max(0, ms) / 1000 })"
    />
    <NumberField
      v-else-if="reaction.trigger.type === 'ON_MEDIA_HIT'"
      suffix="s"
      data-property="prototype-media-hit"
      :aria-label="m.seconds"
      :min="0"
      :step="0.1"
      :model-value="reaction.trigger.mediaHitTime ?? 0"
      @commit="(seconds: number) => setTrigger({ mediaHitTime: Math.max(0, seconds) })"
    />
    <AppInput
      v-else-if="reaction.trigger.type === 'ON_KEY_DOWN'"
      readonly
      size="sm"
      data-property="prototype-key"
      :aria-label="m.key"
      :placeholder="m.pressKey"
      :model-value="keyCodesLabel(reaction.trigger.keyCodes)"
      @keydown="recordKeys"
    />

    <ActionEditor
      v-for="(action, index) in reaction.actions"
      :key="index"
      :action="action"
      :removable="reaction.actions.length > 1"
      @update="setActions(reaction.actions.with(index, $event))"
      @remove="setActions(reaction.actions.toSpliced(index, 1))"
    />
    <AppButton
      size="xs"
      :class="theme.add()"
      data-test-id="prototype-add-action"
      @click="setActions([...reaction.actions, createNodeAction(null)])"
    >
      <icon-hugeicons-plus-sign class="size-3" />
      {{ m.addAction }}
    </AppButton>
  </div>
</template>
