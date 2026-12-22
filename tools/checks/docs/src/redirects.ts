import path from 'node:path'

import { parse } from 'cloudflare-redirect-parser'

import { isServed, type Site } from './pages.ts'

const STATUSES = new Set([301, 302, 303, 307, 308])

/** Checks the redirects that Cloudflare applies in front of the site. */
export async function redirectErrors(site: Site): Promise<string[]> {
  const file = Bun.file(path.join(site.folder, 'public/_redirects'))
  if (!(await file.exists())) return [`Missing redirects file '${file.name}'.`]

  const known = new Set<string>()
  return parse(await file.text()).flatMap(({ from, status = 302, to }) => {
    const errors: string[] = []
    if (known.has(from)) errors.push(`Redirect '${from}' is duplicated.`)
    known.add(from)
    if (!STATUSES.has(status)) errors.push(`Redirect '${from}' has unsupported status '${status}'.`)
    if (![from, to].every((address) => address.startsWith('/')))
      return [...errors, `Redirect '${from}' must use root-relative paths.`]
    if (isServed(site, from))
      errors.push(`Redirect source '${from}' still has a page and would shadow it.`)
    if (!isServed(site, to)) errors.push(`Redirect '${from}' targets missing page '${to}'.`)
    return errors
  })
}
