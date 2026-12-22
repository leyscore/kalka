import { defineCommand, runMain } from 'citty'

import { compare } from './operations/compare.ts'

await runMain(
  defineCommand({
    meta: { name: 'visual-oracles', description: 'Compare what Kalka draws with what Figma draws' },
    subCommands: {
      compare,
      bisect: () => import('./operations/bisect.ts').then((module) => module.default),
      'export-fixtures': () =>
        import('./operations/export-fixtures.ts').then((module) => module.default),
      'activate-tab': () => import('./operations/activate-tab.ts').then((module) => module.default),
      'interpret-instance': () =>
        import('./operations/interpret-instance.ts').then((module) => module.default)
    }
  })
)
