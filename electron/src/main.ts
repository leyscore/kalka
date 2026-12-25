import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { app, BrowserWindow, protocol, session, shell, type WebContents } from 'electron'

import { CONTENT_SECURITY_POLICY, SANDBOX_CONTENT_SECURITY_POLICY, SANDBOX_PATH } from './csp'
import { APP_NAME, EXPERIMENTAL } from './edition'
import {
  frontEditor,
  handleLink,
  isStageContents,
  isWebCaptureContents,
  LINK_SCHEME,
  lockDownWebCapture,
  openEditorWindow,
  queueOpenPaths,
  registerHandlers,
  titleBarOptions,
  track,
  trackTitleBar
} from './handlers'
import { MCP_HOME } from './handlers/mcp/home'
import { installIPC } from './ipc'
import { MCP_HOME_FLAG } from './mcp-home-flag'
import { APP_ORIGIN, APP_SCHEME, isAppURL, isPreviewWindowRequest, isTrustedSender } from './origin'

// Kalka Experimental keeps its own `userData` folder, so it never reads or writes Kalka's.
app.setName(APP_NAME)

const here = dirname(fileURLToPath(import.meta.url))
const PRELOAD = join(here, 'preload.cjs')
/** The Vite dev server during development; the built app otherwise. */
const DEV_URL = process.env.KALKA_DEV_URL?.replace(/\/$/, '')
/** The built app: shipped in the package's resources, or the workspace build in development. */
const DIST = app.isPackaged
  ? normalize(join(process.resourcesPath, 'renderer'))
  : normalize(join(here, '..', '..', 'dist'))

/** The brand kit's app icon; a packaged app takes its icon from the bundle instead. */
const ICON = EXPERIMENTAL
  ? join(here, '..', 'build', 'experimental', 'icon.png')
  : join(here, '..', 'build', 'icon.png')

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      // V8 keeps the code it compiled from the app's scripts, so a second launch skips most parsing.
      codeCache: true
    }
  }
])

const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.webmanifest': 'application/manifest+json'
}

/** Serves the built app, falling back to index.html for client-side routes. */
function serveApp(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const path = decodeURIComponent(new URL(request.url).pathname)
    const file = normalize(join(DIST, path))
    if (file !== DIST && !file.startsWith(DIST + sep))
      return new Response('Forbidden', { status: 403 })
    const extension = extname(file)
    try {
      const body = await readFile(extension ? file : join(DIST, 'index.html'))
      const type = MIME[extension] ?? (extension ? 'application/octet-stream' : 'text/html')
      const headers: Record<string, string> = { 'content-type': type }
      if (type === 'text/html')
        headers['content-security-policy'] =
          path === SANDBOX_PATH ? SANDBOX_CONTENT_SECURITY_POLICY : CONTENT_SECURITY_POLICY
      return new Response(body, { headers })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

function pageURL(path: string): string {
  const relative = path.replace(/^\//, '')
  return DEV_URL ? `${DEV_URL}/${relative}` : `${APP_ORIGIN}/${relative}`
}

/**
 * No window of the app navigates away from it or opens another window, except the editor's empty
 * presentation window: web links open in the system browser instead. Every web contents gets this, the Software Update window and any later
 * one as much as the editor, since they all carry the preload.
 */
function lockDown(contents: WebContents): void {
  // A web page opened to be captured, or someone's component, is no app page and never reaches
  // the app.
  if (isWebCaptureContents(contents) || isStageContents(contents)) return lockDownWebCapture(contents)
  contents.on('will-navigate', (event, url) => {
    if (isAppURL(url, DEV_URL)) return
    event.preventDefault()
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
  })
  contents.setWindowOpenHandler((details) => {
    if (isPreviewWindowRequest(details))
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          title: APP_NAME,
          icon: ICON,
          backgroundColor: '#121214',
          autoHideMenuBar: true
        }
      }
    if (/^https?:\/\//.test(details.url)) void shell.openExternal(details.url)
    return { action: 'deny' }
  })
}

/**
 * What the editor's page may ask for without a prompt: clipboard writes, local fonts, and the
 * microphone alone for dictation, never the camera. macOS still asks the person once for the
 * microphone (`NSMicrophoneUsageDescription`).
 */
function grantPermissions(): void {
  const allowed = new Set(['clipboard-sanitized-write', 'local-fonts'])
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(allowed.has(permission) || isMicrophoneOnly(permission, details))
  )
  session.defaultSession.setPermissionCheckHandler((_contents, permission, _origin, details) =>
    allowed.has(permission) || (permission === 'media' && details.mediaType === 'audio')
  )
}

function isMicrophoneOnly(permission: string, details: object): boolean {
  if (permission !== 'media' || !('mediaTypes' in details) || !Array.isArray(details.mediaTypes)) {
    return false
  }
  const types: unknown[] = details.mediaTypes
  return types.length > 0 && types.every((type) => type === 'audio')
}

/** An editor window; the first is `main`, later ones come from File › New Window. */
function createWindow(label: string): BrowserWindow {
  const window = new BrowserWindow({
    title: APP_NAME,
    icon: ICON,
    width: 1280,
    height: 800,
    show: false,
    backgroundColor: '#121214',
    // The tab bar is the title bar (`./handlers/title-bar`).
    ...titleBarOptions(),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      // Cache every script on first run, not only those V8 judged hot after a few runs.
      v8CacheOptions: 'bypassHeatCheck',
      // Agents edit through the MCP server while the window is hidden or behind others; throttled
      // timers there would stall their tool calls past the server's timeout.
      backgroundThrottling: false,
      // The preload hands it to the page, which starts the server and looks for it.
      additionalArguments: [MCP_HOME_FLAG + encodeURIComponent(JSON.stringify(MCP_HOME))]
    }
  })
  // Off macOS the app draws its own menu, as on the web; the native bar stays hidden but keeps
  // its accelerators.
  if (process.platform !== 'darwin') window.setMenuBarVisibility(false)
  track(window, label)
  trackTitleBar(window)
  window.once('ready-to-show', () => window.show())
  void window.loadURL(pageURL(''))
  return window
}

