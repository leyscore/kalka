import { BROWSER_BASELINE } from './baseline'
import {
  baselineBrowserFor,
  type BrowserFamily,
  type OperatingSystem,
  type SupportEnvironment
} from './detect'

export interface SupportLink {
  readonly label: string
  readonly url: string
}

/** What to do about an engine too old to run Kalka, told for the machine it is on. */
export interface Advice {
  readonly heading: string
  readonly paragraphs: readonly string[]
  /** Where to get what is missing. */
  readonly links?: readonly SupportLink[]
}

export const WEBVIEW2_DOWNLOAD_URL = 'https://developer.microsoft.com/microsoft-edge/webview2/'

const MINIMUM_MACOS_VERSION = 13
const MINIMUM_WEBKITGTK_VERSION = '2.40'

export const BROWSER_NAMES: Record<BrowserFamily, string> = {
  chrome: 'Chrome',
  edge: 'Edge',
  opera: 'Opera',
  firefox: 'Firefox',
  safari: 'Safari',
  unknown: 'this browser'
}

const { chrome, edge, firefox, safari, ios } = BROWSER_BASELINE

export const REQUIREMENTS = `Kalka needs Chrome ${chrome}, Edge ${edge}, Firefox ${firefox}, or Safari ${safari} or later.`

/** Safari's versions keep their minor, as in 16.4. */
export function versionLabel(version: number): string {
  return Number.isInteger(version) ? `${version}` : version.toFixed(1)
}

/** A name with its version after it, when the version is known. */
function withVersion(name: string, version: string | undefined): string {
  return version ? `${name} ${version}` : name
}

function macAdvice({ osVersion }: SupportEnvironment): Advice {
  const running = osVersion ? `This Mac is running macOS ${osVersion}. ` : ''
  const engine = `${running}Kalka renders with the WebKit engine that ships with macOS, and`
  if (osVersion && Number.parseInt(osVersion, 10) < MINIMUM_MACOS_VERSION) {
    return {
      heading: `Kalka needs macOS ${MINIMUM_MACOS_VERSION} or later`,
      paragraphs: [
        `${engine} this version is too old to run it. Upgrade to macOS ${MINIMUM_MACOS_VERSION} or later to use Kalka.`
      ]
    }
  }
  return {
    heading: 'Update macOS to run Kalka',
    paragraphs: [
      `${engine} this Mac's copy is older than Safari ${safari}.`,
      'Open System Settings → General → Software Update, install the available macOS and Safari updates, then reopen Kalka.'
    ]
  }
}

function linuxAdvice({ webviewVersion }: SupportEnvironment): Advice {
  return {
    heading: 'Update WebKitGTK to run Kalka',
    paragraphs: [
      `Kalka renders with ${withVersion('WebKitGTK', webviewVersion)}, which is too old.`,
      `Update the webkit2gtk-4.1 package to ${MINIMUM_WEBKITGTK_VERSION} or later with your distribution's package manager, then reopen Kalka.`
    ]
  }
}

function windowsAdvice({ webviewVersion }: SupportEnvironment): Advice {
  const runtime = withVersion('the Microsoft Edge WebView2 Runtime', webviewVersion)
  return {
    heading: 'Update WebView2 to run Kalka',
    paragraphs: [
      `Kalka renders with ${runtime}, which is too old.`,
      'Install the latest Evergreen runtime from Microsoft, then reopen Kalka.'
    ],
    links: [{ label: 'Download WebView2', url: WEBVIEW2_DOWNLOAD_URL }]
  }
}

const DESKTOP_ADVICE: Partial<Record<OperatingSystem, (env: SupportEnvironment) => Advice>> = {
  macos: macAdvice,
  linux: linuxAdvice,
  windows: windowsAdvice
}

const OTHER_DESKTOP_ADVICE: Advice = {
  heading: 'Kalka needs a newer WebView',
  paragraphs: [
    'The system WebView engine is too old to run Kalka. Install your operating system updates, then reopen Kalka.'
  ]
}

const IOS_ADVICE: Advice = {
  heading: 'Update iOS to run Kalka',
  paragraphs: [
    `Kalka needs iOS ${ios} or later. Every browser on iPhone and iPad uses the system WebKit engine, so update in Settings → General → Software Update.`
  ]
}

/** Where each browser keeps its own update. */
const UPDATE_STEPS: Record<BrowserFamily, string> = {
  chrome: 'Open the Chrome menu → Help → About Google Chrome to install the update.',
  edge: 'Open Settings and more → Help and feedback → About Microsoft Edge to install the update.',
  opera: 'Open the Opera menu → Update & Recovery to install the update.',
  firefox: 'Open the Firefox menu → Help → About Firefox to install the update.',
  safari:
    'Update it through System Settings → General → Software Update, or open Kalka in a current Chrome, Edge, or Firefox.',
  unknown: REQUIREMENTS
}

function browserAdvice(env: SupportEnvironment): Advice {
  const baseline = baselineBrowserFor(env)
  if (baseline === 'ios') return IOS_ADVICE
  if (!baseline) {
    return { heading: "Kalka can't run in this browser", paragraphs: [REQUIREMENTS] }
  }
  const { browser, browserVersion } = env
  const name = BROWSER_NAMES[browser]
  const minimum = `${browser === 'opera' ? 'Opera built on Chrome' : name} ${BROWSER_BASELINE[baseline]}`
  const detected =
    browserVersion === undefined ? '' : `${name} ${versionLabel(browserVersion)} detected. `
  return {
    heading: `Update ${name} to run Kalka`,
    paragraphs: [`${detected}Kalka needs ${minimum} or later.`, UPDATE_STEPS[browser]]
  }
}

export function updateAdvice(env: SupportEnvironment): Advice {
  if (env.host === 'browser') return browserAdvice(env)
  return DESKTOP_ADVICE[env.os]?.(env) ?? OTHER_DESKTOP_ADVICE
}
