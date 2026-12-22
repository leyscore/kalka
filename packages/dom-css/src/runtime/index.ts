import type { CSSRuntime } from '../types'
import { createBrowserCSSRuntime } from './browser'
import { createHeadlessCSSRuntime } from './headless'

export { createBrowserCSSRuntime } from './browser'
export type { BrowserCSSRuntimeOptions } from './browser'
export { createHeadlessCSSRuntime } from './headless'

/**
 * The runtime for where the code runs: the browser's own CSS on a page, the headless one if not. A
 * frame is a page of its own, where `:root`, `html`, `body` and `@media` rules apply; a shadow root
 * matches none of the first three and answers `@media` with the app's window.
 */
export function createCSSRuntime(): CSSRuntime {
  const onPage = typeof document !== 'undefined'
  return onPage ? createBrowserCSSRuntime({ sandbox: 'iframe' }) : createHeadlessCSSRuntime()
}
