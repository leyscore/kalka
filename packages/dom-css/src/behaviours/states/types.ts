import type { DesignElement, DesignStyleDeclaration, DesignText } from '#dom-css/types'

/**
 * One thing that is true of a control, seen on its root element, while a variant shows. Reka and
 * Radix write `data-state` and `data-disabled`, the browser knows about the pointer and focus,
 * and a generated component writes a `data-*` of its own for the props neither of them has.
 */
export type StateCondition =
  | { type: 'state'; value: string }
  | { type: 'disabled' }
  /** With `within`, focus is on something inside, such as the input of a field. */
  | { type: 'interaction'; state: 'hover' | 'pressed' | 'focus'; within?: boolean }
  /** The control's input has text in it. */
  | { type: 'filled' }
  | { type: 'prop'; name: string; value: string }

/** The declarations a layer gets while all of `conditions` hold. */
export interface StateRule {
  style: DesignStyleDeclaration
  conditions: StateCondition[]
  /** Where to test them if not on the control's root: this layer, or one around it. */
  on?: StateElement
  /** Styles this part of the layer rather than the layer. */
  pseudo?: 'placeholder' | '-webkit-inner-spin-button'
}

/** What makes a layer of one variant the same as one of another, or not. */
export interface LayerIdentity extends Pick<DesignElement, 'type'> {
  /** The same in every variant that draws the layer the same way (`layerKey`). */
  key: string
  /** The component or icon the layer draws, if it does (`layerKind`). */
  kind: string | undefined
  /** What the layer is called in the document, which its class is named after. */
  name: string
}

/** A layer in the markup shared by all variants. */
export interface StateElement extends LayerIdentity, Pick<DesignElement, 'tagName' | 'attrs'> {
  /** Its look at rest. */
  base: DesignStyleDeclaration
  /** What the other variants change about that. */
  rules: StateRule[]
  children: StateNode[]
}

export type StateNode = StateElement | DesignText

/** All variants of a component in one tree. */
export interface StateStyles {
  /** The component set's name. */
  name: string
  /** The id of the variant shown at rest, on which the tree is based. */
  restId: string
  root: StateElement
}
