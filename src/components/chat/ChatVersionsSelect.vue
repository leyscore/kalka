<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useVersionsMessages } from '@kalka/vue'

import { screenOf } from '@/app/ai/versions/frames'
import { queueVersionJob, versionCount } from '@/app/ai/versions/requests'
import { isVersionCount, MAX_VERSIONS } from '@/app/ai/versions/themes'
import { useEditorStore } from '@/app/editor/active-store'
import { useMenuUI } from '@/components/ui/menu/menu'
import Tip from '@/components/ui/overlay/Tip.vue'
import { chatVersionsTheme } from '@/theme/chat/versions'

const { disabled = false } = defineProps<{ disabled?: boolean }>()

const t = useVersionsMessages()
const store = useEditorStore()
const ui = chatVersionsTheme()
const menuCls = useMenuUI({ content: 'min-w-60' })

const counts = Array.from({ length: MAX_VERSIONS }, (_, index) => index + 1)
const many = computed(() => versionCount.value > 1)
const label = computed(() =>
  versionCount.value === 1 ? t.value.countOne : t.value.count({ count: versionCount.value })
)
const countModel = computed({
  get: () => String(versionCount.value),
  set: (value: string) => {
    const count = Number(value)
    if (isVersionCount(count)) versionCount.value = count
  }
})

/** The screen the selection is in, whose states the menu can make. */
const screen = computed(() => {
  void store.state.sceneVersion
  const [first] = store.state.selectedIds
  return first ? screenOf(store.graph, first) : undefined
})

function makeStates() {
  const target = screen.value
  if (target) queueVersionJob({ kind: 'states', store, screenId: target.id })
}
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <Tip :label="`${t.countLabel}: ${label}`">
      <DropdownMenuTrigger
        :class="ui.trigger()"
        :disabled="disabled"
        :data-many="many"
        data-test-id="chat-versions-selector"
      >
        <icon-hugeicons-layers-01 :class="ui.triggerIcon()" aria-hidden="true" />
        <span :class="ui.triggerLabel()" :data-many="many">{{ label }}</span>
        <span :class="ui.triggerCount()" :data-many="many">{{ versionCount }}</span>
        <icon-hugeicons-chevron-down :class="ui.chevron()" aria-hidden="true" />
      </DropdownMenuTrigger>
    </Tip>
    <DropdownMenuPortal>
      <DropdownMenuContent side="top" align="start" :side-offset="6" :class="menuCls.content">
        <p :class="ui.hint()">{{ t.countHint }}</p>
        <DropdownMenuRadioGroup v-model="countModel">
          <DropdownMenuRadioItem
            v-for="count in counts"
            :key="count"
            :value="String(count)"
            :class="[menuCls.item, ui.item()]"
            :data-test-id="`chat-versions-${count}`"
          >
            <DropdownMenuItemIndicator :class="ui.indicator()">
              <icon-hugeicons-tick-02 :class="ui.indicatorIcon()" />
            </DropdownMenuItemIndicator>
            {{ count === 1 ? t.countOne : t.count({ count }) }}
            <span :class="ui.count()" aria-hidden="true">
              <span
                v-for="dot in counts"
                :key="dot"
                :class="ui.countDot()"
                :data-on="dot <= count"
              />
            </span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator :class="menuCls.separator" />
        <DropdownMenuItem
          :class="[menuCls.item, ui.item()]"
          :disabled="!screen"
          data-test-id="chat-versions-states"
          @select="makeStates"
        >
          <icon-hugeicons-layout-grid :class="ui.stateIcon()" aria-hidden="true" />
          <span class="flex flex-col">
            <span>{{ t.statesItem }}</span>
            <span v-if="!screen" :class="ui.stateHint()">{{ t.statesHint }}</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
