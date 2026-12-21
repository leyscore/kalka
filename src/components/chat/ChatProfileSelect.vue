<script setup lang="ts">
import { compact, partition } from 'es-toolkit/array'
import {
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectLabel,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectViewport
} from 'reka-ui'
import { computed, ref } from 'vue'

import { AI_PROVIDERS } from '@kalka/core/constants'
import { useAIMessages } from '@kalka/vue'

import {
  aiModelSettings,
  designModelProfile,
  designModelProfiles,
  isAgentModelProfile,
  modelConnection,
  setModelRoleAssignment,
  type AIModelProfile,
  type AIModelProfileId
} from '@/app/ai/models'
import { openSettings } from '@/app/settings/open'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { useSelectUI } from '@/components/ui/select/select'
import { slotClasses } from '@/components/ui/styles'
import { chatProfileTheme } from '@/theme/chat/profile'

/**
 * Who answers in this conversation, and the others to hand it to. `seed` and `color` draw the
 * creature of the agent that answers now.
 */
const { color, seed } = defineProps<{ seed: string; color: string }>()

const t = useAIMessages()
const classes = slotClasses(chatProfileTheme())
const { trigger, content, viewport, item } = classes
const select = useSelectUI({
  trigger,
  content,
  viewport,
  item,
  contentVariants: { padding: 'none' }
})
const open = ref(false)

const current = computed<AIModelProfileId>({
  get: () => aiModelSettings.value.assignments.design,
  set: (id) => setModelRoleAssignment('design', id)
})

/** Kalka's own agent runs on a model; a connected agent brings its own. */
function origin(profile: AIModelProfile): string {
  return isAgentModelProfile(profile) ? t.value.agentGroupConnected : t.value.agentGroupKalka
}

/** The model a profile runs on and who provides it, by the names the catalog gives them. */
function source(profile: AIModelProfile): string {
  const providerID = modelConnection(profile.connectionId)?.providerID
  const provider = AI_PROVIDERS.find(({ id }) => id === providerID)
  const model = profile.customModelID || profile.modelID
  const known = provider?.models.find(({ id }) => id === model)
  return compact([known?.name || model, provider?.name ?? providerID]).join(', ')
}

const groups = computed(() => {
  const [connected, kalka] = partition(designModelProfiles(), isAgentModelProfile)
  return [kalka, connected].flatMap((profiles) => {
    const [first] = profiles
    if (!first) return []
    const entries = profiles.map((profile) => ({
      id: profile.id,
      name: profile.name,
      source: source(profile),
      sees: profile.capabilities.includes('vision')
    }))
    return [{ label: origin(first), entries }]
  })
})

function manage() {
  open.value = false
  openSettings('ai')
}
</script>

<template>
  <SelectRoot v-model="current" v-model:open="open">
    <SelectTrigger
      data-test-id="chat-profile-selector"
      :class="select.trigger"
      :aria-label="t.selectDesignModel"
    >
      <span :class="classes.triggerTile">
        <AgentCreature :seed="seed" :class="classes.triggerCreature" :style="{ color }" />
      </span>
      <span :class="classes.triggerName">{{ designModelProfile?.name }}</span>
      <span :class="classes.triggerMeta">
        {{ designModelProfile ? origin(designModelProfile) : '' }}
      </span>
      <icon-hugeicons-chevron-down :class="classes.triggerChevron" />
    </SelectTrigger>
    <SelectPortal>
      <SelectContent
        :class="select.content"
        :collision-padding="8"
        :side-offset="4"
        align="start"
        position="popper"
        side="top"
      >
        <SelectViewport :class="select.viewport">
          <SelectGroup v-for="group in groups" :key="group.label">
            <SelectLabel :class="classes.groupLabel">{{ group.label }}</SelectLabel>
            <SelectItem
              v-for="entry in group.entries"
              :key="entry.id"
              :class="select.item"
              :text-value="`${entry.name} ${entry.source}`"
              :value="entry.id"
            >
              <SelectItemIndicator :class="classes.indicator">
                <icon-hugeicons-check :class="classes.indicatorIcon" />
              </SelectItemIndicator>
              <!-- Keeps the column of the check mark where there is none. -->
              <span v-if="entry.id !== current" :class="classes.indicator" />
              <SelectItemText as-child>
                <span class="contents">
                  <span :class="classes.text">
                    <span :class="classes.name">{{ entry.name }}</span>
                    <span :class="classes.metadata">{{ entry.source }}</span>
                  </span>
                  <span
                    :class="classes.sees"
                    :aria-label="entry.sees ? 'Supports image input' : undefined"
                  >
                    <icon-hugeicons-eye
                      v-if="entry.sees"
                      :class="classes.seesIcon"
                      aria-hidden="true"
                    />
                  </span>
                </span>
              </SelectItemText>
            </SelectItem>
          </SelectGroup>
          <AppButton :class="classes.manage" @click="manage">
            <template #leading><icon-hugeicons-settings-01 :class="classes.manageIcon" /></template>
            {{ t.manageModelsAndRoles }}
          </AppButton>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
