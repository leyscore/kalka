import { defineCommand } from 'citty'
import * as v from 'valibot'

const PagesSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(v.looseObject({ type: v.string(), url: v.string(), webSocketDebuggerUrl: v.string() }))
)

/** Chromium leaves `value` out of what it cannot send. */
const AnswerSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ result: v.object({ result: v.object({ value: v.optional(v.unknown()) }) }) })
)

/** Clicks the tab with this title, and answers the titles there are when none has it. */
const clickTab = (title: string) => `(() => {
  const tabs = new Map([...document.querySelectorAll('[role="tab"]')].map((tab) => [tab.getAttribute('aria-label') ?? '', tab]));
  const tab = tabs.get(${JSON.stringify(title)});
  tab?.click();
  return tab ? null : [...tabs.keys()];
})()`

async function evaluateOnPage(address: string, expression: string): Promise<unknown> {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  const socket = new WebSocket(address)
  socket.addEventListener('open', () => {
    const params = { expression, returnByValue: true }
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params }))
  })
  socket.addEventListener('message', ({ data }) => {
    resolve(String(data))
  })
  socket.addEventListener('error', () => {
    reject(new Error('Could not connect to the Figma shell'))
  })
  try {
    return v.parse(AnswerSchema, await promise).result.result.value
  } finally {
    socket.close()
  }
}

export default defineCommand({
  meta: {
    name: 'activate-tab',
    description: 'Bring a Figma desktop tab to the front, since captures read the visible document'
  },
  args: {
    title: { type: 'string', required: true, description: 'Title of the tab' },
    port: { type: 'string', default: '9222', description: "Figma's remote debugging port" }
  },
  async run({ args }) {
    // The tab strip is a page of its own, beside the documents'.
    const response = await fetch(`http://localhost:${args.port}/json/list`)
    const pages = v.parse(PagesSchema, await response.text())
    const shell = pages.find((page) => page.type === 'page' && page.url.endsWith('shell.html'))
    if (!shell) throw new Error('No Figma window found; is Figma running with remote debugging?')

    const others = await evaluateOnPage(shell.webSocketDebuggerUrl, clickTab(args.title))
    if (others !== null)
      throw new Error(`No tab titled ${args.title}; open tabs: ${JSON.stringify(others)}`)
    await Bun.sleep(1500)
    console.log(`activated ${args.title}`)
  }
})
