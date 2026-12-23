<script setup lang="ts">
import { TabsList, TabsTrigger } from 'reka-ui'
import { computed, useTemplateRef, type ComponentPublicInstance } from 'vue'

import type { SettingsSidebarGroup } from '@/components/settings/layout/sidebar'
import ShellSidebarToggle from '@/components/shell/ShellSidebarToggle.vue'
import type { ShellAccount } from '@/components/shell/sidebar'
import { useGlide } from '@/components/ui/motion/useGlide'
import { glidePills } from '@/theme/motion/glide'
import { shellSidebar } from '@/theme/shell/sidebar'

/**
 * The sidebar of Settings, in the app's shell: the way back to what was open with what
 * folds it, the person, then the sections in groups. The sections are the tabs of the page beside it, so the arrow keys move
 * between them as before.
 */
const {
  groups,
  profile,
  label,
  backLabel,
  canLeave = true,
  parent,
  collapsed = false
} = defineProps<{
  groups: SettingsSidebarGroup[]
  profile: ShellAccount
  label: string
  backLabel: string
  /** False while a section holds an editor of its own, whose Back leads out of it first. */
  canLeave?: boolean
  /** The section shown as current while one of its own pages is open, such as Tool access. */
  parent?: string
  /** Icons only; the sections keep their names for assistive technology. */
  collapsed?: boolean
}>()
const emit = defineEmits<{ back: []; fold: [] }>()

const ui = computed(() => shellSidebar({ joined: true, collapsed }))
const list = useTemplateRef<ComponentPublicInstance>('list')
const nav = computed(() => {
  const element: unknown = list.value?.$el
  return element instanceof HTMLElement ? element : null
})
useGlide(nav, {
  active: '[data-state="active"], [data-parent]',
  pillClass: glidePills.shellActive
})

const back = useTemplateRef<HTMLButtonElement>('back')
/**
 * Puts the keyboard on the open section; false while the sidebar is out of sight. Focus opens a
 * section, so a page kept under another one starts on the way back instead of on its parent.
 */
function focusActive(): boolean {
  const section = nav.value?.querySelector<HTMLElement>('[data-state="active"]') ?? back.value
  if (!section?.checkVisibility()) return false
  section.focus()
  return true
}
defineExpose({ focusActive })
</script>

<template>
  <div :class="ui.root()" data-test-id="settings-sidebar">
    <div :class="ui.header()">
      <button
        v-if="canLeave"
        ref="back"
        type="button"
        :class="[ui.item(), 'hover:bg-panel-field']"
        data-shell-place="back"
        data-test-id="app-settings-back"
        @click="emit('back')"
      >
        <icon-hugeicons-arrow-left-01 :class="ui.itemIcon()" aria-hidden="true" />
        <span :class="ui.itemLabel()">{{ backLabel }}</span>
      </button>
      <ShellSidebarToggle
        :collapsed="collapsed"
        data-test-id="settings-sidebar-toggle"
        @toggle="emit('fold')"
      />
    </div>

    <div :class="ui.workspace()">
      <img v-if="profile.image" :src="profile.image" alt="" :class="ui.avatar({ image: true })" />
      <span v-else :class="ui.avatar()" aria-hidden="true">{{ profile.initials }}</span>
      <span :class="ui.workspaceText()">
        <span :class="ui.workspaceName()">{{ profile.name }}</span>
        <span v-if="profile.detail" :class="ui.workspaceDetail()">{{ profile.detail }}</span>
      </span>
    </div>

    <TabsList ref="list" :aria-label="label" :class="ui.nav()">
      <template v-for="group in groups" :key="group.id">
        <span :class="ui.group()" aria-hidden="true">{{ group.label }}</span>
        <TabsTrigger
          v-for="section in group.sections"
          :key="section.value"
          :value="section.value"
          :class="[
            ui.item({ selected: section.value === parent }),
            'data-[state=active]:text-surface data-[state=active]:hover:text-surface'
          ]"
          :data-parent="section.value === parent || undefined"
          :data-shell-place="section.value"
          :data-test-id="`settings-section-${section.value}`"
        >
          <component :is="section.icon" :class="ui.itemIcon()" aria-hidden="true" />
          <span :class="ui.itemLabel()">{{ section.label }}</span>
        </TabsTrigger>
      </template>
    </TabsList>
  </div>
</template>
