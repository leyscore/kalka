<script setup lang="ts">
import { computed, watch } from 'vue'

import { useCollaborationMessages, useCommonMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import type { HandoffLabels } from '@/app/handoff/markdown'
import { useHandoff } from '@/app/handoff/use'
import { openExternalLink } from '@/app/shell/ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialog from '@/components/ui/dialog/AppDialog.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

/**
 * Share › Prepare for developers: what the page holds for a developer, then the Handoff page
 * written beside the design (or downloaded), or sent as a branch and a pull request.
 */
const open = defineModel<boolean>('open', { default: false })
const messages = useCollaborationMessages()
const common = useCommonMessages()
const store = useEditorStore()

function labels(): HandoffLabels {
  const m = messages.value
  return {
    title: m.handoffPageTitle,
    intro: m.handoffPageIntro,
    screens: m.handoffScreens,
    components: m.handoffComponents,
    states: m.handoffPageStates,
    allStates: m.handoffPageAllStates,
    uses: m.handoffPageUses,
    interactions: m.handoffInteractions,
    goesBack: m.handoffPageGoesBack,
    opens: m.handoffPageOpens,
    goesTo: m.handoffPageGoesTo,
    decisions: m.handoffPageProject,
    files: m.handoffPageFiles,
    filesIntro: m.handoffPageFilesIntro,
    none: m.handoffPageNone,
    commit: m.handoffCommit
  }
}

const handoff = useHandoff(store, labels)
const summary = handoff.summary
const counts = handoff.counts

watch(open, (isOpen) => {
  if (isOpen) void handoff.refresh()
})

const tiles = computed(() => [
  { key: 'screens', value: counts.value.screens, label: messages.value.handoffScreens },
  { key: 'components', value: counts.value.components, label: messages.value.handoffComponents },
  { key: 'states', value: counts.value.states, label: messages.value.handoffStates },
  {
    key: 'interactions',
    value: counts.value.interactions,
    label: messages.value.handoffInteractions
  }
])

const empty = computed(() => summary.value !== null && summary.value.screens.length === 0)
const plan = handoff.plan
const unchanged = computed(() => plan.value !== null && plan.value.preview.files === 0)
const errorText = computed(() =>
  handoff.error.value ? messages.value.handoffFailed({ error: handoff.error.value }) : ''
)

async function writePage(): Promise<void> {
  // The Handoff page opens in place of the canvas: that is the confirmation.
  if (await handoff.writePage()) open.value = false
}

async function send(): Promise<void> {
  const sent = await handoff.sendPullRequest()
  if (sent?.url) void openExternalLink(sent.url)
}

function interactionTarget(target: { kind: string; id?: string; url?: string }, name?: string) {
  if (target.kind === 'back') return messages.value.handoffPageGoesBack
  if (target.kind === 'url') return messages.value.handoffPageOpens({ url: target.url ?? '' })
  return messages.value.handoffPageGoesTo({ screen: name ?? target.id ?? '' })
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    size="lg"
    :heading="messages.handoffTitle"
    :description="messages.handoffDescription"
    :close-label="common.close"
    data-slot="handoff-dialog"
  >
    <AppPlaceholder
      v-if="empty"
      :label="messages.handoffEmptyPage"
      :fill="false"
      data-slot="handoff-empty"
    />
    <div v-else-if="summary" class="flex flex-col gap-4">
      <ul class="grid grid-cols-4 gap-2" data-slot="handoff-counts">
        <li
          v-for="tile in tiles"
          :key="tile.key"
          class="flex flex-col rounded-lg bg-panel-field px-3 py-2"
          :data-kind="tile.key"
        >
          <span class="text-lg font-semibold text-surface tabular-nums">{{ tile.value }}</span>
          <span class="text-[11px] text-muted">{{ tile.label }}</span>
        </li>
      </ul>

      <div class="grid max-h-56 grid-cols-2 gap-x-4 gap-y-3 overflow-y-auto text-xs">
        <section>
          <h3 class="mb-1 text-[11px] font-medium text-muted">{{ messages.handoffScreens }}</h3>
          <ul class="flex flex-col gap-0.5">
            <li v-for="screen in summary.screens" :key="screen.id" class="flex gap-2 text-surface">
              <span class="min-w-0 flex-1 truncate">{{ screen.name }}</span>
              <span class="text-muted tabular-nums">{{ screen.width }} × {{ screen.height }}</span>
            </li>
          </ul>
        </section>
        <section>
          <h3 class="mb-1 text-[11px] font-medium text-muted">{{ messages.handoffComponents }}</h3>
          <p v-if="summary.components.length === 0" class="text-muted">
            {{ messages.handoffPageNone }}
          </p>
          <ul class="flex flex-col gap-1">
            <li v-for="component in summary.components" :key="component.name">
              <span class="flex gap-2 text-surface">
                <span class="min-w-0 flex-1 truncate">{{ component.name }}</span>
                <span class="text-muted">{{
                  messages.handoffPageUses({ count: component.uses })
                }}</span>
              </span>
              <span v-if="component.states.length > 0" class="flex flex-wrap gap-1 pt-0.5">
                <span
                  v-for="state in component.states"
                  :key="state"
                  class="rounded bg-panel-field px-1.5 py-px text-[10px] text-muted"
                >
                  {{ state }}
                </span>
              </span>
            </li>
          </ul>
        </section>
        <section class="col-span-2">
          <h3 class="mb-1 text-[11px] font-medium text-muted">
            {{ messages.handoffInteractions }}
          </h3>
          <p v-if="summary.interactions.length === 0" class="text-muted">
            {{ messages.handoffPageNone }}
          </p>
          <ul class="flex flex-col gap-0.5">
            <li
              v-for="(interaction, index) in summary.interactions"
              :key="index"
              class="truncate text-surface"
            >
              <span class="text-muted">{{ interaction.screen }} ›</span>
              {{ interaction.layer }}
              <span class="ml-1.5 text-muted">
                {{ interactionTarget(interaction.target, interaction.targetName) }}
              </span>
            </li>
          </ul>
        </section>
      </div>

      <div class="flex flex-col gap-2 border-t border-border pt-3">
        <div v-if="handoff.target.value === 'folder'" class="flex items-center gap-3">
          <div class="min-w-0 flex-1">
            <p class="text-xs font-medium text-surface">{{ messages.handoffWrite }}</p>
            <p class="text-[11px] text-muted">{{ messages.handoffWriteDescription }}</p>
          </div>
          <AppButton
            color="primary"
            variant="solid"
            :loading="handoff.busy.value === 'write'"
            data-slot="handoff-write"
            @click="writePage"
          >
            <template #leading><icon-hugeicons-file-01 class="size-3.5" /></template>
            {{ messages.handoffWrite }}
          </AppButton>
        </div>
        <div class="flex items-center gap-3">
          <div class="min-w-0 flex-1">
            <p class="text-xs font-medium text-surface">{{ messages.handoffDownload }}</p>
            <p class="text-[11px] text-muted">{{ messages.handoffDownloadDescription }}</p>
          </div>
          <AppButton
            :color="handoff.target.value === 'folder' ? 'neutral' : 'primary'"
            :variant="handoff.target.value === 'folder' ? 'soft' : 'solid'"
            :loading="handoff.busy.value === 'download'"
            data-slot="handoff-download"
            @click="handoff.download"
          >
            <template #leading><icon-hugeicons-download-01 class="size-3.5" /></template>
            {{ messages.handoffDownloadAction }}
          </AppButton>
        </div>

        <div v-if="handoff.inGit.value" class="flex flex-col gap-2" data-slot="handoff-git">
          <div class="flex items-center gap-3">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-medium text-surface">{{ messages.handoffPullRequest }}</p>
              <p class="text-[11px] text-muted">
                {{
                  handoff.remote.value
                    ? messages.handoffPullRequestDescription
                    : messages.handoffNoRemote
                }}
              </p>
            </div>
            <AppButton
              v-if="handoff.remote.value && !plan"
              variant="soft"
              :loading="handoff.busy.value === 'plan'"
              data-slot="handoff-plan"
              @click="handoff.preparePullRequest"
            >
              <template #leading><icon-hugeicons-git-branch class="size-3.5" /></template>
              {{ messages.handoffPullRequest }}
            </AppButton>
          </div>
          <div
            v-if="plan"
            class="flex items-center gap-2 rounded-lg bg-panel-field px-3 py-2 text-xs"
            data-slot="handoff-preview"
          >
            <icon-hugeicons-git-pull-request class="size-3.5 shrink-0 text-muted" />
            <span class="min-w-0 flex-1 text-surface">
              {{
                unchanged
                  ? messages.handoffNothingChanged
                  : messages.handoffPreview({
                      branch: plan.branch,
                      files: plan.preview.files,
                      added: plan.preview.added,
                      removed: plan.preview.removed
                    })
              }}
            </span>
            <AppButton variant="ghost" @click="handoff.cancelPullRequest">
              {{ messages.handoffCancel }}
            </AppButton>
            <AppButton
              color="primary"
              variant="solid"
              :disabled="unchanged"
              :loading="handoff.busy.value === 'send'"
              data-slot="handoff-send"
              @click="send"
            >
              {{ messages.handoffSend }}
            </AppButton>
          </div>
          <AppAlert
            v-if="handoff.sent.value"
            tone="success"
            :heading="
              handoff.sent.value.url
                ? messages.handoffSent({ branch: handoff.sent.value.branch })
                : messages.handoffSentNoLink({ branch: handoff.sent.value.branch })
            "
            data-slot="handoff-sent"
          />
        </div>
      </div>
      <AppAlert v-if="errorText" tone="error" :heading="errorText" />
    </div>
  </AppDialog>
</template>
