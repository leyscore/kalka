import { gzipSync } from 'node:zlib'

import type { Page } from '@playwright/test'

const CATEGORIES =
  'blink.user_timing,cc,devtools.timeline,disabled-by-default-devtools.timeline,gpu,input,latencyInfo,toplevel,v8'
const CPU_PROFILER = 'disabled-by-default-v8.cpu_profiler'

/** Traces the browser until `stop`, which writes a file for Perfetto. */
export async function traceBrowser(page: Page, { cpuProfile }: { cpuProfile: boolean }) {
  const session = await page.context().newCDPSession(page)
  // Kept as text: a trace holds many more events than one string or array should.
  const events: string[] = []
  session.on('Tracing.dataCollected', ({ value }) => {
    for (const event of value) events.push(JSON.stringify(event))
  })
  await session.send('Tracing.start', {
    categories: cpuProfile ? `${CATEGORIES},${CPU_PROFILER}` : CATEGORIES,
    options: 'sampling-frequency=10000',
    transferMode: 'ReportEvents'
  })

  return {
    async stop(file: string): Promise<void> {
      const complete = new Promise((resolve) => {
        session.once('Tracing.tracingComplete', resolve)
      })
      await session.send('Tracing.end')
      await complete
      await session.detach()
      const trace = `{"displayTimeUnit":"ms","traceEvents":[${events.join(',')}]}`
      await Bun.write(file, gzipSync(trace))
    }
  }
}
