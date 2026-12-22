import { afterAll, describe, expect, test } from 'bun:test'

import {
  accordion,
  actionSet,
  badgeSet,
  buttonSet,
  disclosureSet,
  messageField,
  progress,
  radioGroup,
  sectionSet,
  slider,
  switchSet,
  tabs,
  toggleGroup
} from '#dom-css-tests/behaviours/library'

import { attributes, openReact, openVue } from './apps'

const apps = [await openReact(), await openVue()]
afterAll(() => Promise.all(apps.map((app) => app.close())))

// What holds of a generated component whichever framework it is for.
describe.each(apps.map((app) => [app.framework, app] as const))('in %s', (framework, app) => {
  test('a switch shows whether it is on, or disabled', async () => {
    const { html } = await app.generate(switchSet())
    const states = async (props = {}) => {
      const [root] = (await html(props)).match(/<button[^>]*>/) ?? []
      return ['role', 'data-state', 'aria-checked'].map(
        (name) => attributes(root ?? '', /./, name)[0]
      )
    }
    expect(await states()).toEqual(['switch', 'unchecked', 'false'])
    expect(await states(app.startingAt({ checked: true }))).toEqual(['switch', 'checked', 'true'])
    expect(await states({ checked: true })).toEqual(['switch', 'checked', 'true'])
    expect(await html()).not.toContain(' data-disabled')
    expect(await html({ disabled: true })).toContain(' data-disabled')
  })

  test('a disclosure says on its root whether it is open', async () => {
    const { html } = await app.generate(disclosureSet())
    expect(await html()).toMatch(/^<div data-state="closed"/)
    expect(await html(app.startingAt({ open: true }))).toMatch(/^<div data-state="open"/)
  })

  test('words that are a property come from a prop, or from the design without it', async () => {
    const { html, stories } = await app.generate(actionSet())
    expect(await html()).toContain('>Save<')
    const sent = await html({ label: 'Send <now>' })
    expect(sent).toContain('>Send &lt;now&gt;<')
    expect(sent).not.toContain('Save')
    // The prop is for the words, and no attribute of the button.
    expect(sent).not.toContain('label=')
    expect(stories.default.args.label).toBe('Save')
    expect(stories.default.argTypes?.label).toEqual({ control: 'text' })
  })

  test('a copy of another component is that component, and an icon comes from Iconify', async () => {
    const { files, html } = await app.generate(sectionSet())
    const source = files.get(app.file('Section'))
    expect(source).toContain(app.importOf('Switch'))
    expect(source).toContain(`@iconify/${framework}`)
    // It is in what the section opens on, drawn on there, and once.
    const opened = await html(app.startingAt({ open: true }))
    expect(attributes(opened, /role="switch"/, 'data-state')).toEqual(['checked'])
  })

  test('tabs show the panel of the tab that is chosen, by the words on it', async () => {
    const { html } = await app.generate(tabs())
    const first = await html()
    expect(attributes(first, /role="tablist"/, 'role')).toHaveLength(1)
    expect(first).toContain('Account settings')
    expect(first).not.toContain('Password settings')
    const second = await html(app.startingAt({ value: 'password' }))
    expect(second).toContain('Password settings')
    expect(second).not.toContain('Account settings')
  })

  test('a radio group has a component for its items, and chooses one of them', async () => {
    const { files, html } = await app.generate(radioGroup())
    expect([...files.keys()]).toContain(app.file('PlanItem'))
    const chosen = (page: string) => attributes(page, /role="radio"/, 'aria-checked')
    const asDrawn = await html()
    expect(chosen(asDrawn)).toEqual(['false', 'true', 'false'])
    expect(asDrawn.match(/Basic|Pro|Team/g)).toEqual(
      expect.arrayContaining(['Basic', 'Pro', 'Team'])
    )
    expect(chosen(await html(app.startingAt({ value: 'team' })))).toEqual([
      'false',
      'false',
      'true'
    ])
  })

  test('the items of a toggle group are its own, though the toggle is a component too', async () => {
    const { files, html } = await app.generate(toggleGroup())
    const source = files.get(app.file('Plan')) ?? ''
    expect(source).toContain(app.importOf('PlanItem'))
    expect(source).not.toContain(app.importOf('Toggle'))
    expect(attributes(await html(), /data-state="o/, 'data-state')).toEqual(['on', 'off'])
  })

  test('an accordion starts closed, or opens the item that it is given', async () => {
    const { html } = await app.generate(accordion())
    const closed = await html()
    const expanded = (page: string) => attributes(page, /^<button.*aria-expanded/, 'aria-expanded')
    expect(expanded(closed)).toEqual(['false', 'false'])
    expect(expanded(await html(app.startingAt({ value: 'usage' })))).toEqual(['false', 'true'])
    // Each trigger is in a heading, whose margins and font the design has nothing of.
    const headings = attributes(closed, /^<h3/, 'style').map((style) => style?.replace(/;$/, ''))
    expect(headings).toEqual(['margin:0;font:inherit', 'margin:0;font:inherit'])
  })

  test('a button says its size in an attribute that its styles go by', async () => {
    const { html } = await app.generate(buttonSet())
    const large = await html({ size: 'Large' })
    expect(large).toStartWith('<button')
    expect(attributes(large, /^<button/, 'type')).toEqual(['button'])
    expect(attributes(large, /^<button/, 'data-size')).toEqual(['Large'])
  })

  test('a component without a behaviour takes its properties as props and slots', async () => {
    const { html, htmlWith } = await app.generate(badgeSet())
    const asDrawn = await html()
    expect(attributes(asDrawn, /data-tone/, 'data-tone')).toEqual(['Neutral'])
    expect(asDrawn).toContain('New')
    expect(asDrawn).toContain('Note')
    const other = await html({ tone: 'Danger', label: 'Hot' })
    expect(attributes(other, /data-tone/, 'data-tone')).toEqual(['Danger'])
    expect(other).toContain('Hot')
    expect(other).not.toContain('New')
    // The dot is no element at all until it is turned on.
    const boxes = (page: string) => page.match(/<div/g)?.length
    expect([boxes(asDrawn), boxes(await html({ icon: true }))]).toEqual([2, 3])
    const filled = await htmlWith('extra', 'Custom')
    expect(filled).toContain('<b>Custom</b>')
    expect(filled).not.toContain('Note')
  })

  test('the range of a slider reaches its value', async () => {
    const { html } = await app.generate(slider())
    const at = (value: number) => app.startingAt({ value: framework === 'react' ? [value] : value })
    expect(await html()).toContain('right:40%')
    expect(await html(at(25))).toContain('right:75%')
    expect(attributes(await html(), /aria-valuemax/, 'aria-valuemax')).toEqual(['100'])
  })

  test('a progress bar is filled by its share of the range, and never past the end', async () => {
    const { html } = await app.generate(progress())
    const filled = async (props = {}) => /width:([\d.]+%)/.exec(await html(props))?.[1]
    expect(await filled()).toBe('25%')
    expect(await filled({ value: 150 })).toBe('75%')
    expect(await filled({ value: 500 })).toBe('100%')
  })

  test('a textarea starts with the words it is drawn with', async () => {
    const { html } = await app.generate(messageField())
    expect(await html()).toMatch(/<textarea[^>]*>Tell us more<\/textarea>/)
  })

  test('stories start the control, so that one can then operate it', async () => {
    const { component, stories } = await app.generate(switchSet())
    expect(stories.default.component).toBe(component)
    expect(stories.default.args).toEqual({
      ...app.startingAt({ checked: false }),
      disabled: false
    })
    expect(stories.Checked.args).toEqual(app.startingAt({ checked: true }))
    expect(stories.Default.play).toBeFunction()
  })

  test('each state has a story, of which Storybook can show the first alone', async () => {
    const { stories } = await app.generate(switchSet())
    const { default: meta, ...states } = stories
    expect(meta.tags).toContain('kalka')
    expect(
      Object.fromEntries(Object.entries(states).map(([name, { tags }]) => [name, tags]))
    ).toEqual({ Default: undefined, Checked: ['variant'], Disabled: ['variant'] })
  })
})
