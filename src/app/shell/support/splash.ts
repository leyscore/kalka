const SPLASH_ID = 'boot-splash'
/** Matches the `#boot-splash` transition in `index.html`. */
const FADE_MS = 160
/** The longest the splash waits for the first screen's fonts or a document opened at launch. */
const MAXIMUM_HOLD_MS = 1500

const holds: { ready: Promise<unknown>; upTo: number }[] = []

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

/**
 * Keeps the splash up until `ready` settles, so the first screen shows instead of the home
 * screen flashing before it, such as a document opened from the Finder. The splash waits at most
 * `upTo` for it.
 */
export function holdBootSplash(
  ready: Promise<unknown>,
  doc: Document = document,
  upTo = MAXIMUM_HOLD_MS
): void {
  const splash = doc.getElementById(SPLASH_ID)
  if (splash && !('leaving' in splash.dataset))
    holds.push({ ready: ready.catch(() => undefined), upTo })
}

/**
 * Fades the boot splash out as soon as the first screen is painted with its fonts, then removes
 * it. Test runs remove it at once, since every page load would otherwise wait for it.
 */
export async function releaseBootSplash(
  options: { immediate?: boolean } = {},
  doc: Document = document
): Promise<void> {
  const splash = doc.getElementById(SPLASH_ID)
  if (!splash) return
  if (options.immediate) {
    splash.remove()
    return
  }
  // The interface font swapping in after the splash left would read as a flash of unstyled text.
  // A hold added while the splash waits, such as the welcome's first screen, is waited for too.
  let waits: Promise<unknown>[] = [doc.fonts.ready]
  do {
    const batch = holds.splice(0)
    const upTo = Math.max(MAXIMUM_HOLD_MS, ...batch.map((hold) => hold.upTo))
    await Promise.race([Promise.all([...waits, ...batch.map((hold) => hold.ready)]), delay(upTo)])
    waits = []
  } while (holds.length > 0)
  performance.mark('kalka:splash-ready')
  await nextFrame()
  splash.dataset.leaving = ''
  performance.mark('kalka:splash-leaving')
  await delay(FADE_MS)
  splash.remove()
  performance.mark('kalka:splash-removed')
}

/** Removes the splash at once, for the support notice to take the page. */
export function removeBootSplash(doc: Document = document): void {
  doc.getElementById(SPLASH_ID)?.remove()
}
