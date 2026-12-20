<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core'
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { computed, ref, watch } from 'vue'

import { frameReview } from '@kalka/scene-graph'
import { useBriefMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { automationTasks, runFrameAutomations } from '@/app/frame-automations/run'
import {
  activeAutomations,
  AD_SIZES,
  AUTOMATION_LANGUAGES,
  frameAutomationsDialog,
  frameAutomationsOf,
  writeFrameAutomations,
  type AdSizeId,
  type FrameAutomations
} from '@/app/frame-automations/settings'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialog from '@/components/ui/dialog/AppDialog.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { frameAutomations } from '@/theme/brief'

/**
 * The automations of the document: what the agent makes by itself, as drafts beside a frame,
 * when someone marks the frame ready. Every change is saved at once. One for the window, opened
 * with `openFrameAutomations`.
 */
const open = frameAutomationsDialog.open
const frameId = frameAutomationsDialog.frameId

const store = useEditorStore()
const messages = useBriefMessages()
const styles = frameAutomations()
const settings = frameAutomationsOf(store)
const active = computed(() => activeAutomations(settings.value))

const SIZE_LABEL = {
  square: 'sizeSquare',
  portrait: 'sizePortrait',
  story: 'sizeStory',
  landscape: 'sizeLandscape',
  rectangle: 'sizeRectangle',
  leaderboard: 'sizeLeaderboard',
  skyscraper: 'sizeSkyscraper'
} as const satisfies Record<AdSizeId, string>

const languageNames = computed(
  () => new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' })
)
const languages = computed(() =>
  AUTOMATION_LANGUAGES.map((tag) => {
    const name = languageNames.value.of(tag) ?? tag
    return { tag, name: name.charAt(0).toLocaleUpperCase() + name.slice(1) }
  })
)

/** The frame selected is ready: its automations can run now, without marking it again. */
const canRunNow = computed(() => {
  void store.state.sceneVersion
  return (
    !!frameId.value &&
    frameReview(store.graph, frameId.value)?.status === 'ready' &&
    automationTasks(settings.value).length > 0
  )
})

function save(change: (next: FrameAutomations) => void) {
  const next = structuredClone(settings.value)
  change(next)
  writeFrameAutomations(store, next)
}

function picked(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []
}

function setSizes(value: unknown) {
  const chosen = picked(value)
  save((next) => {
    next.adSizes.sizes = AD_SIZES.map((size) => size.id).filter((id) => chosen.includes(id))
  })
}

function setLanguages(value: unknown) {
  const chosen = picked(value)
  save((next) => {
    next.translate.languages = AUTOMATION_LANGUAGES.filter((tag) => chosen.includes(tag))
  })
}

/** The instruction as it is typed, saved once typing pauses. */
const customDraft = ref(settings.value.custom.text)
watch(open, (isOpen) => {
  if (isOpen) customDraft.value = settings.value.custom.text
})
const saveCustom = useDebounceFn((text: string) => {
  save((next) => (next.custom.text = text))
}, 400)
function onCustomInput(text: string) {
  customDraft.value = text
  void saveCustom(text)
}

function runNow() {
  if (frameId.value) runFrameAutomations(store, frameId.value)
  open.value = false
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    size="md"
    :heading="messages.automationsTitle"
    :description="messages.automationsHint"
    :close-label="messages.done"
    data-test-id="frame-automations-dialog"
  >
    <ul :class="styles.list()">
      <li :class="styles.item()" data-slot="automation-ad-sizes">
        <div :class="styles.head()">
          <icon-hugeicons-resize-02 :class="styles.icon()" aria-hidden="true" />
          <div :class="styles.titles()">
            <span :class="styles.title()">{{ messages.adSizes }}</span>
            <span :class="styles.hint()">{{ messages.adSizesHint }}</span>
          </div>
          <AppSwitch
            :model-value="settings.adSizes.on"
            :label="messages.adSizes"
            @update:model-value="save((next) => (next.adSizes.on = $event))"
          />
        </div>
        <template v-if="settings.adSizes.on">
          <ToggleGroupRoot
            type="multiple"
            :model-value="settings.adSizes.sizes"
            :aria-label="messages.adSizes"
            :class="styles.chips()"
            @update:model-value="setSizes"
          >
            <ToggleGroupItem
              v-for="size in AD_SIZES"
              :key="size.id"
              :value="size.id"
              :class="styles.chip()"
            >
              {{ messages[SIZE_LABEL[size.id]] }}
              <span :class="styles.chipSize()">{{ size.width }}×{{ size.height }}</span>
            </ToggleGroupItem>
          </ToggleGroupRoot>
          <p v-if="!active.adSizes" :class="styles.warning()">{{ messages.pickOne }}</p>
        </template>
      </li>

      <li :class="styles.item()" data-slot="automation-translate">
        <div :class="styles.head()">
          <icon-hugeicons-translate :class="styles.icon()" aria-hidden="true" />
          <div :class="styles.titles()">
            <span :class="styles.title()">{{ messages.translate }}</span>
            <span :class="styles.hint()">{{ messages.translateHint }}</span>
          </div>
          <AppSwitch
            :model-value="settings.translate.on"
            :label="messages.translate"
            @update:model-value="save((next) => (next.translate.on = $event))"
          />
        </div>
        <template v-if="settings.translate.on">
          <ToggleGroupRoot
            type="multiple"
            :model-value="settings.translate.languages"
            :aria-label="messages.translate"
            :class="styles.chips()"
            @update:model-value="setLanguages"
          >
            <ToggleGroupItem
              v-for="language in languages"
              :key="language.tag"
              :value="language.tag"
              :class="styles.chip()"
            >
              {{ language.name }}
            </ToggleGroupItem>
          </ToggleGroupRoot>
          <p v-if="!active.translate" :class="styles.warning()">{{ messages.pickOne }}</p>
        </template>
      </li>

      <li :class="styles.item()" data-slot="automation-brand-check">
        <div :class="styles.head()">
          <icon-hugeicons-checkmark-badge-02 :class="styles.icon()" aria-hidden="true" />
          <div :class="styles.titles()">
            <span :class="styles.title()">{{ messages.brandCheck }}</span>
            <span :class="styles.hint()">{{ messages.brandCheckHint }}</span>
          </div>
          <AppSwitch
            :model-value="settings.brandCheck.on"
            :label="messages.brandCheck"
            @update:model-value="save((next) => (next.brandCheck.on = $event))"
          />
        </div>
      </li>

      <li :class="styles.item()" data-slot="automation-custom">
        <div :class="styles.head()">
          <icon-hugeicons-magic-wand-01 :class="styles.icon()" aria-hidden="true" />
          <div :class="styles.titles()">
            <span :class="styles.title()">{{ messages.custom }}</span>
            <span :class="styles.hint()">{{ messages.customHint }}</span>
          </div>
          <AppSwitch
            :model-value="settings.custom.on"
            :label="messages.custom"
            @update:model-value="save((next) => (next.custom.on = $event))"
          />
        </div>
        <div v-if="settings.custom.on" :class="styles.field()">
          <AppTextarea
            :model-value="customDraft"
            :rows="2"
            :placeholder="messages.customPlaceholder"
            :aria-label="messages.custom"
            data-slot="automation-custom-text"
            @update:model-value="onCustomInput"
          />
        </div>
      </li>
    </ul>

    <template v-if="canRunNow" #footer>
      <AppButton
        color="primary"
        variant="soft"
        data-test-id="frame-automations-run"
        @click="runNow"
      >
        <template #leading><icon-hugeicons-play class="size-3" /></template>
        {{ messages.runNow }}
      </AppButton>
    </template>
  </AppDialog>
</template>
