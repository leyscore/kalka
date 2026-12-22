<script setup lang="ts">
import { computed, ref } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { designCheck } from '@/theme/design-check'

import IssueRow from './IssueRow.vue'
import RuleMenu from './RuleMenu.vue'
import type { IssueListHost, RuleIssues } from './types'

/** A rule can find thousands of issues: the list starts short and grows in larger steps. */
const FIRST_ROWS = 50
const MORE_ROWS = 200

/** One rule of the Lint panel: its name, what fixes or silences it, and its issues. */
const { rule, host } = defineProps<{ rule: RuleIssues; host: IssueListHost }>()
const open = defineModel<boolean>('open', { default: true })

const messages = useDesignCheckMessages()
const styles = designCheck()
const parts = {
  root: styles.group(),
  header: styles.groupHeader(),
  trigger: styles.groupTrigger(),
  icon: styles.chevron(),
  label: styles.groupLabel(),
  actions: styles.groupActions()
}

// The header's buttons show on hover; an open menu keeps them there.
const menuOpen = ref(false)
const shown = ref(FIRST_ROWS)
const left = computed(() => rule.issues.length - shown.value)

/** Fixes that only bind variables say so, as nothing moves on the canvas. */
const fixLabel = computed(() => {
  const { bindAll, fixAll } = messages.value
  const label = rule.fixes.every(({ fix }) => fix.kind === 'bind-variable') ? bindAll : fixAll
  return label({ count: rule.fixes.length })
})
</script>

<template>
  <AppCollapsible
    v-model:open="open"
    :data-rule-id="rule.ruleId"
    :data-menu-open="menuOpen ? '' : undefined"
    :ui="parts"
  >
    <template #label>
      <SeverityIcon :severity="rule.severity" />
      <Tip side="left" :label="rule.help ?? undefined">
        <span :class="styles.groupTitle()">{{ rule.title }}</span>
      </Tip>
      <span :class="styles.groupCount()">{{ rule.issues.length }}</span>
    </template>
    <template #actions>
      <AppButton
        v-if="rule.fixes.length > 1"
        color="primary"
        size="xs"
        @click="host.fix(rule.fixes)"
      >
        {{ fixLabel }}
      </AppButton>
      <RuleMenu v-model:open="menuOpen" @turn-off="host.turnOff(rule.ruleId)" />
    </template>

    <ul :class="styles.rows()">
      <IssueRow
        v-for="issue in rule.issues.slice(0, shown)"
        :key="issue.id"
        :issue="issue"
        :host="host"
      />
    </ul>
    <AppButton
      v-if="left > 0"
      color="primary"
      size="xs"
      :class="styles.more()"
      @click="shown += MORE_ROWS"
    >
      {{ messages.showMore({ count: left }) }}
    </AppButton>
  </AppCollapsible>
</template>
