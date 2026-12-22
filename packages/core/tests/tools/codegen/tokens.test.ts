import { describe, expect, test } from 'bun:test'

import { Agent } from '#core-tests/helpers/agent'

/** What an agent gets for a theme whose accent is a color of a palette, but for one mode. */
function tokensOf(input: Record<string, unknown>) {
  const agent = new Agent()
  const { graph } = agent
  const palette = graph.createCollection('Palette')
  const theme = graph.createCollection('Theme')
  graph.renameMode(theme.id, theme.defaultModeId, 'Day')
  graph.addMode(theme.id, 'night', 'Night')
  const teal = { r: 0, g: 0.5, b: 0.5, a: 1 }
  const { id: aliasId } = graph.createVariable('Teal/600', 'COLOR', palette.id, teal)
  const accent = graph.createVariable('Accent', 'COLOR', theme.id, { aliasId })
  accent.valuesByMode.night = { r: 0.4, g: 1, b: 1, a: 1 }
  graph.createVariable('Gutter', 'FLOAT', theme.id, 8)
  return Promise.resolve(agent.run('design_to_tokens', input))
}

describe('an agent gets the variables of a document as', () => {
  test('CSS, where a variable that follows another still does, and a mode has its own', async () => {
    expect(await tokensOf({ format: 'css' })).toMatchObject({
      tokenCount: 3,
      issues: [],
      output: expect.stringMatching(
        /--color-accent: var\(--color-teal-600\);[^]*\[data-theme="night"\] \{\n {2}--color-accent: #66FFFF;\n\}/
      )
    })
  })

  test('CSS with only those it asks for, even if they follow one that is not there', async () => {
    const asked = { format: 'css', collection: 'theme', type: 'COLOR' }
    const { output, tokenCount } = (await tokensOf(asked)) as Record<string, string | number>
    const declared = [...String(output).matchAll(/^ *(--[\w-]+):/gm)].map(([, name]) => name)

    expect(tokenCount).toBe(1)
    expect(new Set(declared)).toEqual(new Set(['--color-accent']))
    expect(output).toContain('--color-accent: var(--color-teal-600);')
  })

  test('a theme of Tailwind 4, with a variant for its mode', async () => {
    const { output } = (await tokensOf({ format: 'tailwind' })) as { output: string }
    expect(output).toStartWith('@theme {')
    // Tailwind has no utilities for a length of this name, so it stays a plain variable.
    expect(output).toContain(':root {\n  --gutter: 8px;\n}')
    expect(output).toContain(
      '@custom-variant night (&:where([data-theme="night"], [data-theme="night"] *));'
    )
  })
})

test('an agent is told when the file it imports has no token, and why', async () => {
  const load = (token: object) =>
    new Agent().run('import_design_tokens', {
      add_missing: true,
      styles: true,
      files: [{ path: 'colors.json', text: JSON.stringify({ brand: { ink: token } }) }]
    })
  const read = await load({ $type: 'color', $value: '#123456' })
  expect(read).toMatchObject({ added: 1 })
  expect(read).not.toHaveProperty('note')
  // Tokens were written like this before there was a standard.
  expect(await load({ type: 'color', value: '#123456' })).toMatchObject({
    added: 0,
    note: expect.stringContaining('$value')
  })
})
