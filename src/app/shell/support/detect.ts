import type { BaselineBrowser } from './baseline'

export type BrowserFamily = 'chrome' | 'edge' | 'opera' | 'firefox' | 'safari' | 'unknown'
export type OperatingSystem = 'macos' | 'ios' | 'windows' | 'linux' | 'android' | 'unknown'

export interface SupportEnvironment {
  /** Whether the page runs inside the desktop app or a browser tab. */
  readonly host: 'desktop' | 'browser'
  readonly os: OperatingSystem
  /** Operating system version, which only the desktop app knows. */
  readonly osVersion?: string
  readonly browser: BrowserFamily
  /** Major version, with the minor kept for Safari (`16.4`), when the user agent names it. */
  readonly browserVersion?: number
  /** Version of the system's web engine, when the desktop app reports it. */
  readonly webviewVersion?: string
  readonly userAgent: string
}

/** What the browser says of itself. */
export type NavigatorFacts = Pick<Navigator, 'userAgent' | 'maxTouchPoints'>

/** Facts only the desktop app can supply. */
export interface DesktopFacts {
  readonly platform: string
  readonly osVersion?: string
  readonly webviewVersion?: string
}

/** The first system whose pattern the user agent matches; an iPhone's also says "Mac OS X". */
const SYSTEMS: [RegExp, OperatingSystem][] = [
  [/iPhone|iPad|iPod/, 'ios'],
  [/Macintosh/, 'macos'],
  [/Android/, 'android'],
  [/Windows/, 'windows'],
  [/Linux|X11|CrOS/, 'linux']
]

interface BrowserRule {
  family: BrowserFamily
  /** Names the browser in its user agent. */
  token: RegExp
  /** Captures the version its baseline is counted in. */
  version: RegExp
}

const CHROMIUM_VERSION = /Chrome\/(\d+)/
const SAFARI_VERSION = /Version\/(\d+(?:\.\d+)?)/

/**
 * The first rule whose token the user agent carries. Chromium's forks add their own token, which
 * only changes the name shown to the person: the `Chrome/` major stays accurate. Every one of
 * them also claims to be Safari, which therefore comes last.
 */
const BROWSERS: BrowserRule[] = [
  { family: 'firefox', token: /Firefox\/\d/, version: /Firefox\/(\d+)/ },
  { family: 'edge', token: /Chrome\/\d.*Edg\//, version: CHROMIUM_VERSION },
  { family: 'opera', token: /Chrome\/\d.*OPR\//, version: CHROMIUM_VERSION },
  { family: 'chrome', token: CHROMIUM_VERSION, version: CHROMIUM_VERSION },
  { family: 'safari', token: /(?:Safari|AppleWebKit)\//, version: SAFARI_VERSION }
]

function versionIn(userAgent: string, pattern: RegExp): number | undefined {
  const version = pattern.exec(userAgent)?.[1]
  return version === undefined ? undefined : Number(version)
}

function systemOf(userAgent: string, maxTouchPoints: number): OperatingSystem {
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'unknown'
  // An iPad asks for desktop sites as a Mac; only its touch screen tells it apart.
  return system === 'macos' && maxTouchPoints > 1 ? 'ios' : system
}

/** The system and browser a user agent names. */
export function parseUserAgent(
  userAgent: string,
  maxTouchPoints = 0
): Pick<SupportEnvironment, 'os' | 'browser' | 'browserVersion'> {
  const os = systemOf(userAgent, maxTouchPoints)
  if (os === 'ios') {
    // Every browser there is the system's WebKit; one that is not Safari only names the system.
    const browserVersion =
      versionIn(userAgent, SAFARI_VERSION) ??
      versionIn(userAgent.replace(/_/g, '.'), /OS (\d+(?:\.\d+)?)/)
    return { os, browser: 'safari', browserVersion }
  }
  const rule = BROWSERS.find(({ token }) => token.test(userAgent))
  if (!rule) return { os, browser: 'unknown' }
  return { os, browser: rule.family, browserVersion: versionIn(userAgent, rule.version) }
}

/** What the desktop app calls the systems it runs on; any other name is left to the user agent. */
const DESKTOP_SYSTEMS: ReadonlyMap<string, OperatingSystem> = new Map(
  (['macos', 'windows', 'linux', 'ios', 'android'] as const).map((os) => [os, os])
)

export function describeEnvironment(
  { userAgent, maxTouchPoints }: NavigatorFacts,
  desktop?: DesktopFacts
): SupportEnvironment {
  const parsed = parseUserAgent(userAgent, maxTouchPoints)
  if (!desktop) return { host: 'browser', ...parsed, userAgent }
  const { platform, osVersion, webviewVersion } = desktop
  return {
    host: 'desktop',
    ...parsed,
    os: DESKTOP_SYSTEMS.get(platform) ?? parsed.os,
    osVersion,
    webviewVersion,
    userAgent
  }
}

const BASELINES: Record<BrowserFamily, BaselineBrowser | undefined> = {
  chrome: 'chrome',
  opera: 'chrome',
  edge: 'edge',
  firefox: 'firefox',
  safari: 'safari',
  unknown: undefined
}

/** Which baseline entry governs an environment, or `undefined` when none does. */
export function baselineBrowserFor({
  os,
  browser
}: SupportEnvironment): BaselineBrowser | undefined {
  return os === 'ios' ? 'ios' : BASELINES[browser]
}
