/**
 * Editor pages on demand: one shared headless browser, one page per document that an agent is
 * using, opened on the first tool that needs it and closed after a few idle minutes. The launcher
 * owns the browser (Playwright on a server, Cloudflare Browser Rendering in a Worker); this pool
 * only decides when pages open and close, so it runs anywhere.
 */

export interface PageLauncher<Page> {
  /** Opens the editor on the document; the page joins its room as one more collaborator. */
  open(documentId: string): Promise<Page>
  close(page: Page): Promise<void>
}

export interface PagePoolOptions {
  /** A page nobody used for this long closes. Default 3 minutes. */
  idleMs?: number
  /** More pages than this close the least recently used idle one first. Default 4. */
  maxPages?: number
}

interface Entry<Page> {
  page: Promise<Page>
  busy: number
  lastUsed: number
  timer: ReturnType<typeof setTimeout> | null
}

export class EditorPagePool<Page> {
  private readonly entries = new Map<string, Entry<Page>>()
  private readonly idleMs: number
  private readonly maxPages: number
  private clock = 0

  constructor(
    private readonly launcher: PageLauncher<Page>,
    options: PagePoolOptions = {}
  ) {
    this.idleMs = options.idleMs ?? 3 * 60_000
    this.maxPages = options.maxPages ?? 4
  }

  /** Documents with a page open or opening. */
  get open(): string[] {
    return [...this.entries.keys()]
  }

  /** Runs `task` on the document's page, opening it first when needed. */
  async use<T>(documentId: string, task: (page: Page) => Promise<T>): Promise<T> {
    const entry = this.entries.get(documentId) ?? (await this.openEntry(documentId))
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
    entry.busy++
    entry.lastUsed = ++this.clock
    try {
      return await task(await entry.page)
    } finally {
      entry.busy--
      if (entry.busy === 0) entry.timer = setTimeout(() => void this.close(documentId), this.idleMs)
    }
  }

  /** Closes the document's page now. */
  async close(documentId: string): Promise<void> {
    const entry = this.entries.get(documentId)
    if (!entry || entry.busy > 0) return
    if (entry.timer) clearTimeout(entry.timer)
    this.entries.delete(documentId)
    await this.launcher.close(await entry.page)
  }

  async closeAll(): Promise<void> {
    await Promise.all(this.open.map((id) => this.close(id)))
  }

  private async openEntry(documentId: string): Promise<Entry<Page>> {
    if (this.entries.size >= this.maxPages) {
      const idle = [...this.entries].filter(([, entry]) => entry.busy === 0)
      const oldest = idle.sort(([, a], [, b]) => a.lastUsed - b.lastUsed)[0]
      if (!oldest) throw new Error('Every editor page is busy; try again in a moment.')
      await this.close(oldest[0])
    }
    const entry: Entry<Page> = {
      page: this.launcher.open(documentId),
      busy: 0,
      lastUsed: this.clock,
      timer: null
    }
    this.entries.set(documentId, entry)
    entry.page.catch(() => this.entries.delete(documentId))
    return entry
  }
}
