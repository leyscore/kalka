import {
  at,
  component,
  draw,
  frame,
  size,
  solid,
  use,
  vector,
  words,
  type Sketch
} from '#dom-css-tests/drawing'

import {
  emptyBehaviour,
  SceneGraph,
  withBehaviour,
  withIcon,
  type Behaviour,
  type ComponentPropertyDefinition,
  type SceneNode
} from '@kalka/scene-graph'

/** A component, or a set of them, and the document it is in. */
export interface Drawn {
  graph: SceneGraph
  set: SceneNode
}

type Values = Record<string, string>
type Fields = Partial<SceneNode>

interface VariantDesign {
  /** What each property of the variants can be, its value at rest first. */
  axes: Record<string, string[]>
  behaviour?: Behaviour
  /** Properties beside those that tell variants apart. */
  properties?: ComponentPropertyDefinition[]
  /** One variant, or null for a combination that the designer did not draw. */
  look: (values: Values) => [fields: Fields, ...children: Sketch[]] | null
}

export const PAINT = {
  grey: [solid(0.8, 0.84, 0.88)],
  darkGrey: [solid(0.72, 0.77, 0.84)],
  indigo: [solid(0.31, 0.27, 0.9)],
  white: [solid(1, 1, 1)],
  ink: [solid(0.07, 0.09, 0.15)],
  faint: [solid(0.61, 0.64, 0.69)]
}

function acts(kind: Behaviour['kind'], mapping: Partial<Behaviour> = {}): Behaviour {
  return { ...emptyBehaviour(kind), ...mapping }
}

const onOff = (propertyId: string, on: string, off: string) => ({ propertyId, on, off })
const part = (propertyId: string): Fields => ({
  componentPropertyReferences: [{ propertyId, field: 'SLOT_CONTENT' }]
})
const reads = (propertyId: string): Fields => ({
  componentPropertyReferences: [{ propertyId, field: 'TEXT' }]
})
const property = (
  type: ComponentPropertyDefinition['type'],
  name: string,
  defaultValue: string
): ComponentPropertyDefinition => ({ id: name.toLowerCase(), name, type, defaultValue })

function current(graph: SceneGraph, { id }: SceneNode): Drawn {
  const set = graph.getNode(id)
  if (!set) throw new Error('The component is gone')
  return { graph, set }
}

const firstPage = (graph: SceneGraph) => graph.getPages()[0].id

/** Every way to take one value of each axis, the last axis changing first. */
function combinations(axes: Record<string, string[]>): Values[] {
  let all: Values[] = [{}]
  for (const [axis, options] of Object.entries(axes))
    all = all.flatMap((values) => options.map((option) => ({ ...values, [axis]: option })))
  return all
}

/** A component set in a column, so that the variant at rest is the one at its top. */
export function drawVariants(
  name: string,
  { axes, behaviour, properties = [], look }: VariantDesign,
  graph = new SceneGraph()
): Drawn {
  const set = graph.createNode('COMPONENT_SET', firstPage(graph), {
    name,
    componentPropertyDefinitions: [
      ...Object.entries(axes).map(([axis, options]) => ({
        ...property('VARIANT', axis, options[0]),
        variantOptions: options
      })),
      ...properties
    ]
  })
  for (const [row, values] of combinations(axes).entries()) {
    const drawn = look(values)
    if (!drawn) continue
    const [fields, ...children] = drawn
    const variant = Object.entries(values).map(([axis, value]) => `${axis}=${value}`)
    const place = { ...at(0, row * 40, 40, 22), componentPropertyValues: values }
    draw(graph, set.id, component(variant.join(', '), { ...place, ...fields }, ...children))
  }
  if (behaviour) graph.updateNode(set.id, { pluginData: withBehaviour(set, behaviour) })
  return current(graph, set)
}

/** A component on its own, which has a behaviour but no variants. */
function drawAlone(
  sketch: Sketch,
  behaviour: Behaviour,
  graph = new SceneGraph(),
  properties: ComponentPropertyDefinition[] = []
): Drawn {
  const node = draw(graph, firstPage(graph), sketch)
  graph.updateNode(node.id, {
    pluginData: withBehaviour(node, behaviour),
    componentPropertyDefinitions: properties
  })
  return current(graph, node)
}

