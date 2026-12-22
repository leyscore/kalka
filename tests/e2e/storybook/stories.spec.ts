import { expect, test, type Page } from '@playwright/test'
import * as v from 'valibot'

import { openStory, type StoryTheme } from '#tests/helpers/storybook'

/** How long one story may take to draw itself and play. */
const STORY_TIME_MS = 20_000
/** The colors of each theme meet contrast on their own. */
const THEMES: StoryTheme[] = ['dark', 'light']

const StoryIndexJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ entries: v.record(v.string(), v.object({ id: v.string(), type: v.string() })) })
)

/** What a check that ran with a story has to say. Axe lists the rules broken, and where. */
interface StoryReport {
  type: string
  status: string
  result?: { violations?: { id: string; nodes: { target: unknown }[] }[] }
}

/** The part of Storybook's channel read here: a story that fails says why, and all say the end. */
interface StoryChannel {
  on: (
    event: string,
    heard: (detail?: { message?: string; reporters?: StoryReport[] }) => void
  ) => void
}

/** Everything the open story got wrong, once it has drawn, played and been checked. */
function complaints(page: Page): Promise<string[]> {
  return page.evaluate(async (patience) => {
    const channel: StoryChannel | undefined = Reflect.get(window, '__STORYBOOK_ADDONS_CHANNEL__')
    if (!channel) return ['Storybook has no channel to listen to']
    const heard: string[] = []
    for (const failure of ['storyThrewException', 'playFunctionThrewException', 'storyErrored']) {
      channel.on(failure, (detail) => heard.push(`${failure}: ${detail?.message ?? 'no reason'}`))
    }
    const reports = await new Promise<StoryReport[] | null>((resolve) => {
      channel.on('storyFinished', (detail) => resolve(detail?.reporters ?? []))
      setTimeout(() => resolve(null), patience)
    })
    if (!reports) return [...heard, 'The story never finished']
    for (const { type, status, result } of reports) {
      if (status !== 'failed') continue
      const broken = result?.violations ?? []
      if (broken.length === 0) heard.push(`${type} failed`)
      for (const { id, nodes } of broken) {
        heard.push(`${type}: ${id} at ${nodes.map(({ target }) => String(target)).join(', ')}`)
      }
    }
    return heard
  }, STORY_TIME_MS)
}

// The list of stories comes from the running Storybook, too late to declare a test for each.
for (const theme of THEMES) {
  test(`every story draws, plays and is accessible in the ${theme} theme`, async ({
    page,
    request
  }) => {
    const index = await request.get('/index.json')
    const { entries } = v.parse(StoryIndexJSON, await index.text())
    const stories = Object.values(entries).filter(({ type }) => type === 'story')
    expect(stories).not.toEqual([])
    test.setTimeout(STORY_TIME_MS * stories.length)

    for (const { id } of stories) {
      await openStory(page, id, theme)
      expect.soft(await complaints(page), id).toEqual([])
    }
  })
}
