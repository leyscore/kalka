<script setup lang="ts">
import { RadioGroupIndicator, RadioGroupItem, RadioGroupRoot } from 'reka-ui'
import { computed, ref } from 'vue'

import { useAIMessages, useVersionsMessages } from '@kalka/vue'

import { agentAccess, webAccess } from '@/app/ai/chat/preferences'
import { designProviderID } from '@/app/ai/models'
import { versionCount } from '@/app/ai/versions/requests'
import { isVersionCount, MAX_VERSIONS } from '@/app/ai/versions/themes'
import { openSettings } from '@/app/settings/open'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatOptionsTheme } from '@/theme/chat/rights'

import { useRightChoices } from './choices'

/**
 * How the agent works on a request: what it does without asking, whether it goes online, and how
 * many versions it writes. One button under the field, which turns amber while it is held back.
 */
const { versions = false } = defineProps<{
  /** Whether several versions of the message can be asked for. */
  versions?: boolean
}>()

const t = useAIMessages()
const versionTexts = useVersionsMessages()
const classes = slotClasses(chatOptionsTheme())
const popover = usePopoverUI({ content: classes.content })
const open = ref(false)
const { access, web } = useRightChoices()

const chosenAccess = computed(() => access.value.find(({ value }) => value === agentAccess.value))
const chosenWeb = computed(() => web.value.find(({ value }) => value === webAccess.value))
/** Gemini CLI searches the web without asking and offers no way to stop it. */
const webDecided = computed(() => designProviderID.value !== 'acp:gemini-cli')
const restricted = computed(
  () => agentAccess.value === 'read' || (webDecided.value && webAccess.value === 'off')
)

function chooseAccess(value: unknown) {
  const choice = access.value.find((entry) => entry.value === value)
  if (choice) agentAccess.value = choice.value
}
function chooseWeb(value: string) {
  const choice = web.value.find((entry) => entry.value === value)
  if (choice) webAccess.value = choice.value
}

const counts = Array.from({ length: MAX_VERSIONS }, (_, index) => ({
  value: String(index + 1),
  label: String(index + 1)
}))
function chooseCount(value: string) {
  const count = Number(value)
  if (isVersionCount(count)) versionCount.value = count
}

function openAll() {
  open.value = false
  openSettings('agent')
}
</script>

<template>
  <AppPopover
    v-model:open="open"
    side="top"
    align="end"
    :offset="6"
    :collision-padding="8"
    :surface="popover.content"
    data-test-id="chat-options"
  >
    <template #trigger>
      <IconButton
        size="sm"
        :class="classes.trigger"
        :data-restricted="restricted"
        :label="`${t.agentOptions}: ${chosenAccess?.label}`"
        data-test-id="chat-options-trigger"
      >
        <icon-hugeicons-sliders-horizontal :class="classes.triggerIcon" />
      </IconButton>
    </template>
    <section :class="classes.section">
      <h3 :class="classes.heading">{{ t.accessHeading }}</h3>
      <RadioGroupRoot
        :class="classes.choices"
        :aria-label="t.accessHeading"
        :model-value="agentAccess"
        @update:model-value="chooseAccess"
      >
        <RadioGroupItem
          v-for="choice in access"
          :key="choice.value"
          :class="classes.choice"
          :data-test-id="`chat-access-${choice.value}`"
          :value="choice.value"
        >
          <component :is="choice.icon" :class="classes.icon" aria-hidden="true" />
          <span :class="classes.words">
            <span :class="classes.label">{{ choice.label }}</span>
            <span :class="classes.hint">{{ choice.hint }}</span>
          </span>
          <RadioGroupIndicator
            ><icon-hugeicons-tick-02 :class="classes.mark"
          /></RadioGroupIndicator>
        </RadioGroupItem>
      </RadioGroupRoot>
    </section>
    <section v-if="webDecided" :class="classes.section">
      <h3 :class="classes.heading">{{ t.webHeading }}</h3>
      <SegmentedControl
        size="lg"
        :label="t.webHeading"
        :model-value="webAccess"
        :options="web"
        :ui="{ root: classes.segments, item: 'flex-1' }"
        @update:model-value="chooseWeb"
      />
      <span :class="classes.hint">{{ chosenWeb?.hint }}</span>
    </section>
    <section v-if="versions" :class="classes.section">
      <h3 :class="classes.heading">{{ versionTexts.countLabel }}</h3>
      <SegmentedControl
        size="lg"
        :label="versionTexts.countLabel"
        :model-value="String(versionCount)"
        :options="counts"
        :ui="{ root: classes.segments, item: 'flex-1' }"
        @update:model-value="chooseCount"
      />
      <span :class="classes.hint">{{ versionTexts.countHint }}</span>
    </section>
    <div :class="classes.footer">
      <button
        type="button"
        :class="classes.more"
        data-test-id="chat-agent-settings"
        @click="openAll"
      >
        <icon-hugeicons-settings-01 class="size-4 shrink-0" aria-hidden="true" />
        {{ t.chatAllSettings }}
      </button>
    </div>
  </AppPopover>
</template>
