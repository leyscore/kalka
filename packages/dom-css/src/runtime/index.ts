import type { CSSRuntime } from '../types'
import { createBrowserCSSRuntime } from './browser'
import { createHeadlessCSSRuntime } from './headless'

export { createBrowserCSSRuntime } from './browser'
export type { BrowserCSSRuntimeOptions } from './browser'
export { createHeadlessCSSRuntime } from './headless'

/**
 * The CSS engine at hand: the browser's own where there is one. It lays pages out in an iframe,
 * where `:root`, `html`, `body` and `@media` rules apply as in any page: a shadow root matches
 * none of the first three and answers `@media` with the editor's own window.
 */
export function createCSSRuntime(): CSSRuntime {
  return typeof document !== 'undefined'
    ? createBrowserCSSRuntime({ sandbox: 'iframe' })
    : createHeadlessCSSRuntime()
}
