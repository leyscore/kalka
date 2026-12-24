<script setup lang="ts">
import { motion } from 'motion-v'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { defineAsyncComponent, useTemplateRef } from 'vue'
import IconCode from '~icons/hugeicons/code'
import IconLayers from '~icons/hugeicons/layers-01'
import IconDesign from '~icons/hugeicons/sliders-horizontal'
import IconAgent from '~icons/hugeicons/sparkles'

import { useI18n, vTestId } from '@kalka/vue'

import { useMotionTransition } from '@/app/shell/motion/transitions'
import CodePanel from '@/components/CodePanel.vue'
import DesignPanel from '@/components/DesignPanel.vue'
import LayerTree from '@/components/layers/LayerTree.vue'
import { useMobileDrawer, type DrawerTab } from '@/components/mobile-hud/drawer'
import PagesPanel from '@/components/pages/PagesPanel.vue'
import { mobileDrawer } from '@/theme/mobile/drawer'

// The chat loads with its tab, the only place the drawer shows it.
const ChatPanel = defineAsyncComponent(() => import('@/components/ChatPanel.vue'))

/** The document's own panels sit on the left, what writes it on the right. */
const GROUPS = [
  [
    { tab: 'layers', icon: IconLayers },
    { tab: 'design', icon: IconDesign }
  ],
  [
    { tab: 'code', icon: IconCode },
    { tab: 'ai', icon: IconAgent }
  ]
] as const satisfies { tab: DrawerTab; icon: unknown }[][]
const TABS = GROUPS.flat().map(({ tab }) => tab)

const { settings } = useI18n()
const header = useTemplateRef<HTMLElement>('header')
const { height, tab: current, toggle, isOpen, drag, release } = useMobileDrawer(header)
const spring = useMotionTransition({ type: 'spring', stiffness: 800, damping: 50 })
const styles = mobileDrawer()
</script>

<template>
  <motion.div
    data-test-id="mobile-drawer"
    :class="styles.root()"
    :animate="{ height: `${height}px` }"
    :transition="spring"
    @pan="drag"
    @panEnd="release"
  >
    <TabsRoot :model-value="current" class="flex min-h-0 flex-1 flex-col">
      <nav ref="header" :aria-label="settings.mobilePanelNavigation" :class="styles.header()">
        <span :class="styles.handle()" />
        <TabsList :class="styles.tabs()">
          <div
            v-for="(group, side) in GROUPS"
            :key="side"
            :data-side="side === 0 ? 'left' : 'right'"
            :class="styles.group()"
          >
            <TabsTrigger
              v-for="{ tab, icon } in group"
              :key="tab"
              v-test-id="`mobile-ribbon-${tab}`"
              :value="tab"
              :class="styles.tab()"
              @click="toggle(tab)"
            >
              <component :is="icon" class="size-4" />
            </TabsTrigger>
          </div>
        </TabsList>
      </nav>

      <div data-test-id="mobile-drawer-content" class="min-h-0 flex-1 overflow-y-auto">
        <TabsContent v-for="tab in TABS" :key="tab" :value="tab" :class="styles.panel()">
          <div v-test-id="`mobile-drawer-${tab}`" class="flex h-full flex-col">
            <template v-if="tab === 'layers'">
              <PagesPanel />
              <h2 :class="styles.layersTitle()">Layers</h2>
              <LayerTree class="min-h-0 flex-1" />
            </template>
            <DesignPanel v-else-if="tab === 'design'" />
            <CodePanel v-else-if="tab === 'code'" :active="isOpen && current === 'code'" />
            <ChatPanel v-else />
          </div>
        </TabsContent>
      </div>
    </TabsRoot>
  </motion.div>
</template>
