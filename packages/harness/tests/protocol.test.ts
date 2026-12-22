import { describe, expect, test } from 'bun:test'

import {
  MAX_PROMPT_LENGTH,
  MAX_PROTOCOL_LINE_BYTES,
  parseHarnessRequest,
  type HarnessRequest
} from '../src/protocol'
import { CONFIGURATION } from './fakes'

const parse = (request: unknown) => parseHarnessRequest(JSON.stringify(request))
const create = (configuration: unknown) => ({
  id: '1',
  method: 'session.create',
  params: { sessionId: 'one', configuration }
})

describe('requests', () => {
  const requests: HarnessRequest[] = [
    { id: '1', method: 'service.capabilities', params: {} },
    { id: '1', method: 'service.shutdown', params: {} },
    { id: '1', method: 'session.turn', params: { sessionId: 'one', prompt: 'Look at this' } },
    { id: '1', method: 'session.cancel', params: { sessionId: 'one' } },
    { id: '1', method: 'session.stop', params: { sessionId: 'one' } },
    { id: '1', method: 'session.destroy', params: { sessionId: 'one' } },
    {
      id: '1',
      method: 'session.create',
      params: { sessionId: 'one', configuration: CONFIGURATION }
    }
  ]
  test.each(requests.map((request) => [request.method, request] as const))(
    'reads %s and leaves out what it does not know',
    (_method, request) => {
      expect(parse({ ...request, params: { ...request.params, extra: 1 } })).toEqual(request)
    }
  )

  test('reads the optional parts of a configuration', () => {
    const configuration = {
      ...CONFIGURATION,
      instructions: '',
      settings: { thinkingLevel: 'high' },
      mcpServers: { kalka: { command: 'kalka-mcp', args: ['--stdio'] } }
    }
    expect(parse(create({ ...configuration, extra: 1 }))).toEqual({
      id: '1',
      method: 'session.create',
      params: { sessionId: 'one', configuration }
    })
  })

  test.each([
    ['a list', [], 'Expected a request object'],
    ['no id', { method: 'service.shutdown' }, 'Expected non-empty string at id'],
    ['an empty method', { id: '1', method: '' }, 'Expected non-empty string at method'],
    ['an unknown method', { id: '1', method: 'fly' }, 'Unknown harness method: fly'],
    ['no params', { id: '1', method: 'session.stop' }, 'Expected request params'],
    [
      'no prompt',
      { id: '1', method: 'session.turn', params: { sessionId: 'one' } },
      'Expected non-empty string at prompt'
    ],
    [
      'a prompt too long',
      {
        id: '1',
        method: 'session.turn',
        params: { sessionId: 'one', prompt: 'x'.repeat(MAX_PROMPT_LENGTH + 1) }
      },
      'Harness prompt exceeds the size limit'
    ],
    ['no configuration', create(undefined), 'Expected Harness session configuration'],
    ['an unknown adapter', create({ ...CONFIGURATION, adapter: 'x' }), 'Unknown Harness adapter'],
    ['an unknown sandbox', create({ ...CONFIGURATION, sandbox: 'x' }), 'Unknown Harness sandbox'],
    ['no model', create({ ...CONFIGURATION, model: '' }), 'Expected non-empty string at model'],
    [
      'settings in a list',
      create({ ...CONFIGURATION, settings: [] }),
      'Expected object at settings'
    ],
    [
      'servers in a list',
      create({ ...CONFIGURATION, mcpServers: [] }),
      'Expected object at mcpServers'
    ]
  ])('refuses %s', (_problem, request, message) => {
    expect(() => parse(request)).toThrow(message)
  })

  test('refuses a line over the limit before reading it, counting bytes', () => {
    const line = 'é'.repeat(MAX_PROTOCOL_LINE_BYTES / 2)
    expect(() => parseHarnessRequest(line)).toThrow(SyntaxError)
    expect(() => parseHarnessRequest(`${line}é`)).toThrow('exceeds the protocol size limit')
  })
})
