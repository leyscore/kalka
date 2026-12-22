import { describe, expect, test } from 'bun:test'

import { convertDesignJSXRoots } from '@/app/code/sandbox/convert'
import { resolveDesignJSXLimits, type DesignJSXSandboxLimits } from '@/app/code/sandbox/types'
import { validateDesignJSXOutput } from '@/app/code/sandbox/validate'

const box = (props: object = {}, ...children: unknown[]) => ({ type: 'frame', props, children })
const call = (helper: string, ...args: unknown[]) => ({ __kalkaHelper: helper, args })

const accept = (output: unknown, limits?: DesignJSXSandboxLimits) =>
  validateDesignJSXOutput(output, resolveDesignJSXLimits(limits))

test('what a program returns becomes layers, with its helpers called and its words as text', () => {
  const words = { type: 'text', props: {}, children: ['Page ', 2] }
  const [layer] = convertDesignJSXRoots(accept(box({ fill: call('solid', '#ff0000') }, words)))
  expect(layer).toMatchObject({ type: 'frame', props: { fill: { type: 'SOLID' } } })
  expect(layer.children).toEqual([{ type: 'text', props: {}, children: ['Page ', '2'] }])
})

describe('a program is refused', () => {
  test('if it returns no element', () => {
    for (const output of [undefined, [], [{ ...box(), children: null }]])
      expect(() => convertDesignJSXRoots(accept(output))).toThrow('must return an Kalka element')
  })

  test('if it returns more than plain data', () => {
    expect(() => accept(box({ since: new Date() }))).toThrow('plain structured data only')
    for (const key of ['constructor', 'prototype', '__proto__']) {
      const props = Object.fromEntries([[key, 'x']])
      expect(() => accept(box(props))).toThrow(`blocked key "${key}"`)
    }
  })

  test.each<[string, DesignJSXSandboxLimits, unknown]>([
    ['an array that is too long', { arrayLength: 1 }, box({}, 'a', 'b')],
    ['too many object properties', { objectKeys: 1 }, box({ a: 1, b: 2 })],
    ['a string that is too long', { stringLength: 2 }, 'abc'],
    ['too deeply nested', { depth: 2 }, [[['x']]]],
    ['too many elements', { elements: 1 }, box({}, box())],
    ['too large', { outputBytes: 1 }, true],
    ['too large', { outputBytes: 1 }, 1],
    ['too large', { outputBytes: 1 }, box()]
  ])('if it returns something with %s', (problem, limits, output) => {
    expect(() => accept(output, limits)).toThrow(problem)
  })

  test.each(['nothing', 'toString', 'constructor', 'valueOf'])(
    'if it calls %s, which is not a helper',
    (name) => {
      const output = accept(box({ fill: call(name) }))
      expect(() => convertDesignJSXRoots(output)).toThrow('Unknown Design JSX helper')
    }
  )
})
