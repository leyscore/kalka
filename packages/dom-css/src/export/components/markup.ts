import type {
  ComponentElement,
  ComponentModel,
  ComponentNode,
  ComponentUse,
  ControlValue,
  IconUse
} from './types'

/** What Iconify's component is imported as, as a design may well have an `Icon` of its own. */
export const ICONIFY = 'IconifyIcon'

/** The parts that step a number field: what they do to its value, and what they are called. */
export const STEPPERS: Partial<Record<string, { label: string; sign: '+' | '-' }>> = {
  increment: { label: 'Increase', sign: '+' },
  decrement: { label: 'Decrease', sign: '-' }
}

/**
 * Whether a part is a native button. In a number field that is only so where there is no
 * primitive for the steppers.
 */
export const isNativeButton = ({ kind }: ComponentModel, part: string | null) =>
  (kind === 'button' && part === 'root') ||
  (kind === 'numberField' && part !== null && Object.hasOwn(STEPPERS, part))

export const isOpenState = (value: ControlValue | null) => value?.name === 'open'

/**
 * Writes a component's markup as a framework has it, and notes on the way what the file then has
 * to import.
 */
export abstract class MarkupWriter<Markup> {
  protected readonly component: ComponentModel
  protected readonly usedComponents = new Set<string>()
  protected usesIcons = false

  constructor(component: ComponentModel) {
    this.component = component
  }

  protected abstract text(text: string): Markup
  /** The value of a prop, written where its words go. */
  protected abstract words(prop: string): Markup
  protected abstract input(className: string, depth: number): Markup
  protected abstract icon(use: IconUse, className: string, depth: number): Markup
  protected abstract use(use: ComponentUse, className: string, depth: number): Markup
  protected abstract element(element: ComponentElement, depth: number): Markup

  write(node: ComponentNode, depth: number): Markup {
    switch (node.type) {
      case 'text':
        return this.text(node.value)
      case 'textProp':
        return this.words(node.name)
      case 'input':
        return this.input(node.className, depth)
      case 'icon':
        this.usesIcons = true
        return this.icon(node, node.className, depth)
      case 'component':
        this.usedComponents.add(node.component)
        return this.use(node, node.className, depth)
      default:
        return this.element(node, depth)
    }
  }
}
