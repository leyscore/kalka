<script setup lang="ts">
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { computed, ref, watch } from 'vue'

import { randomHex } from '@kalka/scene-graph/random'
import { useAgentsMessages, useAIMessages } from '@kalka/vue'

import { aiModelSettings, resolveTeamModel } from '@/app/ai/models/store'
import { skipThisMorning } from '@/app/automatic-agents/day'
import {
  AGENT_ACCESS,
  AGENT_MOMENTS,
  AGENT_WEB,
  agentNameOf,
  agentsFor,
  automaticAgentCard,
  isNameTaken,
  MAX_NAME_LENGTH,
  MAX_TASK_LENGTH,
  removeAutomaticAgent,
  saveAutomaticAgent,
  type AgentAccess,
  type AgentMoment,
  type AutomaticAgent
} from '@/app/automatic-agents/settings'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialog from '@/components/ui/dialog/AppDialog.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { slotClasses } from '@/components/ui/styles'
import { automaticAgentCardTheme } from '@/theme/chat/conversations'

import { useExampleAgents } from './examples'

/**
 * Makes an automatic agent, or changes one: its name gives its face, then when it works, what it
 * does and whether it may draw. One for the window, opened with `openAutomaticAgentCard`.
 */
const t = useAgentsMessages()
const ai = useAIMessages()
const classes = slotClasses(automaticAgentCardTheme())

const agent = computed(() => automaticAgentCard.value?.agent ?? null)
const open = computed({
  get: () => automaticAgentCard.value !== null,
  set: (shown) => {
    if (!shown) automaticAgentCard.value = null
  }
})

const name = ref('')
const when = ref<AgentMoment>('ready')
const access = ref<AgentAccess>('look')
const task = ref('')
/** Nothing of its own: the model and the Internet access set for the others. */
const SHARED = 'shared'
const model = ref(SHARED)
const web = ref(SHARED)
watch(
  automaticAgentCard,
  (card) => {
    if (!card) return
    name.value = card.agent?.name ?? ''
    when.value = card.agent?.when ?? 'ready'
    access.value = card.agent?.access ?? 'look'
    task.value = card.agent?.task ?? ''
    const own = card.agent?.modelId
    model.value = own !== undefined && resolveTeamModel(own) ? own : SHARED
    web.value = card.agent?.web ?? SHARED
  },
  { immediate: true }
)

const presets = useExampleAgents()
function start(preset: Omit<AutomaticAgent, 'id'>) {
  name.value = preset.name
  task.value = preset.task
  when.value = preset.when
  access.value = preset.access
}

const moments = computed<Record<AgentMoment, { label: string; hint: string }>>(() => ({
  ready: { label: t.value.whenReady, hint: t.value.readyHint },
  request: { label: t.value.whenRequest, hint: t.value.requestHint },
  morning: { label: t.value.whenMorning, hint: t.value.morningHint }
}))
const rights = computed<Record<AgentAccess, { label: string; hint: string }>>(() => ({
  look: { label: t.value.accessLook, hint: t.value.lookHint },
  draw: { label: t.value.accessDraw, hint: t.value.drawHint }
}))
const models = computed(() => [
  { value: SHARED, label: t.value.modelAsSettings },
  ...aiModelSettings.value.models
    .filter(({ id }) => resolveTeamModel(id) !== null)
    .map(({ id, name: label }) => ({ value: id as string, label }))
])
const webChoices = computed(() => [
  { value: SHARED, label: t.value.webAsChat },
  { value: 'off', label: ai.value.webOff },
  { value: 'on', label: ai.value.webOn }
])
// Pressing the choice already made would clear it; it stays instead.
function setWhen(value: unknown) {
  when.value = AGENT_MOMENTS.find((moment) => moment === value) ?? when.value
}
function setAccess(value: unknown) {
  access.value = AGENT_ACCESS.find((right) => right === value) ?? access.value
}

/** The name as it will be kept, which is what the face is drawn from. */
const finalName = computed(() => agentNameOf(name.value))
const taken = computed(() => isNameTaken(finalName.value, agent.value?.id))
const complete = computed(
  () => finalName.value !== '' && !taken.value && task.value.trim().length > 0
)

