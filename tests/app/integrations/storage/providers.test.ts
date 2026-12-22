import { expect, test } from 'bun:test'

import {
  connectToProvider,
  storageProvider,
  type StorageProvider,
  type StorageProviderRuntime
} from '@/app/integrations/storage'
import { appCredentialRefs } from '@/app/settings/credentials/persistence'
import { credentialKey } from '@/app/settings/credentials/reference'

const s3 = storageProvider('s3-compatible')

/** A service that hands over what it was given to work with. */
function connect(profileId?: string) {
  let runtime: StorageProviderRuntime | undefined
  const asked: string[] = []
  const provider: StorageProvider = {
    ...s3,
    id: 'test-storage',
    createAdapter(given) {
      runtime = given
      return s3.createAdapter(given)
    }
  }
  connectToProvider(provider, {
    preferences: { bucket: 'designs' },
    profileId,
    credentials: {
      async resolve(reference) {
        asked.push(credentialKey(reference))
        return 'secret-value'
      }
    }
  })
  if (!runtime) throw new Error('The service was not opened')
  return { runtime, asked }
}

test('a service keeps its secrets apart from its other settings', () => {
  expect(s3.preferenceFields.map(({ id }) => id)).toEqual(['endpoint', 'bucket', 'region'])
  expect(s3.credentialFields.map(({ id }) => id)).toEqual(['access-key-id', 'secret-access-key'])
  expect(appCredentialRefs().map(credentialKey)).toContain(
    'v1:s3-compatible:default:secret-access-key'
  )
  expect(() => storageProvider('floppy')).toThrow('Unknown storage provider: floppy')
})

test('a secret is read when a request needs it, for the right account', async () => {
  const { runtime, asked } = connect('work')
  expect(asked).toEqual([])
  expect(await runtime.resolveCredential('access-key-id')).toBe('secret-value')
  expect(asked).toEqual(['v1:test-storage:work:access-key-id'])
})

test("a service cannot read another one's secrets", async () => {
  const { runtime, asked } = connect()
  await expect(runtime.resolveCredential('undeclared')).rejects.toThrow(
    'Unknown credential field for test-storage: undeclared'
  )
  expect(asked).toEqual([])
})
