import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import {
  mcpConnectionSettingsSnapshot,
  replaceMCPConnectionSettings,
  SUGGESTED_MCP_CONNECTIONS,
  type MCPConnectionSettings
} from '@/app/integrations/mcp'
import { referenceLibrariesNote, useReferenceLibraries } from '@/app/integrations/mcp/libraries'
import { appPreferences, editPreferences } from '@/app/settings/preferences/store'

let original: MCPConnectionSettings

beforeEach(() => {
  original = mcpConnectionSettingsSnapshot()
  replaceMCPConnectionSettings({ version: 1, connections: [] })
})

afterEach(() => {
  replaceMCPConnectionSettings(original)
})

function suggestion(key: string) {
  const found = SUGGESTED_MCP_CONNECTIONS.find((entry) => entry.key === key)
  if (!found) throw new Error(`No suggestion ${key}`)
  return found
}

function stateOf(libraries: ReturnType<typeof useReferenceLibraries>, key: string) {
  return libraries.libraries.value.find((library) => library.key === key)
}

describe('reference libraries', () => {
  test('offers every suggested library until one is connected', () => {
    const libraries = useReferenceLibraries()
    expect(libraries.libraries.value.map(({ state }) => state)).toEqual(
      SUGGESTED_MCP_CONNECTIONS.map(() => 'available')
    )
    expect(libraries.connected.value).toBe(false)
  })

  test('a library with no account is connected as soon as it is saved', async () => {
    const libraries = useReferenceLibraries()
    await libraries.connect(suggestion('inspo'))
    expect(stateOf(libraries, 'inspo')?.state).toBe('connected')
    expect(libraries.connected.value).toBe(true)
    expect(mcpConnectionSettingsSnapshot().connections).toHaveLength(1)
  })

  test('a library with an account is connected only once signed in', async () => {
    let signedIn = false
    const libraries = useReferenceLibraries({
      signIn: async () => {
        signedIn = true
      },
      signedIn: async () => signedIn
    })
    await libraries.connect(suggestion('mobbin'))
    expect(stateOf(libraries, 'mobbin')?.state).toBe('connected')
  })

  test('a failed sign-in keeps the library on offer and says why', async () => {
    const libraries = useReferenceLibraries({
      signIn: async () => {
        throw new Error('Sign-in to MCP servers needs the desktop app')
      },
      signedIn: async () => false
    })
    await libraries.connect(suggestion('mobbin'))
    const mobbin = stateOf(libraries, 'mobbin')
    expect(mobbin?.state).toBe('available')
    expect(mobbin?.error).toBe('Sign-in to MCP servers needs the desktop app')
    expect(libraries.connected.value).toBe(false)
    await libraries.connect(suggestion('mobbin'))
    expect(mcpConnectionSettingsSnapshot().connections).toHaveLength(1)
  })

  test('a library switched off keeps its connection and comes back in one step', async () => {
    const libraries = useReferenceLibraries()
    await libraries.connect(suggestion('inspo'))
    const saved = stateOf(libraries, 'inspo')?.connection
    await libraries.turn(suggestion('inspo'), false)
    expect(stateOf(libraries, 'inspo')?.state).toBe('off')
    expect(libraries.connected.value).toBe(false)
    await libraries.turn(suggestion('inspo'), true)
    expect(stateOf(libraries, 'inspo')?.state).toBe('connected')
    expect(stateOf(libraries, 'inspo')?.connection).toBe(saved)
  })

  test('a sign-in shows wherever the libraries are', async () => {
    const services = { signIn: async () => undefined, signedIn: async () => true }
    const elsewhere = useReferenceLibraries(services)
    await useReferenceLibraries(services).connect(suggestion('mobbin'))
    expect(stateOf(elsewhere, 'mobbin')?.state).toBe('connected')
  })
})

describe('what the agent hears about references', () => {
  const before = structuredClone(appPreferences.value.chat)
  afterEach(() =>
    editPreferences((draft) => {
      draft.chat = structuredClone(before)
    })
  )

  test('nothing without a library, or with the Internet blocked', async () => {
    expect(referenceLibrariesNote()).toBe('')
    await useReferenceLibraries().connect(suggestion('inspo'))
    editPreferences((draft) => {
      draft.chat.web = 'off'
    })
    expect(referenceLibrariesNote()).toBe('')
  })

  test('the favourite comes first', async () => {
    const services = { signIn: async () => undefined, signedIn: async () => true }
    const libraries = useReferenceLibraries(services)
    await libraries.connect(suggestion('inspo'))
    await libraries.connect(suggestion('refero'))
    editPreferences((draft) => {
      draft.chat.firstLibrary = 'refero'
    })
    expect(referenceLibrariesNote()).toContain('look in Refero first, then in Inspo')
  })
})
