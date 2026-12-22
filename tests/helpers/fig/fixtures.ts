import { readFileSync } from 'node:fs'

import * as v from 'valibot'

import { testPath } from '../paths'

export const FIXTURES = testPath('fixtures')

const jsonObject = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown()))

/** A JSON file of `tests/fixtures` that holds an object. */
export const readFixtureObject = (name: string) =>
  v.parse(jsonObject, readFileSync(testPath('fixtures', name), 'utf8'))

/** The bytes alone, without what else the buffer they are in may hold. */
export const uint8ArrayToArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  Uint8Array.from(bytes).buffer
