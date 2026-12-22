import { afterAll, describe, expect, test } from 'bun:test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  accordion,
  alertSet,
  badgeSet,
  emailField,
  messageField,
  numberField,
  progress,
  slider,
  switchSet,
  tabs,
  toggleGroup,
  type Drawn
} from '#dom-css-tests/behaviours/library'
import { draw, frame, size, words } from '#dom-css-tests/drawing'
import { cssRules } from '#dom-css-tests/helpers'
import ts from 'typescript'

import { attributes, openReact } from './apps'

const app = await openReact()
afterAll(() => app.close())

/** What a strict TypeScript project has against a generated component. */
async function complaints(drawn: Drawn): Promise<string[]> {
  const { folder } = await app.generate(drawn)
  const styles = join(folder, 'css-modules.d.ts')
  await writeFile(
    styles,
    `declare module '*.module.css' {
      const classes: Record<string, string>
      export default classes
    }`
  )
  const program = ts.createProgram([styles, join(folder, app.file(drawn.set.name))], {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler
  })
  return ts
    .getPreEmitDiagnostics(program)
    .map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, '\n'))
}

/** A number field with a slot, so that it needs types of React that no other control does. */
function numberFieldWithHint(): Drawn {
  const { graph, set } = numberField()
  graph.updateNode(set.id, {
    componentPropertyDefinitions: [
      ...set.componentPropertyDefinitions,
      { id: 'hint', name: 'Hint', type: 'SLOT', defaultValue: '' }
    ]
  })
  const slot = {
    ...size(20, 20),
    componentPropertyReferences: [{ propertyId: 'hint', field: 'SLOT_CONTENT' as const }]
  }
  draw(graph, set.id, frame('Hint', slot, words('Note', '?')))
  return { graph, set: graph.getNode(set.id) ?? set }
}

test.each<[string, Drawn]>([
  ['a badge with a slot', badgeSet()],
  ['a slider', slider()],
  ['a progress bar', progress()],
  ['a number field', numberField()],
  ['a number field with a slot', numberFieldWithHint()],
  ['a text field', emailField()],
  ['a textarea', messageField()],
  // Radix has other props for a group that one item, or several, can be chosen in.
  ['an accordion', accordion()],
  ['a toggle group', toggleGroup()]
])('%s passes the type checks of an app', async (_, drawn) => {
  expect(await complaints(drawn)).toEqual([])
})

test('a component is a module with its styles beside it, and takes a class', async () => {
  const { files, html } = await app.generate(switchSet())
  expect([...files.keys()].sort()).toEqual(['Switch.module.css', 'Switch.stories.ts', 'Switch.tsx'])
  // Bun gives a CSS module no classes, so the one here is the caller's alone.
  expect(attributes(await html({ className: 'mine' }), /role="switch"/, 'class')).toEqual(['mine'])
})

test('a number field is an input for numbers, between buttons that say what they do', async () => {
  const { html } = await app.generate(numberField())
  const drawn = await html()
  const input = ['type', 'min', 'max', 'value'].map((name) => attributes(drawn, /^<input/, name))
  expect(input.flat()).toEqual(['number', '1', '10', '2'])
  expect(attributes(drawn, /^<button/, 'aria-label')).toEqual(['Decrease', 'Increase'])
  expect(attributes(await html({ defaultValue: 7 }), /^<input/, 'value')).toEqual(['7'])
})

test('a text field gives its input the props, and its root the class', async () => {
  const { html } = await app.generate(emailField())
  const field = await html({ name: 'email', className: 'mine' })
  expect(attributes(field, /^<input/, 'name')).toEqual(['email'])
  expect(attributes(field, /^<input/, 'placeholder')).toEqual(['Email'])
  expect(attributes(field, /mine/, 'class')).toHaveLength(1)
  expect(field).toMatch(/^<div class="[^"]*mine/)
})

describe('styles', () => {
  test('of every tab are those of one at rest, and those of the first while it is active', async () => {
    const { files } = await app.generate(tabs())
    const rules = cssRules(files.get('Settings.module.css') ?? '')
    const triggers = ['.settings .settings__trigger', '.settings .settings__trigger-2']
    const [first, second] = triggers.map((selector) => rules.get(selector))
    expect(first?.['background-color']).toBeDefined()
    expect(first?.['background-color']).toBe(second?.['background-color'])
    // Where it is stays its own.
    expect([first?.left, second?.left]).toEqual(['0px', '90px'])
    for (const selector of triggers)
      expect(rules.get(`${selector}[data-state="active"]`)).toEqual({
        'background-color': '#4F45E6'
      })
  })

  test('hide the frame where a state has a component instead, and the reverse', async () => {
    const { files, html } = await app.generate(alertSet())
    expect(attributes(await html(), /role="switch"/, 'role')).toHaveLength(1)
    const rules = cssRules(files.get('Alert.module.css') ?? '')
    const display = (selector: string) => rules.get(selector)?.display
    const pressed = '.alert[data-state="on"]'
    expect(display('.alert .alert__badge')).toBe('none')
    expect(rules.get(`${pressed} .alert__badge`)).toEqual({ display: 'revert' })
    expect(rules.get(`${pressed} .alert__badge-2`)).toEqual({ display: 'none' })
  })
})
