<script setup lang="ts">
import { computed } from 'vue'

import { usePrototypeMessages, useUpdatesAfterPaint } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { isInputElement } from '@/app/shell/keyboard/focus'
import PrototypePanel from '@/components/prototype/PrototypePanel.vue'
import AppTabsList from '@/components/ui/tabs/AppTabsList.vue'
import AppTabsRoot from '@/components/ui/tabs/AppTabsRoot.vue'
import AppTabsTrigger from '@/components/ui/tabs/AppTabsTrigger.vue'

import DesignPanel from './DesignPanel.vue'

/** `actions` sit beside the tabs, such as keeping a floating panel open. */
defineSlots<{ actions?: () => unknown }>()
const store = useEditorStore()
const m = usePrototypeMessages()
// The canvas outlines a new selection before this panel is built for it. A field being typed in
// keeps the panel in step with the selection, so its value is committed to the layer it shows.
useUpdatesAfterPaint(() => store.state.selectedIds, {
  canHold: () => !isInputElement(document.activeElement)
})
/** Design or Prototype, as Figma's tabs; the canvas draws connections while Prototype shows. */
const tab = computed({
  get: () => (store.state.prototyping ? 'prototype' : 'design'),
  set: (value: string) => store.setPrototyping(value === 'prototype')
})
</script>

<template>
  <!-- Code and the design check open in the left panel, the agent above the toolbar. -->
  <aside
    data-test-id="properties-panel"
    class="flex min-w-0 flex-1 flex-col overflow-hidden"
    style="contain: paint layout style"
  >
    <AppTabsRoot
      v-model="tab"
      class="flex-none flex-row items-center border-b border-hairline pr-1.5"
    >
      <AppTabsList :label="m.prototypeTab">
        <AppTabsTrigger value="design" data-test-id="properties-tab-design">
          {{ m.design }}
        </AppTabsTrigger>
        <AppTabsTrigger value="prototype" data-test-id="properties-tab-prototype">
          {{ m.prototypeTab }}
        </AppTabsTrigger>
      </AppTabsList>
      <div class="flex-1" />
      <slot name="actions" />
    </AppTabsRoot>
    <PrototypePanel
      v-if="tab === 'prototype'"
      class="motion-safe:animate-in fade-in-0 duration-150"
    />
    <DesignPanel v-else />
  </aside>
</template>
