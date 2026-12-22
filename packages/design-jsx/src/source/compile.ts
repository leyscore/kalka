import { transform, type Options } from 'sucrase'

/** The names compiled JSX calls: one to make elements, one standing for `<>…</>`. */
export interface JSXFactory {
  element: string
  fragment: string
}

/**
 * Compiles JSX, with TypeScript allowed, to JavaScript that calls `factory`. With `chunk`, each
 * element also gets a `__source` prop holding that name and the line it is on.
 */
export function compileJSX(code: string, factory: JSXFactory, chunk?: string): string {
  const options: Options = {
    transforms: ['typescript', 'jsx'],
    jsxPragma: factory.element,
    jsxFragmentPragma: factory.fragment,
    production: chunk === undefined,
    filePath: chunk
  }
  return transform(code, options).code
}
