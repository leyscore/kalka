<script setup lang="ts">
import { computed, watch } from 'vue'

import { useAppComponentsMessages, useSceneComputed } from '@kalka/vue'

import {
  componentAround,
  placedComponents,
  placeVariants,
  projectState,
  reopenProject,
  type PropValue
} from '@/app/app-components'
import { useEditorStore } from '@/app/editor/active-store'
import ComponentProps from '@/components/properties/app-component/ComponentProps.vue'
import WrittenNews from '@/components/properties/app-component/WrittenNews.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import { appComponent } from '@/theme/app-components/section'

/**
 * A component of the person's own app: its properties on its artboard, and on any layer in it
 * what the last edit wrote in the app's files.
 */
const editor = useEditorStore()
const words = useAppComponentsMessages()
const classes = appComponent()
const placed = placedComponents(editor)

const around = useSceneComputed(() => {
  const layer = editor.getSelectedNode()
  const found = layer && componentAround(editor.graph, layer)
  return found
    ? { id: found.artboard.id, link: found.link, isArtboard: layer === found.artboard }
    : null
})
const project = computed(() => {
  const state = projectState.value
  return state.status === 'open' && state.project.name === around.value?.link.project
    ? state.project
    : null
})
const component = computed(() =>
  project.value?.components.find(({ id }) => id === around.value?.link.component)
)
const news = computed(() => (around.value ? placed.states.get(around.value.id) : undefined))
/** The property to show every choice of: a component's look, which mostly comes first. */
const variants = computed(() => component.value?.props.find(({ kind }) => kind === 'choice'))

watch(
  [() => around.value?.id, project],
  ([id]) => {
    const { value } = around
    if (!id || !value) return
    if (!project.value) void reopenProject(value.link.project)
    else if (!placed.isFollowed(id)) void placed.refresh()
  },
  { immediate: true }
)

function setProp(name: string, value: PropValue) {
  const { value: now } = around
  if (now) void placed.setProps(now.id, { ...now.link.props, [name]: value })
}

function showVariants() {
  const { value: now } = around
  const artboard = now && editor.graph.getNode(now.id)
  const { value: prop } = variants
  if (!artboard || !component.value || prop?.kind !== 'choice') return
  const current = now.link.props[prop.name] ?? prop.fallback
  const options = prop.options.filter((option) => option !== current)
  void placeVariants(editor, artboard, component.value, now.link.props, {
    name: prop.name,
    options
  })
}
</script>

<template>
  <PanelSection v-if="around" :label="words.yourApp" data-test-id="app-component-section">
    <template #actions>
      <IconButton
        v-if="around.isArtboard && variants"
        data-test-id="app-component-variants"
        :label="words.showAll({ name: variants.name })"
        @click="showVariants"
      >
        <icon-hugeicons-dashboard-square-01 class="size-3.5" />
      </IconButton>
    </template>
    <p v-if="!project" :class="classes.problem({ class: 'text-muted' })">
      <template v-if="projectState.status === 'opening'">
        {{ words.opening({ name: around.link.project }) }}
      </template>
      <template v-else>{{ words.reconnect({ name: around.link.project }) }}</template>
    </p>
    <template v-else>
      <span :class="classes.file()">{{ around.link.component.replace(/#.*/, '') }}</span>
      <ComponentProps
        v-if="around.isArtboard && component"
        :component
        :values="around.link.props"
        @set="setProp"
      />
      <WrittenNews v-if="news" :news />
    </template>
  </PanelSection>
</template>