/** A switch whose thumb moves when it is on, and that is also drawn hovered and disabled. */
export function switchSet(graph?: SceneGraph): Drawn {
  return drawVariants(
    'Switch',
    {
      axes: { State: ['Off', 'On'], Interaction: ['Default', 'Hover', 'Disabled'] },
      behaviour: acts('switch', {
        booleans: { value: onOff('state', 'On', 'Off') },
        states: {
          propertyId: 'interaction',
          rest: 'Default',
          hover: 'Hover',
          disabled: 'Disabled'
        },
        parts: { thumb: 'thumb-slot' }
      }),
      look({ State, Interaction }) {
        const isOn = State === 'On'
        const off = Interaction === 'Hover' ? PAINT.darkGrey : PAINT.grey
        const thumb = { ...at(isOn ? 20 : 2, 2, 18, 18), fills: PAINT.white }
        return [
          { fills: isOn ? PAINT.indigo : off, opacity: Interaction === 'Disabled' ? 0.5 : 1 },
          frame('Thumb', { ...thumb, ...part('thumb-slot') })
        ]
      }
    },
    graph
  )
}

/** A checkbox that only has its indicator while checked. */
export function checkboxSet(): Drawn {
  const indicator = frame('Indicator', { ...at(4, 4, 10, 10), fills: PAINT.indigo })
  return drawVariants('Checkbox', {
    axes: { Checked: ['Off', 'On'] },
    behaviour: acts('checkbox', { booleans: { value: onOff('checked', 'On', 'Off') } }),
    look: ({ Checked }) => [{ fills: PAINT.white }, ...(Checked === 'On' ? [indicator] : [])]
  })
}

const LABEL = property('TEXT', 'Label', 'Option')
const label = words('Label', 'Option', { x: 24, ...reads('label') })

/** A toggle that says On or Off, and has a label too as the item of a group. */
export function toggleSet(graph?: SceneGraph, isItem = false): Drawn {
  return drawVariants(
    'Toggle',
    {
      axes: { Pressed: ['No', 'Yes'] },
      behaviour: acts('toggle', { booleans: { value: onOff('pressed', 'Yes', 'No') } }),
      properties: isItem ? [LABEL] : [],
      look({ Pressed }) {
        const state = words('Label', Pressed === 'Yes' ? 'On' : 'Off')
        return isItem ? [{}, state, label] : [{}, state]
      }
    },
    graph
  )
}

const HOVERS = { propertyId: 'interaction', rest: 'Default', hover: 'Hover' }

/** A button in two sizes, of which the large one was not drawn hovered. */
export function buttonSet(): Drawn {
  return drawVariants('Button', {
    axes: { Size: ['Small', 'Large'], Interaction: ['Default', 'Hover'] },
    behaviour: acts('button', { states: HOVERS }),
    look({ Size, Interaction }) {
      const isHovered = Interaction === 'Hover'
      if (Size === 'Large') return isHovered ? null : [{ ...size(160, 22), fills: PAINT.grey }]
      return [{ ...size(80, 22), fills: isHovered ? PAINT.darkGrey : PAINT.grey }]
    }
  })
}

/** A button whose words are a property of it. */
export function actionSet(): Drawn {
  return drawVariants('Action', {
    axes: { Interaction: ['Default', 'Hover'] },
    behaviour: acts('button', { states: HOVERS }),
    properties: [property('TEXT', 'Label', 'Save')],
    look: ({ Interaction }) => [
      { fills: Interaction === 'Hover' ? PAINT.darkGrey : PAINT.grey },
      words('Label', 'Save', reads('label'))
    ]
  })
}

function switchDrawnOn(graph: SceneGraph): SceneNode {
  const { set } = switchSet(graph)
  const on = graph.getChildren(set.id).find(({ name }) => name === 'State=On, Interaction=Default')
  if (!on) throw new Error('The switch is not drawn on')
  return on
}

const DISCLOSES = acts('collapsible', {
  booleans: { open: onOff('open', 'Yes', 'No') },
  parts: { trigger: 'trigger-slot', content: 'content-slot' }
})

/** A section that opens on a switch, another component of the document, under a bell and a title. */
export function sectionSet(): Drawn {
  const graph = new SceneGraph()
  const on = switchDrawnOn(graph)
  const bell = frame('bell', size(16, 16), vector('path', size(16, 16)))
  const heading = { ...size(160, 20), ...part('trigger-slot') }
  const trigger = frame('Trigger', heading, bell, words('Title', 'Notifications', { x: 20 }))
  const inside = { ...at(0, 24, 160, 30), ...part('content-slot') }
  const content = frame('Content', inside, use(on, 'Switch'))
  const drawn = drawVariants(
    'Section',
    {
      axes: { Open: ['No', 'Yes'] },
      behaviour: DISCLOSES,
      look: ({ Open }) => [size(160, 60), trigger, ...(Open === 'Yes' ? [content] : [])]
    },
    graph
  )
  for (const icon of graph.nodesNamed('bell'))
    graph.updateNode(icon.id, { pluginData: withIcon(icon, { name: 'lucide:bell' }) })
  return drawn
}

