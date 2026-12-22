import { expect, test } from 'bun:test'

import type { useAIMessages } from '@kalka/vue'

import { submissionNotice } from '@/components/chat/panel/submissionNotice'

import { asDouble } from '#tests/helpers/doubles'

/** Messages that read as their own keys. */
const t = asDouble<ReturnType<typeof useAIMessages>['value']>(
  new Proxy({}, { get: (_, key) => String(key) })
)
const remedies = { openSettings: () => undefined, openSetup: () => undefined }

test('an agent that lacks something names it and offers the guided setup', () => {
  const action = { label: 'aiSetupRun', run: remedies.openSetup }
  expect(submissionNotice('mcp-outdated', t, remedies)).toEqual({ text: 'chatMCPOutdated', action })
  expect(submissionNotice('pi-sign-in', t, remedies)).toEqual({ text: 'chatPiSignIn', action })
})

test('images no model can read lead to Settings', () => {
  expect(submissionNotice('no-vision-model', t, remedies)).toEqual({
    text: 'visionModelUnavailable',
    action: { label: 'openProviderSettingsAction', run: remedies.openSettings }
  })
})

test('any other failure is only told', () => {
  expect(submissionNotice('request-failed', t, remedies)).toEqual({ text: 'chatRequestFailed' })
})
