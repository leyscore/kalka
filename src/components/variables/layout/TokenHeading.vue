<script setup lang="ts">
import { tv } from 'tailwind-variants'

import type { VariableCollection } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { slotClasses } from '@/components/ui/styles'
import CollectionFields from '@/components/variables/inspector/CollectionFields.vue'
import TokenSearch from '@/components/variables/layout/TokenSearch.vue'
import TokenTypeFilter from '@/components/variables/menu/TokenTypeFilter.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import theme from '@/theme/tokens/panel'

/** The name of the collection with its settings behind it, and what narrows its list. */
const { collection } = defineProps<{ collection: VariableCollection }>()

const { variables: messages } = useI18n()
const { tokenCount, codeShown } = useTokensPanel()
const classes = slotClasses(tv(theme)())
const popover = usePopoverUI({ content: 'w-72 p-3' })
</script>

<template>
  <header :class="classes.heading">
    <div class="min-w-0">
      <div :class="classes.titleRow">
        <h2 :class="classes.title">{{ collection.name }}</h2>
        <AppPopover
          align="start"
          :surface="popover.content"
          data-test-id="variables-collection-panel"
        >
          <template #trigger>
            <!-- The tip would take the place of the popover's own attributes on the button. -->
            <button
              type="button"
              :class="classes.titleMenu"
              :aria-label="messages.collectionSettings"
              data-test-id="variables-collection-settings"
            >
              <icon-hugeicons-ellipsis class="size-4" aria-hidden="true" />
            </button>
          </template>
          <CollectionFields :collection="collection" />
        </AppPopover>
      </div>
      <p :class="classes.purpose">{{ messages.variableCount(tokenCount) }}</p>
    </div>
    <div :class="classes.tools">
      <TokenSearch class="w-44" />
      <TokenTypeFilter />
      <IconButton
        size="sm"
        :label="messages.showCode"
        :active="codeShown"
        data-test-id="variables-show-code"
        @click="codeShown = !codeShown"
      >
        <icon-hugeicons-source-code class="size-4" />
      </IconButton>
      <slot />
    </div>
  </header>
</template>
