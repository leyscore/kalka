import { SHORT_LIST_INSTRUCTIONS, type MCPToolList } from '#mcp/tool/short-list'

/** The name clients list Kalka's server under. */
export const MCP_SERVER_NAME = 'kalka'

/**
 * What every client reads before its first tool call. Kalka is one server among many a client may
 * have connected, so it asks the agent to bring in what the design depends on from the others.
 */
export const MCP_SERVER_INSTRUCTIONS = [
  'Kalka is a design editor whose canvas is real HTML and CSS: every layer is an element the user can export without rewriting it.',
  'Design with the real content the person gives you or points you to, such as product specs, docs, brand guidelines or real data, rather than placeholders.',
  'Every turn is several seconds the person waits and reads the whole conversation again, so a new screen takes three. 1: get_design_guide, which also returns the state of the document, so read nothing else. 2: write_html for the frame, with the shared classes in a <style> block and an empty named placeholder per section, and one write_html per section whose replace_id is its placeholder’s name, all in the same turn, done: true on the last: its result is the finished screen as a picture, with the lint and the layers’ ids. 3: only if the picture or the lint shows something wrong, every fix in one batch_update (CSS styles for many layers), with finish_working_on_nodes beside it.',
  'Name layers in the HTML with data-kalka-name, never in a later call. Do not select, zoom, plan, save or compute a layout in a script unless the person asks. Ask with ask_user only what the request leaves open. Make tablet and phone versions with add_breakpoint only when asked.',
  'To change an existing design, read it with get_selection or get_page_tree, then use batch_update, update_styles, edit_html or update_css_class, several layers per call. Classes in a <style> block become document classes that layers share.'
].join('\n\n')

/** The server info and options every Kalka MCP server is created with. */
export function createServerIdentity(version: string, toolList: MCPToolList = 'full') {
  const instructions =
    toolList === 'short'
      ? `${MCP_SERVER_INSTRUCTIONS}\n\n${SHORT_LIST_INSTRUCTIONS}`
      : MCP_SERVER_INSTRUCTIONS
  return [{ name: MCP_SERVER_NAME, version }, { instructions }] as const
}
