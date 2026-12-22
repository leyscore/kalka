<script setup lang="ts">
import { computed } from 'vue'

import type {
  DesignTokenBundle,
  DesignTokenReadIssue,
  ImportSkipReason
} from '@kalka/core/io/formats/design-tokens'
import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import { AppDialog } from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'
import ImportTargetRow from '@/components/variables/import/ImportTargetRow.vue'
import { useImportChoices } from '@/components/variables/import/useImportChoices'

/**
 * What was read from token files, before any of it reaches the document: where each collection
 * and mode goes, what will change, and what cannot be imported.
 */
const { bundle } = defineProps<{ bundle: DesignTokenBundle }>()
const open = defineModel<boolean>('open', { default: false })

const store = useEditorStore()
const { variables: messages, common } = useI18n()
const {
  options,
  plan,
  makePlan,
  collections,
  collectionTargets,
  setCollection,
  setMode,
  styleCount
} = useImportChoices(store, () => bundle)

const nothingRead = computed(
  () => bundle.collections.length === 0 && bundle.composites.length === 0
)
const changes = ({ counts }: ReturnType<typeof makePlan>) => counts.added + counts.updated

const SKIPPED = {
  'unsupported-type': 'importReasonUnsupportedType',
  'invalid-value': 'importReasonInvalidValue',
  'type-mismatch': 'importReasonTypeMismatch',
  'missing-alias': 'importReasonMissingAlias',
  'not-added': 'importReasonNotAdded',
  'mixed-types': 'importReasonMixedTypes'
} as const satisfies Record<ImportSkipReason, string>

function issueText(issue: DesignTokenReadIssue) {
  if (issue.kind === 'invalid-file') return messages.value.importInvalidFile({ file: issue.file })
  return messages.value.importMissingFile({ file: issue.file, from: issue.from })
}

function importTokens() {
  const current = makePlan()
  const count = changes(current)
  if (count === 0) return
  store.importDesignTokens(current)
  toast.info(notificationMessages.get().designTokensImported({ count }))
  open.value = false
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    size="md"
    :heading="messages.importDesignTokens"
    :description="messages.importTokensDescription"
    :close-label="common.close"
    :ui="{ footer: 'justify-between' }"
    data-test-id="variables-import-dialog"
  >
    <div class="flex flex-col gap-3 text-xs">
      <p v-if="nothingRead" class="text-muted">{{ messages.importNothing }}</p>
      <AppAlert
        v-for="issue in bundle.issues"
        :key="`${issue.kind}:${issue.file}`"
        tone="warning"
        :heading="issueText(issue)"
      />

      <div
        v-if="collections.length > 0"
        class="max-h-72 overflow-y-auto rounded-lg border border-hairline bg-group"
      >
        <section
          v-for="({ name, target, modes, modeTargets }, index) in collections"
          :key="index"
          class="border-b border-border py-1 last:border-b-0"
          data-test-id="variables-import-collection"
        >
          <ImportTargetRow
            :name="name"
            :label="name"
            :options="collectionTargets"
            :model-value="target"
            @update:model-value="setCollection(index, $event)"
          />
          <ImportTargetRow
            v-for="(mode, at) in modes"
            :key="at"
            nested
            :name="mode.name"
            :label="`${name}: ${mode.name}`"
            :options="modeTargets"
            :model-value="mode.target"
            @update:model-value="setMode(index, at, $event)"
          />
        </section>
      </div>

      <div v-if="!nothingRead" class="flex flex-col gap-2">
        <label class="flex items-center gap-2">
          <AppCheckbox v-model="options.addMissing" :ariaLabel="messages.importAddMissing" />
          {{ messages.importAddMissing }}
        </label>
        <label v-if="styleCount > 0" class="flex items-center gap-2">
          <AppCheckbox
            v-model="options.styles"
            :ariaLabel="messages.importStyles({ count: styleCount })"
          />
          {{ messages.importStyles({ count: styleCount }) }}
        </label>
      </div>

      <AppCollapsible v-if="plan.skipped.length > 0">
        <template #label>
          {{ messages.importSkippedTitle }}
          <span class="text-muted">{{ plan.skipped.length }}</span>
        </template>
        <ul class="mt-2 max-h-32 overflow-y-auto rounded-lg border border-hairline bg-group">
          <li
            v-for="({ name, reason }, index) in plan.skipped"
            :key="index"
            class="flex items-baseline justify-between gap-3 border-b border-border px-3 py-1.5 last:border-b-0"
          >
            <span class="truncate text-surface">{{ name }}</span>
            <span class="shrink-0 text-muted">{{ messages[SKIPPED[reason]] }}</span>
          </li>
        </ul>
      </AppCollapsible>
    </div>

    <template #footer>
      <span class="text-xs text-muted" data-test-id="variables-import-summary">
        {{ nothingRead ? '' : messages.importSummary(plan.counts) }}
      </span>
      <div class="flex gap-2">
        <AppButton variant="ghost" color="neutral" @click="open = false">
          {{ common.cancel }}
        </AppButton>
        <AppButton
          variant="solid"
          color="primary"
          :disabled="changes(plan) === 0"
          data-test-id="variables-import-confirm"
          @click="importTokens"
        >
          {{ messages.importAction }}
        </AppButton>
      </div>
    </template>
  </AppDialog>
</template>
