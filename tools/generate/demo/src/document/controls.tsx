/** @jsxImportSource @kalka/design-jsx */
import {
  type BaseProps,
  Button,
  Checkbox,
  Component,
  Instance,
  Slider,
  Switch,
  Tabs,
  TextField,
  type TreeNode
} from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

import { ACCENT, column, draw, INK, MUTED, row, SURFACE, text, TINT } from './kit.ts'

const LINE = '#CBD5E1'
const LEFT = 60
const GAP = 48

/** How a button looks in each state of its interaction. */
const BUTTON_STATES: Record<string, BaseProps> = {
  Default: { bg: ACCENT },
  Hover: { bg: '#4338CA' },
  Pressed: { bg: '#3730A3' },
  Focus: { bg: ACCENT, stroke: INK, strokeWidth: 2 },
  Disabled: { bg: '#E2E8F0' }
}

const TAB_PANELS = {
  Profile: 'Your name and photo, as teammates see them.',
  Notifications: 'Choose what reaches your inbox.',
  Billing: 'Plan, invoices, and payment method.'
}

const thumb: BaseProps = { y: 2, w: 18, h: 18, rounded: 9, bg: SURFACE }
const track: BaseProps = { x: 0, y: 8, h: 4, rounded: 2 }
const box: BaseProps = { w: 18, h: 18, rounded: 4 }

/** The main components, with the element names of Reka UI: each knows how it behaves. */
const CONTROLS = {
  button: (
    <Button.Root name="Button" states="Interaction" flex="row" gap={12} p={16}>
      {Object.entries(BUTTON_STATES).map(([state, look]) => (
        <Component name={`Interaction=${state}`} flex="row" px={16} py={8} rounded={8} {...look}>
          {text('Save', 13, { weight: 600, color: state === 'Disabled' ? MUTED : SURFACE })}
        </Component>
      ))}
    </Button.Root>
  ),
  switch: (
    <Switch.Root name="Switch" modelValue="State" flex="row" gap={16} p={16}>
      <Component name="State=Off" w={40} h={22} rounded={11} bg={LINE}>
        <Switch.Thumb x={2} {...thumb} />
      </Component>
      <Component name="State=On" w={40} h={22} rounded={11} bg={ACCENT}>
        <Switch.Thumb x={20} {...thumb} />
      </Component>
    </Switch.Root>
  ),
  checkbox: (
    <Checkbox.Root name="Checkbox" modelValue="Checked" flex="row" gap={16} p={16}>
      <Component name="Checked=Off" {...box} bg={SURFACE} stroke={LINE} strokeWidth={1.5} />
      <Component name="Checked=On" {...box} bg={ACCENT}>
        <Checkbox.Indicator x={5} y={5} w={8} h={8} rounded={2} bg={SURFACE} />
      </Component>
    </Checkbox.Root>
  ),
  slider: (
    <Slider.Root name="Slider" w={220} h={20} min={0} max={100} step={1} defaultValue={60}>
      <Slider.Track {...track} w={220} bg={TINT} />
      <Slider.Range {...track} w={132} bg={ACCENT} />
      <Slider.Thumb
        {...{ x: 122, y: 0, w: 20, h: 20, rounded: 10 }}
        {...{ bg: SURFACE, stroke: ACCENT, strokeWidth: 2 }}
      />
    </Slider.Root>
  ),
  field: (
    <TextField.Root
      {...{ name: 'Text field', flex: 'row', items: 'center', px: 12 }}
      {...{ w: 260, h: 36, rounded: 8, bg: SURFACE, stroke: LINE }}
    >
      <TextField.Input font="Inter" size={13} color={INK}>
        ada@example.com
      </TextField.Input>
    </TextField.Root>
  ),
  tabs: (
    <Tabs.Root name="Tabs" w={300} flex="col" gap={12}>
      <Tabs.List flex="row" gap={4} p={4} rounded={8} bg={TINT}>
        {Object.keys(TAB_PANELS).map((name) => (
          <Tabs.Trigger px={12} py={6} rounded={6}>
            {text(name, 12, { weight: 600 })}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {Object.values(TAB_PANELS).map((panel) => (
        <Tabs.Content w={300} flex="col">
          {text(panel, 13, { color: MUTED, w: 'fill' })}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  )
}

/** A line of the settings: what the control is for, then the control. */
const setting = (name: string, hint: string, control: TreeNode) =>
  row(name, { gap: 24, items: 'center' }, [
    column('Label', { gap: 2 }, [
      text(name, 13, { weight: 600 }),
      text(hint, 12, { color: MUTED, w: 'fill' })
    ]),
    control
  ])

const ABOUT =
  'Each main component has a behaviour from the Behaviour section: a switch, a slider, tabs, a text field. Press ⌥⌘↩ (View › Preview) and the card on the right runs as real Reka UI components; nothing you do there changes the document.'

/** Components that behave as controls, and a card made of their instances, which preview runs. */
export async function drawControls(graph: SceneGraph, pageId: string): Promise<void> {
  const header = await draw(
    graph,
    pageId,
    column('About this page', { w: 1056, gap: 8 }, [
      text('Components that work.', 20, { weight: 600 }),
      text(ABOUT, 13, { color: MUTED, w: 'fill', lineHeight: 20 })
    ])
  )
  graph.updateNode(header.id, { x: LEFT, y: LEFT })
  const y = LEFT + (graph.getNode(header.id)?.height ?? 0) + GAP

  const card: BaseProps = { gap: 24, p: 32, rounded: 16 }
  const library = await draw(
    graph,
    pageId,
    column('Components', { ...card, w: 480, bg: TINT }, [
      text('MAIN COMPONENTS', 12, { color: MUTED, weight: 600 })
    ])
  )
  graph.updateNode(library.id, { x: LEFT, y })

  /** An instance of a control, or of one of its variants. */
  const components = new Map<string, string>()
  for (const [name, control] of Object.entries(CONTROLS))
    components.set(name, (await draw(graph, library.id, control)).id)
  const use = (name: keyof typeof CONTROLS, variant?: string) => {
    const id = components.get(name) ?? ''
    const drawn = variant && graph.getChildren(id).find((child) => child.name === variant)
    return Instance({ of: drawn ? drawn.id : id })
  }

  const settings = await draw(
    graph,
    pageId,
    column('Account settings', { ...card, w: 520, bg: SURFACE, stroke: LINE }, [
      text('Account settings', 18, { weight: 600 }),
      use('tabs'),
      setting('Email alerts', 'Hear about mentions and replies.', use('switch', 'State=On')),
      setting(
        'Weekly digest',
        'A Monday summary of your projects.',
        use('checkbox', 'Checked=Off')
      ),
      setting('Volume', 'Notification sounds.', use('slider')),
      setting('Email', 'Where alerts go.', use('field')),
      use('button', 'Interaction=Default')
    ])
  )
  graph.updateNode(settings.id, { x: LEFT + 480 + GAP, y })
}
