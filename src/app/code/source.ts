/** What the Code tab writes a selection as. Only Design JSX can be edited. */
export type CodeSource = 'design-jsx' | 'tailwind-jsx' | 'html-css'
export type JSXSource = Exclude<CodeSource, 'html-css'>
