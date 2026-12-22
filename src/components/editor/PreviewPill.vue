<script setup lang="ts">
import { computed } from 'vue'

import {
  personaAvailable,
  PLAY_PERSONAS,
  presentationStart,
  type PlayPersona
} from '@kalka/core/editor'
import { flowStartingPoints } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { presentInWindow } from '@/app/prototype/preview-window'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import WorkspacePill from '@/components/editor/WorkspacePill.vue'

/** The pill over a page being previewed: what it plays, and who it is seen as. */
const store = useEditorStore()
const messages = usePrototypeMessages()
const play = computed(() => store.state.play)

/** The flows of the page presented, to pick another one. */
const flows = computed(() => {
  void store.state.sceneVersion
  if (!play.value?.present) return []
  const starts = flowStartingPoints(store.graph, store.state.currentPageId)
  return starts.map(({ node, startingPoint }) => ({
    value: node.id,
    label: startingPoint.name || node.name
  }))
})

const names = computed((): Record<PlayPersona, string> => ({
  default: messages.value.personaDefault,
  new: messages.value.personaNew,
  loaded: messages.value.personaLoaded,
  dark: messages.value.personaDark,
  mobile: messages.value.personaMobile
}))

/**
 * Who the page can be seen as, once it has a screen to present: picking someone presents it.
 * Only dark mode can be unavailable, in a document without one.
 */
const personas = computed(() => {
  void store.state.sceneVersion
  const { graph, state } = store
  const presentable =
    play.value?.present ?? presentationStart(graph, state.currentPageId, state.selectedIds)
  if (!play.value || !presentable) return []
  return PLAY_PERSONAS.map((value) => {
    const available = personaAvailable(graph, value)
    const label = available ? names.value[value] : messages.value.personaDarkUnavailable
    return { value, label, disabled: !available }
  })
})

function seeAs(picked: string) {
  const persona = PLAY_PERSONAS.find((candidate) => candidate === picked)
  if (persona) store.setPlayPersona(persona)
}
</script>

<template>
  <WorkspacePill
    mode="preview"
    :document-name="store.state.documentName"
    :shortcut="appMenuShortcutLabel('toggle-preview') ?? ''"
    :flows="flows"
    :flow-id="play?.present?.startId"
    :personas="personas"
    :persona="play?.persona ?? 'default'"
    @reset="store.resetPlay()"
    @leave="store.stopPlay()"
    @flow="store.presentFrom"
    @persona="seeAs"
    @window="presentInWindow(store)"
  />
</template>
