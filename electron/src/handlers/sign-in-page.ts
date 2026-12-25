import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { fromUint8Array } from 'js-base64'

/**
 * The page the browser shows once a sign-in is over: `public/oauth/server.html` with its style,
 * fonts and words written into it, since the loopback server answers one request and closes.
 * `folder` holds those files.
 */
export function signInPage(state: 'done' | 'stopped', folder: string): string {
  const read = (name: string) => readFileSync(join(folder, name), 'utf8')
  const style = read('page.css').replaceAll(/url\(([\w-]+\.woff2)\)/g, (_match, name: string) => {
    const font = fromUint8Array(readFileSync(join(folder, name)))
    return `url(data:font/woff2;base64,${font})`
  })
  const script = read('page.js')
  return read('server.html')
    .replace('data-state="done"', `data-state="${state}"`)
    .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${style}</style>`)
    .replaceAll(/\s*<script src=[^>]*><\/script>/g, '')
    .replace('</body>', () => `<script>${script}</script></body>`)
}
