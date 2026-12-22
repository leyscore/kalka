import { computed } from 'vue'

import { appPreferences, updateRecoveryEnabled } from '@/app/settings/preferences/store'

/** Whether recovery keeps snapshots of unsaved documents. */
export const recoveryEnabled = computed<boolean>(() => appPreferences.value.recovery.enabled)

export const setRecoveryEnabled: (enabled: boolean) => void = updateRecoveryEnabled
