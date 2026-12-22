/**
 * The oldest browsers Kalka runs in. The Vite build target, the check at startup and the documented
 * system requirements all read this list. Chrome, Edge and Safari match Vite's default target; it
 * is written out so that a Vite upgrade cannot change it. Firefox needs 128 for `@property`, which
 * Tailwind CSS 4 relies on. The Mac app uses the system's WebKit, and macOS 13.3 is the first with
 * 16.4. Vite rewrites syntax only. Missing functions are caught earlier: `BASELINE_ECMASCRIPT_LIB`
 * limits what TypeScript knows, which makes `Promise.withResolvers` a type error, and the
 * `compat/compat` lint rule covers Web APIs.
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

/** Runs every probe and returns the names of those that failed. */
export function missingSupportSentinels(
  sentinels: readonly SupportSentinel[] = SUPPORT_SENTINELS
): string[] {
  return sentinels.filter((sentinel) => !passes(sentinel)).map(({ name }) => name)
}
