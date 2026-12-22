import { describe, expect, test } from 'bun:test'

import { wrapEvalCode } from '@kalka/core/tools'

/** Runs the wrapped code as the eval tool does, as the body of an async function. */
function run(code: string): Promise<unknown> {
  const { constructor: AsyncFunction } = Object.getPrototypeOf(async () => undefined)
  return AsyncFunction(wrapEvalCode(code))()
}

describe('the code of an eval call', () => {
  test.each<[what: string, code: string, value: unknown]>([
    ['a number', '42', 42],
    ['an expression with its semicolon', '42;', 42],
    ['a string', '"hello"', 'hello'],
    ['a sum', '1 + 2', 3],
    ['an object', '({ a: 1 })', { a: 1 }],
    ['an array', '[1, 2, 3]', [1, 2, 3]],
    ['a call', 'JSON.stringify({ x: 1 })', '{"x":1}'],
    ['something to wait for', 'await Promise.resolve(7)', 7],
    ['a last line after others', 'const x = 10\nx * 2', 20],
    ['a last line that calls a method', 'const list = [3, 1, 2]\nlist.sort()', [1, 2, 3]],
    ['a value it returns itself', 'return 99', 99],
    ['nothing after a declaration', 'const x = 5', undefined]
  ])('gives %s', async (_, code, value) => {
    expect(await run(code)).toEqual(value)
  })

  test.each(['{', 'function f() {}', 'if (true) { 1 }', 'for (let i = 0; i < 1; i++) {}'])(
    'runs as a function of its own when it does not end in an expression: %s',
    (code) => expect(wrapEvalCode(code)).toContain('async ()')
  )
})
