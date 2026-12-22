<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { toggleVariablesPage } from '@/app/editor/tokens/dialog'
import { openSettings } from '@/app/settings/open'
import { useRailChoice, useRailTabs } from '@/components/editor/panel-rail'
import PanelRailHelp from '@/components/editor/PanelRailHelp.vue'
import PanelRailTab from '@/components/editor/PanelRailTab.vue'
import { useGlide } from '@/components/ui/motion/useGlide'
import Tip from '@/components/ui/overlay/Tip.vue'
import { glidePills } from '@/theme/motion/glide'
import { panelRail } from '@/theme/panel/rail'

/** Over the full-screen canvas the rail is a card as tall as its icons. */
const { island = false } = defineProps<{ island?: boolean }>()
const { panels, settings } = useI18n()
const store = useEditorStore()
const { agent, document, delivery } = useRailTabs()
const { isShown, choose } = useRailChoice()
const variablesOpen = computed(() => store.state.variablesOpen)

// The open panel's pill slides to the one chosen; a soft one follows the pointer.
const root = useTemplateRef<HTMLElement>('root')
useGlide(root, { items: 'button', active: 'button[data-active]', pillClass: glidePills.selected })
useGlide(root, { items: 'button', hover: true, pillClass: glidePills.selectedHover })
const styles = panelRail()
</script>

<template>
  <div
    ref="root"
    data-test-id="panel-rail"
    role="tablist"
    aria-orientation="vertical"
    :aria-label="panels.layers"
    :class="styles.root()"
  >
    <PanelRailTab
      v-for="tab in agent"
      :key="tab.panel"
      :tab="tab"
      :active="isShown(tab.panel)"
      @choose="choose(tab.panel)"
    />
    <div aria-hidden="true" :class="styles.divider()" />
    <PanelRailTab
      v-for="tab in document"
      :key="tab.panel"
      :tab="tab"
      :active="isShown(tab.panel)"
      @choose="choose(tab.panel)"
    />
    <!-- Variables open as a page over the panels and the canvas; another press closes it. -->
    <Tip side="right" :label="panels.variables">
      <button
        type="button"
        data-test-id="panel-rail-variables"
        :aria-label="panels.variables"
        :aria-pressed="variablesOpen"
        :data-active="variablesOpen || undefined"
        :class="styles.item()"
        @click="toggleVariablesPage(store)"
      >
        <icon-hugeicons-swatch-book :class="styles.icon()" />
      </button>
    </Tip>
    <div aria-hidden="true" :class="styles.divider()" />
    <PanelRailTab
      v-for="tab in delivery"
      :key="tab.panel"
      :tab="tab"
      :active="isShown(tab.panel)"
      @choose="choose(tab.panel)"
    />
    <div aria-hidden="true" :class="island ? styles.divider() : styles.spacer()" />
    <PanelRailHelp />
    <Tip side="right" :label="settings.title">
      <button
        type="button"
        data-test-id="app-settings-trigger"
        :aria-label="settings.title"
        :class="styles.item()"
        @click="openSettings()"
      >
        <icon-hugeicons-settings-01 :class="styles.icon()" />
      </button>
    </Tip>
  </div>
</template>
