<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed } from 'vue'

import { useStateMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { screenName } from '@/app/editor/page-states/names'
import { usePagePlay } from '@/app/editor/page-states/preview'
import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import { pageStates } from '@/theme/panel/page-states'

import StateRow from './StateRow.vue'
import { usePageStates } from './use'

/**
 * How a layer of a page written as HTML looks under the pointer and on other screens, and what is
 * drawn before and after its content. The canvas shows the state that is open, or plays the page.
 */
const texts = useStateMessages()
const theme = pageStates()
const page = usePageStates()
const { opened, states, target } = page
const { canPlay, isPlaying, toggle: togglePlay } = usePagePlay(useEditorStore())

const choices = computed(() => {
  const { value: words } = texts
  return [
    {
      heading: words.states,
      actions: [
        { id: 'state-hover', label: words.hover, run: () => page.add({ state: 'hover' }) },
        { id: 'state-focus', label: words.focus, run: () => page.add({ state: 'focus-visible' }) },
        { id: 'state-active', label: words.pressed, run: () => page.add({ state: 'active' }) }
      ]
    },
    {
      heading: words.around,
      actions: [
        { id: 'state-before', label: words.before, run: () => page.add({ pseudo: 'before' }) },
        { id: 'state-after', label: words.after, run: () => page.add({ pseudo: 'after' }) }
      ]
    },
    {
      heading: words.screens,
      actions: page.screens.value.map(({ query, min, max }) => ({
        id: `state-screen-${max ?? min}`,
        label: screenName({ text: query, min, max }, words),
        run: () => page.add({ media: query }, { min, max })
      }))
    }
  ]
})
</script>

<template>
  <PanelSection
    v-if="target || canPlay"
    :label="texts.title"
    :empty="states.length === 0 && !canPlay"
    data-test-id="page-states-section"
  >
    <template v-if="target" #actions>
      <ActionMenu width="min-w-52" :groups="choices">
        <DropdownMenuTrigger as-child>
          <IconButton :label="texts.add" data-test-id="state-add">
            <icon-hugeicons-plus class="size-3.5" />
          </IconButton>
        </DropdownMenuTrigger>
      </ActionMenu>
    </template>
    <div :class="theme.list()">
      <button
        v-if="canPlay"
        type="button"
        :class="theme.play()"
        data-test-id="states-play"
        @click="togglePlay"
      >
        <icon-hugeicons-stop v-if="isPlaying" class="size-3" aria-hidden="true" />
        <icon-hugeicons-play v-else class="size-3" aria-hidden="true" />
        {{ isPlaying ? texts.stop : texts.play }}
      </button>
      <StateRow
        v-for="state in states"
        :key="state.key"
        :state
        :name="page.nameOf(state)"
        :open="opened === state.key"
        @toggle="page.toggle(state.key)"
        @remove="page.remove(state.key)"
        @draft="(name, value) => page.draft(state.key, name, value)"
        @change="(name, value) => page.set(state.key, name, value)"
        @start="page.start(state.key, $event)"
      />
    </div>
  </PanelSection>
</template>
