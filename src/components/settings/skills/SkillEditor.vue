<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'

import { useI18n } from '@kalka/vue'

import { useSkillEditor } from '@/app/document/instructions/settings/editor'
import { useSettingsFormGuard } from '@/app/settings/navigation/use'
import SettingsField from '@/components/settings/form/SettingsField.vue'
import SettingsForm from '@/components/settings/form/SettingsForm.vue'
import SettingsTextField from '@/components/settings/form/SettingsTextField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import { settingsFields } from '@/theme/settings/form'

/** One of the person's own skills to write: its name and its instruction. */
const { name } = defineProps<{
  /** None for a new one. */
  name: string | null
}>()
const emit = defineEmits<{ done: [] }>()
const { common, settings } = useI18n()

const editor = useSkillEditor(name)
const { name: typed, text, problem, dirty } = editor
const busy = ref(false)
useSettingsFormGuard({ dirty, busy, cancel: () => emit('done') })

const nameError = computed(() => {
  if (problem.value === 'missing') return settings.value.requiredField
  return problem.value === 'taken' ? settings.value.skillNameTaken : undefined
})
const form = useTemplateRef('form')
const deleting = ref(false)

async function save(): Promise<void> {
  if (editor.save()) emit('done')
  else {
    await nextTick()
    await form.value?.focusInvalid()
  }
}

function remove(): void {
  editor.remove()
  emit('done')
}
</script>

<template>
  <SettingsForm ref="form" :busy="false" @save="save" @cancel="emit('done')">
    <div :class="settingsFields({ gap: 'wide' })" data-test-id="settings-skill-editor">
      <SettingsTextField
        v-model="typed"
        :label="settings.skillName"
        :hint="settings.skillNameHint"
        :error="nameError"
      />
      <SettingsField :label="settings.skillText" :hint="settings.skillTextHint">
        <template #default="{ control }">
          <AppTextarea
            :id="control.id"
            v-model="text"
            :rows="16"
            :aria-describedby="control['aria-describedby']"
          />
        </template>
      </SettingsField>
    </div>
    <template v-if="name !== null" #remove>
      <AppButton color="error" @click="deleting = true">{{ settings.deleteSkill }}</AppButton>
    </template>
  </SettingsForm>

  <AppConfirmationDialog
    v-model:open="deleting"
    tone="danger"
    :heading="settings.deleteSkill"
    :description="settings.deleteSkillDescription"
    :cancel-label="common.cancel"
    :confirm-label="settings.deleteSkill"
    @confirm="remove"
  />
</template>
