import { expect, test } from '#tests/helpers/editor/room'

test.describe.configure({ timeout: 90_000 })

test('on a phone, the room opens and closes from the keyboard and is left from there', async ({
  company
}) => {
  const phone = await company.arrives('Mobile')
  const room = phone.page.getByRole('button', { name: 'In this room: Mobile', exact: true })
  const disconnect = phone.page.getByRole('button', { name: 'Disconnect', exact: true })
  await phone.page.setViewportSize({ width: 390, height: 844 })
  await phone.shareDocument()

  await room.focus()
  await phone.editor.press('Enter')
  await expect(disconnect).toBeVisible()
  await phone.editor.press('Escape')
  await expect(room).toBeFocused()

  await phone.editor.press('Space')
  await disconnect.click()
  await expect(room).toHaveCount(0)
})

test('two people see each other’s edits, selection and cursor', async ({ company }) => {
  const { host, guest } = await company.pair()
  const card = await host.add('Shared rectangle')
  await guest.expectLayer(card, 'Shared rectangle')

  await guest.editor.change(card, { name: 'Edited by Guest', x: 320 })
  await guest.page.evaluate((id) => window.kalka?.test?.collab?.updateSelection([id]), card)
  await host.expectLayer(card, 'Edited by Guest')
  expect(await host.editor.layer(card)).toMatchObject({ x: 320 })
  await expect
    .poll(() => host.page.evaluate(() => window.kalka?.test?.collab?.peerSelections()))
    .toEqual([[card]])

  const cursors = () =>
    host.page.evaluate(() => window.kalka?.getStore?.()?.state.presenceCursors.length)
  await guest.page.evaluate(() => {
    const page = window.kalka?.getStore?.()?.state.currentPageId ?? ''
    window.kalka?.test?.collab?.updateCursor(420, 260, page)
  })
  await expect.poll(cursors).toBe(1)

  await company.leaves(guest)
  await host.expectOthers(0)
  await expect.poll(cursors).toBe(0)
})

test('edits made on both sides of a cut network meet once it is back', async ({ company }) => {
  const { host, guest } = await company.pair()
  const card = await host.add('Card')
  await guest.expectLayer(card, 'Card')

  company.network.pause()
  await guest.editor.change(card, { y: 280 })
  await host.editor.change(card, { name: 'Renamed by Host' })
  await expect.poll(() => company.network.queuedCount()).toBeGreaterThan(0)
  expect(await guest.nameOf(card)).toBe('Card')
  company.network.resume()

  for (const visitor of [host, guest]) {
    await expect
      .poll(() => visitor.editor.layer(card))
      .toMatchObject({ name: 'Renamed by Host', y: 280 })
  }
})

test('someone who comes back finds what changed while they were away', async ({ company }) => {
  const { host, guest } = await company.pair()
  const card = await host.add('Card')
  await guest.expectLayer(card, 'Card')
  await company.leaves(guest)
  await host.expectOthers(0)

  await host.editor.change(card, { name: 'Edited while offline' })
  const back = await company.arrives('Guest')
  await back.enter()

  await back.expectLayer(card, 'Edited while offline')
  await host.expectOthers(1)
})
