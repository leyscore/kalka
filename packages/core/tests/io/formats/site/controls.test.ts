import { expect, test } from 'bun:test'

import { Canvas } from '#core-tests/helpers/design-jsx'

import {
  createBreakpoint,
  createPrototypeReaction,
  type PrototypeReaction,
  type SceneNode
} from '@kalka/scene-graph'

import { sitePages } from '#core/io/formats/site/pages'

const SWITCH = `<Switch.Root name="Toggle" modelValue="Power" states="Pointer">
  <Component name="Power=Off, Pointer=Default" w={40} h={20} bg="#cccccc"><Switch.Thumb x={2} y={2} w={16} h={16} bg="#ffffff" /></Component>
  <Component name="Power=On, Pointer=Default" w={40} h={20} bg="#2244ff"><Switch.Thumb x={22} y={2} w={16} h={16} bg="#ffffff" /></Component>
  <Component name="Power=Off, Pointer=Hover" w={40} h={20} bg="#999999"><Switch.Thumb x={2} y={2} w={16} h={16} bg="#ffffff" /></Component>
</Switch.Root>`

const TABS = `<Tabs.Root name="Settings" w={300} flex="col">
  <Tabs.List flex="row">
    <Tabs.Trigger bg="#111111"><Text color="#ffffff">Profile</Text></Tabs.Trigger>
    <Tabs.Trigger bg="#eeeeee"><Text color="#111111">Billing</Text></Tabs.Trigger>
  </Tabs.List>
  <Tabs.Content><Text>Who you are</Text></Tabs.Content>
  <Tabs.Content><Text>What you pay</Text></Tabs.Content>
</Tabs.Root>`

const EMAIL = `<TextField.Root name="Email" filled="Filled" w={240}>
  <Component name="Filled=No" w={240} h={40} flex="row"><TextField.Input color="#999999">you@example.com</TextField.Input></Component>
  <Component name="Filled=Yes" w={240} h={40} flex="row"><TextField.Input color="#111111">you@example.com</TextField.Input></Component>
</TextField.Root>`

/** A screen on the first page, which `fill` puts layers in. */
async function siteWith(fill: (canvas: Canvas, home: SceneNode) => Promise<void> | void) {
  const canvas = new Canvas()
  const { graph } = canvas
  const page = graph.getPages()[0].id
  const home = graph.createNode('FRAME', page, { name: 'Home', width: 1440, height: 900 })
  await fill(canvas, home)
  const { pages, script } = await sitePages(graph, { scope: 'document' })
  return { pages, script, html: pages[0].html, css: pages[0].base.replaceAll(/\s+/g, '') }
}

/** Puts a component on a screen, in the variant of this name if it has variants. */
async function place(canvas: Canvas, home: SceneNode, jsx: string, name: string, variant = '') {
  const { layer } = await canvas.render(jsx)
  const variants = layer.type === 'COMPONENT_SET' ? canvas.inside(layer) : [layer]
  const main = variants.find((candidate) => candidate.name.startsWith(variant))
  if (!main) throw new Error(`No variant ${variant}`)
  canvas.graph.createInstance(main.id, home.id, { name })
}

/** The declarations of every rule whose selector has these words. */
const rulesOf = (css: string, ...words: string[]) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => words.every((word) => selector.includes(word)))
    .map(([, , style]) => style)
    .join(';')

test('a switch is one, and has a rule for each way it is drawn', async () => {
  const { html, css, script } = await siteWith((canvas, home) =>
    place(canvas, home, SWITCH, 'Wifi')
  )
  expect(html).toMatch(/<button[^>]* role="switch"[^>]* aria-checked="false"/)
  expect(html).toContain('aria-label="Wifi"')
  expect(rulesOf(css, 'data-state', 'checked')).toContain('#2244FF')
  expect(rulesOf(css, ':hover')).toContain('#999999')
  expect(script).toContain('CLICKS.switch')
  expect(script).not.toContain('CLICKS.tabs')
})

test('one drawn on looks as one that was turned on, so both can be one component', async () => {
  const site = (variant: string) =>
    siteWith((canvas, home) => place(canvas, home, SWITCH, 'Wifi', variant))
  const [off, on] = await Promise.all([site('Power=Off'), site('Power=On')])
  expect(on.css).toBe(off.css)
  expect(on.html).toMatch(/aria-checked="true"[^>]* data-state="checked"/)
})

