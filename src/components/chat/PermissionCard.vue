<script setup lang="ts">
import { acpPermissionOptionTestId, useAIMessages, vTestId } from '@kalka/vue'

import { respondToPermission } from '@/app/ai/acp/permission'
import { slotClasses } from '@/components/ui/styles'
import { chatPermissionTheme } from '@/theme/chat/permission'

import { usePermissionRequest } from './usePermissionRequest'

/**
 * An agent asks before it runs a tool, inside its conversation: the canvas stays free to look at
 * before answering, where the dialog of the docked chat covers it.
 */
const t = useAIMessages()
const classes = slotClasses(chatPermissionTheme())
const { request, tool, answers, input } = usePermissionRequest()
</script>

<template>
  <section
    v-if="request"
    role="group"
    :aria-label="t.permissionRequestTitle"
    :class="classes.card"
    data-test-id="acp-permission-card"
  >
    <h3 :class="classes.cardTitle">
      <icon-hugeicons-square-lock-01 :class="classes.cardIcon" aria-hidden="true" />
      {{ t.permissionRequestTitle }}
    </h3>
    <p :class="classes.cardText">{{ t.permissionRequest({ tool }) }}</p>
    <pre v-if="input" :class="classes.input">{{ input }}</pre>
    <div :class="classes.cardAnswers">
      <button
        v-for="({ kind, name, optionId }, index) in answers.allow"
        :key="optionId"
        v-test-id="acpPermissionOptionTestId(kind)"
        type="button"
        :class="classes.cardAnswer"
        :data-first="index === 0 || undefined"
        @click="respondToPermission(optionId)"
      >
        {{ name }}
      </button>
      <button
        v-for="{ kind, name, optionId } in answers.reject"
        :key="optionId"
        v-test-id="acpPermissionOptionTestId(kind)"
        type="button"
        :class="classes.cardAnswer"
        @click="respondToPermission(optionId)"
      >
        {{ name }}
      </button>
    </div>
  </section>
</template>
