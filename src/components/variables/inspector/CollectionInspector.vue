<script setup lang="ts">
import { tv } from 'tailwind-variants'

import type { VariableCollection } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { useSlotClasses } from '@/components/ui/styles'
import CollectionFields from '@/components/variables/inspector/CollectionFields.vue'
import CollectionMode from '@/components/variables/inspector/CollectionMode.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import theme from '@/theme/tokens/inspector'

/** A collection and its modes in one place, where the list has no columns to open them from. */
const { collection } = defineProps<{ collection: VariableCollection }>()

const { variables: messages } = useI18n()
const { addMode } = useTokensPanel()
const classes = useSlotClasses(
  () => tv(theme)({ layout: 'full' }),
  () => undefined
)
</script>

<template>
  <aside :class="classes.root" data-test-id="collection-inspector">
    <CollectionFields :collection="collection" />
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
