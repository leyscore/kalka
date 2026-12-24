<script setup lang="ts">
import { computed } from 'vue'
import DeleteIcon from '~icons/hugeicons/delete-02'

import { attributeForCollection } from '@kalka/dom-css/export'
import { isModeAttributeName, type VariableCollection } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import { manualModeSelector } from '@/app/editor/tokens/list'
import CheckedField from '@/components/variables/inspector/CheckedField.vue'
import DraftInput from '@/components/variables/inspector/DraftInput.vue'
import { useFieldClasses } from '@/components/variables/inspector/useFieldClasses'
import TokenActionsMenu, {
  type TokenAction
} from '@/components/variables/menu/TokenActionsMenu.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'

/** A collection's name, its deletion, and the attribute that switches its modes. */
const { collection } = defineProps<{ collection: VariableCollection }>()

const { variables: messages } = useI18n()
const { editor, renameCollection, removeCollection } = useTokensPanel()
const classes = useFieldClasses()

const actions = computed<TokenAction[]>(() => [
  {
    id: 'delete-collection',
    label: messages.value.deleteCollection,
    icon: DeleteIcon,
    danger: true,
    run: () => removeCollection(collection.id)
  }
])

/** Shows the attribute at work, in the selector of the first mode it switches. */
const attributeHint = computed(() => {
  const switched = collection.modes.find(
    ({ modeId, condition }) => modeId !== collection.defaultModeId && !condition
  )
  const example = switched && manualModeSelector(collection, switched.modeId)
  return example ? messages.value.modeAttributeHint({ example }) : undefined
})
</script>

<template>
  <section :class="classes.section" data-test-id="variables-collection-fields">
    <span :class="classes.label">{{ messages.collection }}</span>
    <div :class="classes.fieldRow">
      <DraftInput
        :key="collection.id"
        required
        class="min-w-0 flex-1"
        :aria-label="messages.collection"
        :stored="collection.name"
        :apply="(name) => renameCollection(collection.id, name)"
        data-test-id="variables-collection-name"
      />
      <TokenActionsMenu
        :label="messages.collectionActions"
        :actions="actions"
        data-test-id="variables-collection-menu"
      />
    </div>
    <CheckedField
      v-if="collection.modes.length > 1"
      :key="collection.id"
      brief-hint
      :label="messages.modeAttribute"
      :stored="collection.modeAttribute ?? ''"
      :placeholder="attributeForCollection(collection.name)"
      :clean="(text) => text.trim()"
      :valid="isModeAttributeName"
      :apply="(name) => editor.setModeAttribute(collection.id, name)"
      :problem="messages.modeAttributeInvalid"
      :hint="attributeHint"
      data-test-id="variables-mode-attribute"
    />
  </section>
</template>
