// The demo site's Worker (demo.kalka.design, `.github/workflows/demo.yml`): the built web app as
// static assets, plus the page reader at `/api/page` for Open from a URL.

import { PAGE_READER_PATH, readPage } from './page-reader'

interface DemoEnv {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
}

export default {
  fetch(request: Request, env: DemoEnv): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === PAGE_READER_PATH) return readPage(request)
    return env.ASSETS.fetch(request)
  }
}
