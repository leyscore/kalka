import type { HTMLSource, NewHTMLState } from '@kalka/engine'
import {
  elementStates,
  mayShowAtRest,
  pageElement,
  stateKey,
  writtenSource,
  type ElementState,
  type PageElement,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/**
 * An instance written into a page is written from its layers, which say how it looks at rest. How
 * it looks under the pointer, and what moves it there, only the code of its component says.
 */

/** What a layer does not tell of how its element behaves at rest. */
const AT_REST = ['transition', 'cursor']

/** One element of an instance: where its component has it, and where the page now does. */
interface CarriedElement {
  from: PageElement
  to: number
}

/** What a state sets, for the elements of the page it is to be written in. */
interface CarriedState {
  to: number
  state: NewHTMLState
  key: string
  values: ElementState['values']
}

/** The layers of an instance and those of its component they are copies of. */
function* pairs(
  graph: SceneGraph,
  layer: SceneNode,
  origin: SceneNode
): Generator<[SceneNode, SceneNode]> {
  yield [layer, origin]
  if (layer.childIds.length !== origin.childIds.length) return
  for (const [at, id] of layer.childIds.entries()) {
    const child = graph.getNode(id)
    const same = graph.getNode(origin.childIds[at])
    if (!child || !same || child.type !== same.type) continue
    yield* pairs(graph, child, same)
  }
}

const VARIABLE = /var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/g

/** How many variables deep a value is looked for. */
const MOST_VARIABLES = 8

/** The code of a component, as it says how its elements look at rest. */
class ComponentCode {
  private readonly said = new Map<string, ReadonlyMap<number, ReadonlyMap<string, string>>>()
  private readonly root: number

  constructor(
    private readonly source: HTMLSource,
    private readonly width: number
  ) {
    this.root = source.outline()[0].id
  }

  /** What an element's own rules and `style` give a property. */
  atRest(element: number, name: string): string | undefined {
    let said = this.said.get(name)
    if (!said) {
      said = this.source.atRest(this.root, [name], { width: this.width })
      this.said.set(name, said)
    }
    return said.get(element)?.get(name)
  }

  private variable(element: number, name: string): string | undefined {
    for (let at = this.source.element(element); at;) {
      const said = this.atRest(at.id, name)
      if (said !== undefined) return said
      at = at.parent === null ? undefined : this.source.element(at.parent)
    }
    return undefined
  }

  /** A value with the component's own variables in it replaced; undefined when one is unknown. */
  resolved(element: number, value: string, depth = 0): string | undefined {
    if (!value.includes('var(')) return value
    // Variables are said with others; one said with itself never ends.
    if (depth === MOST_VARIABLES) return undefined
    const unknown: string[] = []
    const text = value.replace(VARIABLE, (_whole, name: string, other?: string) => {
      const said = this.variable(element, name) ?? other?.trim()
      if (said === undefined) unknown.push(name)
      return said ?? ''
    })
    // One written in a way this does not read is as good as unknown.
    return unknown.length > 0 || text === value
      ? undefined
      : this.resolved(element, text, depth + 1)
  }
}

/** What follows `@media` for all the windows a state is limited to; undefined for a container. */
function mediaOf({ media }: ElementState): string | undefined {
  const asked = media.map(({ text }) => /^@media\s*(.*)$/is.exec(text)?.[1].trim())
  return asked.every((text) => text !== undefined && (media.length === 1 || !text.includes(',')))
    ? asked.join(' and ')
    : undefined
}

/** Writes how the instances that came into a page look in the states their components have. */
export class ComponentStates {
  /** The elements of the first instance of each component, which the next ones share classes with. */
  private readonly first = new Map<string, Map<number, number>>()
  private readonly origins = new Map<string, ComponentCode>()

  constructor(
    private readonly graph: SceneGraph,
    private readonly source: HTMLSource,
    private readonly artboard: SceneNode
  ) {}

  /** `elementOf` gives the element each layer of the instance was written as. */
  write(instance: SceneNode, elementOf: (layer: SceneNode) => number | null): void {
    const component = instance.componentId && this.graph.getNode(instance.componentId)
    if (!component) return
    const carried: CarriedElement[] = []
    for (const [layer, origin] of pairs(this.graph, instance, component)) {
      const to = elementOf(layer)
      const from = to === null ? null : pageElement(this.graph, origin)
      // Words with no element of their own have none of their own states either.
      if (to !== null && from?.layer.id === origin.id) carried.push({ from, to })
    }
    if (carried.length === 0) return
    const elements = new Map(carried.map(({ from, to }) => [from.element, to]))
    for (const { from, to } of carried) this.writeAtRest(from, to)
    const states = carried.flatMap((element) => this.statesOf(element, elements))
    this.shareClasses(component.id, elements, states)
    for (const state of states) if (!this.says(state)) this.add(state)
  }

  private writeAtRest(from: PageElement, to: number): void {
    const origin = this.originOf(from)
    if (!origin) return
    const { width } = this.artboard
    const already = this.source.atRest(to, AT_REST, { width }).get(to)
    for (const name of AT_REST) {
      const said = origin.atRest(from.element, name)
      const value = said && origin.resolved(from.element, said)
      if (value && !already?.has(name)) this.source.edit({ op: 'style', id: to, name, value })
    }
  }

  private originOf({ artboard }: PageElement): ComponentCode | undefined {
    const known = this.origins.get(artboard.id)
    if (known) return known
    const source = writtenSource(artboard.written)
    const code = source && new ComponentCode(source, artboard.width)
    if (code) this.origins.set(artboard.id, code)
    return code
  }

  private statesOf(
    { from, to }: CarriedElement,
    elements: ReadonlyMap<number, number>
  ): CarriedState[] {
    const origin = this.originOf(from)
    if (!origin) return []
    // What a `::before` draws may be a layer, and then the page has an element for it.
    const drawsPseudo = this.graph
      .getChildren(from.layer.id)
      .some((child) => child.writtenElement === null)
    return elementStates(from).flatMap((said) => {
      const state = said.states.at(0)
      const of = state && elements.get(state.element)
      const media = mediaOf(said)
      const shows = said.media.length > 0 && mayShowAtRest(said, this.artboard.width)
      const isLeftOut = said.states.length > 1 || (state && of === undefined) || media === undefined
      if (isLeftOut || shows || (said.pseudo && drawsPseudo)) return []
      const values = said.values.flatMap(({ name, value }) => {
        const text = name.startsWith('--') ? undefined : origin.resolved(from.element, value)
        return text === undefined ? [] : [{ name, value: text }]
      })
      const key = stateKey({
        media: media ? [{ text: `@media ${media}`, min: null, max: null }] : [],
        states: state && of !== undefined ? [{ name: state.name, element: of }] : [],
        pseudo: said.pseudo
      })
      return {
        to,
        key,
        values,
        state: {
          ...(media && { media }),
          ...(state && { state: state.name, of }),
          ...(said.pseudo && { pseudo: said.pseudo })
        }
      }
    })
  }

  /** Whether the page's rules give an element all that a state sets. */
  private says({ to, key, values }: CarriedState): boolean {
    const said = this.source.states(to).filter((rule) => stateKey(rule) === key)
    return values.every(({ name, value }) => {
      const last = said.flatMap(({ declarations }) => declarations).findLast((d) => d.name === name)
      return last?.value === value
    })
  }

  /** One rule styles all the instances of a component, by the classes the first one was given. */
  private shareClasses(
    component: string,
    elements: Map<number, number>,
    states: readonly CarriedState[]
  ): void {
    const first = this.first.get(component)
    if (!first) this.first.set(component, elements)
    if (!first || states.every((state) => this.says(state))) return
    for (const [origin, to] of elements) {
      const same = first.get(origin)
      const value = same === undefined ? undefined : this.classesOf(same)
      if (value) this.source.edit({ op: 'attribute', id: to, name: 'class', value })
    }
  }

  private classesOf(element: number): string | undefined {
    return this.source.element(element)?.attributes?.class
  }

  private add({ to, state, key, values }: CarriedState): void {
    const first = values.at(0)
    const others = values.slice(1)
    if (!first || this.source.edit({ op: 'add-state', id: to, ...state, ...first })) return
    // The rule just written is the last of those for this state.
    const rule = Math.max(
      ...this.source
        .states(to)
        .filter((said) => stateKey(said) === key)
        .map((said) => said.rule)
    )
    for (const value of others) this.source.edit({ op: 'state', id: to, rule, ...value })
  }
}
