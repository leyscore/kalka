import type { CSSRuntime } from '../types'
import { createBrowserCSSRuntime } from './browser'
import { createHeadlessCSSRuntime } from './headless'

export * from './browser'
export * from './headless'

/** The runtime for where the code runs: the browser's own CSS on a page, the headless one if not. */
export function createCSSRuntime(): CSSRuntime {
  const onPage = typeof document !== 'undefined'
  return onPage ? createBrowserCSSRuntime() : createHeadlessCSSRuntime()
}
