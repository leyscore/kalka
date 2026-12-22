<script setup lang="ts">
import { AlertDialogCancel, AlertDialogDescription, AlertDialogTitle } from 'reka-ui'

import { useI18n } from '@kalka/vue'

import { fileSizeText } from '@/app/storage/file-size'
import AppButton from '@/components/ui/button/AppButton.vue'
import type { ButtonLook } from '@/theme/button/button'

import { useRecovery, type KeptDocument } from './useRecovery'

/** Offers back the work that was not saved when the app last went, one document a row. */
const { recovery, common } = useI18n()
const { kept, open, busy, restore, discard, undoDiscard } = useRecovery()

const editedAt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

interface Choice extends ButtonLook {
  label: string
  choose: typeof restore
}

function choicesFor({ discarded }: KeptDocument): Choice[] {
  const { discard: discardLabel, restore: restoreLabel, undoDiscard: undoLabel } = recovery.value
  if (discarded) {
    return [{ label: undoLabel, color: 'neutral', variant: 'outline', choose: undoDiscard }]
  }
  return [
    { label: discardLabel, color: 'error', variant: 'ghost', choose: discard },
    { label: restoreLabel, color: 'primary', variant: 'solid', choose: restore }
  ]
}
</script>

<template>
  <AppAlertDialogRoot v-model:open="open" size="md" data-test-id="recovery-dialog">
    <header class="border-b border-border px-4 py-3">
      <AlertDialogTitle class="text-sm font-semibold text-surface">
        {{ recovery.dialogTitle }}
      </AlertDialogTitle>
    </header>
    <AppDialogBody class="space-y-3">
      <AlertDialogDescription class="text-xs text-muted">
        {{ recovery.dialogDescription }}
      </AlertDialogDescription>
      <ul class="max-h-72 space-y-2 overflow-y-auto">
        <li
          v-for="document in kept"
          :key="document.id"
          :data-discarded="document.discarded ? '' : undefined"
          class="flex items-center gap-3 rounded-lg border border-hairline bg-group p-3 data-discarded:opacity-70"
        >
          <icon-hugeicons-file-clock class="size-4 shrink-0 text-muted" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-xs font-medium text-surface">{{ document.documentName }}</p>
            <p class="flex flex-wrap gap-x-3 text-[11px] text-muted">
              <time :datetime="document.updatedAt">
                {{ editedAt.format(new Date(document.updatedAt)) }}
              </time>
              <span>{{ fileSizeText(document.byteLength) }}</span>
            </p>
          </div>
          <span v-if="document.discarded" class="text-[11px] text-muted">
            {{ recovery.discarded }}
          </span>
          <AppButton
            v-for="{ label, choose, ...look } in choicesFor(document)"
            :key="label"
            v-bind="look"
            size="xs"
            :disabled="busy"
            @click="choose(document)"
          >
            {{ label }}
          </AppButton>
        </li>
      </ul>
    </AppDialogBody>
    <AppDialogFooter>
      <AlertDialogCancel as-child>
        <AppButton color="neutral" variant="ghost">{{ common.close }}</AppButton>
      </AlertDialogCancel>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
