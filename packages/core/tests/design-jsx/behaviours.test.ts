import { describe, expect, test } from 'bun:test'

import { Canvas } from '#core-tests/helpers/design-jsx'

import { sceneNodeToJSX } from '@kalka/design-jsx'
import { missingBindings, readBehaviour, type SceneNode } from '@kalka/scene-graph'

const TOGGLE = `
  <Switch.Root name="Toggle" modelValue="Power" states="Pointer">
    <Component name="Power=Off, Pointer=Default" w={40} h={20}><Switch.Thumb x={2} y={2} w={16} h={16} /></Component>
    <Component name="Power=On, Pointer=Default" w={40} h={20}><Switch.Thumb x={22} y={2} w={16} h={16} /></Component>
    <Component name="Power=Off, Pointer=Hover" w={40} h={20}><Switch.Thumb x={2} y={2} w={16} h={16} /></Component>
  </Switch.Root>`
const RADIO = `
  <RadioGroup.Item name="Radio" modelValue="Picked">
    <Component name="Picked=Off" w={16} h={16} />
    <Component name="Picked=On" w={16} h={16} />
  </RadioGroup.Item>`
const TABS = `
  <Tabs.Root name="Settings" w={300} flex="col">
    <Tabs.List flex="row" gap={4}>
      <Tabs.Trigger><Text>Profile</Text></Tabs.Trigger>
      <Tabs.Trigger><Text>Billing</Text></Tabs.Trigger>
    </Tabs.List>
    <Tabs.Content><Text>Who you are</Text></Tabs.Content>
    <Tabs.Content><Text>What you pay</Text></Tabs.Content>
  </Tabs.Root>`

const behaviourOf = (layer: SceneNode) => {
  const behaviour = readBehaviour(layer)
  if (!behaviour) throw new Error(`${layer.name} does nothing`)
  return behaviour
}

/** Draws JSX whose layer must have everything its behaviour needs. */
async function complete(jsx: string, canvas = new Canvas()) {
  const { layer, warnings } = await canvas.render(jsx)
  const behaviour = behaviourOf(layer)
  expect(missingBindings(canvas.graph, layer, behaviour)).toEqual([])
  return { canvas, layer, behaviour, warnings }
}

/** A radio button, and a group of them with these items in it. */
async function radioGroup(items: (radio: string) => string) {
  const canvas = new Canvas()
  const { layer: radio } = await canvas.render(RADIO)
  const jsx = `<RadioGroup.Root name="Offer">${items(radio.id)}</RadioGroup.Root>`
  return { radio, ...(await complete(jsx, canvas)) }
}

describe('a Reka UI element is drawn as', () => {
  test('a component set for a switch, whose variants share the slot of the thumb', async () => {
    const { canvas, layer, behaviour } = await complete(TOGGLE)

    expect(layer.type).toBe('COMPONENT_SET')
    expect(behaviour.kind).toBe('switch')
    expect(behaviour.booleans.value).toMatchObject({ on: 'On', off: 'Off' })
    expect(behaviour.states).toMatchObject({ rest: 'Default', hover: 'Hover' })
    const slots = canvas
      .inside(layer)
      .map((variant) =>
        canvas.inside(variant).map(({ componentPropertyReferences: [slot] }) => slot.propertyId)
      )
    const { thumb } = behaviour.parts
    expect(thumb).toBeString()
    expect(slots).toEqual([[thumb], [thumb], [thumb]] as string[][])
  })

  test('a field with a property for what is typed in it', async () => {
    const { layer, behaviour } = await complete(`
      <TextField.Root name="Search" w={180} h={32}>
        <TextField.Input x={8} y={8}>Find a file</TextField.Input>
      </TextField.Root>`)
    const [typed, ...others] = layer.componentPropertyDefinitions

    expect(typed).toMatchObject({ name: 'Text', type: 'TEXT' })
    expect(others).toEqual([])
    expect(behaviour.texts.value?.propertyId).toBe(typed.id)
  })

  test('a list of tabs over their panels, of which the first shows', async () => {
    const { canvas, layer, behaviour } = await complete(TABS)

    expect(canvas.inside(layer).map(({ name }) => name)).toEqual(['List', 'Panels'])
    expect(canvas.inside(layer, 'Panels').map(({ visible }) => visible)).toEqual([true, false])
    expect(new Set(Object.keys(behaviour.parts))).toEqual(new Set(['list', 'panels']))
  })

  test('a slot of instances for the radio buttons of a group', async () => {
    const { canvas, layer, radio } = await radioGroup((id) =>
      `<RadioGroup.Item of="${id}" />`.repeat(2)
    )
    expect(behaviourOf(radio).kind).toBe('radio')
    expect(canvas.inside(layer).map(({ name }) => name)).toEqual(['Items'])
    expect(canvas.inside(layer, 'Items').map(({ type }) => type)).toEqual(['INSTANCE', 'INSTANCE'])
  })
})

