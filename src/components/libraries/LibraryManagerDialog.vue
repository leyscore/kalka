<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'

import { useI18n, useViewportKind } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { openLibraryReview, openPublishLibraryDialog, useLibraryService } from '@/app/libraries'
import type { LibraryAssetUpdateGroup } from '@/app/libraries/updates'
import LibraryRow from '@/components/libraries/manager/LibraryRow.vue'
import LibraryUpdateRow from '@/components/libraries/manager/LibraryUpdateRow.vue'
import type { LibraryManagerSection } from '@/components/libraries/useLibraryEntry'
import { useLibraryManager } from '@/components/libraries/useLibraryManager'
import AppButton from '@/components/ui/button/AppButton.vue'
import * as Dialog from '@/components/ui/dialog'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import AppTabsContent from '@/components/ui/tabs/AppTabsContent.vue'
import AppTabsList from '@/components/ui/tabs/AppTabsList.vue'
import AppTabsRoot from '@/components/ui/tabs/AppTabsRoot.vue'
import AppTabsTrigger from '@/components/ui/tabs/AppTabsTrigger.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/** The document's libraries: which it uses, and what in them has a newer version. */
const { initialSection = 'browse' } = defineProps<{ initialSection?: LibraryManagerSection }>()
const open = defineModel<boolean>({ required: true })

const service = useLibraryService()
const { summaries } = service
const manager = useLibraryManager(open, useEditorStore(), service)
const { applying, loading, showAllPages, updates } = manager

const { isMobile } = useViewportKind()
const { panels, common } = useI18n()
const section = ref<LibraryManagerSection>('browse')
watch(open, (isOpen) => {
  if (isOpen) section.value = initialSection
})

const sources = computed(() => [
  { value: 'local', label: panels.value.localLibraries },
  { value: 'storage', label: panels.value.storageLibraries }
])
const selectSource = (source: string) =>
  manager.setSource(source === 'storage' ? 'storage' : 'local')

async function publish() {
  open.value = false
  // One window at a time: this one gives the focus back before the next takes it.
  await nextTick()
  openPublishLibraryDialog()
}

function review({ libraryId, assetKey, instanceIds }: LibraryAssetUpdateGroup) {
  const [initialInstanceId] = instanceIds
  if (initialInstanceId) openLibraryReview({ libraryId, assetKey, instanceIds, initialInstanceId })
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
        <AppTabsTrigger value="browse">
          <template #leading><icon-hugeicons-library class="size-3.5" /></template>
          {{ panels.browseLibraries }}
        </AppTabsTrigger>
        <AppTabsTrigger value="updates">
          <template #leading><icon-hugeicons-refresh-cw class="size-3.5" /></template>
          {{ panels.libraryUpdates }}
          <template v-if="updates.length > 0" #trailing>
            <span
              class="rounded-full bg-accent px-1.5 text-[10px] text-white"
              v-text="updates.length"
            />
          </template>
        </AppTabsTrigger>
      </AppTabsList>

      <AppTabsContent value="browse" as-child>
        <Dialog.AppDialogBody>
          <SegmentedControl
            :model-value="service.catalogSource"
            :options="sources"
            :label="panels.browseLibraries"
            class="mb-4"
            required
            @update:model-value="selectSource"
          />
          <LibraryRow
            v-for="library in summaries"
            :key="library.libraryId"
            :library="library"
            :enabled="manager.isEnabled(library.libraryId)"
            @toggle="manager.toggleLibrary"
            @prefer="manager.preferLibrary"
          />
          <AppPlaceholder
            v-if="summaries.length === 0 && !loading"
            :label="panels.noLibraries"
            size="compact"
          />
        </Dialog.AppDialogBody>
      </AppTabsContent>

      <AppTabsContent value="updates" class="flex flex-col overflow-hidden">
        <Dialog.AppDialogBody>
          <h3 class="mb-3 text-sm font-semibold text-surface">{{ panels.libraryUpdates }}</h3>
          <LibraryUpdateRow
            v-for="group in updates"
            :key="`${group.libraryId}:${group.assetKey}`"
            :group="group"
            :disabled="applying"
            @review="review"
            @update="manager.updateAsset"
          />
          <AppPlaceholder
            v-if="updates.length === 0"
            :label="panels.noLibraryUpdates"
            size="compact"
          />
        </Dialog.AppDialogBody>
        <Dialog.AppDialogFooter :ui="{ footer: 'justify-between' }">
          <AppSwitch v-model="showAllPages" :label="panels.showUpdatesForAllPages" />
          <AppButton
            :disabled="applying || updates.length === 0"
            variant="solid"
            color="primary"
            @click="manager.updateAll"
          >
            {{ panels.updateAll }}
          </AppButton>
        </Dialog.AppDialogFooter>
      </AppTabsContent>
    </AppTabsRoot>
  </Dialog.AppDialogRoot>
</template>
