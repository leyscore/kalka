import { groupBy, isEqual, omit, pick, xor } from 'es-toolkit'

import {
  createComponentPropertyId,
  type ComponentPropertyDefinition,
  type ComponentPropertyType,
  type SceneNode
} from '@kalka/scene-graph'
import { buildVariantName } from '@kalka/scene-graph/variant-name'

import { assertNodeEditable } from '#core/editor/capabilities'
import type { EditorContext } from '#core/editor/types'

import {
  collectVariantOptions,
  findExactVariant,
  getComponentSet,
  getComponentSetVariants,
  getVariantDefinitions,
  getVariantOptions,
  setOfVariant,
  variantValues,
  type VariantMutationResult,
  type VariantValues
} from './model'

/** Whether two lists hold the same items, once each, in any order. */
const sameItems = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && xor(a, b).length === 0

/**
 * A component set whose properties are being changed, along with what its variants are worth for
 * them. Every change is one undo step, and a variant's name always spells its values.
 */
export class EditedVariantSet {
  constructor(
    private readonly ctx: EditorContext,
    private readonly id: string
  ) {}

  /** The set, once it and all its variants are known to be editable: this throws if one is not. */
  static open(ctx: EditorContext, id: string): EditedVariantSet | null {
    const set = new EditedVariantSet(ctx, id)
    for (const layerId of [id, ...set.variants.map((variant) => variant.id)])
      assertNodeEditable(ctx.graph, layerId)
    return getComponentSet(ctx.graph, id) ? set : null
  }

  private get variants(): SceneNode[] {
    return getComponentSetVariants(this.ctx.graph, this.id)
  }

  private get definitions(): readonly ComponentPropertyDefinition[] {
    return getComponentSet(this.ctx.graph, this.id)?.componentPropertyDefinitions ?? []
  }

  private write(componentPropertyDefinitions: ComponentPropertyDefinition[]) {
    this.ctx.graph.updateNode(this.id, { componentPropertyDefinitions })
  }

  // --- Undo ---

  /** What to write on the set and each variant for them to be as they are now. */
  private state(): Map<string, Partial<SceneNode>> {
    const set = getComponentSet(this.ctx.graph, this.id)
    const kept = new Map<string, Partial<SceneNode>>()
    if (!set) return kept
    kept.set(this.id, structuredClone(pick(set, ['componentPropertyDefinitions'])))
    for (const variant of this.variants) {
      const fields = pick(variant, ['componentPropertyValues', 'name'])
      kept.set(variant.id, structuredClone(fields))
    }
    return kept
  }

  private step(label: string, change: () => void): true {
    const { ctx } = this
    const goTo = (state: ReturnType<typeof this.state>) => () => {
      for (const [id, fields] of state)
        if (ctx.graph.getNode(id)) ctx.graph.updateNode(id, structuredClone(fields))
      ctx.requestRender()
    }
    const inverse = goTo(this.state())
    change()
    ctx.undo.push({ label, forward: goTo(this.state()), inverse })
    ctx.requestRender()
    return true
  }

  // --- What variants are worth ---

  /** Gives each variant the values `change` makes of its own; undefined leaves it alone. */
  private revalue(change: (values: VariantValues, id: string) => VariantValues | undefined) {
    const { graph } = this.ctx
    for (const { id, componentPropertyValues: current } of this.variants) {
      const componentPropertyValues = change(current, id)
      if (!componentPropertyValues) continue
      const spelled = variantValues(graph, this.id, { componentPropertyValues })
      // A variant of a set without variant properties keeps its name.
      const isNamed = Object.keys(spelled).length > 0
      graph.updateNode(id, {
        componentPropertyValues,
        ...(isNamed ? { name: buildVariantName(spelled) } : {})
      })
    }
  }

  /** Gives `value` to the variants whose value for the property is `previous`. */
  private replace(property: string, previous: string, value: string) {
    this.revalue((values) =>
      values[property] === previous ? { ...values, [property]: value } : undefined
    )
  }