test('an item picks its variant, and is told of a property it does not have', async () => {
  const { canvas, layer, warnings } = await radioGroup(
    (id) => `<RadioGroup.Item of="${id}" /><RadioGroup.Item of="${id}" Picked="On" Volume="Loud" />`
  )
  const variants = canvas
    .inside(layer, 'Items')
    .map(({ componentId }) => canvas.at(componentId ?? '').name)

  expect(variants).toEqual(['Picked=Off', 'Picked=On'])
  expect(warnings).toEqual(['Unsupported prop "Volume" on <RadioGroup.Item> is ignored.'])
})

describe('the size of a part', () => {
  const answer = async (size: string) => {
    const { canvas, layer } = await complete(`
      <Collapsible.Root name="Question" w={320} flex="col">
        <Collapsible.Trigger flex="row" gap={8}><Text>Is there a trial?</Text></Collapsible.Trigger>
        <Collapsible.Content${size}><Text>Yes, of two weeks.</Text></Collapsible.Content>
      </Collapsible.Root>`)
    const [, content] = canvas.inside(layer)
    return { content, text: canvas.inside(content)[0] }
  }

  test('is the one of what is in it, set in a column', async () => {
    const { content, text } = await answer('')
    const { width, height } = text
    expect(content).toMatchObject({ layoutMode: 'VERTICAL', width, height })
  })

  test('is the one it is given, by either name, which leaves it without a layout', async () => {
    const { content } = await answer(' width={210} height={30}')
    expect(content).toMatchObject({ layoutMode: 'NONE', width: 210, height: 30 })
  })

  test('is the one it is given when the part is a shape', async () => {
    const canvas = new Canvas()
    const { layer } = await canvas.render(
      '<Switch.Root name="Toggle" w={40} h={20}><Switch.Thumb w={16} h={16} /></Switch.Root>'
    )
    expect(canvas.inside(layer)).toMatchObject([{ layoutMode: 'NONE', width: 16, height: 16 }])
  })
})

describe('an element is written as Reka UI has it', () => {
  test('when it is a switch, which is drawn from it again', async () => {
    const { canvas, layer, behaviour } = await complete(TOGGLE)
    const jsx = sceneNodeToJSX(layer.id, canvas.graph)
    expect(jsx).toStartWith('<Switch.Root ')
    expect(jsx).toContain('modelValue={{ property: "Power", on: "On", off: "Off" }}')
    expect(jsx.split('<Switch.Thumb ')).toHaveLength(4)

    const { behaviour: again } = await complete(jsx, canvas)
    expect(again.kind).toBe('switch')
    expect(again.booleans.value).toMatchObject({ on: 'On', off: 'Off' })
    expect(Object.keys(again.parts)).toEqual(Object.keys(behaviour.parts))
  })

  test('when it is a group of radio buttons, each from its component', async () => {
    const { canvas, layer, radio } = await radioGroup((id) => `<RadioGroup.Item of="${id}" />`)
    const jsx = sceneNodeToJSX(layer.id, canvas.graph)
    expect(jsx).toContain(`<RadioGroup.Item of="${radio.id}" />`)
  })

  test('when it is tabs, without the layer their panels are in', async () => {
    const { canvas, layer } = await complete(TABS)
    const jsx = sceneNodeToJSX(layer.id, canvas.graph)
    const parts = [...jsx.matchAll(/<(Tabs\.\w+)/g)].map(([, part]) => part)

    expect(parts).toEqual([
      'Tabs.Root',
      'Tabs.List',
      'Tabs.Trigger',
      'Tabs.Trigger',
      'Tabs.Content',
      'Tabs.Content'
    ])
    expect(jsx).not.toContain('"Panels"')
  })
})
