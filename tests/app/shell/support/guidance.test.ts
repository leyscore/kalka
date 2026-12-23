import { describe, expect, test } from 'bun:test'

import { BROWSER_BASELINE as OLDEST } from '@/app/shell/support/baseline'
import type { SupportEnvironment } from '@/app/shell/support/detect'
import {
  bootFailureNotice,
  SYSTEM_REQUIREMENTS_URL,
  unsupportedNotice,
  WEBVIEW2_DOWNLOAD_URL,
  type SupportNotice
} from '@/app/shell/support/guidance'

const on = (known: Partial<SupportEnvironment>): SupportEnvironment => ({
  host: 'browser',
  os: 'windows',
  browser: 'unknown',
  userAgent: 'Some browser',
  ...known
})
const inDesktopApp = (known: Partial<SupportEnvironment>) => on({ host: 'desktop', ...known })
const adviceFor = (environment: SupportEnvironment) => unsupportedNotice(environment, ['toSorted'])

/** What the bug report form opens filled in with. */
function report({ links }: SupportNotice): Record<string, string> {
  const link = links.find(({ label }) => label === 'Report a problem')
  const { origin, pathname, searchParams } = new URL(link?.url ?? 'none:')
  return { form: origin + pathname, ...Object.fromEntries(searchParams) }
}

describe('someone whose browser is too old', () => {
  test.each([
    ['chrome', 'Chrome', 100, `Chrome ${OLDEST.chrome}`],
    ['edge', 'Edge', 101, `Edge ${OLDEST.edge}`],
    ['firefox', 'Firefox', 102, `Firefox ${OLDEST.firefox}`],
    ['safari', 'Safari', 15.6, `Safari ${OLDEST.safari}`],
    // Opera is as old as the Chrome it is built on.
    ['opera', 'Opera', 103, `Opera built on Chrome ${OLDEST.chrome}`]
  ] as const)('is told which %s they have and need, and where to get it', (...row) => {
    const [browser, name, browserVersion, needed] = row
    const { heading, paragraphs } = adviceFor(on({ browser, browserVersion }))
    expect(heading).toBe(`Update ${name} to run Kalka`)
    expect(paragraphs).toEqual([
      `${name} ${browserVersion} detected. Kalka needs ${needed} or later.`,
      expect.stringMatching(/Open|Update/)
    ])
  })

  test('is sent to the system update on an iPhone, whatever the browser', () => {
    const notice = adviceFor(on({ os: 'ios', browser: 'safari', browserVersion: 15 }))
    expect(notice.heading).toBe('Update iOS to run Kalka')
    expect(notice.paragraphs.join('\n')).toContain(`iOS ${OLDEST.ios}`)
  })

  test('is told every browser that will do when theirs is not known', () => {
    const { heading, paragraphs } = adviceFor(on({}))
    expect(heading).toBe("Kalka can't run in this browser")
    const { chrome, edge, firefox, safari } = OLDEST
    expect(paragraphs).toEqual([
      `Kalka needs Chrome ${chrome}, Edge ${edge}, Firefox ${firefox}, or Safari ${safari} or later.`
    ])
  })

  test('is not told to update one that is recent, but what it lacks', () => {
    const { heading, paragraphs } = adviceFor(on({ browser: 'chrome', browserVersion: 130 }))
    expect(heading).toBe('A required browser feature is unavailable')
    expect(paragraphs[0]).toMatch(/Chrome 130.*missing toSorted/)
  })
})

test.each([
  ['macos', { osVersion: '13.2' }, 'Update macOS to run Kalka', ['macOS 13.2', 'Software Update']],
  ['macos', { osVersion: '12.7' }, 'Kalka needs macOS 13 or later', ['macOS 12.7', 'Upgrade']],
  ['linux', { webviewVersion: '2.36' }, 'Update WebKitGTK to run Kalka', ['2.36', '4.1 package']],
  ['windows', { webviewVersion: '99' }, 'Update WebView2 to run Kalka', ['99', 'Evergreen']],
  ['unknown', {}, 'Kalka needs a newer WebView', ['operating system updates']]
] as const)('the desktop app on %s %p updates what draws it', (os, known, title, says) => {
  const { heading, paragraphs, links } = adviceFor(inDesktopApp({ os, ...known }))
  expect(heading).toBe(title)
  for (const words of says) expect(paragraphs.join('\n')).toContain(words)
  const urls = links.map(({ url }) => url)
  expect(urls).toContain(SYSTEM_REQUIREMENTS_URL)
  expect(urls.includes(WEBVIEW2_DOWNLOAD_URL)).toBe(os === 'windows')
})

describe('the bug report', () => {
  test('is filled in with what is missing and where', () => {
    const { logs, ...fields } = report(adviceFor(on({ browser: 'firefox', browserVersion: 102 })))
    expect(fields).toMatchObject({
      form: 'https://github.com/leyscore/kalka/issues/new',
      template: 'bug_report.yml',
      platform: 'Web (kalka.design)',
      browser: 'Some browser'
    })
    expect(logs.split('\n')).toEqual([
      'Missing: toSorted',
      'Host: browser',
      'OS: windows',
      'Browser: Firefox 102',
      'User agent: Some browser'
    ])
  })

  test.each([
    ['macos', 'macOS (Tauri)'],
    ['windows', 'Windows (Tauri)'],
    ['linux', 'Linux (Tauri)'],
    ['unknown', 'Not sure']
  ] as const)('names the desktop app on %s as the form does', (os, platform) => {
    expect(report(adviceFor(inDesktopApp({ os }))).platform).toBe(platform)
  })
})

describe('an app that did not start', () => {
  test('says so, with the error for the report', () => {
    const mac = inDesktopApp({ os: 'macos', osVersion: '14.1' })
    const notice = bootFailureNotice(mac, new RangeError('Too deep'))
    expect(notice.heading).toBe("Kalka couldn't start")
    expect(notice.paragraphs[1]).toContain('latest version of Kalka')
    expect(notice.details[0]).toBe('RangeError: Too deep')
    // The error once, though some engines begin its stack with it too.
    expect(notice.details.filter((line) => line.includes('Too deep'))).toHaveLength(1)
    expect(report(notice).logs).toContain('OS: macos 14.1')
  })

  test('says what a browser needs, and takes anything thrown for an error', () => {
    const { paragraphs, details } = bootFailureNotice(on({ browser: 'chrome' }), 'nothing left')
    expect(paragraphs[1]).toContain(`Chrome ${OLDEST.chrome}`)
    expect(details[0]).toBe('nothing left')
  })
})
