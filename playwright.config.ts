import { defineConfig, type PlaywrightTestConfig } from '@playwright/test'

type Project = NonNullable<PlaywrightTestConfig['projects']>[number]

const STORYBOOK_PORT = 6017

/** A port from the environment; checkouts tested at the same time each set their own. */
function portFrom(name: string, usual: number): number {
  const given = process.env[name] ?? String(usual)
  const port = /^\d+$/.test(given) ? Number(given) : NaN
  if (port >= 1024 && port <= 65535) return port
  throw new Error(`${name} must be a port between 1024 and 65535, not "${given}"`)
}

/** A setting with a few answers; the first is the usual one. */
function choiceFrom<Choice extends string>(name: string, ...choices: [Choice, ...Choice[]]) {
  const given = process.env[name] ?? choices[0]
  const choice = choices.find((known) => known === given)
  if (choice !== undefined) return choice
  throw new Error(`${name} must be one of ${choices.join(', ')}, not "${given}"`)
}

const appPort = portFrom('KALKA_TEST_PORT', 1420)
const mcpPort = portFrom('KALKA_TEST_MCP_PORT', 7600)
const servers = choiceFrom('KALKA_TEST_SERVER', 'all', 'app', 'storybook')
const reusesServer = choiceFrom('KALKA_TEST_REUSE_SERVER', '0', '1') === '1' && !process.env.CI

const ports = servers === 'all' ? [appPort, mcpPort, STORYBOOK_PORT] : [appPort, mcpPort]
if (new Set(ports).size < ports.length) {
  throw new Error(`The test servers need a port each, not ${ports.join(', ')}`)
}

const origin = `http://localhost:${appPort}`
const storybookOrigin = `http://localhost:${STORYBOOK_PORT}`

/**
 * Tests start past the first-run welcome, tour and AI setup offer; their specs clear this.
 * Canvas snapshots draw each page's own background, which `CanvasHelper` sets.
 */
const settledPreferences = {
  version: 1,
  onboarding: { aiSetup: 'done', welcome: 'done', tour: 'done' },
  rendering: { canvasMode: 'retained', canvasBackground: 'document' },
  // Markers are off for a new install; the specs that read them need them shown.
  designCheck: { showOnCanvas: true }
}

/** Text is drawn a little differently from one computer to the next. */
const alikeEnough = { threshold: 0.3, maxDiffPixelRatio: 0.01 }

/** A project whose tests drive the app. */
function appProject(name: string, project: Project): Project {
  const { use, ...rest } = project
  return {
    name,
    expect: { toHaveScreenshot: alikeEnough, toMatchSnapshot: alikeEnough },
    use: {
      baseURL: origin,
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      colorScheme: 'dark',
      testIdAttribute: 'data-test-id',
      launchOptions: { args: ['--enable-unsafe-swiftshader'] },
      storageState: {
        cookies: [],
        origins: [
          {
            origin,
            localStorage: [
              { name: 'kalka:preferences:v1', value: JSON.stringify(settledPreferences) }
            ]
          }
        ]
      },
      ...use
    },
    ...rest
  }
}

const e2e = { testDir: './tests/e2e', testIgnore: ['**/native/**', '**/storybook/**'] }

const projects: Project[] = [
  appProject('kalka', e2e),
  appProject('kalka-webkit', {
    ...e2e,
    testMatch: [
      '*.webkit',
      'design/panel',
      'design/retained-panel',
      'export/basic',
      'fonts/settings'
    ].map((spec) => `**/${spec}.spec.ts`),
    // SwiftShader is a Chromium switch; WebKit on Linux exits on an option it does not know.
    use: { browserName: 'webkit', launchOptions: {} }
  }),
  appProject('figma', { testDir: './tests/figma' }),
  {
    name: 'storybook-chromium',
    testDir: './tests/e2e/storybook',
    timeout: 30_000,
    use: {
      baseURL: storybookOrigin,
      viewport: { width: 800, height: 600 },
      deviceScaleFactor: 1,
      contextOptions: { reducedMotion: 'reduce' }
    }
  }
]

const appServer = {
  command: `bun run dev --port ${appPort} --strictPort`,
  cwd: import.meta.dirname,
  url: origin,
  env: { KALKA_DEV_ORIGIN: origin, KALKA_DEV_MCP_PORT: String(mcpPort), PORTLESS_URL: '' },
  reuseExistingServer: reusesServer
}
const storybookServer = {
  command: `bun run storybook -- --port ${STORYBOOK_PORT} --ci --no-open`,
  cwd: import.meta.dirname,
  url: storybookOrigin,
  timeout: 120_000
}

export default defineConfig({
  testDir: './tests',
  timeout: 15_000,
  // One at a time: the tests share the app's server and its MCP port.
  workers: 1,
  projects,
  webServer: {
    all: [appServer, storybookServer],
    app: [appServer],
    storybook: [storybookServer]
  }[servers]
})
