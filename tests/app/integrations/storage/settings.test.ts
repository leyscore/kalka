import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { effectScope, ref, type EffectScope } from 'vue'

import { useStorageSettings } from '@/app/integrations/storage/settings/use'
import type { CredentialManager } from '@/app/settings/credentials/types'

const SAVED = { endpoint: 'https://saved.example.com', bucket: 'designs', region: 'auto' }
const SECRET = 'secret-access-key'
const scopes: EffectScope[] = []
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
})

/** The storage page over settings already saved, and what it wrote, tried and announced. */
function openPage() {
  const saved: Record<string, string> = { ...SAVED }
  const did: string[] = []
  const tried: Record<string, string>[] = []
  const manager: CredentialManager = {
    backend: 'memory',
    availability: async () => 'available',
    status: async () => 'configured',
    set: async ({ field }) => void did.push(`save ${field}`),
    clear: async ({ field }) => void did.push(`forget ${field}`)
  }
  const services = {
    manager,
    readPreferences: () => ({ ...saved }),
    writePreference(_provider: string, field: string, value: string) {
      saved[field] = value
      did.push(`write ${field}`)
    },
    statuses: async () => ({ 'access-key-id': 'configured', [SECRET]: 'configured' }) as const,
    async test({ preferences }: { preferences: Record<string, string> }) {
      tried.push(preferences)
      return { ok: true, message: 'Connected' }
    },
    resume: async () => undefined,
    changed: (provider: string) => void did.push(`announce ${provider}`)
  }
  const secrets = ref<Record<string, string>>({})
  const scope = effectScope()
  scopes.push(scope)
  const open = () => {
    const page = scope.run(() => useStorageSettings(secrets, services))
    if (!page) throw new Error('The page did not open')
    return page
  }
  return { open, services, saved, secrets, did, tried, close: () => scope.stop() }
}

describe('what is typed', () => {
  test('is tried as it is, and dropped by Cancel, without anything being saved', async () => {
    const { open, secrets, saved, did, tried } = openPage()
    const page = open()
    expect(page.dirty.value).toBe(false)
    page.preferenceDrafts.value.endpoint = 'https://draft.example.com'
    secrets.value[SECRET] = 'typed'
    expect(page.dirty.value).toBe(true)

    expect(await page.testConnection()).toEqual({ ok: true, message: 'Connected' })
    expect(tried).toEqual([{ ...SAVED, endpoint: 'https://draft.example.com' }])

    page.cancel()
    expect(page.dirty.value).toBe(false)
    expect(page.preferenceDrafts.value).toEqual(SAVED)
    expect(secrets.value).toEqual({})
    expect([saved, did]).toEqual([SAVED, []])
  })

  test('is saved with the keys that changed, and the files are listed again', async () => {
    const { open, saved, did } = openPage()
    const page = open()
    page.preferenceDrafts.value.bucket = 'other'
    page.clearCredential(SECRET)
    expect(page.credentialStatuses.value).toMatchObject({ [SECRET]: 'missing' })
    expect(did).toEqual([])

    expect(await page.save()).toBe('saved')
    expect(saved).toEqual({ ...SAVED, bucket: 'other' })
    expect(did.filter((what) => !what.startsWith('write'))).toEqual([
      `forget ${SECRET}`,
      'announce s3-compatible'
    ])
    expect(page.dirty.value).toBe(false)
  })
})

describe('a save that fails', () => {
  test('at the first step changed nothing, and says so', async () => {
    const { open, services, did } = openPage()
    services.writePreference = () => {
      throw new Error('Storage is full')
    }
    const page = open()
    expect(await page.save()).toBe('failed')
    expect([page.saveResult.value, page.error.value]).toEqual(['failed', 'Storage is full'])
    expect(did).toEqual([])
  })

  test('halfway says it is half done, and keeps the key typed to try again', async () => {
    const { open, services, secrets, did, close } = openPage()
    const refuse = spyOn(services.manager, 'set').mockRejectedValue(new Error('Keychain locked'))
    const page = open()
    secrets.value[SECRET] = 'typed'
    expect(await page.save()).toBe('partial')
    expect([page.saveResult.value, page.error.value]).toEqual(['partial', 'Keychain locked'])
    expect(page.busy.value).toBe(false)
    expect(did).toContain('announce s3-compatible')
    expect(secrets.value).toEqual({ [SECRET]: 'typed' })

    refuse.mockRestore()
    expect(await page.save()).toBe('saved')
    expect(did).toContain(`save ${SECRET}`)
    secrets.value[SECRET] = 'typed'
    close()
    expect(secrets.value).toEqual({})
  })
})
