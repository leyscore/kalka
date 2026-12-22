import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { openTerminal } from '#cli-tests/helpers/terminal'

setDefaultTimeout(60_000)

const kalka = openTerminal()

describe('kalka tool', () => {
  test('lists the tools with what they do to a document', async () => {
    const tools = await kalka.json(['tool', 'list'])
    for (const [name, effect] of Object.entries({ set_fill: 'write', list_pages: 'read' }))
      expect(tools).toContainEqual(expect.objectContaining({ name, effect }))
  })

  test('describes the arguments of one', async () => {
    expect(await kalka.json(['tool', 'describe', 'create_page'])).toMatchObject({
      schema: { properties: { name: expect.anything() } }
    })
  })

  test('changes a file with one, and saves it elsewhere', async () => {
    const file = await kalka.document('in.fig')
    const page = { name: 'From CLI' }
    const create = ['tool', 'call', 'create_page', file, '--args', JSON.stringify(page)]
    const { stdout, exitCode } = await kalka.run([...create, '--output', 'out.fig', '--json'])
    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toMatchObject(page)
    const list = (name: string) => kalka.json(['tool', 'call', 'list_pages', name])
    expect(await list('out.fig')).toMatchObject({
      pages: expect.arrayContaining([expect.objectContaining(page)])
    })
    expect(JSON.stringify(await list(file))).not.toContain('From CLI')
  })

  test.each([
    ['an unknown tool', ['not_a_tool', 'in.fig'], 'Unknown tool "not_a_tool"'],
    [
      'a file to write without one to read',
      ['create_page', '--output', 'out.fig'],
      '--write and --output need a document file'
    ],
    [
      'arguments that are not an object',
      ['list_pages', 'in.fig', '--args', '[1]'],
      'Tool arguments must be a JSON object'
    ]
  ])('refuses %s', async (_what, args, message) => {
    await kalka.document('in.fig')
    expect(await kalka.refusal(['tool', 'call', ...args])).toContain(message)
  })
})
