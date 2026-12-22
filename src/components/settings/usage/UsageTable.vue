<script setup lang="ts">
import { useDiagnosticsMessages } from '@kalka/vue'

import type { UsageTotals } from '@/app/usage/summarize'
import { usageTable } from '@/theme/settings/usage'

import { useUsageFormat } from './useUsageFormat'

/** Who used what, the largest first: models, or conversations. */
const { rows, subject } = defineProps<{
  /** What the first column names. */
  subject: string
  rows: readonly (UsageTotals & { key: string; name: string; hint?: string; share: number })[]
}>()
const t = useDiagnosticsMessages()
const format = useUsageFormat()
const ui = usageTable()
</script>

<template>
  <div :class="ui.root()">
    <table :class="ui.table()">
      <thead>
        <tr>
          <th scope="col" :class="ui.head()">{{ subject }}</th>
          <th scope="col" :class="ui.head()">{{ t.usageShare }}</th>
          <th scope="col" :class="ui.head()">{{ t.usageTokens }}</th>
          <th scope="col" :class="ui.head()">{{ t.usageCacheShort }}</th>
          <th scope="col" :class="ui.head()">{{ t.usageReplies }}</th>
          <th scope="col" :class="ui.head()">{{ t.usageCostShort }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key" :class="ui.row()">
          <th scope="row" :class="ui.subject()">
            <span :class="ui.name()">{{ row.name }}</span>
            <span v-if="row.hint" :class="ui.hint()">{{ row.hint }}</span>
          </th>
          <td :class="ui.number()">
            <span :class="ui.share()">
              <span :class="ui.track()" aria-hidden="true">
                <span :class="ui.fill()" :style="{ width: `${row.share * 100}%` }" />
              </span>
              <span :class="ui.percent()">{{ format.share(row.share) }}</span>
            </span>
          </td>
          <td :class="ui.number()">{{ format.tokens(row.tokens) }}</td>
          <td :class="ui.number()">
            <template v-if="row.cached !== null">{{ format.share(row.cached) }}</template>
            <span v-else :class="ui.unknown()">{{ t.usageNotReported }}</span>
          </td>
          <td :class="ui.number()">{{ format.count(row.replies) }}</td>
          <td :class="ui.number()">
            <template v-if="row.cost !== null">{{ format.cost(row.cost) }}</template>
            <span v-else :class="ui.unknown()">{{ t.usageNotReported }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
