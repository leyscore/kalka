import type { Page, Route } from '@playwright/test'

import type { SettingsDesk } from '#tests/helpers/editor/settings'

const ADDRESS = 'https://s3.example.com'
const NAME = 'designs'
/** When everything in the bucket was last changed. */
const CHANGED = '2026-01-02T03:04:05.000Z'

/** How a file was read: whole, in part, or only its size. */
type Reading = 'whole' | 'part' | 'size'

/** The part of a file that a `Range` header asks for, or null when it makes no sense. */
function askedPart(range: string, file: Buffer): { from: number; to: number } | null {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? []
  if (!first && !last) return null
  const end = file.byteLength - 1
  // `-500` is the last 500 bytes.
  const from = first ? Number(first) : Math.max(0, file.byteLength - Number(last))
  const to = first && last ? Math.min(Number(last), end) : end
  return from <= to ? { from, to } : null
}

/** A shared storage in memory that a page reaches as it would reach S3. */
export class Bucket {
  readonly files = new Map<string, Buffer>()
  private readonly readings: { key: string; how: Reading }[] = []

  /** Opens the bucket to a page. */
  async serve(page: Page): Promise<void> {
    await page.route(`${ADDRESS}/**`, (route) => this.answer(route))
  }

  /** Puts a design in the bucket, as Kalka would have saved it. */
  hold(id: string, name: string, file: Buffer): void {
    const key = `kalka_storage/canvases/${id}`
    const about = JSON.stringify({ name, updatedAt: CHANGED })
    this.files.set(`${key}.fig`, file)
    this.files.set(`${key}.meta.json`, Buffer.from(about))
  }

  /** How many times the design files were read this way. */
  read(how: Reading): number {
    return this.readings.filter((reading) => reading.how === how && reading.key.endsWith('.fig'))
      .length
  }

  /** Fills in the bucket's address and keys in Settings, which shows shared storage. */
  async connect(settings: SettingsDesk): Promise<void> {
    await settings.window.getByRole('button', { name: /S3 storage/ }).click()
    const answers = {
      Endpoint: ADDRESS,
      Bucket: NAME,
      'Access key ID': 'access-key',
      'Secret access key': 'secret-key'
    }
    for (const [label, answer] of Object.entries(answers)) {
      await settings.window.getByLabel(label, { exact: true }).fill(answer)
    }
    await settings.button('Save').click()
  }

  private async answer(route: Route): Promise<void> {
    const request = route.request()
    const url = new URL(request.url())
    const key = decodeURIComponent(url.pathname).replace(`/${NAME}`, '').replace(/^\//, '')
    if (!key) return route.fulfill(this.list(url.searchParams.get('prefix') ?? ''))
    if (request.method() === 'PUT') {
      this.files.set(key, request.postDataBuffer() ?? Buffer.alloc(0))
      return route.fulfill({ status: 200, headers: { ETag: '"1"' } })
    }
    const file = this.files.get(key)
    if (!file) return route.fulfill({ status: 404 })
    const size = { 'Content-Length': String(file.byteLength) }
    if (request.method() === 'HEAD') {
      this.readings.push({ key, how: 'size' })
      return route.fulfill({ status: 200, headers: size })
    }
    const { range } = request.headers()
    if (!range) {
      this.readings.push({ key, how: 'whole' })
      return route.fulfill({ status: 200, headers: size, body: file })
    }
    const part = askedPart(range, file)
    if (!part) return route.fulfill({ status: 416 })
    this.readings.push({ key, how: 'part' })
    return route.fulfill({
      status: 206,
      headers: { 'Content-Range': `bytes ${part.from}-${part.to}/${file.byteLength}` },
      body: file.subarray(part.from, part.to + 1)
    })
  }

  private list(prefix: string) {
    const listed = Array.from(this.files)
      .filter(([key]) => key.startsWith(prefix))
      .map(
        ([key, file]) =>
          `<Contents><Key>${key}</Key><LastModified>${CHANGED}</LastModified><Size>${file.byteLength}</Size></Contents>`
      )
    return {
      contentType: 'application/xml',
      body: `<ListBucketResult><IsTruncated>false</IsTruncated>${listed.join('')}</ListBucketResult>`
    }
  }
}
