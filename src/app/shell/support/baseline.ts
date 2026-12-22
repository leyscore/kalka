/**
 * The oldest browser engines Kalka supports: the single source for the Vite `build.target`
 * (syntax lowering), the startup support gate, and the system requirements in the docs.
 *
 * Chrome, Edge and Safari follow Vite's "baseline widely available" default, pinned here so a
 * Vite major cannot move it silently. Firefox is raised to 128, the first with the `@property`
 * that Tailwind CSS 4 needs. The macOS app renders in the system WebKit, which reaches Safari
 * 16.4 with macOS 13.3.
 *
 * Vite lowers syntax but never polyfills APIs, so every built-in the app uses must exist in these
 * versions. Two checks hold it to that: the TypeScript `lib` of the app and of the packages that
 * ship to browsers is pinned to `BASELINE_ECMASCRIPT_LIB`, so a newer built-in such as
 * `Promise.withResolvers` is a type error, and `compat/compat` (browserslist and MDN's
 * compatibility data) rejects the Web APIs these engines lack.
 */
export const BROWSER_BASELINE = {
  chrome: 111,
  edge: 111,
  firefox: 128,
  safari: 16.4,
  ios: 16.4
} as const

export type BaselineBrowser = keyof typeof BROWSER_BASELINE

function eachBaseline(format: (browser: string, version: number) => string): string[] {
  return Object.entries(BROWSER_BASELINE).map(([browser, version]) => format(browser, version))
}

/** The baseline as Vite and esbuild targets. */
export function viteBuildTarget(): string[] {
  return eachBaseline((browser, version) => `${browser}${version}`)
}

/**
 * The baseline as Browserslist queries. `oxlint.json` must repeat them literally in
 * `settings.browsers` for `compat/compat`; a unit test keeps the two in step.
 */
export function browserslistQueries(): string[] {
  return eachBaseline((browser, version) => `${browser === 'ios' ? 'ios_saf' : browser} ${version}`)
}

/**
 * The ECMAScript edition every baseline engine implements in full. `lib.dom` has no versions, so
 * Web APIs are left to `compat/compat`.
 */
export const BASELINE_ECMASCRIPT_LIB = 'ES2023'

/**
 * A capability that engines older than the baseline lack, tried before the app loads. `since` is
 * each browser's first version with it: a unit test proves with them that no sentinel asks for
 * more than the baseline, and that every browser has one at it.
 */
export interface SupportSentinel {
  readonly name: string
  readonly since: Readonly<Partial<Record<BaselineBrowser, number>>>
  readonly test: () => boolean
}

export const SUPPORT_SENTINELS: readonly SupportSentinel[] = [
  {
    name: 'WebAssembly',
    since: { chrome: 57, edge: 16, firefox: 52, safari: 11, ios: 11 },
    test: () => 'WebAssembly' in globalThis
  },
  {
    name: 'WebGL 2',
    since: { chrome: 56, edge: 79, firefox: 51, safari: 15, ios: 15 },
    test: () => 'WebGL2RenderingContext' in globalThis
  },
  {
    name: 'structuredClone',
    since: { chrome: 98, edge: 98, firefox: 94, safari: 15.4, ios: 15.4 },
    test: () => 'structuredClone' in globalThis
  },
  {
    name: 'Array.prototype.toSorted',
    since: { chrome: 110, edge: 110, firefox: 115, safari: 16, ios: 16 },
    test: () => 'toSorted' in Array.prototype
  },
  {
    name: 'String.prototype.isWellFormed',
    since: { chrome: 111, edge: 111, firefox: 119, safari: 16.4, ios: 16.4 },
    test: () => 'isWellFormed' in String.prototype
  },
  {
    name: 'CSS color-mix()',
    since: { chrome: 111, edge: 111, firefox: 113, safari: 16.2, ios: 16.2 },
    test: () => CSS.supports('color', 'color-mix(in srgb, red, blue)')
  },
  {
    name: 'CSS @property',
    since: { chrome: 85, edge: 85, firefox: 128, safari: 16.4, ios: 16.4 },
    test: () => 'registerProperty' in CSS
  }
]

function passes({ test }: SupportSentinel): boolean {
  try {
    return test()
  } catch {
    // An engine without `CSS`, or any other part a test reaches through, lacks what it tests.
    return false
  }
}

/** Names of the sentinels the current engine fails; empty when it is supported. */
export function missingSupportSentinels(
  sentinels: readonly SupportSentinel[] = SUPPORT_SENTINELS
): string[] {
  return sentinels.filter((sentinel) => !passes(sentinel)).map(({ name }) => name)
}
