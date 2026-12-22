import { compileJSX } from './compile'

/** A program is some statements, then the expression it draws. An element is in one of the two. */
export type DesignJSXChunk = 'statements' | 'expression'

/**
 * A compiled program. When lines are kept, its elements have `__source: { fileName, lineNumber }`
 * props: `fileName` is the chunk, and `lineOffsets` for that chunk plus `lineNumber` is the line
 * in the source, from 1.
 */
export interface DesignJSXProgram {
  code: string
  lineOffsets: Readonly<Record<DesignJSXChunk, number>>
}

/** The functions the code sandbox provides under these names. */
const SANDBOX_FACTORY = { element: '__h', fragment: '__fragment' }

const countLines = (text: string): number => text.split('\n').length - 1

function compile(code: string, chunk: DesignJSXChunk, keepLines: boolean): string {
  return compileJSX(code, SANDBOX_FACTORY, keepLines ? chunk : undefined)
}

/** The expression as the end of a function body, or the error that says why it is not one. */
function compileExpression(source: string, keepLines: boolean): string | Error {
  try {
    return compile(`return (${source.trim()})`, 'expression', keepLines)
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error))
  }
}

function compileStatements(source: string, keepLines: boolean): string | null {
  try {
    const code = compile(source.trim(), 'statements', keepLines)
    // Each chunk declares its file name, and both end up in one function.
    return code.replaceAll('_jsxFileName', '_jsxStatementsFileName')
  } catch {
    return null
  }
}

function compileProgram(source: string, keepLines: boolean): DesignJSXProgram {
  const start = source.length - source.trimStart().length
  const end = source.trimEnd().length
  const statements = countLines(source.slice(0, start))
  const whole = compileExpression(source, keepLines)
  if (typeof whole === 'string')
    return { code: whole, lineOffsets: { statements, expression: statements } }

  // The drawn expression starts a line. Trying the last lines first finds it soonest, and reading
  // the short tail before the statements above it rejects most lines at once.
  for (
    let newline = source.lastIndexOf('\n', end - 1);
    newline > start;
    newline = source.lastIndexOf('\n', newline - 1)
  ) {
    const tail = source.slice(newline, end)
    const expression = compileExpression(tail, keepLines)
    if (typeof expression !== 'string') continue
    const before = compileStatements(source.slice(start, newline), keepLines)
    if (before === null) continue
    const expressionStart = end - tail.trimStart().length
    return {
      code: `${before}\n${expression}`,
      lineOffsets: { statements, expression: countLines(source.slice(0, expressionStart)) }
    }
  }
  throw whole
}

/**
 * Compiles design JSX to the body of a function that returns what it draws: one expression, or
 * declarations followed by an expression that starts on its own line.
 */
export function transformDesignJSXExpression(source: string): string {
  return compileProgram(source, false).code
}

/** The same, keeping the line each element is written on. */
export function transformDesignJSXProgram(source: string): DesignJSXProgram {
  return compileProgram(source, true)
}