test('a state is drawn again for a smaller screen when it differs there', async () => {
  const { css } = await siteWith(async (canvas, home) => {
    await place(canvas, home, SWITCH, 'Wifi')
    const phone = createBreakpoint(canvas.graph, home.id, 390, 'Phone')
    const [, on] = canvas.inside(canvas.named('Toggle'))
    const wifi = phone && canvas.inside(canvas.at(phone.id)).at(0)
    if (!wifi) throw new Error('The phone has no switch')
    canvas.graph.updateNode(on.id, { cornerRadius: 6 })
    canvas.graph.updateNode(wifi.id, { width: 80 })
  })
  const [wide, narrow] = css.split('@media')
  expect(rulesOf(wide, 'data-state')).toContain('border-radius:6px')
  expect(narrow).toContain('width:80px')
})

test('tabs show the panel of the one selected and hide the others', async () => {
  const { html, css } = await siteWith((canvas, home) => place(canvas, home, TABS, 'Settings'))
  expect(html.match(/role="tab"/g)).toHaveLength(2)
  expect(html.match(/role="tabpanel"[^>]* hidden/g)).toHaveLength(1)
  expect(rulesOf(css, 'data-state', 'active')).toContain('#111111')
})

test('a field can be typed in, what it says when empty being its placeholder', async () => {
  const { html, css } = await siteWith((canvas, home) => place(canvas, home, EMAIL, 'Email'))
  expect(html).toMatch(/<input[^>]* placeholder="you@example.com"/)
  expect(html).not.toContain('>you@example.com<')
  expect(rulesOf(css, ':placeholder-shown')).toContain('#111111')
})

test('the items of a group work inside it, each inside the instance of the group', async () => {
  const { html, script } = await siteWith(async (canvas, home) => {
    const item = await canvas.render(`<Accordion.Item name="Question" open="Open">
      <Component name="Open=No" w={320} flex="col"><Accordion.Trigger><Text>Trial?</Text></Accordion.Trigger><Accordion.Content><Text>Two weeks</Text></Accordion.Content></Component>
      <Component name="Open=Yes" w={320} flex="col"><Accordion.Trigger><Text>Trial?</Text></Accordion.Trigger><Accordion.Content><Text>Two weeks</Text></Accordion.Content></Component>
    </Accordion.Item>`)
    const one = `<Accordion.Item of="${item.layer.id}" />`
    await place(
      canvas,
      home,
      `<Accordion.Root name="Faq" flex="col">${one}${one}</Accordion.Root>`,
      'Faq'
    )
  })
  expect(html.match(/data-control="accordion"/g)).toHaveLength(1)
  expect(html.match(/data-control="collapsible"/g)).toHaveLength(2)
  expect(html.match(/<button[^>]* aria-expanded="false"/g)).toHaveLength(2)
  expect(script).toContain("siblings(control, 'accordion')")
})

test('a slider has an input over it, and its parts follow the value', async () => {
  const { html, css } = await siteWith((canvas, home) =>
    place(
      canvas,
      home,
      `<Slider.Root name="Volume" w={200} h={20} min={0} max={100} step={5} defaultValue={60}><Slider.Track y={8} w={200} h={4} bg="#cccccc"><Slider.Range w={120} h={4} bg="#2244ff" /></Slider.Track><Slider.Thumb x={108} w={20} h={20} bg="#112288" /></Slider.Root>`,
      'Volume'
    )
  )
  expect(html).toMatch(/<input[^>]* type="range"[^>]* step="5"/)
  expect(css).toContain('--fill:0.6')
  expect(css).toContain('left:calc(var(--fill)*(100%-20px))')
  expect(css).toContain('width:calc(var(--fill)*100%)')
})

/** What has a click on a layer open a frame over the screen. */
function opens(frame: SceneNode): PrototypeReaction {
  const reaction = createPrototypeReaction(frame.id)
  return {
    ...reaction,
    actions: reaction.actions.map((action) =>
      action.type === 'NODE' ? { ...action, navigation: 'OVERLAY' } : action
    )
  }
}

test('a frame that opens over a screen is a popover of it, and no page', async () => {
  const { pages, html, script } = await siteWith(({ graph }, home) => {
    const menu = graph.createNode('FRAME', home.parentId ?? '', {
      name: 'Main menu',
      width: 400,
      height: 900,
      overlayPositionType: 'MANUAL'
    })
    graph.createNode('TEXT', menu.id, { name: 'Entry', text: 'Pricing' })
    graph.createNode('FRAME', home.id, { name: 'More', reactions: [opens(menu)] })
  })
  expect(pages.map(({ route }) => route)).toEqual(['/'])
  expect(html).toMatch(/<button[^>]* popovertarget="main-menu"/)
  expect(html).toMatch(/<div id="main-menu" popover="auto"/)
  expect(html).toContain('Pricing')
  expect(script).toContain('togglePopover')
})

test('a screen without a control has no script', async () => {
  const { script } = await siteWith(({ graph }, home) => {
    graph.createNode('TEXT', home.id, { name: 'Title', text: 'Hello' })
  })
  expect(script).toBe('')
})
