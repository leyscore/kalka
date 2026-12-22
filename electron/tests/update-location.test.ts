import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { canReplaceInPlace } from '../src/handlers/update-location'

const SHARED_MEMORY = '/dev/shm'
/** Linux mounts shared memory as a volume of its own, which stands in for an external disk. */
const hasOtherVolume =
  existsSync(SHARED_MEMORY) && statSync(SHARED_MEMORY).dev !== statSync(tmpdir()).dev

let folder = ''

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'kalka-update-location-'))
})

afterEach(() => rm(folder, { recursive: true, force: true }))

describe('canReplaceInPlace', () => {
  test('accepts an app on the volume of the temporary folder', async () => {
    const bundle = join(folder, 'Kalka.app')
    await mkdir(bundle)
    expect(await canReplaceInPlace(bundle, folder)).toBe(true)
  })

  test.if(hasOtherVolume)('refuses an app on another volume', async () => {
    const volume = await mkdtemp(join(SHARED_MEMORY, 'kalka-update-location-'))
    try {
      expect(await canReplaceInPlace(volume, folder)).toBe(false)
    } finally {
      await rm(volume, { recursive: true, force: true })
    }
  })

  test('refuses an app it cannot find', async () => {
    expect(await canReplaceInPlace(join(folder, 'Missing.app'), folder)).toBe(false)
  })
})
