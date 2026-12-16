import { app, BrowserWindow, Menu, screen, Tray, type MenuItemConstructorOptions } from 'electron'

import { emit, registerAll, type CallContext } from '../../ipc'
import { broadcast } from '../windows'
import { trayIcon } from './icon'
import { menuLines, readStatus, statusTooltip, type AgentStatus } from './model'

/** The page of the floating window, a Vite entry of its own like Software Update. */
export const WIDGET_PAGE = 'agent-progress.html'
const WIDGET_WIDTH = 320
const WIDGET_HEIGHT = 96
/** Distance from the screen's corner. */
const WIDGET_MARGIN = 12

export const STATUS_EVENT = 'agent-status'
export const STOP_EVENT = 'agent-status:stop'
export const FLOATING_EVENT = 'agent-status:floating'

interface Entry {
  window: BrowserWindow
  status: AgentStatus
}

export interface AgentStatusHost {
  pageURL(path: string): string
  preload: string
}

/** The running replies, by editor window; the last one updated is the one shown. */
const entries = new Map<number, Entry>()
let tray: Tray | null = null
let widget: BrowserWindow | null = null
/** Whether the person asked for the floating window; it shows while a reply runs. */
let floating = false
let host: AgentStatusHost | null = null
/** Editor windows whose closing already clears their entry. */
const watched = new WeakSet<BrowserWindow>()

/** Closes the floating window: a hidden one would keep the app open on Windows and Linux. */
function closeWidget(): void {
  if (widget && !widget.isDestroyed()) widget.close()
  widget = null
}

function latest(): Entry | null {
  let last: Entry | null = null
  for (const entry of entries.values()) last = entry
  return last
}

function reveal(window: BrowserWindow): void {
  if (window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  if (process.platform === 'darwin') app.focus({ steal: true })
}

function stopLatest(): void {
  const entry = latest()
  if (entry && !entry.window.isDestroyed()) emit(entry.window.webContents, STOP_EVENT)
}

function setFloating(value: boolean): void {
  floating = value
  broadcast(FLOATING_EVENT, value)
  refresh()
}

function menuFor(entry: Entry): Menu {
  const { status } = entry
  const items: MenuItemConstructorOptions[] = menuLines(status).map((label) => ({
    label,
    enabled: false
  }))
  items.push(
    { type: 'separator' },
    { label: status.menu.open, click: () => reveal(entry.window) },
    {
      label: status.menu.float,
      type: 'checkbox',
      checked: floating,
      click: () => setFloating(!floating)
    },
    { type: 'separator' },
    { label: status.menu.stop, click: stopLatest }
  )
  return Menu.buildFromTemplate(items)
}

function showTray(entry: Entry): void {
  if (!tray) {
    tray = new Tray(trayIcon())
    // On Windows and Linux a click on the icon brings the app back; the menu is on right click.
    tray.on('click', () => {
      const current = latest()
      if (current && process.platform !== 'darwin') reveal(current.window)
    })
  }
  if (process.platform === 'darwin') {
    tray.setTitle(` ${entry.status.short}`, { fontType: 'monospacedDigit' })
  }
  tray.setToolTip(statusTooltip(entry.status))
  tray.setContextMenu(menuFor(entry))
}

function hideTray(): void {
  tray?.destroy()
  tray = null
}

function widgetPosition(): Pick<Electron.Rectangle, 'x' | 'y'> {
  const area = screen.getPrimaryDisplay().workArea
  return {
    x: area.x + area.width - WIDGET_WIDTH - WIDGET_MARGIN,
    y: area.y + WIDGET_MARGIN
  }
}

function openWidget(): BrowserWindow | null {
  if (widget && !widget.isDestroyed()) return widget
  if (!host) return null
  const window = new BrowserWindow({
    ...widgetPosition(),
    width: WIDGET_WIDTH,
    height: WIDGET_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      preload: host.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  // Above full screen apps and on every desktop, as a picture in picture is.
  window.setAlwaysOnTop(true, 'floating')
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  window.on('closed', () => {
    if (widget === window) widget = null
  })
  window.once('ready-to-show', () => {
    if (floating && latest()) window.showInactive()
  })
  void window.loadURL(host.pageURL(WIDGET_PAGE))
  widget = window
  return window
}

function refresh(): void {
  const entry = latest()
  if (!entry) {
    hideTray()
    closeWidget()
    return
  }
  showTray(entry)
  if (!floating) {
    closeWidget()
    return
  }
  const window = openWidget()
  if (!window) return
  emit(window.webContents, STATUS_EVENT, entry.status)
  if (!window.isVisible() && !window.webContents.isLoading()) window.showInactive()
}

/** The Dock or taskbar icon's bar: filled by sections built, moving while there are none. */
function showOnIcon(window: BrowserWindow, status: AgentStatus | null): void {
  if (window.isDestroyed()) return
  if (!status) {
    window.setProgressBar(-1)
    return
  }
  // Past 1 the bar moves without a value; paused turns it yellow on Windows near the limit.
  window.setProgressBar(status.fraction ?? 2, { mode: status.soon ? 'paused' : 'normal' })
}

function update(context: CallContext, value: unknown): void {
  const window = context.window
  if (!window || window === widget) return
  const id = window.id
  const status = value === null ? null : readStatus(value)
  showOnIcon(window, status)
  entries.delete(id)
  if (status) {
    entries.set(id, { window, status })
    if (!watched.has(window)) {
      watched.add(window)
      window.once('closed', () => {
        entries.delete(id)
        refresh()
      })
    }
  }
  refresh()
}

export function agentStatusHandlers() {
  return {
    /** An editor reports its running reply, or null once it ends. */
    update,
    /** Opens or closes the floating window, from the chat or the window itself. */
    float(_context: CallContext, value: unknown) {
      setFloating(value === true)
    },
    /** The floating window's first look, before the next update reaches it. */
    current() {
      return latest()?.status ?? null
    },
    /** Brings back the window whose reply is shown. */
    open() {
      const entry = latest()
      if (entry) reveal(entry.window)
    },
    stop() {
      stopLatest()
    }
  }
}

export function registerAgentStatusHandlers(windowHost: AgentStatusHost): void {
  host = windowHost
  registerAll(agentStatusHandlers(), 'agentStatus')
}
