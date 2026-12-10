// How a host drives the page capture (`extension/src/page/main.ts`) in a browser it controls: the
// desktop app in a hidden window, the demo site's Worker and the development server in a headless
// browser. The host evaluates the script, starts the capture, then polls it; when the capture asks
// for a picture of the screen, which only the host can take, the host takes one and hands it in.
// Nothing here touches the DOM: it runs on the host's side.

/** The global the script defines in the page. */
export const PAGE_CAPTURE_GLOBAL = 'kalkaPageCapture'

/** What the page gives back: the copy of its body, as Kalka Snapshot copies it. */
export interface PageCaptureResult {
  html: string
  /** Where the page ended up, after its redirects. */
  url: string
  layers: number
  images: number
}

/** Where the capture stands, as the page reports it to the host. */
export type PageCaptureState =
  | { state: 'working' }
  | { state: 'shot' }
  | { state: 'done'; result: PageCaptureResult }
  | { state: 'failed'; message: string }

/** What the host can do in the page: evaluate an expression and take a picture of the viewport. */
export interface PageCaptureHost {
  evaluate: (expression: string) => Promise<unknown>
  /** The visible part of the page as a data URL, or null when it cannot be pictured. */
  shoot: () => Promise<string | null>
}

export interface PageCaptureDrive {
  /** The script built from `extension/src/page/main.ts`. */
  script: string
  /** How long the whole capture may take, loading excluded. */
  timeoutMs: number
  /** How often the host asks where the capture stands. */
  pollMs?: number
  signal?: AbortSignal
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Reads the page's answer, which comes from a page that ran its own scripts: nothing is assumed. */
export function readCaptureState(value: unknown): PageCaptureState {
  if (!isRecord(value)) return { state: 'failed', message: 'The page gave no answer.' }
  if (value.state === 'working' || value.state === 'shot') return { state: value.state }
  if (value.state === 'failed')
    return {
      state: 'failed',
      message: typeof value.message === 'string' ? value.message : 'The capture failed.'
    }
  const result = value.result
  if (
    value.state === 'done' &&
    isRecord(result) &&
    typeof result.html === 'string' &&
    typeof result.url === 'string' &&
    typeof result.layers === 'number' &&
    typeof result.images === 'number'
  )
    return {
      state: 'done',
      result: { html: result.html, url: result.url, layers: result.layers, images: result.images }
    }
  return { state: 'failed', message: 'The page gave an answer that is no capture.' }
}

async function wait(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** Runs the capture in a page that has loaded, and returns its copy. */
export async function drivePageCapture(
  host: PageCaptureHost,
  { script, timeoutMs, pollMs = 100, signal }: PageCaptureDrive
): Promise<PageCaptureResult> {
  const deadline = Date.now() + timeoutMs
  await host.evaluate(script)
  await host.evaluate(`window.${PAGE_CAPTURE_GLOBAL}.start()`)
  for (;;) {
    signal?.throwIfAborted()
    if (Date.now() > deadline) throw new Error('The page took too long to capture.')
    const current = readCaptureState(await host.evaluate(`window.${PAGE_CAPTURE_GLOBAL}.poll()`))
    if (current.state === 'done') return current.result
    if (current.state === 'failed') throw new Error(current.message)
    if (current.state === 'shot') {
      const picture = await host.shoot().catch(() => null)
      await host.evaluate(`window.${PAGE_CAPTURE_GLOBAL}.shot(${JSON.stringify(picture)})`)
      continue
    }
    await wait(pollMs)
  }
}
