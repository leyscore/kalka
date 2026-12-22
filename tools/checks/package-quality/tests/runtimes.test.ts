import { expect, test } from 'bun:test'

import { checkPrograms, importPrograms } from '#package-quality/consumer/runtimes'

test('each runtime imports each public module on its own', () => {
  const programs = importPrograms([
    { name: '@kalka/mcp', version: '1.0.0', exports: { '.': './a.js', './stdio': './b.js' } },
    { name: '@fixture/lib', version: '1.0.0', exports: { '.': './a.js', './extra': './b.js' } }
  ])
  // Importing @kalka/mcp/stdio would wait forever on its input.
  const modules = ['@fixture/lib', '@fixture/lib/extra', '@kalka/mcp']
  const imports = modules.map((name) => `await import('${name}')`)
  expect(programs).toEqual([
    ...imports.map((code) => ['node', '--input-type=module', '--eval', code]),
    ...imports.map((code) => ['bun', '--eval', code])
  ])
})

test('each runtime starts each installed program', async () => {
  const started: string[] = []
  await checkPrograms('/project', async (argv, { timeoutMs }) => {
    expect(timeoutMs).toBeGreaterThan(0)
    started.push(argv.join(' '))
    return { stdout: '', stderr: '' }
  })
  expect(started).toHaveLength(6)
  expect(started).toContain('node /project/node_modules/.bin/kalka --help')
  expect(started).toContain('bun /project/node_modules/.bin/kalka-mcp-http --help')
})
