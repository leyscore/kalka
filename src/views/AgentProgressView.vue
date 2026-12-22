<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { onScopeDispose, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import {
  FLOAT_CALL,
  readDesktopRunStatus,
  STATUS_EVENT,
  type DesktopRunStatus
} from '@/app/ai/chat/progress/desktop'
import { call, native } from '@/app/platform/tauri/bridge'
import { pageMotion } from '@/app/shell/motion'
import { useAppTheme } from '@/app/shell/theme'
import IconButton from '@/components/ui/button/IconButton.vue'
import { agentWidgetTheme } from '@/theme/chat/progress'

const { ai, locale } = useI18n()
useHead({ title: 'Kalka', htmlAttrs: { lang: locale, 'data-motion': pageMotion } })
useAppTheme()

const ui = agentWidgetTheme()
const status = ref<DesktopRunStatus | null>(null)

const off = native().on(STATUS_EVENT, (value) => {
  status.value = readDesktopRunStatus(value)
})
onScopeDispose(off)
void (async () => {
  const value = await call('agentStatus.current')
  status.value ??= readDesktopRunStatus(value)
})()

const open = () => void call('agentStatus.open')
const stop = () => void call('agentStatus.stop')
const close = () => void call(FLOAT_CALL, false)
</script>

<template>
  <main v-if="status" :class="ui.root()" data-test-id="agent-progress-widget">
    <div :class="ui.head()">
      <span :class="ui.star()" aria-hidden="true" />
      <span :class="ui.title()">
        {{ status.title }}
        <span v-if="status.detail" :class="ui.detail()">{{ status.detail }}</span>
      </span>
      <span :class="ui.clock()" :data-soon="status.soon">{{ status.clock }}</span>
    </div>
    <div :class="ui.foot()">
      <span v-if="status.fraction !== null" :class="ui.bar()" aria-hidden="true">
        <span :class="ui.fill()" :style="{ width: `${Math.round(status.fraction * 100)}%` }" />
      </span>
      <span :class="ui.facts()">
        <template v-if="status.sections">
          {{ status.sections }}
          <span v-if="status.remaining" :class="ui.remaining()">{{ status.remaining }}</span>
        </template>
        <template v-else>{{ status.tokens }}</template>
      </span>
    </div>
    <div :class="ui.actions()">
      <IconButton
        :label="status.menu.open"
        side="bottom"
        :class="ui.action()"
        data-test-id="agent-progress-open"
        @click="open"
      >
        <icon-hugeicons-arrow-up-right-01 aria-hidden="true" />
      </IconButton>
      <IconButton
        :label="ai.stopGenerating"
        side="bottom"
        :class="ui.action()"
        data-test-id="agent-progress-stop"
        @click="stop"
      >
        <icon-hugeicons-stop aria-hidden="true" />
      </IconButton>
      <IconButton
        :label="status.menu.unfloat"
        side="bottom"
        :class="ui.action()"
        data-test-id="agent-progress-close"
        @click="close"
      >
        <icon-hugeicons-cancel-01 aria-hidden="true" />
      </IconButton>
    </div>
  </main>
</template>
