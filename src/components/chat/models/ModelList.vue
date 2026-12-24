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
import { groupInOrder, searchOptions } from '@/components/ui/select/options'
import { slotClasses } from '@/components/ui/styles'
import { chatModelMenuTheme } from '@/theme/chat/profile'

import type { ModelLine } from './lines'

/** Models by who runs them, with a search over them. */
const { chosen, label, lines } = defineProps<{
  label: string
  lines: ModelLine[]
  /** The key of the line in use. */
  chosen?: string
}>()
/** Sent with the key of each line picked, the one in use included. */
const emit = defineEmits<{ choose: [key: string] }>()
const t = useAIMessages()
const classes = slotClasses(chatModelMenuTheme())
const query = ref('')
const groups = computed(() =>
  groupInOrder(searchOptions(lines, ['name', 'about', 'group'], query.value))
)

/** The list lets go of the line in use when it is picked again: it stays the one. */
function pick(key: AcceptableValue | undefined) {
  const picked = key ?? chosen
  if (typeof picked === 'string') emit('choose', picked)
}
</script>

<template>
  <ListboxRoot
    highlight-on-hover
    :model-value="chosen"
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
    <ListboxContent :aria-label="label" :class="classes.list">
      <p v-if="groups.length === 0" :class="classes.empty">{{ t.noModelFound }}</p>
      <ListboxGroup v-for="[group, members] in groups" :key="group">
        <ListboxGroupLabel v-if="group" :class="classes.heading">{{ group }}</ListboxGroupLabel>
        <ListboxItem
          v-for="line in members"
          :key="line.key"
          :value="line.key"
          :class="classes.model"
        >
          <ProviderLogo v-if="line.provider" :provider="line.provider" :class="classes.logo" />
          <span v-else :class="classes.logo" aria-hidden="true" />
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
            :data-chosen="line.key === chosen"
            aria-hidden="true"
          />
        </ListboxItem>
      </ListboxGroup>
    </ListboxContent>
  </ListboxRoot>
</template>
