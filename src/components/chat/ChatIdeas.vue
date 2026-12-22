<script setup lang="ts">
import { useAIMessages } from '@kalka/vue'

import { slotClasses } from '@/components/ui/styles'
import { chatIdeasTheme } from '@/theme/chat/ideas'

import { useScreenIdeas } from './useScreenIdeas'

/**
 * How a conversation begins: what to change in the screen in view, with what is asked for most
 * one click away. A page without a screen asks what to design. The slot ends the list.
 */
const t = useAIMessages()
const classes = slotClasses(chatIdeasTheme())
const { ideas, screen } = useScreenIdeas()
</script>

<template>
  <div :class="classes.root" data-slot="chat-ideas">
    <h2 :class="classes.heading">
      {{ screen ? t.selectionAsk({ name: screen.name }) : t.ideasBlank }}
    </h2>
    <div v-if="ideas.length" :class="classes.list">
      <button
        v-for="{ icon, label, run } in ideas"
        :key="label"
        type="button"
        :class="classes.idea"
        @click="run"
      >
        <component :is="icon" :class="classes.icon" aria-hidden="true" />
        {{ label }}
      </button>
    </div>
    <slot />
  </div>
</template>
