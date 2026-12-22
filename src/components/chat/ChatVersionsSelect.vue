<script setup lang="ts">
import {
  DropdownMenuContent as MenuContent,
  DropdownMenuItem as MenuItem,
  DropdownMenuItemIndicator as MenuIndicator,
  DropdownMenuPortal as MenuPortal,
  DropdownMenuRadioGroup as MenuChoices,
  DropdownMenuRadioItem as MenuChoice,
  DropdownMenuRoot as MenuRoot,
  DropdownMenuSeparator as MenuSeparator,
  DropdownMenuTrigger as MenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useVersionsMessages } from '@kalka/vue'

import { screenOf } from '@/app/ai/versions/frames'
import { queueVersionJob, versionCount } from '@/app/ai/versions/requests'
import { isVersionCount, MAX_VERSIONS } from '@/app/ai/versions/themes'
import { useEditorStore } from '@/app/editor/active-store'
import { useMenuUI } from '@/components/ui/menu/menu'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatVersionsTheme } from '@/theme/chat/versions'

/** How many versions of the next request to write, and the states of the screen selected. */
const { disabled = false, countOnly = false } = defineProps<{
  disabled?: boolean
  /** Leaves out the states of a screen, where no document is open. */
  countOnly?: boolean
}>()

const t = useVersionsMessages()
const store = useEditorStore()
const classes = slotClasses(chatVersionsTheme())
const menu = useMenuUI({ content: 'min-w-60' })

const nameOf = (count: number) => (count === 1 ? t.value.countOne : t.value.count({ count }))
const current = computed(() => nameOf(versionCount.value))
const several = computed(() => versionCount.value > 1)
function choose(value: unknown) {
  const count = Number(value)
  if (isVersionCount(count)) versionCount.value = count
}

/** The screen the first selected layer is in, read again as the document changes. */
const screen = computed(() => {
  void store.state.sceneVersion
  const [layerId] = store.state.selectedIds
  return layerId === undefined ? undefined : screenOf(store.graph, layerId)
})
function makeStates() {
  if (screen.value) queueVersionJob({ kind: 'states', screenId: screen.value.id, store })
}
</script>

<template>
  <MenuRoot :modal="false">
    <Tip :label="`${t.countLabel}: ${current}`">
      <MenuTrigger
        data-test-id="chat-versions-selector"
        :class="classes.trigger"
        :data-many="several"
        :disabled="disabled"
      >
        <icon-hugeicons-layers-01 aria-hidden="true" :class="classes.triggerIcon" />
        <span :class="classes.triggerLabel" :data-many="several">{{ current }}</span>
        <span :class="classes.triggerCount" :data-many="several">{{ versionCount }}</span>
        <icon-hugeicons-chevron-down aria-hidden="true" :class="classes.chevron" />
      </MenuTrigger>
    </Tip>
    <MenuPortal>
      <MenuContent :class="menu.content" :side-offset="6" align="start" side="top">
        <p :class="classes.hint">{{ t.countHint }}</p>
        <MenuChoices :model-value="String(versionCount)" @update:model-value="choose">
          <MenuChoice
            v-for="count in MAX_VERSIONS"
            :key="count"
            :class="[menu.item, classes.item]"
            :data-test-id="`chat-versions-${count}`"
            :value="String(count)"
          >
            <MenuIndicator :class="classes.indicator">
              <icon-hugeicons-tick-02 :class="classes.indicatorIcon" />
            </MenuIndicator>
            {{ nameOf(count) }}
            <span aria-hidden="true" :class="classes.count">
              <span
                v-for="dot in MAX_VERSIONS"
                :key="dot"
                :class="classes.countDot"
                :data-on="dot <= count"
              />
            </span>
          </MenuChoice>
        </MenuChoices>
        <MenuSeparator v-if="!countOnly" :class="menu.separator" />
        <MenuItem
          v-if="!countOnly"
          data-test-id="chat-versions-states"
          :class="[menu.item, classes.item]"
          :disabled="!screen"
          @select="makeStates"
        >
          <icon-hugeicons-layout-grid aria-hidden="true" :class="classes.stateIcon" />
          <span :class="classes.states">
            <span>{{ t.statesItem }}</span>
            <span v-if="!screen" :class="classes.stateHint">{{ t.statesHint }}</span>
          </span>
        </MenuItem>
      </MenuContent>
    </MenuPortal>
  </MenuRoot>
</template>
