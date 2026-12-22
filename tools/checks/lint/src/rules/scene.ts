import { files, matching, not, under } from '#lint/paths.ts'
import { rule, type RuleSet } from '#lint/rule.ts'
import { ancestors, isNamed, propertyOf } from '#lint/syntax/members.ts'
import type { ESTree } from '@oxlint/plugins'

/** Arrays the scene graph has typed copy helpers for, which keep shared references intact. */
const COPIED_BY_HELPERS = new Set([
  'effects',
  'fillGeometry',
  'fills',
  'strokeGeometry',
  'strokes',
  'styleRuns'
])

/** Shared color constants, by the channels an inline literal would spell out. */
const COLOR_CONSTANTS = [
  { constant: 'BLACK', channels: { r: 0, g: 0, b: 0, a: 1 } },
  { constant: 'TRANSPARENT', channels: { r: 0, g: 0, b: 0, a: 0 } }
]

const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionDeclaration', 'FunctionExpression'])

/** The literal values of an object written out in full; nothing when a part of it is dynamic. */
function literalEntries({ properties }: ESTree.ObjectExpression): Map<string, unknown> | undefined {
  const entries = new Map<string, unknown>()
  for (const property of properties) {
    if (property.type !== 'Property') return undefined
    const { key, value } = property
    if (key.type === 'Identifier') entries.set(key.name, literalValue(value))
    else if (key.type === 'Literal') entries.set(String(key.value), literalValue(value))
    else return undefined
  }
  return entries
}

function literalValue(node: ESTree.Node): unknown {
  return node.type === 'Literal' ? node.value : undefined
}

/** Whether `node` is computed inside the arguments of `effectRasterScale(...)` themselves. */
function setsEffectResolution(node: ESTree.Node): boolean {
  for (const ancestor of ancestors(node)) {
    if (FUNCTIONS.has(ancestor.type)) return false
    if (ancestor.type === 'CallExpression' && isNamed(ancestor.callee, 'effectRasterScale'))
      return true
  }
  return false
}

export const sceneRules: RuleSet = {
  'no-structuredclone-scene-arrays': rule({
    about: 'Scene arrays such as fills and strokes are copied by their typed helpers.',
    message: 'Copy scene arrays with the typed helpers of @kalka/scene-graph, not structuredClone.',
    visit: ({ flag }) => ({
      CallExpression(call) {
        const [copied, ...rest] = call.arguments
        if (rest.length > 0 || !isNamed(call.callee, 'structuredClone')) return
        if (COPIED_BY_HELPERS.has(propertyOf(copied) ?? '')) flag(call)
      }
    })
  }),

  'no-direct-selection-tool-state-mutation': rule({
    about: 'Only the core editor assigns the selection and the active tool.',
    message: 'Change the selection or the tool through the editor actions, not editor.state.',
    files: not(under('packages/core/src/editor')),
    visit: ({ flag }) => ({
      AssignmentExpression(assignment) {
        const { left, operator } = assignment
        if (operator !== '=' || left.type !== 'MemberExpression') return
        const field = propertyOf(left)
        if (field !== 'selectedIds' && field !== 'activeTool') return
        if (propertyOf(left.object) === 'state') flag(assignment)
      }
    })
  }),

  'no-direct-graph-emitter-subscriptions': rule({
    about: 'Graph events are observed through SceneGraph, never through its emitter.',
    message: 'Subscribe with SceneGraph.onNodeEvents() rather than graph.emitter.',
    files: not(files('packages/core/src/scene-graph/index.ts')),
    visit: ({ flag }) => ({
      CallExpression(call) {
        const { callee } = call
        if (callee.type !== 'MemberExpression' || propertyOf(callee) !== 'on') return
        if (propertyOf(callee.object) === 'emitter') flag(call)
      }
    })
  }),

  'no-direct-graph-nodes': rule({
    about: 'The node map belongs to the scene-graph package.',
    message:
      'Ask the SceneGraph (getNode, hasNode, nodeCount, getAllNodes, forEachNode, nodeIds) instead of reading graph.nodes.',
    files: not(under('packages/scene-graph')),
    visit: ({ flag }) => ({
      MemberExpression(member) {
        if (propertyOf(member) !== 'nodes') return
        const { object } = member
        const owner = object.type === 'Identifier' ? object.name : propertyOf(object)
        if (owner?.toLowerCase().endsWith('graph')) flag(member)
      }
    })
  }),

  'no-zoom-in-scene-drawing': rule({
    about: 'Document content is drawn once and scaled, so its drawing code never reads the zoom.',
    message:
      'The cached scene is scaled while navigating: keep the zoom out of it, and draw screen-sized chrome in the overlay pass with withScreenStroke.',
    files: matching(
      /\/packages\/core\/src\/canvas\/(?:(?:effects|paint|shape|text)\/|(?:boolean|scene)\.ts$)/
    ),
    visit: ({ flag }) => ({
      MemberExpression(member) {
        if (member.computed || propertyOf(member) !== 'zoom') return
        if (!setsEffectResolution(member)) flag(member)
      }
    })
  }),

  'no-hardcoded-color-constants': rule({
    about: 'Black and transparent are named constants.',
    message: 'Use the named color constant.',
    files: (path) => !under('tests')(path) && !files('packages/core/src/constants.ts')(path),
    visit: ({ flag }) => ({
      ObjectExpression(object) {
        const entries = literalEntries(object)
        if (!entries) return
        for (const { constant, channels } of COLOR_CONSTANTS) {
          const spelledOut = Object.entries(channels).every(
            ([channel, value]) => entries.get(channel) === value
          )
          if (spelledOut) flag(object, `Use the ${constant} constant for this color.`)
        }
      }
    })
  }),

  'no-hand-rolled-color': rule({
    about: 'CSS colors are written by the color helpers.',
    message: 'Format colors with colorToCSS() or colorToHex() instead of an rgb() template.',
    files: (path) => !path.includes('/color') || !/color(?:\/index)?\.ts$/.test(path),
    visit: ({ flag }) => ({
      TemplateLiteral(template) {
        if (template.quasis.some(({ value }) => /rgba?\(/.test(value.raw))) flag(template)
      }
    })
  })
}
