import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { effectScope, ref } from 'vue'

import { createMCPConnectionDraft } from '@/app/integrations/mcp/draft'
import { useMCPConnectionSettings } from '@/app/integrations/mcp/settings/use'
import type { MCPConnectionID } from '@/app/integrations/mcp/types'
import { createDeferred } from '@/app/runtime/deferred'

import { httpConnection, setMCPConnections } from '#tests/helpers/mcp/connections'

type Services = NonNullable<Parameters<typeof useMCPConnectionSettings>[3]>

/** A credential store and list that write down what editors ask of them, in order. */
function recorder(changes: Partial<Services> = {}) {
  const log: string[] = []
  const services: Services = {
    status: async () => 'configured',
    save: (draft) => {
      log.push(`save ${draft.name} ${draft.enabled ? 'on' : 'off'}`)
      return httpConnection({ id: draft.id ?? 'mcp-board' })
    },
    setCredential: async (_id, secret, type = 'bearer') => {
      log.push(`${type}=${secret}`)
    },
    remove: async (id) => {
      log.push(`remove ${id}`)
    },
    ...changes
  }
  return { log, services }
}

const scopes: ReturnType<typeof effectScope>[] = []

function openEditor(services: Services) {
  const scope = effectScope()
  scopes.push(scope)
  const token = ref('')
  const state = scope.run(() =>
    useMCPConnectionSettings(
      ref(createMCPConnectionDraft()),
      token,
      ref({ bearerTokenRequired: 'Token missing' }),
      services
    )
  )
  if (!state) throw new Error('The editor did not open')
  /** Fills the form in as a connection that signs in with a token. */
  function type(secret: string, id: MCPConnectionID = 'mcp-board') {
    Object.assign(editor.draft.value, { id, name: 'Board', authenticationType: 'bearer' })
    token.value = secret
  }
  const editor = { ...state, token, type, close: () => scope.stop() }
  return editor
}

beforeEach(() => setMCPConnections(httpConnection()))
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
  setMCPConnections()
})

const refused = (reason: string) => async () => {
  throw new Error(reason)
}

describe('saving', () => {
  test('a connection is on only once its token is in place', async () => {
    const { log, services } = recorder()
    const editor = openEditor(services)
    editor.type('secret')
    editor.draft.value.enabled = true
    expect(await editor.save()).toBe('saved')
    expect(log).toEqual(['save Board off', 'bearer=secret', 'save Board on'])
    expect(editor.token.value).toBe('')
  })

  test('a token that could not be written stays typed, and the connection off', async () => {
    const { log, services } = recorder({ setCredential: refused('Offline') })
    const editor = openEditor(services)
    editor.type('secret')
    editor.draft.value.enabled = true
    expect(await editor.save()).toBe('partial')
    expect(log).toEqual(['save Board off'])
    expect(editor.error.value).toBe('Offline')
    expect(editor.token.value).toBe('secret')
  })

  test('without a token typed, the saved one is looked for again', async () => {
    let status: 'configured' | 'missing' = 'configured'
    const { log, services } = recorder({ status: async () => status })
    setMCPConnections(
      httpConnection({
        authentication: {
          type: 'bearer',
          credentialRef: { integrationId: 'mcp', profileId: 'mcp-board', field: 'bearer-token' }
        }
      })
    )
    const editor = openEditor(services)
    await editor.startEdit('mcp-board')
    status = 'missing'
    expect(await editor.save()).toBe('partial')
    expect(editor.error.value).toBe('Token missing')
    expect(log).toEqual(['save Board off'])
  })

  test('two saves of a connection keep their order, even with the first editor closed', async () => {
    const held = createDeferred<undefined>()
    const { log, services } = recorder()
    const slow: Services = {
      ...services,
      setCredential: async (...args) => {
        await services.setCredential(...args)
        if (args[1] === 'first') await held.promise
      }
    }
    const [first, second, other] = [openEditor(slow), openEditor(slow), openEditor(slow)]
    first.type('first')
    second.type('second')
    other.type('other', 'mcp-other')
    const saving = [first.save(), second.save()]
    first.close()
    await other.save()
    const secrets = () => log.filter((line) => line.startsWith('bearer='))
    expect(secrets()).toEqual(['bearer=first', 'bearer=other'])
    held.resolve(undefined)
    await Promise.all(saving)
    expect(secrets()).toEqual(['bearer=first', 'bearer=other', 'bearer=second'])
  })

  test('does not touch what was typed for the next connection meanwhile', async () => {
    const held = createDeferred<undefined>()
    const { services } = recorder({ setCredential: () => held.promise })
    const editor = openEditor(services)
    editor.type('old')
    const saving = editor.save()
    editor.startAdd()
    editor.type('new', 'mcp-next')
    held.resolve(undefined)
    await saving
    expect(editor.token.value).toBe('new')
    expect(editor.draft.value.id).toBe('mcp-next')
    expect(editor.saveResult.value).toBeNull()
  })
})

describe('taking a token away', () => {
  test('waits for Save, and switches the connection off', async () => {
    const { log, services } = recorder()
    const editor = openEditor(services)
    editor.type('typed')
    editor.draft.value.enabled = true
    editor.clearCredential()
    expect(log).toEqual([])
    expect(editor.token.value).toBe('')
    expect(editor.credentialCleared.value).toBe(true)
    await editor.save()
    expect(log).toEqual(['save Board off', 'bearer=', 'save Board off'])
  })

  test('is forgotten on cancel, and asked again after a failure', async () => {
    const { services } = recorder({ setCredential: refused('Offline') })
    const editor = openEditor(services)
    editor.type('')
    editor.clearCredential()
    expect(await editor.save()).toBe('partial')
    expect(editor.credentialCleared.value).toBe(true)
    editor.cancel()
    expect(editor.credentialCleared.value).toBe(false)
    expect(editor.draft.value).toEqual(createMCPConnectionDraft())
  })
})

describe('opening a connection', () => {
  test('says whether its token is there', async () => {
    const editor = openEditor(recorder().services)
    expect(await editor.startEdit('mcp-board')).toBe(true)
    expect(editor.draft.value.name).toBe('Board')
    expect(editor.tokenStatus.value).toBe('configured')
    expect(await editor.startEdit('mcp-gone')).toBe(false)
  })

  test('opens with the error when the token cannot be looked for', async () => {
    const editor = openEditor(recorder({ status: refused('Locked') }).services)
    expect(await editor.startEdit('mcp-board')).toBe(true)
    expect(editor.error.value).toBe('Locked')
  })

  test('an answer that comes after the editor moved on is ignored', async () => {
    const lookup = createDeferred<'configured'>()
    const editor = openEditor(recorder({ status: () => lookup.promise }).services)
    const opening = editor.startEdit('mcp-board')
    expect(editor.busy.value).toBe(true)
    editor.token.value = 'typed'
    editor.cancel()
    expect(editor.token.value).toBe('')
    lookup.resolve('configured')
    expect(await opening).toBe(false)
    expect(editor.busy.value).toBe(false)
    expect(editor.tokenStatus.value).toBe('missing')
  })
})

test('a token typed but not saved goes when the editor closes', () => {
  const editor = openEditor(recorder().services)
  editor.type('typed')
  editor.close()
  expect(editor.token.value).toBe('')
})
