<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { useEventListener } from '@vueuse/core'
import { MotionConfig } from 'motion-v'
import { TooltipProvider } from 'reka-ui'
import { computed, defineAsyncComponent, onMounted, onScopeDispose, reactive } from 'vue'
import { useRouter } from 'vue-router'

import { provideEditor, useI18n } from '@kalka/vue'

import { aiSetupDialog } from '@/app/ai/models/settings/onboarding/dialog'
import { answerClosePrompt, closePrompt } from '@/app/document/close/prompt'
import { useDocumentCloseProtection } from '@/app/document/close/use'
import { useFollowingEditorStore } from '@/app/editor/active-store'
import { drawingKeyRequest } from '@/app/editor/drawing-services/ask'
import { syncFilesRoute } from '@/app/home/files-route'
import { publishLibraryDialogOpen } from '@/app/libraries/publish/dialog'
import { libraryReviewRequest } from '@/app/libraries/review'
import { syncWelcomeRoute } from '@/app/onboarding/route'
import { welcomeMounted, welcomeOpen } from '@/app/onboarding/welcome'
import { previewWindow } from '@/app/prototype/preview-window'
import { settingsOpen } from '@/app/settings/open'
import { syncSettingsRoute } from '@/app/settings/route'
import { reducedEffects, watchRenderingCapability } from '@/app/shell/effects'
import { latch } from '@/app/shell/latch'
import { watchWorkflowLanding } from '@/app/shell/left-panel/landing'
import { animationsEnabled, pageMotion } from '@/app/shell/motion'
import { watchShellPlace } from '@/app/shell/place'
import { useAppTheme } from '@/app/shell/theme'
import { toast } from '@/app/shell/ui'
import { useRestartApprovals } from '@/app/shell/updater/approvals'
import { scheduleStartupUpdateCheck } from '@/app/shell/updater/check'
import { useWindowTheme } from '@/app/shell/window-theme'
import { startStorageSync } from '@/app/storage/sync'
import { prepareForReload } from '@/app/tabs'
import UnsavedChangesDialog from '@/components/document/UnsavedChangesDialog.vue'
import RecoveryDialog from '@/components/recovery/RecoveryDialog.vue'
import AppBackdrop from '@/components/shell/AppBackdrop.vue'
import AppShell from '@/components/shell/AppShell.vue'
import Toaster from '@/components/shell/Toaster.vue'
import { welcomeIntro } from '@/theme/onboarding'

// Each dialog's code loads the first time it opens, so none of it delays the first screen. It
// then stays mounted, to close with its animation and open again at once.
const SettingsScreen = defineAsyncComponent(
  () => import('@/components/settings/SettingsScreen.vue')
)
const AISetupDialog = defineAsyncComponent(
  () => import('@/components/settings/ai-setup/AISetupDialog.vue')
)
const DrawingKeyWindow = defineAsyncComponent(
  () => import('@/components/settings/media/DrawingKeyWindow.vue')
)
const PublishLibraryDialog = defineAsyncComponent(
  () => import('@/components/libraries/PublishLibraryDialog.vue')
)
const LibraryUpdateReviewDialog = defineAsyncComponent(
  () => import('@/components/libraries/review/LibraryUpdateReviewDialog.vue')
)
const WelcomeFlow = defineAsyncComponent(() => import('@/components/onboarding/WelcomeFlow.vue'))
const PreviewWindow = defineAsyncComponent(() => import('@/components/prototype/PreviewWindow.vue'))

const used = reactive({
  settings: latch(() => settingsOpen.value),
  drawingKey: latch(() => drawingKeyRequest.value !== null),
  aiSetup: latch(() => aiSetupDialog.open),
  publish: latch(() => publishLibraryDialogOpen.value),
  libraryReview: latch(() => libraryReviewRequest.value !== null),
  welcome: latch(() => welcomeOpen.value)
})
/** The film's first night, held while the welcome loads, so no empty editor flashes first. */
const introLoading = computed(
  () => welcomeOpen.value && !welcomeMounted.value && animationsEnabled.value
)
const introCover = welcomeIntro().cover()

const { updates, locale } = useI18n()

useHead({
  titleTemplate: (title) => (title ? `${title} — Kalka` : 'Kalka'),
  htmlAttrs: {
    lang: locale,
    'data-motion': pageMotion,
    'data-effects': () => (reducedEffects.value ? 'reduced' : 'full')
  }
})

provideEditor(useFollowingEditorStore())
useAppTheme()
useWindowTheme()
useDocumentCloseProtection()
useRestartApprovals()
watchWorkflowLanding()

const router = useRouter()
const stops = [
  syncSettingsRoute(router),
  syncWelcomeRoute(router),
  syncFilesRoute(router),
  watchRenderingCapability(),
  watchShellPlace()
]
onScopeDispose(() => {
  for (const stop of stops) stop()
})

useEventListener(window, 'pagehide', () => void prepareForReload())

onMounted(() => {
  // The menus' highlight is drawn in the page, which is there from now on.
  toast.setupGlobalErrorHandler()
  scheduleStartupUpdateCheck(updates)
  void startStorageSync()
})
</script>

<template>
  <MotionConfig :reduced-motion="animationsEnabled ? 'never' : 'always'">
    <TooltipProvider :delay-duration="400">
      <AppBackdrop />
      <AppShell>
        <RouterView />
      </AppShell>
      <SettingsScreen v-if="used.settings" />
      <DrawingKeyWindow v-if="used.drawingKey" />
      <AISetupDialog v-if="used.aiSetup" />
      <RecoveryDialog />
      <UnsavedChangesDialog :prompt="closePrompt" @answer="answerClosePrompt" />
      <PublishLibraryDialog v-if="used.publish" />
      <LibraryUpdateReviewDialog v-if="used.libraryReview" />
      <div v-if="introLoading" :class="introCover" aria-hidden="true" />
      <WelcomeFlow v-if="used.welcome" />
      <!-- A new window, a new presenter: one presentation never carries into the next. -->
      <PreviewWindow v-if="previewWindow" :key="previewWindow.id" :open="previewWindow" />
      <Toaster />
    </TooltipProvider>
  </MotionConfig>
</template>
