<script setup lang="ts">
import AboutDialog from '@/components/about/AboutDialog.vue'
import AutomaticAgentCard from '@/components/agents/AutomaticAgentCard.vue'
import DataFillDialog from '@/components/canvas/DataFillDialog.vue'
import CommandPalette from '@/components/commands/CommandPalette.vue'
import GenerateDialog from '@/components/generate/GenerateDialog.vue'
import FrameAutomationsDialog from '@/components/handoff/FrameAutomationsDialog.vue'
import KeyboardShortcutsDialog from '@/components/keyboard-shortcuts/KeyboardShortcutsDialog.vue'
import NewProjectDialog from '@/components/project/plan/NewProjectDialog.vue'
import FlowMapDialog from '@/components/prototype/FlowMapDialog.vue'
import RenameSelectionDialog from '@/components/selection/RenameSelectionDialog.vue'
import AccountSwitchDialog from '@/components/shell/AccountSwitchDialog.vue'
import TextLinkDialog from '@/components/text/TextLinkDialog.vue'
import OffsetPathDialog from '@/components/vector/OffsetPathDialog.vue'
import SimplifyVectorDialog from '@/components/vector/SimplifyVectorDialog.vue'
import { IS_TAURI } from '@/constants'

/**
 * The dialogs any document or Home can open from a menu, a shortcut or a link. Each reads its own
 * service for when to show; the desktop app has its About window instead of the dialog.
 */
</script>

<template>
  <CommandPalette />
  <KeyboardShortcutsDialog />
  <RenameSelectionDialog />
  <TextLinkDialog />
  <OffsetPathDialog />
  <SimplifyVectorDialog />
  <DataFillDialog />
  <NewProjectDialog />
  <GenerateDialog />
  <FrameAutomationsDialog />
  <AutomaticAgentCard />
  <FlowMapDialog />
  <AccountSwitchDialog />
  <AboutDialog v-if="!IS_TAURI" />
</template>