/** Documents a launch names: design files, `.kalka` archives and Kalka folders. */
const designFiles = (args: string[]) =>
  args.filter((arg) => /\.(fig|pen|kalka)$/i.test(arg) || existsSync(join(arg, 'project.json')))
const links = (args: string[]) => args.filter((arg) => arg.startsWith(`${LINK_SCHEME}://`))

/** Makes the system open `kalka://` links with this app. */
function registerLinkScheme(): void {
  if (process.defaultApp && process.argv[1]) {
    app.setAsDefaultProtocolClient(LINK_SCHEME, process.execPath, [process.argv[1]])
  } else {
    app.setAsDefaultProtocolClient(LINK_SCHEME)
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // `kalka://` links stay Kalka's: Kalka Experimental installed beside it never takes them over.
  if (!EXPERIMENTAL) registerLinkScheme()

  // Files and links passed on the command line, or by a second launch.
  const launch = process.argv.slice(app.isPackaged ? 1 : 2)
  void queueOpenPaths(designFiles(launch))
  for (const link of links(launch)) handleLink(link)

  app.on('second-instance', (_event, argv) => {
    void queueOpenPaths(designFiles(argv))
    for (const link of links(argv)) handleLink(link)
    const window = frontEditor() ?? BrowserWindow.getAllWindows()[0]
    if (window) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
  })

  // macOS hands files and links over as events, even before the app is ready.
  app.on('open-file', (event, path) => {
    event.preventDefault()
    void queueOpenPaths([path])
  })
  app.on('open-url', (event, url) => {
    event.preventDefault()
    handleLink(url)
  })

  void (async () => {
    await app.whenReady()
    if (!app.isPackaged) app.dock?.setIcon(ICON)
    grantPermissions()
    serveApp()
    installIPC(
      (contents) => BrowserWindow.fromWebContents(contents),
      (frame) => isTrustedSender(frame, DEV_URL)
    )
    registerHandlers({ createWindow, pageURL, preload: PRELOAD })
    openEditorWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) openEditorWindow()
    })
  })()

  app.on('web-contents-created', (_event, contents) => lockDown(contents))

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