  /**
   * Brings the options of the variant properties in line with the variants: values a variant uses
   * are added. `released` names values a change just took off a variant, by property name; one
   * that no variant uses any more leaves the property, as in Figma.
   */
  private refreshOptions(released: Readonly<Partial<VariantValues>> = {}) {
    const used = collectVariantOptions(this.ctx.graph, this.id)
    this.write(
      this.definitions.map((definition) => {
        const { name, type, variantOptions: declared = [], defaultValue } = definition
        if (type !== 'VARIANT') return definition
        const values = used.get(name) ?? new Set<string>()
        const kept = declared.filter((value) => value !== released[name] || values.has(value))
        const options = [...kept, ...[...values].filter((value) => !declared.includes(value))]
        const isOffered = options.includes(defaultValue)
        return {
          ...definition,
          variantOptions: options,
          defaultValue: isOffered ? defaultValue : (options.at(0) ?? '')
        }
      })
    )
  }

  // --- Properties ---

  /** Changes one property, leaving the others as they are. */
  private redefine(propertyId: string, changes: Partial<ComponentPropertyDefinition>) {
    this.write(this.definitions.map((it) => (it.id === propertyId ? { ...it, ...changes } : it)))
  }

  /** Adds a property; a variant property gives every variant its default value. */
  addProperty(
    title: string,
    type: ComponentPropertyType,
    defaultValue: string
  ): string | undefined {
    const name = title.trim()
    if (!name || this.definitions.some((other) => other.name === name)) return undefined
    const isVariant = type === 'VARIANT'
    const id = createComponentPropertyId()
    const variantOptions = isVariant ? [defaultValue] : undefined
    this.step('Add property', () => {
      this.write([...this.definitions, { id, name, type, defaultValue, variantOptions }])
      if (!isVariant) return
      this.revalue((values) => ({ ...values, [name]: defaultValue }))
      this.refreshOptions()
    })
    return id
  }

  removeProperty(propertyId: string): boolean {
    const removed = this.definitions.find(({ id }) => id === propertyId)
    if (!removed) return false
    return this.step('Remove property', () => {
      this.write(this.definitions.filter(({ id }) => id !== propertyId))
      if (removed.type !== 'VARIANT') return
      this.revalue((values) => omit(values, [removed.name]))
      this.refreshOptions()
    })
  }

  renameProperty(propertyId: string, title: string): boolean {
    const name = title.trim()
    const others = this.definitions.filter(({ id }) => id !== propertyId)
    const renamed = this.definitions.find(({ id }) => id === propertyId)
    if (!renamed || !name || others.some((other) => other.name === name)) return false
    const { name: previous, type } = renamed
    if (previous === name) return true
    return this.step('Rename property', () => {
      this.redefine(propertyId, { name })
      if (type !== 'VARIANT') return
      this.revalue(({ [previous]: value = '', ...kept }) => ({ ...kept, [name]: value }))
    })
  }

  /** Puts the properties in this order, which the names of the variants follow. */
  orderProperties(ids: readonly string[]): boolean {
    const current = this.definitions.map(({ id }) => id)
    if (!sameItems(ids, current)) return false
    if (isEqual(ids, current)) return true
    return this.step('Reorder properties', () => {
      const place = new Map(ids.map((id, index) => [id, index]))
      const placeOf = ({ id }: ComponentPropertyDefinition) => place.get(id) ?? 0
      this.write(this.definitions.toSorted((a, b) => placeOf(a) - placeOf(b)))
      this.revalue((values) => values)
    })
  }

  // --- The values of a property ---

  /** A variant property, with the values it offers, declared or used by a variant. */
  private choices(propertyId: string) {
    const { graph } = this.ctx
    const definition = getVariantDefinitions(graph, this.id).find(({ id }) => id === propertyId)
    return definition && { ...definition, options: getVariantOptions(graph, this.id, propertyId) }
  }

  /** Puts a property's values in this order; the first is its default. */
  orderValues(propertyId: string, values: readonly string[]): boolean {
    const options = this.choices(propertyId)?.options
    if (!options || !sameItems(values, options)) return false
    if (isEqual(values, options)) return true
    const defaultValue = values.at(0) ?? ''
    return this.step('Reorder variant values', () =>
      this.redefine(propertyId, { variantOptions: [...values], defaultValue })
    )
  }

