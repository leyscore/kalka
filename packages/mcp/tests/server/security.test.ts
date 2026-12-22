import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { toolNumber } from '@kalka/core/tools'

import {
  DESKTOP_APP_ORIGINS,
  parseCORSOrigins,
  resolveCORSOrigins
} from '../../src/transport/origins'
import { runServer, type RunningServer } from '../helpers/running-server'

describe('pages that may call the server', () => {
  const granted = (response: Response) => response.headers.get('access-control-allow-origin')

  test('are those of the origin it was given', async () => {
    const corsOrigin = 'https://feature.kalka.localhost'
    await using server = await runServer({ corsOrigin })
    const response = await server.preflight('/health', corsOrigin)
    expect(response.status).toBe(204)
    expect(granted(response)).toBe(corsOrigin)
    expect(response.headers.get('access-control-allow-headers')).toContain('Authorization')
  })

  test('are those of each origin of a list, such as the desktop app has', async () => {
    await using server = await runServer({ corsOrigin: DESKTOP_APP_ORIGINS })
    for (const origin of DESKTOP_APP_ORIGINS) {
      expect(granted(await server.preflight('/health', origin))).toBe(origin)
    }
    const foreign = await server.preflight('/health', 'https://example.com')
    expect(foreign.status).toBe(403)
    expect(granted(foreign)).toBeNull()
  })

  test('come from a setting, or are the desktop app alone when it is blank', () => {
    for (const blank of [undefined, '   ', ',']) {
      expect(resolveCORSOrigins(blank)).toEqual(DESKTOP_APP_ORIGINS)
    }
    const pair = ['https://a.example', 'https://b.example']
    expect(parseCORSOrigins(pair.join(', '))).toEqual(pair)
    expect(resolveCORSOrigins(pair[0])).toEqual([pair[0]])
  })
})

describe('the token of the server', () => {
  let server: RunningServer
  beforeAll(async () => {
    server = await runServer({ authToken: 'correct-token' })
  })
  afterAll(() => server[Symbol.asyncDispose]())

  test('is needed to open a session', async () => {
    expect((await server.openSession({ token: 'wrong-token' })).status).toBe(401)
    expect((await server.openSession({ token: null })).status).toBe(401)
    expect((await server.openSession()).status).toBe(200)
  })

  test('is made up when none is given', async () => {
    await using unnamed = await runServer({ authToken: undefined })
    expect((await unnamed.openSession({ token: null })).status).toBe(401)
    const health = await unnamed.health({ token: null })
    expect(health.authRequired).toBe(true)
    expect(health.tools).toBeUndefined()
  })

  test('is asked of nobody when set to null', async () => {
    await using open = await runServer({ authToken: null })
    expect((await open.health()).authRequired).toBe(false)
    expect((await open.openSession()).status).toBe(200)
    await open.app()
    expect((await open.rpc('tool', { name: 'get_current_page' })).status).toBe(200)
  })
})

test('numbers sent as text count as numbers, within the same bounds', () => {
  const schema = v.pipe(toolNumber(), v.minValue(0), v.maxValue(100))
  const read = async (value: unknown) => {
    const result = await schema['~standard'].validate(value)
    return result.issues ? 'refused' : result.value
  }
  return Promise.all(
    [
      ['42', 42],
      [42, 42],
      ['3.14', 3.14],
      ['50', 50],
      ['abc', 'refused'],
      ['200', 'refused'],
      ['-1', 'refused']
    ].map(async ([sent, expected]) => expect(await read(sent)).toBe(expected))
  )
})
