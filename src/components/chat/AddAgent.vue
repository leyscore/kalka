<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'

import { useAgentsMessages, useAIMessages } from '@kalka/vue'

import { agentAccess, webAccess } from '@/app/ai/chat/preferences'
import { defaultTeamModel, freeAgentName, recruitAgent, teamModels } from '@/app/ai/chat/recruit'
import { maxAgents, maxTeam, teamOf } from '@/app/ai/chat/team'
import { getActiveEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import { useRightChoices } from '@/components/chat/rights/choices'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { slotClasses } from '@/components/ui/styles'
import { addAgentTheme } from '@/theme/chat/conversations'

/**
 * Adds an agent beside those of the document: what it should do, with which model and which
 * rights. The slot holds the button that opens it.
 */
const { side = 'bottom' } = defineProps<{ side?: 'top' | 'bottom' }>()
const emit = defineEmits<{ added: [name: string] }>()
defineSlots<{ default(): unknown }>()

const t = useAIMessages()
const words = useAgentsMessages()
const classes = slotClasses(addAgentTheme())
const surface = usePopoverUI({ content: classes.panel })
const fieldId = useId()
const rights = useRightChoices()

const open = ref(false)
const name = ref('')
const task = ref('')
const model = ref('')
const access = ref(agentAccess.value)
const web = ref(webAccess.value)
/** The agent is joining, which loads its model. */
const joining = ref(false)

const models = computed(() => teamModels().map(({ id, name: label }) => ({ value: id, label })))
/** Why nobody can be added now. */
const obstacle = computed(() => {
  if (!open.value) return null
  if (models.value.length === 0) return t.value.agentsNeedDirectModel
  const full = teamOf(getActiveEditorStore()).value.length >= maxTeam()
  return full ? t.value.agentsFull({ max: maxAgents(), name: name.value }) : null
})
const ready = computed(() => !joining.value && task.value.trim() !== '' && obstacle.value === null)

watch(open, (shown) => {
  if (!shown) return
  name.value = freeAgentName(getActiveEditorStore())
  model.value = defaultTeamModel() ?? ''
  access.value = agentAccess.value
  web.value = webAccess.value
})

async function start() {
  if (!ready.value) return
  joining.value = true
  const joined = await recruitAgent(
    getActiveEditorStore(),
    {
      name: name.value,
      task: task.value.trim(),
      modelId: model.value,
      access: access.value,
      web: web.value
    },
    () => toast.error(t.value.chatRequestFailed)
  ).finally(() => (joining.value = false))
  if ('error' in joined) {
    toast.error(t.value.agentsNeedDirectModel)
    return
  }
  task.value = ''
  open.value = false
  emit('added', joined.agent.name)
}
</script>

<template>
  <AppPopover
    v-model:open="open"
    align="end"
    :side="side"
    :surface="surface.content"
    :collision-padding="8"
    :aria-label="t.addAgent"
    data-test-id="add-agent"
  >
    <template #trigger><slot /></template>
    <form :class="classes.form" @submit.prevent="start">
      <div :class="classes.head">
        <span :class="classes.title">{{ t.addAgent }}</span>
        <span :class="classes.hint">{{ t.addAgentHint }}</span>
      </div>
      <div :class="classes.field">
        <label :for="fieldId" :class="classes.label">{{ t.addAgentTask }}</label>
        <AppTextarea
          :id="fieldId"
          v-model="task"
          :rows="2"
          :placeholder="t.addAgentTaskPlaceholder"
          data-test-id="add-agent-task"
          @keydown.enter.exact.prevent="start"
        />
      </div>
      <div :class="classes.rows">
        <div v-if="models.length" :class="classes.row">
          <span :class="classes.rowLabel">{{ words.modelLabel }}</span>
          <AppSelect
            v-model="model"
            :label="words.modelLabel"
            :options="models"
            :ui="{ trigger: classes.select }"
          />
        </div>
        <div :class="classes.row">
          <span :class="classes.rowLabel">{{ words.accessLabel }}</span>
          <AppSelect
            v-model="access"
            :label="words.accessLabel"
            :options="rights.access.value"
            :ui="{ trigger: classes.select }"
          />
        </div>
        <div :class="classes.row">
          <span :class="classes.rowLabel">{{ t.webHeading }}</span>
          <AppSelect
            v-model="web"
            :label="t.webHeading"
            :options="rights.web.value"
            :ui="{ trigger: classes.select }"
          />
        </div>
      </div>
      <p v-if="obstacle" role="status" :class="classes.obstacle">{{ obstacle }}</p>
      <div :class="classes.foot">
        <AppButton variant="soft" @click="open = false">{{ words.cancel }}</AppButton>
        <AppButton
          type="submit"
          variant="solid"
          color="primary"
          :disabled="!ready"
          data-test-id="add-agent-start"
        >
          {{ t.addAgentStart }}
        </AppButton>
      </div>
    </form>
  </AppPopover>
</template>
