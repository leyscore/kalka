import { expect, ROOM_ID, SECOND_ROOM_ID, test } from '#tests/helpers/editor/room'
import { boxOf } from '#tests/helpers/editor/session'

test.describe.configure({ timeout: 90_000 })

/** The address of a tab in the shared room. */
const IN_ROOM = new RegExp(`/share/${ROOM_ID}\\?`)
const IN_ANY_ROOM = /\/share\//

test('a share link waits on its own screen until someone who has the file is there', async ({
  company
}) => {
  const guest = await company.arrives('Guest', { byLink: true })
  const screen = guest.page.getByTestId('room-screen')
  // It looks for people before it says there is nobody.
  await expect(screen).toHaveAttribute('data-status', /^(connecting|looking)$/)
  await expect(screen).toHaveAttribute('data-status', 'waiting', { timeout: 15_000 })
  await expect(
    guest.page.getByRole('heading', { name: 'Nobody who has this file is here yet' })
  ).toBeVisible()
  // Meanwhile a computer's browser can hand the room over to the desktop app.
  for (const [name, address] of [
    ['Continue in the desktop app', `kalka://join?room=${ROOM_ID}`],
    ['Download', 'https://github.com/leyscore/kalka/releases/latest']
  ]) {
    await expect(guest.page.getByRole('link', { name })).toHaveAttribute('href', address)
  }

  const host = await company.arrives('Host')
  const card = await host.add('Shared card')
  await host.shareDocument()

  await expect(screen).toHaveCount(0)
  await guest.expectLayer(card, 'Shared card')
  expect(await guest.status()).toBe('live')
  await expect(guest.page).toHaveURL(IN_ROOM)
})

test.describe('someone at work on a document who joins a room', () => {
  test('gets a second tab, and their own document stays theirs', async ({ company }) => {
    const host = await company.arrives('Host')
    const theirs = await host.add('Room card')
    await host.shareDocument()
    const guest = await company.arrives('Guest')
    const own = await guest.add('My own work')

    await guest.pasteLink(`https://example.test/share/${ROOM_ID}/`)
    await guest.expectLayer(theirs, 'Room card')
    expect(await guest.nameOf(own)).toBeUndefined()
    await expect(guest.tabs).toHaveCount(2)

    await guest.tabs.first().click()
    await guest.expectLayer(own, 'My own work')
    expect(await guest.status()).toBeNull()
    await expect(guest.page).not.toHaveURL(IN_ANY_ROOM)
    // The room goes on in the other tab, and nothing of this one reached it.
    await host.expectOthers(1)
    expect(await host.nameOf(own)).toBeUndefined()
  })

  test('goes between the two with Back and Forward', async ({ company }) => {
    const host = await company.arrives('Host')
    const theirs = await host.add('Room card')
    await host.shareDocument()
    const guest = await company.arrives('Guest')
    const own = await guest.add('My own work')
    await guest.pasteLink(ROOM_ID)
    await expect(guest.page).toHaveURL(IN_ROOM)
    await guest.expectLayer(theirs, 'Room card')

    await guest.page.goBack()
    await expect(guest.page).not.toHaveURL(IN_ANY_ROOM)
    await guest.expectLayer(own, 'My own work')

    await guest.page.goForward()
    await expect(guest.page).toHaveURL(IN_ROOM)
    await guest.expectLayer(theirs, 'Room card')
    await expect(guest.tabs).toHaveCount(2)
  })

  test('is told when the link leads to no room', async ({ company }) => {
    const guest = await company.arrives('Guest')
    await guest.pasteLink('https://example.test/share/nope')
    await expect(guest.page.getByTestId('collab-join-error')).toBeVisible()
    await expect(guest.tabs).toHaveCount(1)
    expect(await guest.status()).toBeNull()
  })
})

test('a room comes back after a reload, and leaving it keeps a copy to save', async ({
  company
}) => {
  const host = await company.arrives('Host')
  const card = await host.add('Kept card')
  await host.shareDocument()
  const guest = await company.arrives('Guest', { byLink: true })
  await guest.expectLayer(card, 'Kept card')

  await guest.reload()
  await expect.poll(() => guest.status()).toBe('live')
  await guest.expectLayer(card, 'Kept card')

  await guest.page.getByTestId('collab-share-button').click()
  await guest.page.getByTestId('collab-leave').click()
  await expect(guest.page.getByTestId('left-room-notice')).toBeVisible()
  await expect(guest.page).not.toHaveURL(IN_ANY_ROOM)
  await host.expectOthers(0)
  expect(await guest.status()).toBeNull()
  expect(await guest.nameOf(card)).toBe('Kept card')
  expect(await guest.page.evaluate(() => window.kalka?.getStore?.()?.hasUnsavedChanges())).toBe(
    true
  )
})

test('someone in two rooms at once keeps up with both', async ({ company }) => {
  const rooms = [ROOM_ID, SECOND_ROOM_ID]
  const hosts = [await company.arrives('Host A'), await company.arrives('Host B')]
  for (const [index, host] of hosts.entries()) await host.shareDocument(rooms[index])
  const guest = await company.arrives('Guest')
  const enter = async (room: string) => {
    await guest.enter(room)
    await expect(guest.page).toHaveURL(new RegExp(`/share/${room}\\?`))
    await expect.poll(() => guest.status()).toBe('live')
  }

  await enter(ROOM_ID)
  const forA = await guest.add('For A')
  await enter(SECOND_ROOM_ID)

  await hosts[0].expectLayer(forA, 'For A')
  expect(await hosts[1].nameOf(forA)).toBeUndefined()
  for (const host of hosts) await host.expectOthers(1)
})

test('the list of pages shows who is on each, and lets one follow them', async ({ company }) => {
  const host = await company.arrives('Host')
  await host.add('Card')
  await host.shareDocument()
  const guest = await company.arrives('Guest', { byLink: true })
  const row = guest.page.getByTestId('pages-item')
  await expect(guest.page.getByTestId('room-screen')).toHaveCount(0, { timeout: 15_000 })

  // The host's pointer goes over their canvas.
  const { x, y } = await boxOf(host.editor.canvas.canvas)
  await host.page.mouse.move(x + 120, y + 80)
  await host.page.mouse.move(x + 160, y + 100, { steps: 4 })

  await expect(row.getByTestId('presence-markers')).toHaveAccessibleName('Host')
  await row.hover()
  await expect(
    guest.page.getByTestId('page-presence-card').getByRole('button', { name: 'Follow Host' })
  ).toBeVisible()
})
