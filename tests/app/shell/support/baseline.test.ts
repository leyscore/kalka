import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  BASELINE_ECMASCRIPT_LIB,
  BROWSER_BASELINE,
  browserslistQueries,
  missingSupportSentinels,
  SUPPORT_SENTINELS,
  viteBuildTarget
} from '@/app/shell/support/baseline'

import { repoPath } from '#tests/helpers/paths'

const Names = v.array(v.string())

describe('the oldest browsers supported', () => {
  test('are the ones the app is built for', () => {
    const targets = ['chrome111', 'edge111', 'firefox128', 'safari16.4', 'ios16.4']
    expect(viteBuildTarget()).toEqual(targets)
  })

  test('are the ones the linter checks Web APIs against', async () => {
    const Oxlint = v.object({ settings: v.object({ browsers: Names }) })
    const { settings } = v.parse(Oxlint, await Bun.file(repoPath('oxlint.json')).json())
    expect(settings.browsers).toEqual(browserslistQueries())
  })

  // Every program that ships to a browser: a newer built-in must be a type error in it.
  test.each(['.', ...['core', 'vue', 'dom-css', 'fig', 'pen'].map((name) => `packages/${name}`)])(
    'are the ones the types of %s know',
    async (folder) => {
      const Program = v.object({
        compilerOptions: v.object({ lib: Names, types: v.optional(Names) })
      })
      const json: unknown = await Bun.file(repoPath(`${folder}/tsconfig.json`)).json()
      const { lib, types } = v.parse(Program, json).compilerOptions
      expect(lib[0]).toBe(BASELINE_ECMASCRIPT_LIB)
      if (folder !== '.') return
      // Bun's globals differ from a browser's, so the app must not see them, nor leave it to
      // whichever types are installed.
      expect(types).toBeDefined()
      expect(types).not.toContain('bun')
    }
  )
})

describe('what an engine is tried for before the app starts', () => {
  test.each(Object.entries(BROWSER_BASELINE))(
    'is all in %s %d, and not all in the version before',
    (browser, oldest) => {
      const since = SUPPORT_SENTINELS.map(
        (sentinel) => v.parse(v.record(v.string(), v.number()), sentinel.since)[browser]
      )
      expect(since).not.toContain(undefined)
      expect(Math.max(...since)).toBe(oldest)
    }
  )

  test('is missing when its test fails, or cannot even run', () => {
    const sentinel = (name: string, tried: () => boolean) => ({ name, since: {}, test: tried })
    const broken = () => {
      throw new ReferenceError('CSS is not defined')
    }
    expect(
      missingSupportSentinels([
        sentinel('there', () => true),
        sentinel('not there', () => false),
        sentinel('out of reach', broken)
      ])
    ).toEqual(['not there', 'out of reach'])
  })
})
