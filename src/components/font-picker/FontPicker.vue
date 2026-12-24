<script setup lang="ts">
import { computed, ref } from 'vue'

import { WEB_FONT_PROVIDER_IDS, type CatalogueFont } from '@kalka/core/text'
import { FontPickerRoot, useI18n, type FontPickerUI } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { loadFont, localFontAccessState, requestLocalFontAccess } from '@/app/editor/fonts'
import { addCatalogueFont, addFontFiles, searchCatalogue } from '@/app/editor/fonts/project'
import { toast } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { useSelectUI } from '@/components/ui/select/select'

import { useDocumentFamilies } from './document-families'
import FontCatalogueDialog from './FontCatalogueDialog.vue'

/**
 * Chooses a font family among the document's, the computer's and the web's, each name drawn in
 * its own font. Its foot opens the catalogue, to add one that is not listed.
 */
// The dialog is a second root, so the attributes a caller sets go to the picker.
defineOptions({ inheritAttrs: false })
const { label, preview } = defineProps<{
  label?: string
  /** Shows a hovered family on the canvas; `null` when the list closes or a family is chosen. */
  preview?: (family: string | null) => void
}>()
const family = defineModel<string>({ required: true })
const emit = defineEmits<{ select: [family: string] }>()

const { panels, fonts } = useI18n()
const name = computed(() => label ?? panels.value.fontFamily)
const store = useEditorStore()
const own = useDocumentFamilies()

const select = useSelectUI({
  trigger: 'w-full rounded px-2 py-1 text-xs',
  item: 'w-full gap-2 px-3 py-2.5 text-md leading-tight'
})
const ui: FontPickerUI = {
  trigger: select.trigger,
  item: select.item,
  content: usePopoverUI({
    content: 'flex w-[var(--reka-combobox-trigger-width)] min-w-56 flex-col overflow-hidden p-0'
  }).content,
  viewport: 'max-h-72 min-h-0 overflow-y-auto',
  search:
    'w-full shrink-0 border-b border-border bg-transparent px-3 py-2 text-md text-surface outline-none placeholder:text-muted',
  empty: 'px-2 py-3 text-center text-xs text-muted',
  emptyAction: 'mt-2 rounded bg-accent px-2 py-1 text-xs font-medium text-white disabled:opacity-50'
}
const FOOT_ROW =
  'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-surface hover:bg-hover'

const access = { state: localFontAccessState, load: requestLocalFontAccess }

/** Web fonts are fetched once their name comes on screen; the computer's need no loading. */
const WEB_SOURCES: ReadonlySet<string> = new Set(WEB_FONT_PROVIDER_IDS)
const fetched = new Set<string>()
function fetchForPreview(name: string) {
  if (fetched.has(name)) return
  fetched.add(name)
  void loadFont(name)
}

/** Open on a search, or on nothing in particular. */
const catalogue = ref({ open: false, query: '' })
function browse(query: string, closeList: () => void) {
  closeList()
  catalogue.value = { open: true, query }
}

/** The selected text, to preview fonts on the person's own words. */
const sample = computed(() => {
  for (const id of store.state.selectedIds) {
    const layer = store.graph.getNode(id)
    const words = layer?.type === 'TEXT' ? layer.text.trim() : ''
    if (words) return words.slice(0, 80)
  }
  return ''
})

function use(added: string) {
  family.value = added
  emit('select', added)
}

async function addFont(font: CatalogueFont, options: { install: boolean }) {
  await addCatalogueFont(store, font, options)
  toast.info(fonts.value.fontAdded({ family: font.family }))
  use(font.family)
}

async function addFiles(files: File[], options: { install: boolean }) {
  const { fonts: added, rejected } = await addFontFiles(store, files, options)
  if (added.length > 0) use(added[0].family)
  return { rejected }
}
</script>

<template>
  <FontPickerRoot
    v-bind="$attrs"
    v-model="family"
    data-test-id="font-picker-root"
    :list-families="own.list"
    :refresh-key="own.revision.value"
    :local-font-access="access"
    :search-placeholder="panels.searchFonts"
    :empty-search-text="panels.noFontsFound"
    :empty-fonts-text="panels.noLocalFontsAvailable"
    :empty-fonts-hint="panels.localFontsAccessHint"
    :ui
    @highlight="preview?.($event)"
    @select="emit('select', $event)"
  >
    <template #trigger>
      <!-- A caller with its own button, such as Replace in the font issues, puts it here. -->
      <slot name="trigger" :label="name">
        <button
          type="button"
          data-test-id="font-picker-trigger"
          :aria-label="name"
          :class="select.trigger"
        >
          <span class="truncate">{{ family }}</span>
          <icon-hugeicons-chevron-down class="size-3 shrink-0 text-muted" />
        </button>
      </slot>
    </template>

    <template #item="option">
      <div
        data-test-id="font-picker-item"
        class="flex min-w-0 flex-1 items-center gap-2"
        @vue:mounted="WEB_SOURCES.has(option.source) && fetchForPreview(option.family)"
      >
        <span class="flex size-3 shrink-0">
          <icon-hugeicons-check v-if="option.selected" class="size-full text-primary" />
        </span>
        <span class="truncate" :style="{ fontFamily: `'${option.family}', sans-serif` }">
          {{ option.family }}
        </span>
        <small
          class="ml-auto shrink-0 rounded bg-input px-1.5 py-0.5 font-sans text-3xs text-muted uppercase"
        >
          {{ option.source === 'project' ? fonts.documentSource : option.source }}
        </small>
      </div>
    </template>

    <template #footer="{ searchTerm, close }">
      <div class="flex flex-col border-t border-border p-1">
        <button
          v-if="searchTerm"
          type="button"
          :class="FOOT_ROW"
          @click="browse(searchTerm, close)"
        >
          <icon-hugeicons-search-01 class="size-3.5 shrink-0 text-muted" />
          <span class="truncate">{{ fonts.searchCatalogueFor({ query: searchTerm }) }}</span>
        </button>
        <button type="button" :class="FOOT_ROW" @click="browse('', close)">
          <icon-hugeicons-add-01 class="size-3.5 shrink-0 text-muted" />
          <span>{{ fonts.addFont }}</span>
        </button>
      </div>
    </template>
  </FontPickerRoot>

  <FontCatalogueDialog
    v-model:open="catalogue.open"
    :initial-query="catalogue.query"
    :initial-preview="sample"
    :search="searchCatalogue"
    :load-preview="fetchForPreview"
    :add-font="addFont"
    :add-files="addFiles"
    :added-families="own.families.value"
    :can-install="isTauri()"
  />
</template>
