import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

/** What the panel's variable pickers say; `create` words the row that makes a new variable. */
export function useVariablePickerTexts(
  create: (panels: ReturnType<typeof useI18n>['panels']['value']) => string
) {
  const { common, panels } = useI18n()
  return computed(() => ({
    triggerLabel: panels.value.applyVariable,
    detachLabel: panels.value.detachVariable,
    emptyLabel: panels.value.noVariablesFound,
    searchPlaceholder: common.value.search,
    createLabel: create(panels.value),
    createNamePlaceholder: panels.value.variableName,
    createSubmitLabel: panels.value.create
  }))
}
