<script setup lang="ts">
import { computed, ref } from 'vue'

import type { SiteFramework } from '@kalka/core/io/formats/site'
import { useLaunchMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { launchDialog } from '@/app/editor/launch/dialog'
import { useLaunchPicture } from '@/app/editor/launch/pictures'
import { useLaunch } from '@/app/editor/launch/use'
import { aiHidden } from '@/app/settings/preferences/store'
import { toast } from '@/app/shell/ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogFooter } from '@/components/ui/dialog'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { launchDialogTheme } from '@/theme/launch'

import PagePart from './PagePart.vue'
import SitePart from './SitePart.vue'

/** What the dialog holds: the site, its pages, and what to do with them. */
const store = useEditorStore()
const messages = useLaunchMessages()
const ui = launchDialogTheme()
const { askAgent, checkDesign, exportSite, readiness } = useLaunch(store)

const { subject } = launchDialog
const page = computed(() => readiness.value.pages.find(({ id }) => id === subject.value))
const icon = useLaunchPicture(store, () => {
  const layerId = readiness.value.site.icon
  return layerId ? { layerId, use: 'icon' } : null
})

const FRAMEWORKS: { value: SiteFramework; label: string }[] = [
  { value: 'astro', label: 'Astro' },
  { value: 'react', label: 'React' },
  { value: 'shopify', label: 'Shopify' },
  { value: 'wordpress', label: 'WordPress' }
]
const framework = ref<SiteFramework>('astro')
const exporting = ref(false)

async function runExport() {
  exporting.value = true
  try {
    await exportSite(framework.value)
  } catch (cause) {
    toast.error(cause instanceof Error ? cause.message : String(cause))
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <AppPlaceholder
    v-if="readiness.pages.length === 0"
    :label="messages.noPages"
    data-slot="launch-empty"
  />
  <template v-else>
    <div :class="ui.body()">
      <nav :class="ui.list()" :aria-label="messages.title">
        <button
          type="button"
          :class="ui.entry()"
          :aria-current="!page"
          data-slot="launch-entry"
          @click="subject = 'site'"
        >
          <span :class="ui.entryName()">{{ messages.site }}</span>
        </button>
        <h3 :class="ui.group()">{{ messages.pages }}</h3>
        <button
          v-for="entry in readiness.pages"
          :key="entry.id"
          type="button"
          :class="ui.entry()"
          :aria-current="entry.id === page?.id"
          data-slot="launch-entry"
          @click="subject = entry.id"
        >
          <span :class="ui.entryName()">{{ entry.name }}</span>
          <span
            v-if="entry.gaps.length > 0"
            role="img"
            :aria-label="messages.toComplete"
            :class="ui.gap()"
          />
        </button>
      </nav>
      <div :class="ui.detail()">
        <PagePart v-if="page" :key="page.id" :page="page" :readiness="readiness" :icon="icon" />
        <SitePart v-else :readiness="readiness" :icon="icon" />
      </div>
    </div>
    <AppDialogFooter :ui="{ footer: ui.footer() }">
      <AppButton v-if="!aiHidden" variant="ghost" data-slot="launch-agent" @click="askAgent">
        <template #leading><icon-hugeicons-sparkle class="size-3.5" /></template>
        {{ messages.askAgent }}
      </AppButton>
      <AppButton variant="ghost" data-slot="launch-check" @click="checkDesign">
        {{ messages.checkDesign }}
      </AppButton>
      <span :class="ui.space()" />
      <AppSelect
        v-model="framework"
        :label="messages.exportAs"
        :options="FRAMEWORKS"
        :ui="{ trigger: ui.framework() }"
      />
      <AppButton
        color="primary"
        variant="solid"
        :loading="exporting"
        data-slot="launch-export"
        @click="runExport"
      >
        {{ messages.exportSite }}
      </AppButton>
    </AppDialogFooter>
  </template>
</template>
