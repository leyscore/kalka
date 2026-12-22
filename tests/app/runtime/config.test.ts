import { expect, test } from 'bun:test'

import { parseAppRuntimeConfig } from '@/app/runtime/config'

const USUAL = {
  test: false,
  navigationBenchmark: false,
  recentFiles: false,
  showChrome: true,
  showRulers: true,
  collaborationTransport: 'default',
  collaborationRelayURL: null
}

test.each([
  ['', {}],
  ['?theme=dark&collabTransport=carrier-pigeon', {}],
  ['?test', { test: true }],
  ['?navigation-benchmark', { navigationBenchmark: true }],
  ['?recent-files', { recentFiles: true }],
  ['?no-chrome&no-rulers', { showChrome: false, showRulers: false }],
  [
    '?collabTransport=test&collabRelay=ws%3A%2F%2Flocalhost%3A4000',
    { collaborationTransport: 'test', collaborationRelayURL: 'ws://localhost:4000' }
  ]
])('the address %p changes %p', (search, changes) => {
  expect(parseAppRuntimeConfig(search)).toEqual({ ...USUAL, ...changes } as never)
})