/** A toggle whose badge is a frame while it is off, and the switch while it is on. */
export function alertSet(): Drawn {
  const graph = new SceneGraph()
  const pressed = use(switchDrawnOn(graph), 'Badge')
  const resting = frame('Badge', { ...size(20, 20), fills: PAINT.grey })
  return drawVariants(
    'Alert',
    {
      axes: { Pressed: ['No', 'Yes'] },
      behaviour: acts('toggle', { booleans: { value: onOff('pressed', 'Yes', 'No') } }),
      look: ({ Pressed }) => [size(80, 30), Pressed === 'Yes' ? pressed : resting]
    },
    graph
  )
}

/** Tabs the way design JSX makes them, with a panel for each, of which the first shows. */
export function tabs(): Drawn {
  const names = ['Account', 'Password']
  const triggers = names.map((name, index) =>
    frame(
      'Trigger',
      { ...at(index * 90, 0, 80, 24), fills: index === 0 ? PAINT.indigo : PAINT.grey },
      words('Label', name)
    )
  )
  const panels = names.map((name, index) =>
    frame('Panel', { ...size(200, 80), visible: index === 0 }, words('Body', `${name} settings`))
  )
  return drawAlone(
    component(
      'Settings',
      size(200, 120),
      frame('List', { ...size(200, 24), ...part('list-slot') }, ...triggers),
      frame('Panels', { ...at(0, 30, 200, 80), ...part('panels-slot') }, ...panels)
    ),
    acts('tabs', { parts: { list: 'list-slot', panels: 'panels-slot' } })
  )
}

/** The words of an instance, and of its layers, as Kalka sets them with its property. */
function sayInstead(graph: SceneGraph, instance: SceneNode, text: string): void {
  graph.updateNode(instance.id, {
    componentPropertyAssignments: { ...instance.componentPropertyAssignments, label: text }
  })
  for (const layer of graph.nodesOfType('TEXT'))
    if (graph.isDescendant(layer.id, instance.id)) graph.updateNode(layer.id, { text })
}

/** A component that holds copies of an item, each with its own label, one of them drawn on. */
function groupOf(
  { graph, set }: Drawn,
  kind: 'radioGroup' | 'toggleGroup' | 'accordion',
  labels: string[],
  chosen?: string
): Drawn {
  const [off, on] = graph.getChildren(set.id)
  const items = labels.map((text, row) => use(text === chosen ? on : off, 'Item', { y: row * 30 }))
  const holder = frame('Items', { ...size(200, 120), ...part('items-slot') }, ...items)
  const group = drawAlone(
    component('Plan', size(200, 120), holder),
    acts(kind, { parts: { items: 'items-slot' } }),
    graph
  )
  for (const [row, item] of itemsOf(group).entries()) sayInstead(graph, item, labels[row])
  return group
}

/** The items that a group holds. */
export function itemsOf({ graph, set }: Drawn): SceneNode[] {
  return graph.getChildren(graph.getChildren(set.id)[0].id)
}

/** Three plans to choose from, with the second chosen. */
export function radioGroup(): Drawn {
  const radio = drawVariants('Radio', {
    axes: { Checked: ['Off', 'On'] },
    behaviour: acts('radio', { booleans: { value: onOff('checked', 'On', 'Off') } }),
    properties: [LABEL],
    look: ({ Checked }) => [
      size(120, 20),
      frame('Dot', { ...size(16, 16), fills: Checked === 'On' ? PAINT.indigo : PAINT.grey }),
      label
    ]
  })
  return groupOf(radio, 'radioGroup', ['Basic', 'Pro', 'Team'], 'Pro')
}

/** Toggles of which the first is pressed. The document has the toggle on its own too. */
export function toggleGroup(): Drawn {
  return groupOf(toggleSet(undefined, true), 'toggleGroup', ['Left', 'Center'], 'Left')
}

/** A title that opens on what is under it. */
export function disclosureSet(isItem = false): Drawn {
  const trigger = frame(
    'Trigger',
    { ...size(40, 10), ...part('trigger-slot') },
    words('Title', 'Details')
  )
  const content = frame('Content', { ...at(0, 12, 40, 10), ...part('content-slot') })
  return drawVariants('Disclosure', {
    axes: { Open: ['No', 'Yes'] },
    behaviour: DISCLOSES,
    properties: isItem ? [LABEL] : [],
    look: ({ Open }) => [
      {},
      trigger,
      ...(Open === 'Yes' ? [content] : []),
      ...(isItem ? [label] : [])
    ]
  })
}

