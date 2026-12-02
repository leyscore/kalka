/**
 * Where each MCP tool can run for a hosted document, with nobody's app open.
 *
 * - `graph`: runs on the SceneGraph alone and gives the same answer as in the app. Tools that read
 *   boxes read the stored ones, which are current when an editor last laid the document out.
 * - `reflow`: runs on the SceneGraph, but changes what the browser lays out (auto layout, text,
 *   sizes, new layers). The edit is right; the boxes it moves stay as they were until a browser lays
 *   the document out again, in an open tab or the hosted page.
 * - `browser`: needs a browser: pixels, PDF, computed CSS, or scripts that must run sandboxed. A
 *   host that can draw layers runs the image tools (`DRAWN_TOOLS`); the others answer that they
 *   need the app.
 * - `viewer`: about the person looking at the canvas (selection, viewport, questions to them).
 *   A hosted session has no viewer, so these answer for the agent's own session only.
 */
export type HostedRoute = 'graph' | 'reflow' | 'browser' | 'viewer'

/** Why a tool needs a browser, in the words the agent receives. */
const BROWSER_TOOLS: Readonly<Record<string, string>> = {
  get_screenshot: 'draws pixels',
  diff_visual: 'compares drawn pixels',
  export_image: 'draws pixels',
  export_pdf: 'prints through the browser',
  get_computed_styles: 'reads the CSS the browser computed',
  eval: 'runs a script, which only a sandboxed page may do',
  use_figma: 'runs a script, which only a sandboxed page may do'
}

/** Edits whose boxes the browser lays out: auto layout, text, sizes, and new or moved layers. */
const REFLOW_TOOLS = new Set([
  'render',
  'write_html',
  'edit_html',
  'update_styles',
  'update_css_class',
  'edit_css_class',
  'set_html_element',
  'add_breakpoint',
  'update_node',
  'batch_update',
  'set_layout',
  'set_layout_child',
  'set_text',
  'set_text_properties',
  'set_font',
  'set_font_range',
  'set_text_resize',
  'add_font',
  'set_minmax',
  'set_visible',
  'set_constraints',
  'set_rotation',
  'node_resize',
  'node_move',
  'reparent_node',
  'delete_node',
  'clone_node',
  'group_nodes',
  'ungroup_node',
  'node_replace_with',
  'node_to_component',
  'create_component',
  'create_instance',
  'combine_as_variants',
  'create_slot',
  'expose_instance_swap',
  'insert_library_component',
  'insert_icon',
  'stock_photo',
  'create_shape',
  'arrange',
  'set_variable',
  'bind_variable',
  'unbind_variable',
  'import_design_tokens',
  'lint_fix',
  'diff_apply',
  'name_layers'
])

/** About the person at the canvas, or a question to them. */
const VIEWER_TOOLS = new Set([
  'get_selection',
  'select_nodes',
  'switch_page',
  'viewport_get',
  'viewport_set',
  'viewport_zoom_to_fit',
  'ask_user'
])

/** `browser` tools that only need layers drawn as an image, which a host can do in a browser. */
export const DRAWN_TOOLS: ReadonlySet<string> = new Set(['get_screenshot', 'export_image'])

export function hostedRoute(name: string): HostedRoute {
  if (name in BROWSER_TOOLS) return 'browser'
  if (REFLOW_TOOLS.has(name)) return 'reflow'
  if (VIEWER_TOOLS.has(name)) return 'viewer'
  return 'graph'
}

/** The reason a `browser` tool needs a page, or null for the others. */
export function browserReason(name: string): string | null {
  return BROWSER_TOOLS[name] ?? null
}
