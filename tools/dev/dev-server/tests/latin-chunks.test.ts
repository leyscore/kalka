import { expect, test } from 'bun:test'

import { escapeWide } from '#vite-config/latin-chunks'
import { parseAst } from 'vite'

const written = (code: string) => escapeWide(code, parseAst(code))

/** What a script's `value` is once it ran. */
const valueOf = (code: string): unknown => new Function(`${code}; return value`)()

test.each([
  ['a string', 'const value = "Calques → войти"'],
  ['a character of two halves', 'const value = ["🎨", /^🎨$/u.test("🎨")]'],
  [
    'a template around expressions',
    'const n = "a…b"; const value = `« #{n.split("…")[1]} … #{n}…`'.replaceAll('#', '$')
  ],
  ['names', 'const ł = 1; const value = { ł, 文言: 2 }.文言 + ł'],
  ['a regex', 'const value = "→".replace(/[→←]/g, "x")']
])('%s reads the same with every wide character escaped', (_, code) => {
  const escaped = written(code)
  expect(escaped).not.toMatch(/[\u0100-\uffff]/)
  expect(valueOf(escaped)).toEqual(valueOf(code))
})

test('what an escape would change stays as written', () => {
  for (const code of ['const value = String.raw`→\\n→`', 'const value = "\\→"'])
    expect(valueOf(written(code))).toEqual(valueOf(code))
})
