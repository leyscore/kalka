<script setup lang="ts">
import { modelProviderName } from '@/app/ai/models/provider-name'
import type { OnboardingAccess } from '@/app/ai/models/settings/onboarding/plan'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import AppCheckboxCard from '@/components/ui/toggle/AppCheckboxCard.vue'

/** A card to tick for each of these ways in to a model. */
const { ways, label, description } = defineProps<{
  ways: readonly OnboardingAccess[]
  /** For a lone card, words that say more than the provider's name. */
  label?: string
  description?: string
}>()
const access = defineModel<OnboardingAccess[]>({ required: true })

function tick(way: OnboardingAccess, ticked: boolean): void {
  const others = access.value.filter((candidate) => candidate !== way)
  access.value = ticked ? [...others, way] : others
}
</script>

<template>
  <AppCheckboxCard
    v-for="way in ways"
    :key="way"
    :label="label ?? modelProviderName(way)"
    :description="description"
    :model-value="access.includes(way)"
    @update:model-value="tick(way, $event)"
  >
    <template #icon><ProviderLogo :provider="way" /></template>
  </AppCheckboxCard>
</template>
