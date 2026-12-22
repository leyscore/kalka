import { describe, expect, test } from 'bun:test'

import { baselineBrowserFor, describeEnvironment } from '@/app/shell/support/detect'

const webkit = (system: string, rest = '') =>
  `Mozilla/5.0 (${system}) AppleWebKit/605.1.15 (KHTML, like Gecko)${rest}`
const chromium = (system: string, major: number, fork = '') =>
  `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36${fork}`

const MAC = 'Macintosh; Intel Mac OS X 10_15_7'
const WINDOWS = 'Windows NT 10.0; Win64; x64'
const LINUX = 'X11; Linux x86_64'
const FIREFOX = `Mozilla/5.0 (${LINUX}; rv:121.0) Gecko/20100101 Firefox/121.0`

/** Each browser as it names itself, and the system, browser, version and baseline read from it. */
const BROWSERS = [
  [webkit(MAC, ' Version/17.2 Safari/605.1.15'), 'macos', 'safari', 17.2, 'safari'],
  // The Mac app's WebView names no version.
  [webkit(MAC), 'macos', 'safari', undefined, 'safari'],
  [chromium(WINDOWS, 118), 'windows', 'chrome', 118, 'chrome'],
  [chromium(WINDOWS, 118, ' Edg/118.0.2088.46'), 'windows', 'edge', 118, 'edge'],
  // Opera's own number says nothing of its engine; the Chrome it is built on does.
  [chromium(LINUX, 118, ' OPR/104.0.0.0'), 'linux', 'opera', 118, 'chrome'],
  [chromium('Linux; Android 14; Pixel 8', 118), 'android', 'chrome', 118, 'chrome'],
  [FIREFOX, 'linux', 'firefox', 121, 'firefox'],
  // Chrome on an iPhone is the system's WebKit, whatever number it gives itself.
  [
    webkit('iPhone; CPU iPhone OS 17_1 like Mac OS X', ' CriOS/119.0 Mobile/15E148 Safari/604.1'),
    ...(['ios', 'safari', 17.1, 'ios'] as const)
  ],
  ['curl/8.4', 'unknown', 'unknown', undefined, undefined]
] as const

test.each(BROWSERS)('%s', (userAgent, os, browser, browserVersion, baseline) => {
  const environment = describeEnvironment({ userAgent, maxTouchPoints: 0 })
  expect(environment).toEqual({ host: 'browser', os, browser, browserVersion, userAgent })
  expect(baselineBrowserFor(environment)).toBe(baseline)
})

test('an iPad that calls itself a Mac is told by its touch screen', () => {
  const userAgent = webkit(MAC, ' Version/17.2 Safari/605.1.15')
  const environment = describeEnvironment({ userAgent, maxTouchPoints: 5 })
  expect(environment).toMatchObject({ os: 'ios', browserVersion: 17.2 })
})

describe('the desktop app', () => {
  const desktopOn = (userAgent: string, platform: string) =>
    describeEnvironment(
      { userAgent, maxTouchPoints: 0 },
      { platform, osVersion: '14.1', webviewVersion: '19616' }
    )

  test('knows its system better than the page does', () => {
    expect(desktopOn(webkit(MAC), 'macos')).toEqual({
      host: 'desktop',
      os: 'macos',
      osVersion: '14.1',
      browser: 'safari',
      browserVersion: undefined,
      webviewVersion: '19616',
      userAgent: webkit(MAC)
    })
    expect(desktopOn(webkit(MAC), 'windows').os).toBe('windows')
  })

  test('believes the page when it has no name for its system', () => {
    expect(desktopOn(webkit(LINUX), 'plan9')).toMatchObject({ host: 'desktop', os: 'linux' })
  })
})
