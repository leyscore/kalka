import { expect, mock, test } from 'bun:test'
import { Readable } from 'node:stream'

import { configurationEndpoint } from '@/app/automation/bridge/vite-plugin'
import {
  parseDevMCPConfiguration,
  type DevMCPConfiguration
} from '@/app/automation/mcp/dev-control'
import { readConfiguration, RefusedRequestError } from '@/app/automation/mcp/dev-request'

import { asDouble } from '#tests/helpers/doubles'

const given = (changes: Partial<DevMCPConfiguration> = {}): DevMCPConfiguration => ({
  scope: 'document',
  rootDirectory: '/designs',
  disabledTools: [],
  authenticationEnabled: true,
  ...changes
})

const refusal = (body: Buffer | string) =>
  readConfiguration(Readable.from([Buffer.from(body)])).catch((error: unknown) => error)

test('names of tools to turn off are trimmed and kept once', () => {
  const written = given({ disabledTools: [' eval ', 'delete_node', 'eval'] })
  expect(parseDevMCPConfiguration(written)).toEqual(
    given({ disabledTools: ['eval', 'delete_node'] })
  )
})

test.each([
  ['a name no tool can have', { ...given(), disabledTools: ['invalid tool'] }],
  ['too many tools', { ...given(), disabledTools: Array.from({ length: 513 }, () => 'eval') }],
  ['a folder path too long to be one', given({ rootDirectory: 'a'.repeat(4_097) })],
  ['an unknown scope', { ...given(), scope: 'everything' }],
  ['a missing setting', { scope: 'document', disabledTools: [] }],
  ['a list', [given()]],
  ['nothing', null]
])('a configuration with %s is refused', (_what, value) => {
  expect(parseDevMCPConfiguration(value)).toBeNull()
})

test('a character split between two chunks of the request is read whole', async () => {
  const configuration = given({ rootDirectory: '/设计' })
  const bytes = Buffer.from(JSON.stringify(configuration))
  const middle = bytes.indexOf(Buffer.from('设')) + 1
  const body = Readable.from([bytes.subarray(0, middle), bytes.subarray(middle)])
  expect(await readConfiguration(body)).toEqual(configuration)
})

test.each([
  ['malformed JSON', '{', 400],
  ['another shape', '{}', 400],
  ['more than a configuration can hold', Buffer.alloc(70_001), 413]
])('a request with %s says what is wrong with it', async (_what, body, status) => {
  expect(await refusal(body)).toMatchObject({ name: 'RefusedRequestError', status })
})

/** Sends a request to the endpoint and gives its answer, or `passed on` when it takes none. */
function send(configure: () => Promise<void>, authorization = 'Bearer token', method = 'POST') {
  const { promise, resolve } = Promise.withResolvers<unknown>()
  const response = { statusCode: 200, end: (body = '') => resolve([response.statusCode, body]) }
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(given()))]), {
    method,
    headers: { authorization }
  })
  const handle = configurationEndpoint('token', configure)
  handle(asDouble(request), asDouble(response), () => resolve('passed on'))
  return promise
}

test('the endpoint configures the server for the app alone', async () => {
  const configure = mock(async () => undefined)
  expect(await send(configure, 'Bearer other')).toEqual([401, 'Unauthorized'])
  expect(await send(configure, 'Bearer token', 'GET')).toBe('passed on')
  expect(configure).not.toHaveBeenCalled()

  expect(await send(configure)).toEqual([204, ''])
  expect(configure).toHaveBeenCalledWith(given())
})

test('the endpoint reports a server that does not start again', async () => {
  const failing = () => Promise.reject(new Error('restart failed'))
  expect(await send(failing)).toEqual([500, 'restart failed'])
  const refusing = () => Promise.reject(new RefusedRequestError(413, 'too long'))
  expect(await send(refusing)).toEqual([413, 'too long'])
})
