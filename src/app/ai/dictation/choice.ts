import { computed } from 'vue'

import { appPreferences, editPreferences } from '@/app/settings/preferences/store'

/** What the person wants dictation to use, from Settings › Dictation. */
export const dictationChoice = computed({
  get: () => appPreferences.value.dictation.engine,
  set: (engine) =>
    editPreferences((draft) => {
      draft.dictation.engine = engine
    })
})
