<script setup lang="ts">
import { computed, ref } from 'vue'

import type { DocumentFontFaceStatus } from '@kalka/core/text'
import { FONT_WEIGHT_NAMES } from '@kalka/scene-graph'
import { useI18n, vTestId } from '@kalka/vue'

import { useMissingDocumentFonts } from '@/app/editor/fonts/missing'
import { useDocumentFontStatus } from '@/app/editor/fonts/status'
import { toast } from '@/app/shell/ui'

import FontIssueRow, { type FontReplacement } from './FontIssueRow.vue'
import MissingFontsPrompt from './MissingFontsPrompt.vue'

/**
 * What the canvas says about fonts it lacks: an offer to download the free ones, then a notice
 * that unfolds into the ones left to replace by hand.
 */
const { fonts, common } = useI18n()
const { status, retrying, retry, selectAffectedNodes } = useDocumentFontStatus()
const missing = useMissingDocumentFonts(status)
const { addable, dismissedFaces, failed, offered } = missing

const ACTION =
  'shrink-0 rounded-md px-1.5 py-0.5 font-medium text-surface transition-colors hover:bg-hover'
const ICON_BUTTON =
  'flex size-5 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-surface'
const UNFOLDED =
  'border-t border-hairline motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1'

const expanded = ref(false)
const keyOf = ({ family, style }: DocumentFontFaceStatus) => `${family}:${style}`

/** A family offered for download is not an issue to fix by hand while it is offered. */
const issues = computed(() =>
  status.value.issues.filter(({ family }) => !offered.value.includes(family))
)
/**
 * The faces put away stay away until another one goes missing, so a known substitution never
 * sits over the design for the whole session. Putting the offer away counts for its families.
 */
const visible = computed(() =>
  issues.value.some(
    (issue) => !dismissedFaces.value.has(keyOf(issue)) && !addable.value.includes(issue.family)
  )
)

/** What can be done about all the issues at once. */
const remedies = computed(() => [
  {
    name: 'select',
    label: fonts.value.selectAffectedLayers,
    disabled: false,
    run: () => selectAffectedNodes()
  },
  {
    name: 'retry',
    label: retrying.value ? fonts.value.retrying : fonts.value.retry,
    disabled: retrying.value,
    run: () => retry()
  }
])

function putAway() {
  dismissedFaces.value = new Set(issues.value.map(keyOf))
  expanded.value = false
}

async function download() {
  if (await missing.addAll()) toast.info(fonts.value.missingFontsAdded)
  // The offer shows a failure itself, unless it was put away while the fonts downloaded.
  else if (failed.value && offered.value.length === 0) toast.error(failed.value)
}

/** The one replacement under way: starting another drops it. */
const pending = ref<FontReplacement & { face: string }>()

function hold(issue: DocumentFontFaceStatus, picked: FontReplacement | undefined) {
  pending.value = picked && { ...picked, face: keyOf(issue) }
}

function replace(issue: DocumentFontFaceStatus, { family, weight }: FontReplacement) {
  pending.value = undefined
  missing.replaceFace(issue, family, weight)
  const to = `${family} ${FONT_WEIGHT_NAMES[weight] ?? ''}`.trim()
  toast.info(fonts.value.fontReplaced({ from: `${issue.family} ${issue.style}`, to }))
}
</script>

<template>
  <MissingFontsPrompt
    :families="offered"
    :adding="missing.adding.value"
    :error="failed"
    @add="download"
    @dismiss="missing.dismiss"
  />
  <section
    v-if="visible"
    data-test-id="font-status-banner"
    :class="[
      'ms-auto max-w-full overflow-hidden rounded-xl border border-float-border bg-float text-xs text-label shadow-(--float-shadow) backdrop-blur-[28px]',
      expanded ? 'w-full' : 'w-80'
    ]"
  >
    <header class="flex items-center gap-1 py-1 ps-2.5 pe-1">
      <span class="size-1.5 shrink-0 rounded-full bg-warning-action" aria-hidden="true" />
      <button
        type="button"
        data-test-id="font-status-toggle"
        class="min-w-0 flex-1 truncate px-1 text-left"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        {{ issues.length === 1 ? fonts.issueFound : fonts.issuesFound({ count: issues.length }) }}
      </button>
      <button
        type="button"
        :aria-label="expanded ? fonts.collapseIssues : fonts.expandIssues"
        :class="ICON_BUTTON"
        @click="expanded = !expanded"
      >
        <icon-hugeicons-chevron-up v-if="expanded" class="size-3.5" />
        <icon-hugeicons-chevron-down v-else class="size-3.5" />
      </button>
      <button
        type="button"
        data-test-id="font-status-dismiss"
        :aria-label="common.dismiss"
        :class="ICON_BUTTON"
        @click="putAway"
      >
        <icon-hugeicons-cancel-01 class="size-3.5" />
      </button>
    </header>

    <template v-if="expanded">
      <div :class="['flex items-center gap-1 px-2 py-1.5', UNFOLDED]">
        <button
          v-for="{ name, label, disabled, run } in remedies"
          :key="name"
          type="button"
          v-test-id="`font-status-${name}`"
          :class="[ACTION, 'disabled:opacity-50']"
          :disabled="disabled"
          @click="run"
        >
          {{ label }}
        </button>
      </div>
      <ul :class="['grid max-h-60 gap-1 overflow-y-auto overscroll-contain px-3 py-2', UNFOLDED]">
        <FontIssueRow
          v-for="issue in issues"
          :key="keyOf(issue)"
          :action="ACTION"
          :issue="issue"
          :picked="pending?.face === keyOf(issue) ? pending : undefined"
          @update:picked="hold(issue, $event)"
          @replace="replace(issue, $event)"
        />
      </ul>
    </template>
  </section>
</template>