/** Two items to open, both closed. */
export function accordion(): Drawn {
  return groupOf(disclosureSet(true), 'accordion', ['Billing', 'Usage'])
}

/** A bar with another in it that is as long as the value says. */
function track(length: number, height: number, inner: string, filled: number, y = 0): Sketch {
  return frame(
    'Track',
    { ...at(0, y, length, height), fills: PAINT.grey, ...part('track-slot') },
    frame(inner, {
      ...size(filled, height),
      fills: PAINT.indigo,
      ...part(`${inner.toLowerCase()}-slot`)
    })
  )
}

/** A slider at 60, from 0 to 100 by 5. */
export function slider(): Drawn {
  const thumb = { ...at(110, 0, 20, 20), fills: PAINT.white, ...part('thumb-slot') }
  return drawAlone(
    component('Volume', size(200, 20), track(200, 4, 'Range', 120, 8), frame('Thumb', thumb)),
    acts('slider', {
      parts: { track: 'track-slot', range: 'range-slot', thumb: 'thumb-slot' },
      numbers: { value: { min: 0, max: 100, step: 5, default: 60 } }
    })
  )
}

/** A progress bar at 50, from 0 to 200. */
export function progress(): Drawn {
  return drawAlone(
    component('Upload', size(200, 8), track(200, 8, 'Indicator', 50)),
    acts('progress', {
      parts: { track: 'track-slot', indicator: 'indicator-slot' },
      numbers: { value: { min: 0, max: 200, step: 1, default: 50 } }
    })
  )
}

/** A number field at 2, from 1 to 10, as wide as its number and the two buttons around it. */
export function numberField(): Drawn {
  const stepper = (name: string) =>
    frame(name, {
      ...size(24, 24),
      fills: PAINT.grey,
      ...part(`${name.toLowerCase()}-slot`)
    })
  const row: Fields = {
    ...size(80, 24),
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    itemSpacing: 8
  }
  const count = words('Count', '2', reads('count'))
  return drawAlone(
    component('Quantity', row, stepper('Decrement'), count, stepper('Increment')),
    acts('numberField', {
      texts: { text: { propertyId: 'count' } },
      parts: { decrement: 'decrement-slot', increment: 'increment-slot' },
      numbers: { value: { min: 1, max: 10, step: 1, default: 2 } }
    }),
    undefined,
    [property('TEXT', 'Count', '2')]
  )
}

/** A field drawn empty, with a faint placeholder, and filled in, with words in ink. */
export function emailField(): Drawn {
  return drawVariants('Email', {
    axes: { Filled: ['No', 'Yes'] },
    behaviour: acts('textField', {
      texts: { value: { propertyId: 'email' } },
      booleans: { filled: onOff('filled', 'Yes', 'No') }
    }),
    properties: [property('TEXT', 'Email', 'Email')],
    look({ Filled }) {
      const [text, fills] =
        Filled === 'Yes' ? ['ada@example.com', PAINT.ink] : ['Email', PAINT.faint]
      const box = { ...size(240, 36), strokes: [] }
      return [box, words('Value', text, { fills, ...reads('email') })]
    }
  })
}

/** A textarea that is only drawn with words in it. */
export function messageField(): Drawn {
  const value = words('Value', 'Tell us more', reads('message'))
  return drawAlone(
    component('Message', size(240, 80), value),
    acts('textarea', { texts: { value: { propertyId: 'message' } } }),
    undefined,
    [property('TEXT', 'Message', 'Tell us more')]
  )
}

/** A badge with no behaviour: two tones, words, a dot to turn on, and a slot with a note in it. */
export function badgeSet(): Drawn {
  const dot = frame('Dot', {
    ...size(8, 8),
    visible: false,
    componentPropertyReferences: [{ propertyId: 'icon', field: 'VISIBLE' }]
  })
  const extra = frame('Extra', { ...size(20, 20), ...part('extra') }, words('Note', 'Note'))
  return drawVariants('Badge', {
    axes: { Tone: ['Neutral', 'Danger'] },
    properties: [
      property('TEXT', 'Label', 'New'),
      property('BOOLEAN', 'Icon', 'false'),
      property('SLOT', 'Extra', '')
    ],
    look: ({ Tone }) => [
      { ...size(80, 24), fills: Tone === 'Danger' ? PAINT.indigo : PAINT.grey },
      dot,
      words('Label', 'New', reads('label')),
      extra
    ]
  })
}
