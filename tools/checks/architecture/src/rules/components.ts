import {
  NodeTypes,
  type ElementNode,
  type RootNode,
  type TemplateChildNode
} from '@vue/compiler-core'
import { parse } from 'vue/compiler-sfc'

import { content } from '../rule.ts'
import { positionIn } from '../tree.ts'

function* elementsIn(parent: RootNode | ElementNode): Generator<ElementNode> {
  const children: TemplateChildNode[] = parent.children
  for (const child of children) {
    if (child.type !== NodeTypes.ELEMENT) continue
    yield child
    yield* elementsIn(child)
  }
}

function isTitle(prop: ElementNode['props'][number]): boolean {
  if (prop.type === NodeTypes.ATTRIBUTE) return prop.name === 'title'
  const { arg } = prop
  return (
    prop.name === 'bind' && arg?.type === NodeTypes.SIMPLE_EXPRESSION && arg.content === 'title'
  )
}

export const componentContents = [
  content(
    'no-native-title-attributes-in-vue',
    'Show hints with Tip; a title prop reads as the native attribute.',
    function* ({ path, text }) {
      if (!/^(?:packages\/vue\/)?src\/.*\.vue$/.test(path)) return
      const template = parse(text, { filename: path }).descriptor.template?.ast
      if (!template) return
      for (const { props } of elementsIn(template)) {
        for (const prop of props) if (isTitle(prop)) yield prop.loc.start
      }
    }
  ),

  content(
    'no-production-test-ids-in-shared-layers',
    'Shared components expose roles, data-slot parts, and state; test ids belong to the app.',
    function* ({ path, text }) {
      const isShared = /^(?:src\/components\/ui|packages\/vue\/src\/primitives)\//.test(path)
      const isExample = path.includes('/demo/') || path.endsWith('.stories.ts')
      if (!isShared || isExample) return
      for (const { index } of text.matchAll(/\b(?:data-test-id|testHook|testId|v-test-id)\b/g))
        yield positionIn(text, index)
    }
  )
]
