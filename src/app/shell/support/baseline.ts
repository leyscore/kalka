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

/** The first version of each browser with a capability; a unit test holds it to the baseline. */
type Since = Readonly<Partial<Record<BaselineBrowser, number>>>

/** A capability that engines older than the baseline lack, tried before the app loads. */
export interface SupportSentinel {
  readonly name: string
  readonly since: Since
  readonly test: () => boolean
}

/** iOS counts its versions as Safari does, and so does Edge as Chrome, but for its first years. */
function since(chrome: number, firefox: number, safari: number, edge = chrome): Since {
  return { chrome, edge, firefox, safari, ios: safari }
}

/** A sentinel for something the engine defines on `owner`, which is read only when tried. */
function defines(name: string, versions: Since, key: string, owner: () => object): SupportSentinel {
  return { name, since: versions, test: () => key in owner() }
}

const page = () => globalThis

/** Between them they reach every browser's baseline exactly, and none asks for more. */
export const SUPPORT_SENTINELS: readonly SupportSentinel[] = [
  defines('WebAssembly', since(57, 52, 11, 16), 'WebAssembly', page),
  defines('WebGL 2', since(56, 51, 15, 79), 'WebGL2RenderingContext', page),
  defines('structuredClone', since(98, 94, 15.4), 'structuredClone', page),
  defines('Array.prototype.toSorted', since(110, 115, 16), 'toSorted', () => Array.prototype),
  defines(
    'String.prototype.isWellFormed',
    since(111, 119, 16.4),
    'isWellFormed',
    () => String.prototype
  ),
  {
    name: 'CSS color-mix()',
    since: since(111, 113, 16.2),
    test: () => CSS.supports('color', 'color-mix(in srgb, red, blue)')
  },
  defines('CSS @property', since(85, 128, 16.4), 'registerProperty', () => CSS)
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
