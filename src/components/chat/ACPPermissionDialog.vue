<script setup lang="ts">
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle
} from 'reka-ui'

import { acpPermissionOptionTestId, useAIMessages, vTestId } from '@kalka/vue'

import { rejectCurrentPermission, respondToPermission } from '@/app/ai/acp/permission'
import { AppAlertDialogRoot } from '@/components/ui/dialog'
import { slotClasses } from '@/components/ui/styles'
import { chatPermissionTheme } from '@/theme/chat/permission'

import { usePermissionRequest } from './usePermissionRequest'

/** An agent asks before it runs a tool, with the answers it accepts. Leaving it says no. */
const t = useAIMessages()
const classes = slotClasses(chatPermissionTheme())

const { request, tool, answers, input } = usePermissionRequest()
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
