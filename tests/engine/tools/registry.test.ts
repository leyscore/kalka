import { describe, expect, test } from 'bun:test'

// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toJsonSchema as toJSONSchema } from '@valibot/to-json-schema'
import { countBy } from 'es-toolkit'

import { ALL_TOOLS, isAtomicTool, isToolExposed } from '@kalka/core/tools'

describe('the interfaces that offer a tool', () => {
  test.each(['mcp', 'ai', 'webmcp'] as const)('include %s unless the tool opts out', (target) => {
    expect(isToolExposed({ exposure: {} }, target)).toBe(true)
    expect(isToolExposed({ exposure: { [target]: true } }, target)).toBe(true)
    expect(isToolExposed({ exposure: { [target]: false } }, target)).toBe(false)
  })

  test('do not lose a tool because others left it out', () => {
    expect(isToolExposed({ exposure: { webmcp: false, ai: false } }, 'mcp')).toBe(true)
  })
})

test('no two tools share a name', () => {
  const uses = Object.entries(countBy(ALL_TOOLS, ({ name }) => name))
  expect(uses.filter(([, count]) => count > 1)).toEqual([])
})

describe.each(ALL_TOOLS.map((tool) => [tool.name, tool] as const))('%s', (name, tool) => {
  test('says what it does and takes an object', () => {
    expect(name).not.toBeEmpty()
    expect(tool.description).not.toBeEmpty()
    expect(tool.execute).toBeFunction()
    expect(toJSONSchema(tool.input, { typeMode: 'input' }).type).toBe('object')
  })

  test('is said to change the document when it runs as a change', () => {
    expect(tool.mutates).toBe(tool.execution.mutation !== 'none')
  })

  const canRunOnPages =
    isToolExposed(tool, 'webmcp') && (tool.execution.mutation === 'none' || isAtomicTool(tool))
  if (canRunOnPages) {
    test('needs no more than the document, as web pages can call it', () => {
      const beyond = tool.capabilities.filter(
        (capability) => !/^document:(read|write)$/.test(capability)
      )
      expect(beyond).toEqual([])
    })
  }
})
