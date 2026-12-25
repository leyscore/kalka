import { BrowserWindow, session, type Session, type WebContents } from 'electron'

// The window a project's components are drawn in, one after the other. It is never shown, shares
// nothing with the app, and its pages reach the app only as the HTML and picture returned here.

const PARTITION = 'kalka-app-components'
const VIEWPORT = { width: 1440, height: 1000 }
const DRAW_TIMEOUT_MS = 20_000
/** The most of a tall page its picture shows. */
const MAX_PICTURE = 1000

export interface DrawnComponent {
  html: string
  width: number
  height: number
  /** A picture of it as a data URL, when asked for. */
  picture?: string
}

let own: Session | null = null

function stageSession(): Session {
  if (own) return own
  own = session.fromPartition(PARTITION)
  own.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  own.setPermissionCheckHandler(() => false)
  own.on('will-download', (event) => event.preventDefault())
  return own
}

/** Whether web contents draw components of a project, which are kept apart from the app's own. */
export const isStageContents = (contents: WebContents) => own !== null && contents.session === own

type Answer = { failed: string } | { html: string; width: number; height: number }

export class Stage {
  private window: BrowserWindow | null = null
  private queue: Promise<unknown> = Promise.resolve()

  /** Draws the component at an address once those before it are done. */
  draw(address: string, withPicture: boolean): Promise<DrawnComponent> {
    const drawn = this.queue.then(() => this.drawNow(address, withPicture))
    this.queue = drawn.catch(() => undefined)
    return drawn
  }

  close(): void {
    this.window?.destroy()
    this.window = null
  }

  private open(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window
    this.window = new BrowserWindow({
      show: false,
      ...VIEWPORT,
      useContentSize: true,
      webPreferences: {
        offscreen: { deviceScaleFactor: 2 },
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        session: stageSession(),
        spellcheck: false,
        backgroundThrottling: false
      }
    })
    this.window.webContents.setAudioMuted(true)
    return this.window
  }

  private async drawNow(address: string, withPicture: boolean): Promise<DrawnComponent> {
    const window = this.open()
    const contents = window.webContents
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        // What still runs in the page would hold the next component up.
        this.close()
        reject(new Error('The component took too long to draw.'))
      }, DRAW_TIMEOUT_MS)
    })
    const work = async () => {
      await contents.loadURL(address)
      const answer: Answer = await contents.executeJavaScript('globalThis.kalkaComponent')
      if ('failed' in answer) throw new Error(answer.failed)
      if (!withPicture) return answer
      const width = Math.min(answer.width, VIEWPORT.width)
      const height = Math.min(answer.height, MAX_PICTURE)
      const image = await contents.capturePage({ x: 0, y: 0, width, height })
      return { ...answer, picture: image.toDataURL() }
    }
    try {
      return await Promise.race([work(), late])
    } finally {
      clearTimeout(timer)
    }
  }
}
