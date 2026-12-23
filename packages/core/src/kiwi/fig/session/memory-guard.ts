/** The share of the memory an app may use past which reading more of a file would end it. */
const MOST_USED = 0.85
/** Asking what is used takes longer than reading a layer. */
const STEPS_PER_CHECK = 200

/** The app has too little memory for all the pages of a document at once. */
export class DocumentTooLargeError extends Error {
  override name = 'DocumentTooLargeError'

  constructor() {
    super('This file is too large to be written whole. Save it as the .fig it was opened from.')
  }
}

/** What Chromium and the desktop app tell of the page's memory; other browsers tell nothing. */
interface PageMemory {
  usedJSHeapSize: number
  jsHeapSizeLimit: number
}

function pageMemory(): PageMemory | undefined {
  return (performance as Performance & { memory?: PageMemory }).memory
}

/**
 * A function to call at each step of a long reading, which throws before memory runs out. The
 * app would close there, with the edits of every open document since their last save.
 */
export function memoryGuard(memory = pageMemory): () => void {
  let steps = 0
  return () => {
    if (steps++ % STEPS_PER_CHECK !== 0) return
    const now = memory()
    if (now && now.usedJSHeapSize > now.jsHeapSizeLimit * MOST_USED)
      throw new DocumentTooLargeError()
  }
}
