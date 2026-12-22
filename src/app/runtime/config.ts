import { IS_BROWSER } from '@/constants'

/** What the address asks of the app, mostly for tests and benchmarks. */
export function parseAppRuntimeConfig(search: string) {
  const asked = new URLSearchParams(search)
  return {
    showRulers: !asked.has('no-rulers'),
    showChrome: !asked.has('no-chrome'),
    recentFiles: asked.has('recent-files'),
    navigationBenchmark: asked.has('navigation-benchmark'),
    test: asked.has('test'),
    collaborationRelayURL: asked.get('collabRelay'),
    collaborationTransport:
      asked.get('collabTransport') === 'test' ? ('test' as const) : ('default' as const)
  }
}

export const appRuntimeConfig = parseAppRuntimeConfig(IS_BROWSER ? window.location.search : '')
