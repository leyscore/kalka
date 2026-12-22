<script setup lang="ts">
import type { PrototypeAction } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import { changeActionKind, kindOfAction, type ActionKind } from '@/app/prototype/edit'
import { actionOptions } from '@/components/prototype/options'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { prototypePanel } from '@/theme/prototype/panel'

import ConditionalFields from './ConditionalFields.vue'
import DestinationFields from './DestinationFields.vue'
import LinkFields from './LinkFields.vue'
import { useActionTargets } from './targets'
import VariableFields from './VariableFields.vue'
import VariableModeFields from './VariableModeFields.vue'
import VideoFields from './VideoFields.vue'

/**
 * One action of an interaction, as Figma's action editor shows it: what it does, then the fields
 * of that kind. A conditional's branches hold actions edited the same way. Every change replaces
 * the action.
 */
const { action, removable = false } = defineProps<{
  action: PrototypeAction
  /** Shows a remove button, for an action among others. */
  removable?: boolean
}>()
const emit = defineEmits<{ update: [action: PrototypeAction]; remove: [] }>()
const m = usePrototypeMessages()
const theme = prototypePanel()
const { destinations, videos, variables, collections } = useActionTargets()

function setKind(kind: ActionKind) {
  const next = changeActionKind(action, kind, {
    variables: variables.value,
    collections: collections.value,
    videoId: videos.value.at(0)?.value ?? null,
    reaches: (to, layerId) => destinations(to).some(({ value }) => value === layerId)
  })
  emit('update', next)
}

const update = (next: PrototypeAction) => emit('update', next)
</script>

<template>
  <div data-test-id="prototype-action" :class="theme.fields()">
    <PanelItemRow>
      <AppSelect
        data-property="prototype-action"
        :label="m.action"
        :options="actionOptions(m)"
        :ui="{ trigger: theme.shared() }"
        :model-value="kindOfAction(action)"
        @update:model-value="setKind"
      />
      <template v-if="removable" #rail="{ removeClass }">
        <IconButton
          :label="m.removeAction"
          :class="[removeClass, 'shrink-0']"
          @click="emit('remove')"
        >
          <icon-hugeicons-minus class="size-3.5" />
        </IconButton>
      </template>
    </PanelItemRow>

    <DestinationFields v-if="action.type === 'NODE'" :action="action" @update="update" />
    <LinkFields v-else-if="action.type === 'URL'" :action="action" @update="update" />
    <VariableFields v-else-if="action.type === 'SET_VARIABLE'" :action="action" @update="update" />
    <VariableModeFields
      v-else-if="action.type === 'SET_VARIABLE_MODE'"
      :action="action"
      @update="update"
    />
    <VideoFields
      v-else-if="action.type === 'UPDATE_MEDIA_RUNTIME'"
      :action="action"
      @update="update"
    />
    <ConditionalFields v-else-if="action.type === 'CONDITIONAL'" :action="action" @update="update">
      <template #action="nested">
        <ActionEditor
          :action="nested.action"
          removable
          @update="nested.update"
          @remove="nested.remove"
        />
      </template>
    </ConditionalFields>
  </div>
</template>
