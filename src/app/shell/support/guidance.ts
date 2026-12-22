import { BROWSER_NAMES, REQUIREMENTS, updateAdvice, versionLabel } from './advice'
import type { Advice, SupportLink } from './advice'
import { BROWSER_BASELINE } from './baseline'
import { baselineBrowserFor, type OperatingSystem, type SupportEnvironment } from './detect'

export { WEBVIEW2_DOWNLOAD_URL } from './advice'
export type { SupportLink } from './advice'

/**
 * What the page says instead of starting the app. It shows before Vue and the i18n catalogs
 * exist, so it is plain English by design.
 */
export interface SupportNotice {
  readonly heading: string
  readonly paragraphs: readonly string[]
  /** Technical facts shown behind a disclosure and prefilled into a bug report. */
  readonly details: readonly string[]
  readonly links: readonly SupportLink[]
}

export const SYSTEM_REQUIREMENTS_URL =
  'https://github.com/leyscore/kalka/blob/main/packages/docs/getting-started.md#system-requirements'
const ISSUE_URL = 'https://github.com/leyscore/kalka/issues/new'
/** As many of an error's stack frames as a bug report needs. */
const STACK_FRAMES = 8

function environmentDetails(env: SupportEnvironment): string[] {
  const { host, os, osVersion, browser, browserVersion, webviewVersion, userAgent } = env
  const facts: [string, string | undefined][] = [
    ['Host', host === 'desktop' ? 'desktop app' : 'browser'],
    ['OS', osVersion ? `${os} ${osVersion}` : os],
    [
      'Browser',
      browserVersion === undefined
        ? undefined
        : `${BROWSER_NAMES[browser]} ${versionLabel(browserVersion)}`
    ],
    ['WebView', webviewVersion],
    ['User agent', userAgent]
  ]
  return facts.flatMap(([name, value]) => (value ? [`${name}: ${value}`] : []))
}

/** Option labels of the bug report form's Platform dropdown. */
const DESKTOP_PLATFORMS: Partial<Record<OperatingSystem, string>> = {
  macos: 'macOS (Tauri)',
  windows: 'Windows (Tauri)',
  linux: 'Linux (Tauri)'
}

/** The bug report form, filled in as far as the app can. */
function reportLink(env: SupportEnvironment, title: string, details: string[]): SupportLink {
  const platform =
    env.host === 'browser' ? 'Web (kalka.design)' : (DESKTOP_PLATFORMS[env.os] ?? 'Not sure')
  const report = new URL(ISSUE_URL)
  report.search = new URLSearchParams({
    template: 'bug_report.yml',
    title,
    platform,
    'affected-area': 'App UI',
    version: typeof __KALKA_APP_VERSION__ === 'string' ? __KALKA_APP_VERSION__ : '',
    browser: env.userAgent,
    logs: details.join('\n')
  }).toString()
  return { label: 'Report a problem', url: report.href }
}

function compose(
  env: SupportEnvironment,
  { heading, paragraphs, links = [] }: Advice,
  { issue, facts }: { issue: string; facts: string[] }
): SupportNotice {
  const details = [...facts, ...environmentDetails(env)]
  const requirements = { label: 'System requirements', url: SYSTEM_REQUIREMENTS_URL }
  return {
    heading,
    paragraphs,
    details,
    links: [requirements, ...links, reportLink(env, issue, details)]
  }
}

/** Advice for a browser that says it is recent enough, yet lacks something: updating is no cure. */
function disabledFeatureAdvice(env: SupportEnvironment, missing: string): Advice | null {
  const baseline = baselineBrowserFor(env)
  const { host, browser, browserVersion } = env
  if (host !== 'browser' || !baseline || browserVersion === undefined) return null
  if (browserVersion < BROWSER_BASELINE[baseline]) return null
  return {
    heading: 'A required browser feature is unavailable',
    paragraphs: [
      `Your browser reports ${BROWSER_NAMES[browser]} ${versionLabel(browserVersion)}, which should run Kalka, but it is missing ${missing}.`,
      'A browser policy, an extension, or a preview build may have disabled it. Try a current release of Chrome, Edge, Firefox, or Safari.'
    ]
  }
}

/** Notice for an engine that fails the support sentinels before boot. */
export function unsupportedNotice(
  env: SupportEnvironment,
  sentinels: readonly string[]
): SupportNotice {
  const missing = sentinels.join(', ')
  return compose(env, disabledFeatureAdvice(env, missing) ?? updateAdvice(env), {
    issue: 'bug: unsupported browser notice shown',
    facts: [`Missing: ${missing}`]
  })
}

function errorDetails(error: unknown): string[] {
  if (!(error instanceof Error)) return [String(error)]
  const summary = `${error.name}: ${error.message}`
  const [first = '', ...rest] = (error.stack ?? '').split('\n')
  // V8 repeats the summary as the first stack line; WebKit and Gecko do not.
  const frames = first.trim() === summary ? rest : [first, ...rest]
  return [summary, ...frames.filter((frame) => frame.trim()).slice(0, STACK_FRAMES)]
}

function bootFailureHint({ host, os }: SupportEnvironment): string {
  if (host === 'browser') return REQUIREMENTS
  if (os === 'macos') {
    return 'Kalka renders with the WebKit engine that ships with macOS. If this Mac has pending macOS or Safari updates, install them first.'
  }
  return 'Kalka renders with the system WebView engine. If your operating system has pending updates, install them first.'
}

/** Notice for an app that failed while loading and left the window blank. */
export function bootFailureNotice(env: SupportEnvironment, error: unknown): SupportNotice {
  const advice = {
    heading: "Kalka couldn't start",
    paragraphs: [
      'Something failed while the app was loading, so nothing could be shown.',
      bootFailureHint(env),
      'If it keeps happening, report the problem and include the details below.'
    ]
  }
  return compose(env, advice, { issue: 'bug: app fails to start', facts: errorDetails(error) })
}
