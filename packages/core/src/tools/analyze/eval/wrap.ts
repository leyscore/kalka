import { parse, type Program } from 'acorn'

import type { FigmaAPI } from '#core/figma-api'
import { KalkaAPI } from '#core/kalka-api'

function parsed(script: string): Program | null {
  try {
    return parse(script, {
      sourceType: 'module',
      ecmaVersion: 'latest',
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true
    })
  } catch {
    return null
  }
}

/**
 * The body of the async function a script runs as. A script need not say `return`: when it ends in
 * an expression, the value of that expression is its result, the way a console would show it. A
 * script that starts with `return` is left as it is, and one that ends in any other statement, or
 * does not parse, runs in a function of its own, where running it reports what is wrong.
 */
export function wrapEvalCode(code: string): string {
  const script = code.trim()
  if (script.startsWith('return')) return script
  const program = parsed(script)
  const last = program?.body.at(-1)
  if (program && !last) return script
  if (last?.type !== 'ExpressionStatement') return `return (async () => { ${script} })()`
  const value = script.slice(last.start, last.end).replace(/;$/, '')
  return `${script.slice(0, last.start)}return (${value})`
}

/** What a script's `console` writes to, when the runner keeps its output. */
export type ScriptConsole = Pick<Console, 'log' | 'info' | 'warn' | 'error' | 'debug'>

export interface ScriptOptions {
  /** Replaces the `console` global the script sees. */
  console?: ScriptConsole
}

type Script = (...globals: unknown[]) => Promise<unknown>

/** `Function` for async functions, which JavaScript has but gives no name. */
const AsyncFunction: new (...parametersThenBody: string[]) => Script = Reflect.get(
  Object.getPrototypeOf(async () => undefined),
  'constructor'
)

/**
 * Compiles a script for a document. It sees the `figma` global, the Figma Plugin API, and the
 * `kalka` global, what Kalka adds to it, both over the same document.
 */
export function compileScript(
  code: string,
  { console: output }: ScriptOptions = {}
): (figma: FigmaAPI) => Promise<unknown> {
  // Named as a parameter only when replaced, so a script otherwise reaches the real console.
  const replaced = output ? ['console'] : []
  const run = new AsyncFunction('figma', 'kalka', ...replaced, wrapEvalCode(code))
  return (figma) => run(figma, new KalkaAPI(figma), output)
}
