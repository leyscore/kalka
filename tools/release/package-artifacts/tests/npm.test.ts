import { describe, expect, test } from 'bun:test'

import {
  isMissingFromRegistry,
  packedArchive,
  requirePublishedVersion
} from '#package-artifacts/npm'

describe('npm pack', () => {
  test('answers with one archive and its files', () => {
    const answer = [
      {
        filename: 'library.tgz',
        size: 123,
        files: [{ path: 'src/a..b.ts', size: 10 }, { path: '.npmrc' }]
      }
    ]
    expect(packedArchive(JSON.stringify(answer))).toEqual({
      filename: 'library.tgz',
      files: ['src/a..b.ts', '.npmrc']
    })
  })

  const archive = (filename: unknown, ...paths: string[]) => ({
    filename,
    files: paths.map((path) => ({ path }))
  })

  test.each([
    ['nothing', null],
    ['no archive', []],
    ['two archives', [archive('one.tgz'), archive('two.tgz')]],
    ['a name that is not text', [archive(42)]],
    ['an archive elsewhere', [archive('../library.tgz')]],
    ['an empty path', [archive('library.tgz', '')]],
    ['an absolute path', [archive('library.tgz', '/etc/passwd')]],
    ['a Windows path', [archive('library.tgz', 'src\\index.ts')]],
    ['a path that climbs out', [archive('library.tgz', 'dist/../../outside')]]
  ])('refuses %s', (_case, answer) => {
    expect(() => packedArchive(JSON.stringify(answer))).toThrow('npm pack: invalid response')
  })

  test('refuses an answer that is not JSON', () => {
    expect(() => packedArchive('npm notice')).toThrow('npm pack: invalid JSON')
  })
})

describe('npm view', () => {
  test('only a clear 404 means that the version is missing', () => {
    expect(isMissingFromRegistry('{"error":{"code":"E404"}}')).toBe(true)
    for (const answer of ['E404', '{', '{"error":{"code":"E401"}}', '{"error":42}', ''])
      expect(isMissingFromRegistry(answer)).toBe(false)
  })

  test('must answer with the version that was asked for', () => {
    expect(() => requirePublishedVersion('"1.0.0"', '1.0.0')).not.toThrow()
    expect(() => requirePublishedVersion('"2.0.0"', '1.0.0')).toThrow('expected version 1.0.0')
    expect(() => requirePublishedVersion('oops', '1.0.0')).toThrow('npm view: invalid JSON')
  })
})
