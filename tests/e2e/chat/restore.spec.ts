import { expect, test } from '#tests/helpers/chat/fixture'

test('a long conversation opens at its end', async ({ configuredChat: chat }) => {
  const lines = Array.from({ length: 100 }, (_, line) => `Restored line ${line}`)
  await chat.ask(lines.join('\n'))
  await chat.reloadToHistory()
  await chat.conversation('Restored line 0').click()
  // Closing and opening the panel mounts the conversation anew.
  await chat.chatTab.click()
  await chat.chatTab.click()

  const hidden = () =>
    chat.transcript.evaluate(({ scrollTop, scrollHeight, clientHeight }) => ({
      longer: scrollHeight > clientHeight,
      atEnd: scrollHeight - clientHeight - scrollTop < 3
    }))
  await expect.poll(hidden).toEqual({ longer: true, atEnd: true })
})
