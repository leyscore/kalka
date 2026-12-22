import { expect, test } from 'bun:test'

import { transformDesignJSXProgram } from '#design-jsx/index'

/** Where the compiler says that an element of a program is written. */
interface Source {
  fileName: 'statements' | 'expression'
  lineNumber: number
}

/** Runs a program with elements that only tell their name and line, in the order they are made. */
function linesOf(...program: string[]): string[] {
  const { code, lineOffsets } = transformDesignJSXProgram(program.join('\n'))
  const made: string[] = []
  const make = (element: unknown, props: ({ __source?: Source } & object) | null) => {
    if (typeof element === 'function') return element(props)
    const source = props?.__source
    if (source) made.push(`${element} ${lineOffsets[source.fileName] + source.lineNumber}`)
    return null
  }
  // eslint-disable-next-line typescript-eslint/no-implied-eval -- the program is written in this file
  new Function('__h', '__fragment', 'Frame', 'Text', code)(make, '', 'frame', 'text')
  return made
}

test('an element knows the line it is written on, blank ones before it included', () => {
  expect(linesOf('', '', '<Frame>', '  <Text>Hello</Text>', '</Frame>')).toEqual([
    'text 4',
    'frame 3'
  ])
})

test('so do those of a component that is declared before', () => {
  const program = `
const Row = () => (
  <Frame>
    <Text>Hello</Text>
  </Frame>
)

<Frame>
  <Row />
</Frame>`
  expect(linesOf(program)).toEqual(['text 4', 'frame 3', 'frame 8'])
})
