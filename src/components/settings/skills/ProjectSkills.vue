<script setup lang="ts">
import { useSettingsMessages } from '@kalka/vue'

import { useProjectSkills } from '@/app/project/skills'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'

/** The skills kept in the folders of the open projects, each one press from where it is edited. */
const settings = useSettingsMessages()
const { projects, open } = useProjectSkills()

function told(skills: readonly string[] | null): string {
  if (!skills) return settings.value.projectSkillsNeedFolder
  return skills.map((skill) => `/${skill}`).join(', ') || settings.value.noOwnSkills
}
</script>

<template>
  <SettingsSection
    data-test-id="settings-project-skills"
    :heading="settings.projectSkills"
    :description="settings.projectSkillsDescription"
  >
    <SettingsGroup>
      <SettingsRow
        v-if="projects.length === 0"
        :label="settings.noOpenProject"
        :description="settings.noOpenProjectDescription"
      />
      <SettingsRow
        v-for="{ id, name, skills } in projects"
        :key="id"
        :label="name"
        :description="told(skills)"
      >
        <AppButton
          variant="outline"
          :aria-label="`${settings.openProjectSkills}: ${name}`"
          @click="open(id)"
        >
          {{ settings.openProjectSkills }}
        </AppButton>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
