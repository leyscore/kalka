import type { DefaultCodeSource } from '@/app/settings/preferences/store'

/** What the Code tab writes a selection as. Only Design JSX can be edited. */
export type CodeSource = DefaultCodeSource
export type JSXSource = Exclude<CodeSource, 'html-css'>
