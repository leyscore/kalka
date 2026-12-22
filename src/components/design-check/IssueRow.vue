<script setup lang="ts">
import { computed } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import type { DesignIssue } from '@/app/editor/design-check/issues'
import Tip from '@/components/ui/overlay/Tip.vue'
import { designCheck } from '@/theme/design-check'
import { panelPage } from '@/theme/panel/page'

import IssueSwatch from './IssueSwatch.vue'
import type { IssueListHost } from './types'

const { issue, host } = defineProps<{ issue: DesignIssue; host: IssueListHost }>()

const messages = useDesignCheckMessages()
const styles = designCheck()
const shared = panelPage()
const line = computed(() => host.describe(issue))

/** An attribute that is there or not, as the theme's `data-*` variants read them. */
const flag = (on: boolean) => (on ? '' : undefined)
</script>

<template>
  <!-- A button cannot hold another, so the fix sits beside the row rather than in it. -->
  <li
    :class="styles.rowItem()"
    @mouseenter="host.point(issue)"
    @mouseleave="host.point(null)"
    @focusin="host.point(issue)"
    @focusout="host.point(null)"
  >
    <button
      type="button"
      :data-issue-id="issue.id"
      :data-node-id="issue.nodeId"
      :data-selected="flag(line.selected)"
      :data-missing="flag(line.missing)"
      :aria-current="line.selected ? 'true' : undefined"
      :class="styles.row()"
      @click="host.open(issue)"
    >
      <component :is="line.icon" aria-hidden="true" :class="styles.rowIcon()" />
      <span :class="styles.rowText()">
        <span :class="styles.rowName()">{{
          line.missing ? messages.missingLayer : line.layer
        }}</span>
        <span :class="styles.rowDetail()">
          <IssueSwatch v-if="line.swatch" :swatch="line.swatch" />
          <span v-if="line.detail" :class="styles.rowDetailText()">{{ line.detail }}</span>
          <span v-if="line.hidden" :class="styles.rowTag()">{{ messages.hiddenLayer }}</span>
          <span v-if="line.page" data-slot="page" :class="styles.rowTag()">{{ line.page }}</span>
        </span>
      </span>
    </button>
    <Tip v-if="line.action" as-child :label="line.action.label">
      <button
        type="button"
        :class="[shared.action(), styles.rowAction()]"
        @click="host.fix([line.action.request])"
      >
        {{ line.action.label }}
      </button>
    </Tip>
  </li>
</template>
