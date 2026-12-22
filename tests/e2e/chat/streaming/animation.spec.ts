import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

/** Mounts the chat's Markdown on its own, as a reply that can be written further. */
async function mountReply(content: string) {
  const vue = '/node_modules/.vite/deps/vue.js'
  const component = '/src/components/chat/ChatMarkdown.vue'
  const [{ createApp, h, nextTick, reactive }, { default: ChatMarkdown }] = await Promise.all([
    import(vue),
    import(component)
  ])
  const reply = reactive({ content, mode: 'streaming' })
  const box = document.body.appendChild(document.createElement('div'))
  box.id = 'reply-under-test'
  createApp({ render: () => h(ChatMarkdown, { ...reply }) }).mount(box)
  return {
    write: (more: string) => {
      reply.content += more
      return nextTick()
    },
    settle: () => {
      reply.mode = 'static'
      return nextTick()
    }
  }
}

test('list items and lines of code fade in as they are written, unless motion is reduced', async ({
  page
}) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const reply = await page.evaluateHandle(mountReply, 'A paragraph.\n\n- First item\n')
  const piece = (kind: string) =>
    page.locator('#reply-under-test').locator(`[data-stream-markdown="${kind}"]`)
  const firstItem = piece('li').first()
  const firstLine = piece('code-line').first()

  await expect(firstItem).toHaveCSS('animation-name', 'enter')
  await reply.evaluate(({ write }) => write('\n- Second item\n\n```typescript\nconst a = 1\n'))
  await expect(piece('li')).toHaveCount(2)
  await expect(piece('code-block')).toHaveCSS('animation-name', 'enter')
  await expect(firstLine).toHaveCSS('animation-name', 'enter')
  await reply.evaluate(({ write }) => write('const b = 2\n```'))
  await expect(piece('code-block')).toContainText('const b = 2')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const still of [firstItem, firstLine]) {
    await expect(still).toHaveCSS('animation-name', 'none')
  }

  // Once the reply is over, nothing plays again even where motion is welcome.
  await reply.evaluate(({ settle }) => settle())
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  for (const still of [firstItem, piece('code-block')]) {
    await expect(still).toHaveCSS('animation-name', 'none')
  }
})
