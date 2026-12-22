import { describe, expect, test } from 'bun:test'

import {
  documentNameOf,
  downloadNamed,
  fileAtPath,
  hasOwnPlace,
  isWritablePlace,
  NO_SOURCE,
  placeOfOpened,
  placePath,
  sourceOfPlace
} from '@/app/document/io/place'

import { asDouble } from '#tests/helpers/doubles'

const handle = asDouble<FileSystemFileHandle>({ kind: 'file', name: 'poster.fig' })

describe('where an opened document saves', () => {
  test('a Figma or Kalka file goes back to where it came from', () => {
    const path = '/work/poster.fig'
    const opened = placeOfOpened({ fileName: 'poster.fig', format: 'fig', path })
    expect(opened).toEqual({ kind: 'file', format: 'fig', name: 'poster.fig', path, handle: null })
    expect(sourceOfPlace(opened)).toEqual({ handle: null, path })
    expect(placeOfOpened({ fileName: 'poster.fig', format: 'fig', handle })).toMatchObject({
      kind: 'file',
      path: null,
      handle
    })
  })

  test('a Kalka folder goes back to the folder, not to the file it was read as', () => {
    const opened = placeOfOpened({ fileName: 'site.kalka', format: 'kalka', path: '/work/site' })
    expect(opened).toEqual({ kind: 'folder', path: '/work/site' })
    expect(placePath(opened)).toBe('/work/site')
  })

  test('any other format, or a file with no address, is downloaded', () => {
    expect(
      placeOfOpened({
        fileName: 'page.v2.html',
        format: 'html',
        handle,
        path: '/work/page.v2.html'
      })
    ).toEqual({ kind: 'download', format: 'fig', name: 'page.v2.fig' })
    const dropped = placeOfOpened({ fileName: 'a.kalka', format: 'kalka' })
    expect(dropped).toEqual({ kind: 'download', format: 'kalka', name: 'a.kalka' })
    expect(hasOwnPlace(dropped)).toBe(false)
    expect(sourceOfPlace(dropped)).toBe(NO_SOURCE)
  })
})

test('a name typed or picked tells the format, on any system', () => {
  expect(fileAtPath('C:\\Work\\Poster.KALKA')).toMatchObject({
    format: 'kalka',
    name: 'Poster.KALKA'
  })
  expect(downloadNamed('Poster')).toEqual({ kind: 'download', format: 'fig', name: 'Poster' })
  expect(documentNameOf('Poster.v2.FIG')).toBe('Poster.v2')
})

test('a browser writes a handle, never a path', () => {
  expect(isWritablePlace(fileAtPath('/work/poster.fig'))).toBe(false)
  expect(isWritablePlace({ kind: 'folder', path: '/work/site' })).toBe(false)
  expect(isWritablePlace(placeOfOpened({ fileName: 'a.fig', format: 'fig', handle }))).toBe(true)
  expect(isWritablePlace({ kind: 'none' })).toBe(false)
})
