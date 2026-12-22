<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import { turnOffDesignCheckRule } from '@/app/settings/preferences/apply'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import PanelTabs from '@/components/ui/tabs/PanelTabs.vue'
import { designCheck } from '@/theme/design-check'
import { panelPage } from '@/theme/panel/page'

import DesignCheckRulesMenu from './DesignCheckRulesMenu.vue'
import IssueGroup from './IssueGroup.vue'
import SeverityFilters from './SeverityFilters.vue'
import { useDesignCheckPanel, type DesignCheckScope } from './useDesignCheckPanel'

const { active } = defineProps<{ active: boolean }>()

const messages = useDesignCheckMessages()
const styles = designCheck()
const shared = panelPage()
const list = useTemplateRef<HTMLElement>('list')

const {
  check,
  scope,
  visibleSeverities,
  counts,
  groups,
  emptyState,
  documentNote,
  loading,
  isGroupOpen,
  setGroupOpen,
  clearFilters,
  hoverRow
} = useDesignCheckPanel({ active: () => active, list })

const scopes = computed<{ value: DesignCheckScope; label: string }[]>(() => [
  { value: 'page', label: messages.value.scopePage },
  { value: 'selection', label: messages.value.scopeSelection },
  { value: 'document', label: messages.value.scopeDocument }
])

/** The safe fixes of every issue listed, which one press applies together. */
const fixes = computed(() => groups.value.flatMap((group) => group.fixes))
</script>

<template>
  <section data-test-id="design-check-panel" :aria-label="messages.tab" :class="styles.root()">
    <header :class="shared.header()">
      <h3 :class="shared.title()">{{ messages.tab }}</h3>
      <div :class="shared.actions()">
        <AppButton
          v-if="fixes.length > 1"
          size="xs"
          variant="soft"
          data-test-id="design-check-fix-all"
          @click="check.applyFixes(fixes)"
        >
          {{ messages.fixAll({ count: fixes.length }) }}
        </AppButton>
      </div>
    </header>
    <PanelTabs v-model="scope" :label="messages.scope" :tabs="scopes" />
    <div :class="styles.toolbar()">
      <SeverityFilters v-model="visibleSeverities" :counts="counts" />
      <DesignCheckRulesMenu />
    </div>

    <p v-if="documentNote" :class="styles.status()" data-test-id="design-check-document-note">
      {{ documentNote }}
    </p>
    <p v-if="loading" :class="styles.status()" role="status">{{ messages.checking }}</p>

    <AppPlaceholder
      v-else-if="emptyState"
      :label="emptyState.label"
      :description="emptyState.kind === 'filtered' ? undefined : emptyState.description"
      :fill="false"
      :ui="{ root: 'pt-10' }"
      data-test-id="design-check-empty"
    >
      <template #icon>
        <icon-hugeicons-circle-check
          v-if="emptyState.kind === 'clean'"
          class="size-4 text-success"
        />
        <icon-hugeicons-list-filter v-else-if="emptyState.kind === 'filtered'" class="size-4" />
        <icon-hugeicons-cursor-02 v-else class="size-4" />
      </template>
      <template v-if="emptyState.kind === 'filtered'" #action>
        <AppButton color="primary" size="xs" @click="clearFilters">
          {{ messages.clearFilters }}
        </AppButton>
      </template>
    </AppPlaceholder>

    <div v-else ref="list" :class="styles.list()" @mouseleave="hoverRow(null)">
      <IssueGroup
        v-for="group in groups"
        :key="group.ruleId"
        :group="group"
        :open="isGroupOpen(group)"
        @update:open="(open) => setGroupOpen(group.ruleId, open)"
        @open-row="(row) => void check.openIssue(row.issue)"
        @hover-row="hoverRow"
        @fix="(row) => row.action && check.applyFixes([row.action.request])"
        @fix-all="check.applyFixes(group.fixes)"
        @turn-off="turnOffDesignCheckRule(group.ruleId)"
      />
    </div>
  </section>
</template>
