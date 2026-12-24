<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import IconBrowse from '~icons/hugeicons/library'
import IconUpdates from '~icons/hugeicons/refresh-cw'

import { useI18n, useViewportKind } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { openPublishLibraryDialog, useLibraryService } from '@/app/libraries'
import BrowseLibraries from '@/components/libraries/manager/BrowseLibraries.vue'
import LibraryUpdates from '@/components/libraries/manager/LibraryUpdates.vue'
import type { LibraryManagerSection } from '@/components/libraries/useLibraryEntry'
import { useLibraryManager } from '@/components/libraries/useLibraryManager'
import AppButton from '@/components/ui/button/AppButton.vue'
import * as Dialog from '@/components/ui/dialog'
import AppTabsContent from '@/components/ui/tabs/AppTabsContent.vue'
import AppTabsList from '@/components/ui/tabs/AppTabsList.vue'
import AppTabsRoot from '@/components/ui/tabs/AppTabsRoot.vue'
import AppTabsTrigger from '@/components/ui/tabs/AppTabsTrigger.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/** The document's libraries: which it uses, and what in them has a newer version. */
const { initialSection = 'browse' } = defineProps<{ initialSection?: LibraryManagerSection }>()
const open = defineModel<boolean>({ required: true })

const manager = useLibraryManager(open, useEditorStore(), useLibraryService())
const { applying, showAllPages, updates } = manager

const { isMobile } = useViewportKind()
const { panels, common } = useI18n()
const section = ref<LibraryManagerSection>('browse')
watch(open, (isOpen) => {
  if (isOpen) section.value = initialSection
})

const sections = computed(() => [
  { value: 'browse', label: panels.value.browseLibraries, icon: IconBrowse, count: 0 },
  {
    value: 'updates',
    label: panels.value.libraryUpdates,
    icon: IconUpdates,
    count: updates.value.length
  }
])
const nothingToApply = computed(() => applying.value || updates.value.length === 0)

async function publish() {
  open.value = false
  // One window at a time: this one gives the focus back before the next takes it.
  await nextTick()
  openPublishLibraryDialog()
}
</script>

<template>
  <Dialog.AppDialogRoot
    v-model:open="open"
    data-test-id="asset-libraries-dialog"
    height="tall"
    size="lg"
  >
    <Dialog.AppDialogHeader
      :heading="panels.manageLibraries"
      :description="panels.manageLibrariesDescription"
      :close-label="common.close"
    >
      <template #actions>
        <AppButton class="ml-auto" color="primary" variant="link" @click="publish">
          {{ panels.publishLibrary }}
        </AppButton>
      </template>
    </Dialog.AppDialogHeader>
    <AppTabsRoot v-model="section" :orientation="isMobile ? 'horizontal' : 'vertical'">
      <AppTabsList :label="panels.manageLibraries">
        <AppTabsTrigger v-for="{ value, label, icon, count } in sections" :key="value" :value>
          <template #leading><component :is="icon" class="size-3.5" /></template>
          {{ label }}
          <template v-if="count > 0" #trailing>
            <span class="rounded-full bg-accent px-1.5 text-3xs text-white" v-text="count" />
          </template>
        </AppTabsTrigger>
      </AppTabsList>

      <AppTabsContent value="browse" as-child>
        <Dialog.AppDialogBody><BrowseLibraries :manager /></Dialog.AppDialogBody>
      </AppTabsContent>
      <AppTabsContent value="updates" class="flex flex-col overflow-hidden">
        <Dialog.AppDialogBody><LibraryUpdates :manager /></Dialog.AppDialogBody>
        <Dialog.AppDialogFooter :ui="{ footer: 'justify-between' }">
          <AppSwitch v-model="showAllPages" :label="panels.showUpdatesForAllPages" />
          <AppButton
            color="primary"
            variant="solid"
            :disabled="nothingToApply"
            @click="manager.updateAll"
          >
            {{ panels.updateAll }}
          </AppButton>
        </Dialog.AppDialogFooter>
      </AppTabsContent>
    </AppTabsRoot>
  </Dialog.AppDialogRoot>
</template>
