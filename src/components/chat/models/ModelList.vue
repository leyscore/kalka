<script setup lang="ts">
import {
  ListboxContent,
  ListboxFilter,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxRoot,
  type AcceptableValue
} from 'reka-ui'
import { computed, ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatModelMenuTheme } from '@/theme/chat/profile'

import { useAnswerers } from './useAnswerers'

/** The models that can answer, by who runs them, with a search over them. */
const t = useAIMessages()
const classes = slotClasses(chatModelMenuTheme())
const { choose, current, groupsFor } = useAnswerers()
const query = ref('')
const groups = computed(() => groupsFor(query.value))

function pick(key: AcceptableValue) {
  const picked = groups.value.flatMap(([, lines]) => lines).find((line) => line.key === key)
  if (picked) choose(picked)
}
</script>

<template>
  <ListboxRoot
    highlight-on-hover
    :model-value="current?.key"
    :class="classes.models"
    @update:model-value="pick"
  >
    <div :class="classes.search">
      <icon-hugeicons-search-01 :class="classes.searchIcon" aria-hidden="true" />
      <ListboxFilter
        v-model="query"
        auto-focus
        :aria-label="t.searchModels"
        :placeholder="t.searchModels"
        :class="classes.input"
      />
    </div>
    <ListboxContent :aria-label="t.selectDesignModel" :class="classes.list">
      <p v-if="groups.length === 0" :class="classes.empty">{{ t.noModelFound }}</p>
      <ListboxGroup v-for="[group, lines] in groups" :key="group">
        <ListboxGroupLabel :class="classes.heading">{{ group }}</ListboxGroupLabel>
        <ListboxItem v-for="line in lines" :key="line.key" :value="line.key" :class="classes.model">
          <ProviderLogo :provider="line.provider" :class="classes.logo" />
          <span :class="classes.words">
            <span :class="classes.name">{{ line.name }}</span>
            <span v-if="line.about" :class="classes.about">{{ line.about }}</span>
          </span>
          <span v-if="line.context" :class="classes.context">{{ line.context }}</span>
          <span v-if="line.sees" role="img" aria-label="Supports image input" :class="classes.sees">
            <icon-hugeicons-eye :class="classes.seesIcon" aria-hidden="true" />
          </span>
          <icon-hugeicons-check
            :class="classes.check"
            :data-chosen="line.key === current?.key"
            aria-hidden="true"
          />
        </ListboxItem>
      </ListboxGroup>
    </ListboxContent>
  </ListboxRoot>
</template>
