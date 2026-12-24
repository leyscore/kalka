import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { runApp, TARGET } from '#cli-tests/helpers/app'
import { openTerminal } from '#cli-tests/helpers/terminal'

setDefaultTimeout(60_000)

const { app, env } = runApp()
const kalka = openTerminal({ env })

/** What the app is asked by a command. */
async function asks(...args: string[]) {
  app.asked = []
  await kalka.print(args)
  return app.asked
}

describe('kalka documents', () => {
  const doc = ['--document-id', 'doc-2']

  test('opens a file by its absolute path, and says which document answers', async () => {
    expect(await kalka.json(['documents', 'open', 'designs/landing.fig'])).toEqual({
      result: {},
      target: TARGET
    })
    expect(app.asked).toEqual([
      { command: 'open_file', args: { path: kalka.path('designs/landing.fig') } }
    ])
  })

  test('saves, closes and activates the document it is given', async () => {
    const document_id = 'doc-2'
    expect(await asks('documents', 'save', ...doc, '--path', 'out.fig')).toEqual([
      { command: 'save_file', args: { document_id, path: kalka.path('out.fig') } }
    ])
    expect(await asks('documents', 'close', ...doc, '--discard')).toEqual([
      { command: 'close_file', args: { document_id, unsaved: 'discard' } }
    ])
    expect(await asks('documents', 'activate', 'doc-2', '--page-id', '0:1')).toEqual([
      { command: 'activate_document', args: { document_id, page_id: '0:1' } }
    ])
  })

  test('closes with its changes saved or discarded, not both', async () => {
    expect(await asks('documents', 'close', '--save', '--path', 'draft.fig')).toEqual([
      { command: 'close_file', args: { unsaved: 'save', path: kalka.path('draft.fig') } }
    ])
    await kalka.refusal(['documents', 'close', '--save', '--discard'])
  })
})

test('kalka undo says what it undid', async () => {
  app.answers.undo = { applied: true, label: 'Agent: set_opacity' }
  expect(await kalka.print(['undo', '--document-id', 'doc-2'])).toContain(
    'Undid: Agent: set_opacity'
  )
  expect(app.asked).toEqual([{ command: 'undo', args: { document_id: 'doc-2' } }])
})

describe('kalka settings', () => {
  test.each([
    ['editing.snapping.pixelGrid', 'false', { editing: { snapping: { pixelGrid: false } } }],
    ['appearance.theme', 'light', { appearance: { theme: 'light' } }]
  ])('sets %s to %s, as JSON or else as text', async (key, value, settings) => {
    app.answers.update_settings = { settings }
    expect(await asks('settings', 'set', key, value)).toEqual([
      { command: 'update_settings', args: { settings } }
    ])
  })

  test('lists what can be set, and to which values', async () => {
    const follow = { key: 'chat.followAgents', value: true, type: 'boolean', values: [true, false] }
    const model = { key: 'ai.designModel', value: 'model-a', type: 'choice', values: ['model-a'] }
    const settings = [follow, { ...model, labels: { 'model-a': 'Sonnet' } }]
    app.answers.list_settings = { settings }
    const printed = await kalka.print(['settings', 'list'])
    expect(printed).toContain('chat.followAgents')
    expect(printed).toContain('model-a (Sonnet)')
    expect(app.asked).toEqual([{ command: 'list_settings', args: {} }])
    expect(await kalka.json(['settings', 'list'])).toHaveLength(2)
  })

  test('reads one setting, and refuses a key that is none', async () => {
    app.answers.get_settings = { settings: { appearance: { theme: 'auto' } } }
    const get = (key: string) => ['settings', 'get', key]
    expect(await kalka.print(get('appearance.theme'))).toBe('auto')
    expect(await kalka.refusal(get('appearance.font'))).toContain(
      'Unknown setting "appearance.font"'
    )
    // Nor is what every object inherits.
    await kalka.refusal(get('appearance.constructor'))
  })
})
