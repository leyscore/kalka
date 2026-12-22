import path from 'node:path'

import { run } from '@kalka/package-artifacts-tools'
import { writeFiles } from '@kalka/package-artifacts-tools/scratch'

/** Uses a type and a value of each package, the way an application would. */
const APPLICATION = `
import { createEditor, type Editor } from '@kalka/core'
import { Frame, type TreeNode } from '@kalka/design-jsx'
import { htmlToDesignDocument, type DesignDocument } from '@kalka/dom-css'
import { FIG_PACKAGE_STATUS, type FigContainerDocument } from '@kalka/fig'
import type { GUID } from '@kalka/kiwi/fig'
import { buildFigKiwi, FIG_KIWI_DEFAULT_VERSION } from '@kalka/kiwi/fig/container'
import { parsePenFile, type PenDocument } from '@kalka/pen'
import { SceneGraph, type Color, type SceneNode, type Vector } from '@kalka/scene-graph'
import { testIdSelector } from '@kalka/vue'

export const page: SceneNode | undefined = new SceneGraph().getPages()[0]
export const orange: Color = { r: 1, g: 0.5, b: 0, a: 1 }
export const offset: Vector = { x: 1, y: 2 }
export const card: TreeNode = Frame({ w: 100 })
export const pen: PenDocument = { version: '1', children: [] }
export const layer: GUID = { sessionID: 1, localID: 2 }
export const fig: FigContainerDocument = {
  schemaDeflated: new Uint8Array([1]),
  dataRaw: new Uint8Array([2])
}

export type Made = ReturnType<typeof createEditor> extends Editor ? DesignDocument : never
export const values = [
  FIG_PACKAGE_STATUS,
  FIG_KIWI_DEFAULT_VERSION,
  buildFigKiwi,
  htmlToDesignDocument,
  parsePenFile,
  testIdSelector
]
`

/** Type-checks an application against the declarations that the packages ship. */
export async function checkTypes(root: string, project: string): Promise<void> {
  const compilerOptions = {
    strict: true,
    noEmit: true,
    target: 'ES2022',
    lib: ['ES2022', 'DOM'],
    module: 'NodeNext',
    moduleResolution: 'NodeNext',
    skipLibCheck: true,
    typeRoots: [path.join(root, 'node_modules/@types')]
  }
  await writeFiles(project, {
    'application.ts': APPLICATION,
    'tsconfig.json': { compilerOptions, files: ['application.ts'] }
  })
  const compiler = path.join(root, 'node_modules/@typescript/native-preview/bin/tsgo')
  await run([process.execPath, compiler, '-p', project], { cwd: project, timeoutMs: 30_000 })
}
