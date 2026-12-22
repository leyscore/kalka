<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed, ref, watch } from 'vue'
import IconReset from '~icons/hugeicons/arrow-reload-horizontal'
import IconCrosshair from '~icons/hugeicons/crosshair'
import IconPackageAdd from '~icons/hugeicons/package-add'
import IconUnlink from '~icons/hugeicons/unlink-01'

import type { InstanceOverrideGroup } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import { useEditorCommands, useI18n, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import type { MenuActionGroup } from '@/components/properties/panel/actions'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

const { node } = defineProps<{ node: SceneNode }>()

const store = useEditorStore()
const { panels } = useI18n()
const { getCommand, runCommand } = useEditorCommands()
const popupOpen = ref(false)
const goToMain = getCommand('selection.goToMainComponent')
const detach = getCommand('selection.detachInstance')
const restore = getCommand('selection.restoreMainComponent')
const resetAll = getCommand('selection.resetAllChanges')
const push = getCommand('selection.pushChangesToMainComponent')

const groups = useSceneComputed(() => store.getInstanceOverrideGroups(node.id))
const missingMain = computed(() => restore.enabled.value)
// Resetting the last change takes the menu away; it must not reopen closed on the next instance.
watch(
  () => groups.value.length === 0,
  (empty) => {
    if (empty) popupOpen.value = false
  }
)

const GROUP_LABELS = {
  text: 'resetOverrideText',
  textStyle: 'resetOverrideTextStyle',
  fill: 'resetOverrideFill',
  stroke: 'resetOverrideStroke',
  effect: 'resetOverrideEffect',
  appearance: 'resetOverrideAppearance',
  corner: 'resetOverrideCorner',
  size: 'resetOverrideSize',
  layout: 'resetOverrideLayout',
  visibility: 'resetOverrideVisibility',
  name: 'resetOverrideName',
  swap: 'resetOverrideSwap',
  variables: 'resetOverrideVariables',
  other: 'resetOverrideOther'
} as const satisfies Record<InstanceOverrideGroup, keyof typeof panels.value>

/** Figma's reset menu: everything, one kind of change, or push it all to the main. */
const resets = computed((): MenuActionGroup[] => [
  {
    actions: [
      {
        id: 'instance-reset-all',
        label: resetAll.label,
        disabled: !resetAll.enabled.value,
        run: () => runCommand('selection.resetAllChanges')
      }
    ]
  },
  {
    actions: groups.value.map((group) => ({
      id: `instance-reset-${group}`,
      label: panels.value[GROUP_LABELS[group]],
      run: () => store.resetInstanceChanges(group)
    }))
  },
  {
    actions: push.enabled.value
      ? [
          {
            id: 'instance-push-changes',
            label: push.label,
            run: () => runCommand('selection.pushChangesToMainComponent')
          }
        ]
      : []
  }
])
</script>

<template>
  <IconButton
    v-if="missingMain"
    :label="restore.label"
    data-test-id="instance-restore-main"
    @click="runCommand('selection.restoreMainComponent')"
  >
    <IconPackageAdd class="size-3.5" />
  </IconButton>
  <IconButton
    v-else
    :label="goToMain.label"
    data-test-id="instance-go-to-main"
    @click="goToMain.run()"
  >
    <IconCrosshair class="size-3.5" />
  </IconButton>
  <!-- Not modal: resetting the last change removes the menu while it is open. -->
  <ActionMenu
    v-if="groups.length > 0"
    v-model:open="popupOpen"
    :groups="resets"
    :modal="false"
    width="min-w-56"
  >
    <Tip :label="panels.instanceChanges">
      <DropdownMenuTrigger as-child>
        <button
          data-test-id="instance-reset-trigger"
          :aria-label="panels.instanceChanges"
          class="flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-surface data-[state=open]:bg-active data-[state=open]:text-surface"
        >
          <IconReset class="size-3.5" />
        </button>
      </DropdownMenuTrigger>
    </Tip>
  </ActionMenu>
  <IconButton :label="detach.label" data-test-id="instance-detach" @click="detach.run()">
    <IconUnlink class="size-3.5" />
  </IconButton>
</template>
