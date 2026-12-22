import { expect, test } from 'bun:test'

import { devAutomationRoute } from '@/app/automation/bridge/portless-route'

test.each([
  ['', 7600, undefined, 'http://localhost:1420'],
  [' of the origin asked for', 7682, 'http://localhost:1482', 'http://localhost:1482']
])(
  'without Portless, the server has its own port and the page%s',
  (_, port, origin, corsOrigin) => {
    expect(devAutomationRoute(undefined, port, origin)).toEqual({
      corsOrigin,
      browserURL: `ws://127.0.0.1:${port}`,
      runtimeId: `localhost-${port}`,
      portlessServiceName: null
    })
  }
)

test.each([
  ['the main checkout', 'kalka.localhost', 'mcp.kalka.localhost', ''],
  ['a worktree', 'my-branch.kalka.localhost', 'my-branch.mcp.kalka.localhost', ''],
  ['a proxy on another port', 'chat.kalka.localhost', 'chat.mcp.kalka.localhost', ':1355']
])('with Portless, the server is a sibling of the app for %s', (_, app, server, port) => {
  expect(devAutomationRoute(`https://${app}${port}`, 7600)).toEqual({
    corsOrigin: `https://${app}${port}`,
    browserURL: `wss://${server}${port}`,
    runtimeId: server,
    portlessServiceName: 'mcp.kalka'
  })
})

test('an address that is not the app is refused', () => {
  const other = () => devAutomationRoute('https://other.localhost', 7600)
  expect(other).toThrow('Unexpected Kalka Portless URL')
})
