import { expect, test } from 'bun:test'
import { dirname, sep } from 'node:path'

import { platformDir } from '../src/transport/paths'
import { testSocketPath } from './helpers/http'

test.skipIf(process.platform === 'win32')(
  'each test server gets a socket of its own, away from the one a running Kalka holds',
  () => {
    const sockets = [testSocketPath(), testSocketPath()]
    expect(new Set(sockets).size).toBe(2)
    for (const socket of sockets) {
      expect(`${dirname(String(socket))}${sep}`).not.toStartWith(`${platformDir()}${sep}`)
    }
  }
)
