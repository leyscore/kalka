import type { useI18n } from '@kalka/vue'

export type UpdaterMessages = ReturnType<typeof useI18n>['updates']['value']

export type UpdateFailureStep = 'check' | 'download' | 'install' | 'restart'

const FAILURE_MESSAGES = {
  check: 'checkFailed',
  download: 'downloadFailed',
  install: 'installFailed',
  restart: 'restartFailed'
} as const satisfies Record<UpdateFailureStep, keyof UpdaterMessages>

/** How the updater says that a version has no manifest: it has no signed release yet. */
const NO_RELEASE = /valid release json/i

export function updateFailureText(
  messages: UpdaterMessages,
  step: UpdateFailureStep,
  error: string
): string {
  if (step === 'check' && NO_RELEASE.test(error)) return messages.unavailable
  return messages[FAILURE_MESSAGES[step]]({ error })
}
