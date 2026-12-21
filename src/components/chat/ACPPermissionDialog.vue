<script setup lang="ts">
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle
} from 'reka-ui'
import { computed } from 'vue'

import { acpPermissionOptionTestId, useAIMessages, vTestId } from '@kalka/vue'

import {
  currentPermission,
  rejectCurrentPermission,
  respondToPermission
} from '@/app/ai/acp/permission'
import { AppAlertDialogRoot } from '@/components/ui/dialog'
import { slotClasses } from '@/components/ui/styles'
import { chatPermissionTheme } from '@/theme/chat/permission'

/** An agent asks before it runs a tool, with the answers it accepts. Leaving it says no. */
const t = useAIMessages()
const classes = slotClasses(chatPermissionTheme())

const request = computed(() => currentPermission.value?.request)
const tool = computed(() => request.value?.toolCall.title ?? t.value.unknownTool)
const answers = computed(() => {
  const offered = request.value?.options ?? []
  return {
    allow: offered.filter(({ kind }) => kind.startsWith('allow')),
    reject: offered.filter(({ kind }) => kind.startsWith('reject'))
  }
})
/** What the tool would run with; an input that cannot be written as JSON shows as text. */
const input = computed(() => {
  const raw = request.value?.toolCall.rawInput
  if (!raw) return ''
  try {
    return JSON.stringify(raw, null, 2)
  } catch {
    return String(raw)
  }
})
</script>

<template>
  <AppAlertDialogRoot
    data-test-id="acp-permission-dialog"
    :open="request !== undefined"
    :ui="{ overlay: classes.overlay, content: classes.content }"
    @escape-key-down="rejectCurrentPermission()"
    @overlay-click="rejectCurrentPermission()"
  >
    <AlertDialogTitle :class="classes.title">{{ t.permissionRequestTitle }}</AlertDialogTitle>
    <AlertDialogDescription :class="classes.description">
      {{ t.permissionRequest({ tool }) }}
    </AlertDialogDescription>
    <pre v-if="input" :class="classes.input">{{ input }}</pre>
    <div :class="classes.answers">
      <AlertDialogAction
        v-for="{ kind, name, optionId } in answers.allow"
        :key="optionId"
        v-test-id="acpPermissionOptionTestId(kind)"
        :class="classes.allow"
        @click="respondToPermission(optionId)"
      >
        {{ name }}
      </AlertDialogAction>
      <AlertDialogCancel
        v-for="{ kind, name, optionId } in answers.reject"
        :key="optionId"
        v-test-id="acpPermissionOptionTestId(kind)"
        :class="classes.reject"
        @click="respondToPermission(optionId)"
      >
        {{ name }}
      </AlertDialogCancel>
    </div>
  </AppAlertDialogRoot>
</template>
