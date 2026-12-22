import { DESIGN_JSX_ELEMENTS } from '../schema'
import { FRAGMENT, resolveToTree, type TreeNode } from '../tree'
import { createElement, type DesignComponent } from '../tree/create-element'
import { designJSXHelpers } from '../values/helpers'
import { defineVars, designVar } from '../values/vars'
import { compileJSX } from './compile'

const FACTORY = { element: '__h', fragment: '__frag' }

/** Element names as JSX looks them up: `Frame` is a type, `Switch` an object with its parts. */
function elementScope(): Record<string, unknown> {
  const scope: Record<string, unknown> = { svg: 'svg' }
  const namespaces: Record<string, Record<string, string>> = {}
  for (const { name, runtimeType } of DESIGN_JSX_ELEMENTS) {
    const [namespace, ...part] = name.split('.')
    if (part.length === 0) scope[name] = runtimeType
    else (namespaces[namespace] ??= {})[part.join('.')] = runtimeType
  }
  return { ...scope, ...namespaces }
}

const SCOPE = {
  React: { createElement },
  [FACTORY.element]: createElement,
  [FACTORY.fragment]: FRAGMENT,
  ...elementScope(),
  designVar,
  defineVars
}

const STATEMENTS_DO_NOT_RUN = [
  'If a statement before the JSX, such as `const`, declares it, that statement does not run:',
  'a JSX string is one expression. Compute values inside it instead, for example',
  '`{(() => { const days = […]; return days.map((day) => <Text>{day}</Text>) })()}`.'
].join(' ')

function compileDrawing(jsx: string): string {
  return compileJSX(`return function __render() { return ${jsx} }`, FACTORY)
}

/**
 * Turns a design JSX string into a component that draws it. It runs the string's code, so the
 * string must be trusted. Options its helpers ignore are reported in `warnings` as it draws.
 */
export function buildComponent(jsx: string, warnings: string[] = []): DesignComponent {
  const source = jsx.replaceAll(/<!--[\s\S]*?-->/g, '').trim()
  let code: string
  let isList = false
  try {
    code = compileDrawing(source)
  } catch {
    // Several elements side by side are not one expression until something is around them.
    code = compileDrawing(`<>${source}</>`)
    isList = true
  }
  const scope = { ...SCOPE, ...designJSXHelpers(warnings) }
  // eslint-disable-next-line typescript-eslint/no-implied-eval -- design JSX holds code to run
  const load = new Function(...Object.keys(scope), code)
  const draw = load(...Object.values(scope)) as DesignComponent
  if (!isList) return draw
  return (props) => {
    try {
      return draw(props)
    } catch (error) {
      // Inside a fragment a `const` line is text, so what it declares is missing. Another missing
      // name is just a mistake, hence the "if".
      if (!(error instanceof ReferenceError)) throw error
      throw new Error(`${error.message}. ${STATEMENTS_DO_NOT_RUN}`, { cause: error })
    }
  }
}

/** The tree a design JSX string draws, or null when it draws nothing. */
export function evaluateDesignJSX(jsx: string, warnings?: string[]): TreeNode | null {
  return resolveToTree(createElement(buildComponent(jsx, warnings), null))
}
