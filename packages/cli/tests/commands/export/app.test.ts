import { expect, setDefaultTimeout, test } from 'bun:test'

import { runApp } from '#cli-tests/helpers/app'
import { openTerminal } from '#cli-tests/helpers/terminal'

setDefaultTimeout(60_000)

const { app, env } = runApp()
const kalka = openTerminal({ env })

/** A document on screen at its first page. */
const STATEMENTS = {
  id: 'tab-1',
  name: 'Statements',
  active: true,
  unsaved: false,
  current_page_id: '0:1',
  current_page_name: 'Dashboard',
  pages: [
    { id: '0:1', name: 'Dashboard' },
    { id: '0:2', name: 'Worklist' }
  ]
}

test.each([
  ['a named page', ['--page', 'Worklist', '-o', 'a.png'], 'export', { scope: 'page' }],
  ['a page by its id', ['--page-id', '0:2', '-o', 'a.png'], 'export', { scope: 'page' }],
  [
    'a named page as SVG',
    ['--page', 'Worklist', '-f', 'svg', '-o', 'a.svg'],
    'tool',
    { name: 'export_svg' }
  ]
])('the running app exports %s, not the page on screen', async (_what, args, command, asked) => {
  app.answers = {
    list_documents: { documents: [STATEMENTS] },
    tool: { svg: '<svg/>' },
    export: { base64: 'AQID' }
  }
  expect((await kalka.run(['export', ...args])).exitCode).toBe(0)
  expect(app.asked.findLast((request) => request.command === command)?.args).toMatchObject({
    page_id: '0:2',
    ...asked
  })
})
