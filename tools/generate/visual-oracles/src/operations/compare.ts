import { defineCommand } from 'citty'

export const compare = defineCommand({
  meta: { name: 'compare', description: 'Compare Figma and Kalka rendering' },
  subCommands: {
    node: () => import('./compare/node.ts').then((module) => module.default),
    document: () => import('./compare/document.ts').then((module) => module.default),
    digest: () => import('./compare/digest.ts').then((module) => module.default),
    stored: () => import('./compare/stored.ts').then((module) => module.default),
    'interpreted-document': () =>
      import('./compare/interpreted-document.ts').then((module) => module.default)
  }
})
