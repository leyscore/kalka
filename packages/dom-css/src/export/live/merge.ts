import { conditionSelector } from '#dom-css/behaviours/states/css'
import { allElements } from '#dom-css/behaviours/states/tree'
import type { StateElement, StateRule } from '#dom-css/behaviours/states/types'
import type {
  DesignElement,
  DesignNode,
  DesignStyleDeclaration,
  MediaStyle,
  StateStyle
} from '#dom-css/types'
import { sortBy } from 'es-toolkit/array'
import { isEmptyObject } from 'es-toolkit/predicate'

import { inlineStyleOverClasses } from '../classes'
import { joinClasses } from '../markup-text'
import { pathOf, type ControlTree } from './trees'

/** What a control's tree is at one size of the screen. */
export interface SizedTree extends ControlTree {
  /** The widest window it is for; none for the widest size. */
  maxWidth?: number
}

const NOT_THERE: DesignStyleDeclaration = { display: 'none' }

const ruleKey = ({ conditions, on, pseudo }: StateRule) =>
  JSON.stringify([conditions, on?.key, pseudo])

/** Writes the trees of one control, a tree for each size of the screen, as one element. */
export class ControlMerger {
  readonly #sizes: { byKey: Map<string, StateElement>; maxWidth?: number }[]

  constructor(
    private readonly trees: readonly SizedTree[],
    /** The class that a rule finds an element by, when that is not the one it styles. */
    private readonly anchors: ReadonlyMap<string, string>,
    /** What another control inside this one is drawn as. */
    private readonly inner: (path: string) => DesignElement | null
  ) {
    this.#sizes = trees.map(({ root, maxWidth }) => ({
      byKey: new Map(allElements(root).map((element) => [element.key, element])),
      maxWidth
    }))
  }

  element(): DesignElement {
    return this.#element(this.trees[0].root)
  }

  #element(element: StateElement): DesignElement {
    const { key, tagName, attrs, base } = element
    const inner = element === this.trees[0].root ? null : this.inner(pathOf(element))
    const anchor = this.anchors.get(key)
    const styles = { mediaStyles: this.#media(element), stateStyles: this.#states(element) }
    if (inner) {
      const isHidden = base.display === 'none'
      return {
        ...inner,
        inlineStyle: { ...inner.inlineStyle, ...(isHidden ? NOT_THERE : {}) },
        stateStyles: [...styles.stateStyles, ...(inner.stateStyles ?? [])]
      }
    }
    const { sourceSceneNode, sourceSceneNodeId } = this.trees[0].sources.get(key) ?? {}
    return {
      type: 'element',
      tagName,
      attrs: anchor ? { ...attrs, class: joinClasses(attrs.class, anchor) ?? anchor } : attrs,
      inlineStyle: base,
      ...styles,
      sourceSceneNode,
      sourceSceneNodeId,
      children: element.children.map((child): DesignNode =>
        child.type === 'text' ? child : this.#element(child)
      )
    }
  }

  #base(size: number, { key }: StateElement): DesignStyleDeclaration {
    return this.#sizes[size].byKey.get(key)?.base ?? NOT_THERE
  }

  #media(element: StateElement): MediaStyle[] {
    return this.#sizes.flatMap(({ maxWidth }, at) => {
      if (maxWidth === undefined) return []
      const style = inlineStyleOverClasses(this.#base(at, element), this.#base(at - 1, element))
      return isEmptyObject(style) ? [] : [{ maxWidth, style }]
    })
  }

  /**
   * The rules of every size. What a state says at one size holds at the smaller ones too, being
   * more specific than what they say at rest, so each says again what it has otherwise.
   */
  #states(element: StateElement): StateStyle[] {
    const said = new Map<string, DesignStyleDeclaration>()
    return this.#sizes.flatMap(({ byKey, maxWidth }, at) => {
      const own = new Map(
        (byKey.get(element.key)?.rules ?? []).map((rule) => [ruleKey(rule), rule])
      )
      const base = this.#base(at, element)
      const rules = [...own.values(), ...element.rules.filter((rule) => !own.has(ruleKey(rule)))]
      return sortBy(rules, [({ conditions }) => conditions.length]).flatMap((rule) => {
        const key = ruleKey(rule)
        const before = said.get(key) ?? {}
        const wanted = { ...own.get(key)?.style }
        for (const name of Object.keys(before)) wanted[name] ??= base[name] ?? 'unset'
        const style = Object.fromEntries(
          Object.entries(wanted).filter(([name, value]) => before[name] !== value)
        )
        said.set(key, { ...before, ...style })
        return isEmptyObject(style)
          ? []
          : [{ selector: this.#selector(element, rule), style, maxWidth }]
      })
    })
  }

  #selector(element: StateElement, { conditions, on, pseudo }: StateRule): string {
    const tested = conditions.map(conditionSelector).join('')
    const holder = on?.key ?? this.trees[0].root.key
    const own = holder === element.key ? `&${tested}` : `.${this.anchors.get(holder)}${tested} &`
    return pseudo ? `${own}::${pseudo}` : own
  }
}