function save() {
  if (!complete.value) return
  // Made in the day, it starts the next one rather than at once.
  if (when.value === 'morning' && agentsFor('morning').length === 0) skipThisMorning()
  saveAutomaticAgent({
    id: agent.value?.id ?? randomHex(8),
    name: finalName.value,
    when: when.value,
    access: access.value,
    modelId: model.value === SHARED ? undefined : model.value,
    web: AGENT_WEB.find((choice) => choice === web.value),
    task: task.value.trim()
  })
  open.value = false
}

function remove() {
  if (agent.value) removeAutomaticAgent(agent.value.id)
  open.value = false
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    size="sm"
    :heading="agent ? t.editTitle({ name: agent.name }) : t.newTitle"
    :close-label="t.cancel"
    data-test-id="automatic-agent-card"
  >
    <form id="automatic-agent-form" :class="classes.form" @submit.prevent="save">
      <div :class="classes.who">
        <span :class="classes.tile">
          <AgentCreature
            :seed="finalName || t.presetReviewer"
            :class="classes.creature"
            own-color
          />
        </span>
        <div :class="classes.identity">
          <AppInput
            v-model="name"
            autofocus
            :class="classes.name"
            :aria-label="t.nameLabel"
            :placeholder="t.namePlaceholder"
            :maxlength="MAX_NAME_LENGTH"
          />
          <span :class="classes.hint" :data-problem="taken || undefined" role="status">
            {{ taken ? t.nameTaken : t.nameHint }}
          </span>
        </div>
      </div>

      <div v-if="!agent" :class="classes.field">
        <span :class="classes.label">{{ t.startFrom }}</span>
        <div :class="classes.presets">
          <button
            v-for="preset in presets"
            :key="preset.name"
            type="button"
            :class="classes.preset"
            data-slot="agent-preset"
            @click="start(preset)"
          >
            <AgentCreature :seed="agentNameOf(preset.name)" class="size-6" own-color />
            <span :class="classes.presetName">{{ preset.name }}</span>
          </button>
        </div>
      </div>

      <div :class="classes.field">
        <span :class="classes.label">{{ t.whenLabel }}</span>
        <ToggleGroupRoot
          type="single"
          :model-value="when"
          :aria-label="t.whenLabel"
          :class="classes.chips"
          @update:model-value="setWhen"
        >
          <ToggleGroupItem
            v-for="moment in AGENT_MOMENTS"
            :key="moment"
            :value="moment"
            :class="classes.chip"
          >
            {{ moments[moment].label }}
          </ToggleGroupItem>
        </ToggleGroupRoot>
        <span :class="classes.hint">{{ moments[when].hint }}</span>
      </div>

      <div :class="classes.field">
        <span :class="classes.label">{{ t.taskLabel }}</span>
        <AppTextarea
          v-model="task"
          :rows="3"
          :maxlength="MAX_TASK_LENGTH"
          :aria-label="t.taskLabel"
          :placeholder="t.taskPlaceholder"
        />
      </div>

      <div :class="classes.field">
        <span :class="classes.label">{{ t.accessLabel }}</span>
        <ToggleGroupRoot
          type="single"
          :model-value="access"
          :aria-label="t.accessLabel"
          :class="classes.chips"
          @update:model-value="setAccess"
        >
          <ToggleGroupItem
            v-for="right in AGENT_ACCESS"
            :key="right"
            :value="right"
            :class="classes.chip"
          >
            {{ rights[right].label }}
          </ToggleGroupItem>
        </ToggleGroupRoot>
        <span :class="classes.hint">{{ rights[access].hint }}</span>
      </div>

      <div :class="classes.pair">
        <div :class="classes.field">
          <span :class="classes.label">{{ t.modelLabel }}</span>
          <AppSelect v-model="model" class="w-full" :label="t.modelLabel" :options="models" />
        </div>
        <div :class="classes.field">
          <span :class="classes.label">{{ ai.webHeading }}</span>
          <AppSelect v-model="web" class="w-full" :label="ai.webHeading" :options="webChoices" />
        </div>
      </div>
    </form>

    <template #footer>
      <AppButton
        v-if="agent"
        color="error"
        :class="classes.remove"
        data-test-id="automatic-agent-remove"
        @click="remove"
      >
        {{ t.remove }}
      </AppButton>
      <AppButton variant="soft" @click="open = false">{{ t.cancel }}</AppButton>
      <AppButton
        type="submit"
        form="automatic-agent-form"
        variant="solid"
        color="primary"
        :disabled="!complete"
      >
        {{ agent ? t.save : t.create }}
      </AppButton>
    </template>
  </AppDialog>
</template>
