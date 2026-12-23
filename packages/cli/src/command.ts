import { defineCommand, type ArgsDef, type CommandDef } from 'citty'

const { version } = await import('../package.json')

/** Loads a command when it is asked for, so a run does not wait for the code of the others. */
const lazily =
  <Options extends ArgsDef>(load: () => Promise<{ default: CommandDef<Options> }>) =>
  async () =>
    (await load()).default

/** The `kalka` command, with every command under it. */
export const kalka = defineCommand({
  meta: {
    name: 'kalka',
    description:
      'Kalka CLI — inspect, export, and lint design documents, and drive the running app',
    version
  },
  subCommands: {
    analyze: lazily(() => import('./commands/analyze')),
    convert: lazily(() => import('./commands/convert')),
    diff: lazily(() => import('./commands/diff')),
    documents: lazily(() => import('./commands/documents')),
    eval: lazily(() => import('./commands/eval')),
    export: lazily(() => import('./commands/export')),
    import: lazily(() => import('./commands/import')),
    find: lazily(() => import('./commands/find')),
    formats: lazily(() => import('./commands/formats')),
    fonts: lazily(() => import('./commands/fonts')),
    info: lazily(() => import('./commands/info')),
    lint: lazily(() => import('./commands/lint')),
    libraries: lazily(() => import('./commands/libraries')),
    query: lazily(() => import('./commands/query')),
    node: lazily(() => import('./commands/node')),
    pages: lazily(() => import('./commands/pages')),
    redo: async () => (await import('./commands/history')).redo,
    selection: lazily(() => import('./commands/selection')),
    settings: lazily(() => import('./commands/settings')),
    tool: lazily(() => import('./commands/tool')),
    tokens: lazily(() => import('./commands/tokens')),
    tree: lazily(() => import('./commands/tree')),
    undo: async () => (await import('./commands/history')).undo,
    variables: lazily(() => import('./commands/variables'))
  }
})
