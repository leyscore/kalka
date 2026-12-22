import { describe, expect, test } from 'bun:test'

import type { DocumentSourceIdentity } from '@/app/document/io/place'
import { fileIdentitiesMatch, findTabByFileIdentity } from '@/app/tabs/open/identity'

import { asDouble } from '#tests/helpers/doubles'

/** A browser's handle on one entry of the disk, whatever its name. */
function handleOn(
  entry: string,
  name = 'poster.fig',
  compare = async (other: string) => entry === other
): FileSystemFileHandle {
  return asDouble<FileSystemFileHandle>({
    kind: 'file',
    name,
    entry,
    isSameEntry: (other: { entry: string }) => compare(other.entry)
  })
}

const byHandle = (handle: FileSystemFileHandle) => ({ handle, path: null })
const byPath = (path: string) => ({ handle: null, path })
const tabOn = (identity: () => DocumentSourceIdentity) => ({
  store: { getSourceIdentity: identity }
})

describe('telling whether two files are one', () => {
  test('asks the browser about handles, whose names prove nothing', async () => {
    const original = byHandle(handleOn('1'))
    expect(await fileIdentitiesMatch(original, byHandle(handleOn('1', 'alias.fig')))).toBe(true)
    expect(await fileIdentitiesMatch(original, byHandle(handleOn('2')))).toBe(false)
  })

  test('a handle whose file is gone matches nothing', async () => {
    const gone = handleOn('1', 'poster.fig', () => Promise.reject(new Error('Not found')))
    expect(await fileIdentitiesMatch(byHandle(gone), byHandle(handleOn('1')))).toBe(false)
  })
})

describe('finding the tab of a file', () => {
  test('goes by the path, and finds none for a file that has nothing to go by', async () => {
    const untitled = byPath('/work/a.fig')
    const tabs = [tabOn(() => ({ handle: null, path: null })), tabOn(() => untitled)]
    expect(await findTabByFileIdentity(tabs, byPath('/work/a.fig'))).toBe(tabs[1])
    expect(await findTabByFileIdentity(tabs, byPath('/work/b.fig'))).toBeNull()
    expect(await findTabByFileIdentity(tabs, { handle: null, path: null })).toBeNull()
  })

  test('passes over a tab saved elsewhere while the browser compared', async () => {
    const compared = Promise.withResolvers<boolean>()
    let identity: DocumentSourceIdentity = byHandle(
      handleOn('1', 'poster.fig', () => compared.promise)
    )
    const finding = findTabByFileIdentity([tabOn(() => identity)], byHandle(handleOn('1')))
    identity = byPath('/work/copy.fig')
    compared.resolve(true)
    expect(await finding).toBeNull()
  })
})
