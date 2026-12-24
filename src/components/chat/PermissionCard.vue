<script setup lang="ts">
import { acpPermissionOptionTestId, vTestId } from '@kalka/vue'

import { respondToPermission } from '@/app/ai/acp/permission'
import { slotClasses } from '@/components/ui/styles'
import { chatPermissionTheme } from '@/theme/chat/permission'

import { usePermissionRequest } from './usePermissionRequest'

/**
 * An agent asks before it does something, inside its conversation: what it wants, exactly with
 * what, and the answers. The canvas stays free to look at before answering.
 */
const classes = slotClasses(chatPermissionTheme())
const { question, answers } = usePermissionRequest()
</script>

<template>
  <section
    v-if="question"
    role="group"
    :aria-label="question.title"
    :class="classes.card"
    data-test-id="acp-permission-card"
  >
    <h3 :class="classes.title">
      <component :is="question.icon" :class="classes.icon" aria-hidden="true" />
      <span :class="classes.name">{{ question.title }}</span>
    </h3>
    <pre v-if="question.subject" :class="classes.subject">{{ question.subject }}</pre>
    <p v-if="question.reason" :class="classes.reason">{{ question.reason }}</p>
    <div :class="classes.answers">
      <button
        v-for="({ kind, label, optionId }, index) in answers"
        :key="optionId"
        v-test-id="acpPermissionOptionTestId(kind)"
        type="button"
        :class="classes.answer"
        :data-first="(index === 0 && kind.startsWith('allow')) || undefined"
        @click="respondToPermission(optionId)"
      >
        {{ label }}
      </button>
    </div>
  </section>
</template>
