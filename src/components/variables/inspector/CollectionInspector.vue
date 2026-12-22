<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'
import DeleteIcon from '~icons/hugeicons/delete-02'

import { defaultModeAttributeName } from '@kalka/dom-css/export'
import { isModeAttributeName, type VariableCollection } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import { manualModeSelector } from '@/app/editor/tokens/list'
import IconButton from '@/components/ui/button/IconButton.vue'
import { useSlotClasses } from '@/components/ui/styles'
import CheckedField from '@/components/variables/inspector/CheckedField.vue'
import CollectionMode from '@/components/variables/inspector/CollectionMode.vue'
import DraftInput from '@/components/variables/inspector/DraftInput.vue'
import TokenActionsMenu, {
  type TokenAction
} from '@/components/variables/menu/TokenActionsMenu.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import theme, { type InspectorLayout } from '@/theme/tokens/inspector'

/** A collection's name, its modes, and what turns each of them on. */
const { collection, layout = 'side' } = defineProps<{
  collection: VariableCollection
  layout?: InspectorLayout
}>()

const { variables: messages } = useI18n()
const { editor, renameCollection, removeCollection, addMode } = useTokensPanel()
const classes = useSlotClasses(
  () => tv(theme)({ layout }),
  () => undefined
)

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
  <aside :class="classes.root" data-test-id="collection-inspector">
    <section :class="classes.section">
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
        :placeholder="defaultModeAttributeName(collection)"
        :clean="(text) => text.trim()"
        :valid="isModeAttributeName"
        :apply="(name) => editor.setModeAttribute(collection.id, name)"
        :problem="messages.modeAttributeInvalid"
        :hint="attributeHint"
        data-test-id="variables-mode-attribute"
      />
    </section>

    <section :class="classes.section">
      <div :class="classes.headingRow">
        <h3 :class="classes.heading">{{ messages.modes }}</h3>
        <IconButton :label="messages.addMode" data-test-id="variables-add-mode" @click="addMode()">
          <icon-hugeicons-plus class="size-3.5" />
        </IconButton>
      </div>
      <CollectionMode
        v-for="mode in collection.modes"
        :key="`${collection.id} ${mode.modeId}`"
        :collection="collection"
        :mode="mode"
      />
    </section>
  </aside>
</template>
