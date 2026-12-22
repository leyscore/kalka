import { defineCommand } from 'citty'

import type { TokensResult } from '@kalka/core/rpc'

import { appOptions, documentArg } from '#cli/args'
import { list } from '#cli/format'
import { writeFolderFiles } from '#cli/kalka-folder'
import { printJSON } from '#cli/output'
import { readDocument } from '#cli/read-document'

import { variableFilters } from './variables'

type TokenFiles = NonNullable<TokensResult['files']>

async function writeTokenFiles(files: TokenFiles, folder: string | undefined): Promise<void> {
  if (!folder) throw new Error('The dtcg format writes several files: pass --out <folder>.')
  await writeFolderFiles(
    folder,
    files.map(({ path, content }) => ({
      path,
      content: `${JSON.stringify(content, null, 2)}\n`
    }))
  )
  console.error(`Wrote ${files.length} files to ${folder}`)
}

export default defineCommand({
  meta: {
    description:
      'Print design variables as a stylesheet of CSS custom properties or a Tailwind v4 theme, or write them as W3C design token files'
  },
  args: {
    ...documentArg,
    ...variableFilters,
    ...appOptions,
    format: {
      type: 'string',
      description:
        'css (:root and mode scopes), tailwind (@theme, mode scopes and variants), or dtcg (W3C design token files: one per collection mode, styles, and a resolver; needs --out)',
      default: 'css'
    },
    out: {
      type: 'string',
      alias: 'o',
      description: 'Folder to write dtcg token files into'
    }
  },
  async run({ args }) {
    const { file, format, collection, type } = args
    const tokens = await readDocument<TokensResult>(
      file,
      'tokens',
      { format, collection, type },
      args
    )
    if (args.json) return printJSON(tokens)

    // The stylesheet alone goes to stdout, so it can be redirected.
    if (tokens.files) await writeTokenFiles(tokens.files, args.out)
    else if (tokens.tokenCount === 0) return console.error('No variables found.')
    else process.stdout.write(tokens.css)

    const leftOut = tokens.issues.map((issue) => ({ header: issue }))
    if (leftOut.length > 0) console.error(list(leftOut, { compact: true }))
  }
})
