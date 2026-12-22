import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test'

import { ref } from 'vue'

import { createAutosave } from '@/app/document/autosave'

/** A document whose place holds the revision last saved. */
function documentWith(write: (revision: number) => Promise<unknown> = async () => undefined) {
  const revision = ref(0)
  const written = { revision: 0 }
  const failures: unknown[] = []
  const autosave = createAutosave({
    revision: () => revision.value,
    isDue: () => revision.value > written.revision,
    async save() {
      const saving = revision.value
      await write(saving)
      written.revision = saving
    },
    onFailure: (error) => failures.push(error)
  })
  disposals.push(autosave.dispose)
  return { revision, written, failures, autosave }
}

const disposals: (() => void)[] = []
let warnings: Mock<typeof console.warn>
beforeEach(() => {
  warnings = spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  warnings.mockRestore()
})

describe('autosave', () => {
  test('saves a document only when its place lacks something', async () => {
    const saved: number[] = []
    const { revision, autosave } = documentWith(async (at) => void saved.push(at))
    await autosave.saveNow()
    revision.value = 1
    await autosave.saveNow()
    await autosave.saveNow()
    expect(saved).toEqual([1])
  })

  test('reports a failure once, until a save works again', async () => {
    let isDiskFull = true
    const { revision, failures, autosave } = documentWith(async () => {
      if (isDiskFull) throw new Error('The disk is full')
    })
    revision.value = 1
    await expect(autosave.saveNow()).rejects.toThrow('The disk is full')
    await expect(autosave.saveNow()).rejects.toThrow('The disk is full')
    expect(failures).toHaveLength(1)
    expect(autosave.isFailing()).toBe(true)

    isDiskFull = false
    await autosave.saveNow()
    expect(autosave.isFailing()).toBe(false)

    isDiskFull = true
    revision.value = 2
    await expect(autosave.saveNow()).rejects.toThrow('The disk is full')
    expect(failures).toHaveLength(2)
  })

  test('saves the state reached meanwhile when a save fails halfway', async () => {
    const { promise, reject } = Promise.withResolvers<undefined>()
    const tried: number[] = []
    const { revision, written, autosave } = documentWith((at) => {
      tried.push(at)
      return at === 1 ? promise : Promise.resolve()
    })
    revision.value = 1
    const first = autosave.saveNow()
    revision.value = 2
    void autosave.saveNow().catch(() => undefined)
    reject(new Error('The network went away'))
    await expect(first).rejects.toThrow('The network went away')
    await Bun.sleep(0)
    expect(tried).toEqual([1, 2])
    expect(written.revision).toBe(2)
  })
})