  /** Offers a value no variant has yet. */
  addValue(propertyId: string, text: string): boolean {
    const value = text.trim()
    const options = this.choices(propertyId)?.options
    if (!options || !value || options.includes(value)) return false
    return this.step('Add variant value', () =>
      this.redefine(propertyId, { variantOptions: [...options, value] })
    )
  }

  renameValue(propertyId: string, previous: string, text: string): boolean {
    const value = text.trim()
    const property = this.choices(propertyId)
    if (!property?.options.includes(previous) || !value || property.options.includes(value))
      return false
    const { name, defaultValue, options } = property
    const renamed = (option: string) => (option === previous ? value : option)
    return this.step('Rename variant value', () => {
      this.redefine(propertyId, {
        variantOptions: options.map(renamed),
        defaultValue: renamed(defaultValue)
      })
      this.replace(name, previous, value)
      this.refreshOptions()
    })
  }

  /** The variants that would be alike if those worth `value` took `replacement`. */
  private clashes(property: string, value: string, replacement: string): string[] {
    const outcomes = this.variants.map((variant) => {
      const moves = variant.componentPropertyValues[property] === value
      const values = variantValues(this.ctx.graph, this.id, variant)
      if (moves) values[property] = replacement
      return { id: variant.id, moves, key: JSON.stringify(values) }
    })
    return Object.values(groupBy(outcomes, ({ key }) => key))
      .filter((alike) => alike.length > 1 && alike.some(({ moves }) => moves))
      .flatMap((alike) => alike.map(({ id }) => id))
  }

  /**
   * Removes a value of a property. The variants that have it take `replacement`, without which,
   * or when that would make two variants alike, the set stays as it is.
   */
  removeValue(propertyId: string, value: string, replacement?: string): VariantMutationResult {
    const property = this.choices(propertyId)
    if (!property?.options.includes(value)) return { kind: 'invalid' }
    const { name, defaultValue, options } = property
    const variantOptions = options.filter((option) => option !== value)
    if (this.variants.some((variant) => variant.componentPropertyValues[name] === value)) {
      if (!replacement || !variantOptions.includes(replacement)) return { kind: 'invalid' }
      const componentIds = this.clashes(name, value, replacement)
      if (componentIds.length > 0) return { kind: 'conflict', componentIds }
    }
    this.step('Remove variant value', () => {
      const next = defaultValue === value ? (replacement ?? variantOptions.at(0)) : defaultValue
      this.redefine(propertyId, { variantOptions, defaultValue: next ?? '' })
      if (replacement) this.replace(name, value, replacement)
    })
    return { kind: 'changed' }
  }

  /** Changes what one variant is worth for a property, unless another variant is already so. */
  setValue(variant: SceneNode, propertyId: string, text: string): VariantMutationResult {
    const { graph } = this.ctx
    const name = getVariantDefinitions(graph, this.id).find(({ id }) => id === propertyId)?.name
    const value = text.trim()
    if (name === undefined || !value) return { kind: 'invalid' }
    const previous = variant.componentPropertyValues[name]
    if (previous === value) return { kind: 'unchanged' }
    const wanted = { ...variantValues(graph, this.id, variant), [name]: value }
    const twin = findExactVariant(graph, this.id, wanted)
    if (twin && twin.id !== variant.id) {
      return { kind: 'conflict', componentIds: [variant.id, twin.id] }
    }
    this.step(`Change ${name}`, () => {
      this.revalue((values, id) => (id === variant.id ? { ...values, [name]: value } : undefined))
      this.refreshOptions({ [name]: previous })
    })
    return { kind: 'changed' }
  }
}

/** The set a variant is in, for changes to that variant alone. */
export function setHolding(ctx: EditorContext, variantId: string) {
  assertNodeEditable(ctx.graph, variantId)
  const variant = ctx.graph.getNode(variantId)
  const set = setOfVariant(ctx.graph, variant)
  return variant && set ? { variant, set: new EditedVariantSet(ctx, set.id) } : null
}
