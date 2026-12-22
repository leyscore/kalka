import type { evaluateDesignJSX } from '@/app/code/sandbox/evaluate'
import type { DesignJSXSandboxLimits } from '@/app/code/sandbox/types'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

// Design JSX is a program, so it runs away from the app and comes back as plain data.

const editor = useEditorSetup()

/** Runs a program as the Code tab does, in the page the app is open on. */
function run(source: string, limits: DesignJSXSandboxLimits = {}) {
  return editor.page.evaluate(
    async ([path, program, overrides]) => {
      const sandbox: { evaluateDesignJSX: typeof evaluateDesignJSX } = await import(
        /* @vite-ignore */ path
      )
      return sandbox.evaluateDesignJSX(program, overrides)
    },
    ['/src/app/code/sandbox/evaluate.ts', source, limits] as const
  )
}

type Chunk = 'statements' | 'expression'

/** An element in the output, written on a line of one of the program's two chunks. */
const element =
  (type: string, props: object = {}, ...children: unknown[]) =>
  (chunk: Chunk, line: number) => ({ type, props, children, source: [chunk, line] })

test('evaluates JSX into plain inert data', async () => {
  const fill = { __kalkaHelper: 'solid', args: ['#fff'] }
  const text = element('text', {}, 'Hello')('expression', 1)
  expect(await run('<Frame w={320} fill={solid("#fff")}><Text>Hello</Text></Frame>')).toEqual({
    ok: true,
    lineOffsets: { statements: 0, expression: 0 },
    roots: [element('frame', { w: 320, fill }, text)('expression', 1)]
  })
})

test('supports local constants, function components, arrays, and conditionals', async () => {
  const program = [
    'const tone = { card: "#fff" }',
    'const Card = ({ title, open }) => (',
    '  <Frame fill={tone.card}>',
    '    {open ? <Text>{title}</Text> : null}{open ? null : <Text>Closed</Text>}',
    '    {[1, 2].map((step) => <Text>{step}</Text>)}',
    '  </Frame>',
    ')',
    '<Card title="Plan" open />'
  ]
  const texts = [
    element('text', {}, 'Plan')('statements', 4),
    element('text', {}, 1)('statements', 5),
    element('text', {}, 2)('statements', 5)
  ]
  // An element knows the line of its chunk, and the offsets lead from there to the program's.
  expect(await run(program.join('\n'))).toEqual({
    ok: true,
    lineOffsets: { statements: 0, expression: 7 },
    roots: [element('frame', { fill: '#fff' }, ...texts)('statements', 3)]
  })
})

test('converts variable helpers without executing host capabilities', async () => {
  const result = await run(`const brand = defineVars({ main: { name: 'Main', value: '#f00' } })
<Frame fill={brand.main}><Text color={designVar('ink', '#000')}>Hello</Text></Frame>`)
  const variable = { __kalkaHelper: 'designVar' }
  expect(result).toMatchObject({
    ok: true,
    roots: [
      { type: 'frame', props: { fill: variable }, children: [{ props: { color: variable } }] }
    ]
  })
})

test('supports multiple roots through fragments', async () => {
  const roots = [
    element('rectangle', { name: 'One' })('expression', 1),
    element('ellipse', { name: 'Two' })('expression', 1)
  ]
  const result = await run('<><Rectangle name="One" /><Ellipse name="Two" /></>')
  expect(result).toEqual({ ok: true, roots, lineOffsets: { statements: 0, expression: 0 } })
})

test('evaluates behaviour parts named through their namespace', async () => {
  const result = await run('<Switch.Root name="Toggle"><Switch.Thumb /></Switch.Root>')
  const thumb = { type: 'Switch.Thumb' }
  expect(result).toMatchObject({ ok: true, roots: [{ type: 'Switch.Root', children: [thumb] }] })
})

test('cannot access the parent or application origin', async () => {
  const result = await run('<Frame>{String(window.parent.document)}</Frame>')
  // Chromium's words, then WebKit's.
  const error = expect.stringMatching(/window is not defined|Can't find variable: window/)
  expect(result).toEqual({ ok: false, error })
})

test('blocks network requests from evaluated code', async () => {
  const leaks: string[] = []
  const watch = (request: { url: () => string }) => {
    if (new URL(request.url()).hostname === 'sandbox-probe.invalid') leaks.push(request.url())
  }
  editor.page.on('request', watch)
  const result = await run('<Frame>{fetch("https://sandbox-probe.invalid/leak")}</Frame>')
  editor.page.off('request', watch)
  expect(result).toMatchObject({ ok: false })
  expect(leaks).toEqual([])
})

test('terminates accidental infinite loops without freezing the host', async () => {
  const start = Date.now()
  const result = await run('(() => { while (true) {} })()', { timeoutMs: 100 })
  expect(result).toEqual({ ok: false, error: 'Design JSX execution timed out.' })
  expect(Date.now() - start).toBeLessThan(2_000)
  await expect(editor.page.getByTestId('editor-root')).toBeVisible()
})

const TOO_MUCH: Array<[what: string, program: string, DesignJSXSandboxLimits, error: RegExp]> = [
  ['source', '<Text>too large</Text>', { sourceBytes: 4 }, /source is too large/],
  ['output', '<Text>{"x".repeat(100)}</Text>', { outputBytes: 20 }, /output is too large/],
  [
    'repetition',
    '<Frame>{Array.from({ length: 10 }, (_, i) => <Text>{i}</Text>)}</Frame>',
    { arrayLength: 5 },
    /an array that is too long/
  ]
]

for (const [what, program, limits, error] of TOO_MUCH) {
  test(`refuses a program with too much ${what}`, async () => {
    const result = await run(program, limits)
    expect(result).toEqual({ ok: false, error: expect.stringMatching(error) })
  })
}
