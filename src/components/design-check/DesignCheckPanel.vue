<script setup lang="ts">
import { computed, reactive, useTemplateRef } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { LINT_SCOPES } from '@/app/editor/design-check/listing'
import { turnOffDesignCheckRule } from '@/app/settings/preferences/apply'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { designCheck as theme } from '@/theme/design-check'

import DesignCheckRulesMenu from './DesignCheckRulesMenu.vue'
import IssueGroup from './IssueGroup.vue'
import IssueListPlaceholder from './IssueListPlaceholder.vue'
import SeverityFilters from './SeverityFilters.vue'
import type { IssueListHost, RuleIssues } from './types'
import { useIssueLine } from './useIssueLine'
import { useIssueList } from './useIssueList'
import { useLayerWatch } from './useLayerWatch'
import { useIssueReveal, useLintSession } from './useLintSession'

/** The Lint tab: the design check's issues by rule, each leading to its layer and its fix. */
const { active } = defineProps<{ active: boolean }>()

const { designCheck } = useEditorStore()
const messages = useDesignCheckMessages()
const styles = theme()

const hidden = () => !active
const layer = useLayerWatch(hidden)
const { scope, severities, counts, rules, listing, note, show, showAll } = useIssueList({
  frozen: hidden,
  exists: (id) => layer(id) !== undefined
})
const { point } = useLintSession(() => active, scope)

/** Rules folded or unfolded by hand; the others show their issues unless they only suggest. */
const unfolded = reactive(new Map<string, boolean>())
const isUnfolded = ({ ruleId, severity }: RuleIssues) => unfolded.get(ruleId) ?? severity !== 'info'

const list = useTemplateRef<HTMLElement>('list')
useIssueReveal(list, ({ ruleId, severity }) => {
  show(severity)
  unfolded.set(ruleId, true)
})

const host: IssueListHost = {
  describe: useIssueLine(layer),
  open: (issue) => void designCheck.openIssue(issue),
  point,
  fix: designCheck.applyFixes,
  turnOff: turnOffDesignCheckRule
}

const scopes = computed(() => {
  const { scopePage, scopeSelection, scopeDocument } = messages.value
  const labels = { page: scopePage, selection: scopeSelection, document: scopeDocument }
  return LINT_SCOPES.map((value) => ({ value, label: labels[value] }))
})

function chooseScope(value: string) {
  scope.value = LINT_SCOPES.find((candidate) => candidate === value) ?? scope.value
}
</script>

<template>
  <section data-test-id="design-check-panel" :aria-label="messages.tab" :class="styles.root()">
    <div :class="styles.toolbar()">
      <SegmentedControl
        :model-value="scope"
        :label="messages.scope"
        :options="scopes"
        @update:model-value="chooseScope"
      />
      <div :class="styles.toolbarRow()">
        <SeverityFilters v-model="severities" :counts="counts" />
        <DesignCheckRulesMenu />
      </div>
    </div>

    <p v-if="note" data-test-id="design-check-document-note" :class="styles.status()">{{ note }}</p>

    <div v-if="listing === 'issues'" ref="list" :class="styles.list()" @mouseleave="point(null)">
      <IssueGroup
        v-for="rule in rules"
        :key="rule.ruleId"
        :rule="rule"
        :host="host"
        :open="isUnfolded(rule)"
        @update:open="unfolded.set(rule.ruleId, $event)"
      />
    </div>
    <p v-else-if="listing === 'checking'" role="status" :class="styles.status()">
      {{ messages.checking }}
    </p>
    <IssueListPlaceholder v-else :listing="listing" :scope="scope" @show-all="showAll" />
  </section>
</template>
