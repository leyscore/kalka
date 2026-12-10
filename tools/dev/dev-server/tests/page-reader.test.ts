import { describe, expect, test } from 'bun:test'

import { isPrivateHost, readPage } from '#vite-config/page-reader'

const FROM_APP = { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors' }

function ask(url: string, headers: Record<string, string> = FROM_APP): Request {
  return new Request(`https://demo.kalka.design/api/page?url=${encodeURIComponent(url)}`, {
    headers
  })
}

function site(replies: Record<string, Response>): typeof fetch {
  const answers = new Map(Object.entries(replies))
  return (async (input: RequestInfo | URL) => {
    const reply = answers.get(input instanceof Request ? input.url : input.toString())
    if (!reply) throw new TypeError('fetch failed')
    return reply
  }) as typeof fetch
}

describe('the page reader', () => {
  test('passes a page on as plain text, with its type and address beside it', async () => {
    const page = '<html><body>Hi</body></html>'
    const response = await readPage(
      ask('https://example.com/'),
      site({
        'https://example.com/': new Response(page, {
          headers: { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'a=b' }
        })
      })
    )
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(page)
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(response.headers.get('content-security-policy')).toContain('sandbox')
    expect(response.headers.get('x-page-content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('x-page-url')).toBe('https://example.com/')
    expect(response.headers.get('set-cookie')).toBeNull()
  })

  test('serves only scripts of the app itself, never a navigation or another site', async () => {
    const fetcher = site({ 'https://example.com/': new Response('x') })
    const navigation = { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'navigate' }
    const otherSite = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'cors' }
    expect((await readPage(ask('https://example.com/', navigation), fetcher)).status).toBe(403)
    expect((await readPage(ask('https://example.com/', otherSite), fetcher)).status).toBe(403)
    expect((await readPage(ask('https://example.com/', {}), fetcher)).status).toBe(403)
  })

  test('passes on the pictures a page shows, with their bytes intact', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const response = await readPage(
      ask('https://example.com/logo.png'),
      site({
        'https://example.com/logo.png': new Response(png, {
          headers: { 'content-type': 'image/png' }
        })
      })
    )
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png)
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(response.headers.get('x-page-content-type')).toBe('image/png')
  })

  test('refuses files that are not pages, stylesheets or pictures', async () => {
    for (const [name, type] of [
      ['a.fig', 'application/octet-stream'],
      ['a.pdf', 'application/pdf'],
      ['a.mp4', 'video/mp4']
    ]) {
      const response = await readPage(
        ask(`https://example.com/${name}`),
        site({
          [`https://example.com/${name}`]: new Response('x', { headers: { 'content-type': type } })
        })
      )
      expect(response.status).toBe(415)
      expect(response.headers.get('x-page-error')).toBe('not-a-page')
    }
  })

  test('never reaches this machine or a private network, not even through a redirect', async () => {
    const fetcher = site({
      'https://example.com/': new Response(null, {
        status: 302,
        headers: { location: 'http://192.168.1.1/admin' }
      })
    })
    expect((await readPage(ask('http://127.0.0.1:7600/health'), fetcher)).status).toBe(400)
    expect((await readPage(ask('file:///etc/passwd'), fetcher)).status).toBe(400)
    expect((await readPage(ask('https://example.com/'), fetcher)).status).toBe(400)
    for (const host of ['localhost', 'printer.local', '10.0.0.2', '[::1]', 'intranet'])
      expect(isPrivateHost(host)).toBe(true)
    expect(isPrivateHost('affloo.com')).toBe(false)
  })

  test('follows a redirect and says where the page ended up', async () => {
    const response = await readPage(
      ask('http://example.com/'),
      site({
        'http://example.com/': new Response(null, {
          status: 301,
          headers: { location: 'https://www.example.com/' }
        }),
        'https://www.example.com/': new Response('<p>', {
          headers: { 'content-type': 'text/html' }
        })
      })
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('x-page-url')).toBe('https://www.example.com/')
  })

  test('says a silent site could not be reached', async () => {
    const response = await readPage(ask('https://gone.example/'), site({}))
    expect(response.status).toBe(502)
    expect(response.headers.get('x-page-error')).toBe('unreachable')
  })
})
