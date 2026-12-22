<script setup lang="ts">
import { computed, ref } from 'vue'

import { useSettingsMessages } from '@kalka/vue'

import { setSkillEnabled, skillLibrary } from '@/app/document/instructions/library'
import { BUILT_IN_SKILLS } from '@/app/document/instructions/starter-skills'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import SettingsSwitch from '@/components/settings/layout/SettingsSwitch.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { settingsFill, settingsParts } from '@/theme/settings/layout'

import SkillEditor from './SkillEditor.vue'

/** Settings › Skills: the person's own, which they write here, and those Kalka comes with. */
const settings = useSettingsMessages()
/** The skill being written; null for a new one, undefined while the list shows. */
const editing = ref<string | null>()

const own = computed(() => Object.keys(skillLibrary.value.own).toSorted())
const purposes = computed<Record<string, string>>(() => ({
  direction: settings.value.skillDirection,
  'design-system': settings.value.skillDesignSystem,
  'landing-page': settings.value.skillLandingPage,
  copy: settings.value.skillCopy,
  critique: settings.value.skillCritique,
  responsive: settings.value.skillResponsive,
  polish: settings.value.skillPolish,
  'anti-slop': settings.value.skillAntiSlop
}))
const kalka = computed(() =>
  Object.keys(BUILT_IN_SKILLS).map((name) => {
    const replaced = own.value.includes(name)
    return {
      name,
      replaced,
      on: !replaced && !skillLibrary.value.disabled.includes(name),
      description: replaced ? settings.value.skillReplaced : purposes.value[name]
    }
  })
)
</script>

<template>
  <div :class="settingsFill" data-test-id="settings-skills-panel">
    <SkillEditor
      v-if="editing !== undefined"
      :key="editing ?? ''"
      :name="editing"
      @done="editing = undefined"
    />
    <SettingsPage v-else>
      <div :class="settingsParts()">
        <SettingsSection data-test-id="settings-own-skills">
          <template #title>{{ settings.ownSkills }}</template>
          <template #description>{{ settings.ownSkillsDescription }}</template>
          <template #actions>
            <AppButton variant="outline" data-test-id="settings-new-skill" @click="editing = null">
              <template #leading><icon-hugeicons-plus class="size-3" /></template>
              {{ settings.newSkill }}
            </AppButton>
          </template>
          <SettingsGroup>
            <SettingsRow
              v-if="own.length === 0"
              :label="settings.noOwnSkills"
              :description="settings.noOwnSkillsDescription"
            />
            <SettingsRow v-for="name in own" :key="name" :label="`/${name}`">
              <AppButton
                variant="outline"
                :aria-label="`${settings.edit}: /${name}`"
                @click="editing = name"
              >
                {{ settings.edit }}
              </AppButton>
            </SettingsRow>
          </SettingsGroup>
        </SettingsSection>
        <SettingsSection data-test-id="settings-kalka-skills">
          <template #title>{{ settings.kalkaSkills }}</template>
          <template #description>{{ settings.kalkaSkillsDescription }}</template>
          <SettingsGroup>
            <SettingsSwitch
              v-for="skill in kalka"
              :key="skill.name"
              :model-value="skill.on"
              :disabled="skill.replaced"
              :label="`/${skill.name}`"
              :description="skill.description"
              @update:model-value="setSkillEnabled(skill.name, $event)"
            />
          </SettingsGroup>
        </SettingsSection>
        <SettingsSection>
          <template #title>{{ settings.projectSkills }}</template>
          <template #description>{{ settings.projectSkillsDescription }}</template>
        </SettingsSection>
      </div>
    </SettingsPage>
  </div>
</template>
