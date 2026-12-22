/** The name clients list Kalka's server under. */
export const MCP_SERVER_NAME = 'kalka'

/**
 * What every client reads before its first tool call. Kalka is one server among many a client may
 * have connected, so it asks the agent to bring in what the design depends on from the others.
 */
export const MCP_SERVER_INSTRUCTIONS = [
  'Kalka is a design editor whose canvas is real HTML and CSS: every layer is an element the user can export without rewriting it.',
  'Design with the real content the person gives you or points you to, such as product specs, docs, brand guidelines or real data, rather than placeholders.',
  'Before you design a page or screen, call get_design_guide and follow it. Ask the person with ask_user only what the request leaves open; when it already says what the page is for and what it holds, decide the rest and say your assumptions in one line.',
  'Every tool call is a round trip the person waits for, several seconds with the model reading its result, so do the most you can per call and make independent calls together. Start with get_selection or get_page_tree to see what exists. Build layouts with write_html (flexbox and real CSS). For a new page, first write its frame with the shared classes in a <style> block and an empty, named placeholder per section, then write each section in its own call with replace_id set to its placeholder, so the person sees the page grow. Adjust with batch_update (CSS styles for many layers in one call), update_css_class or update_styles, never one call per layer.',
  'Write results list under review the artboards you changed and have not looked at. Look once you have written everything, not after each write: one get_screenshot per artboard, fix what looks wrong in as few calls as you can, and look again only at what you fixed. Call set_status with a few words alongside a call you make anyway, not as a step of its own, and call finish_working_on_nodes when you are done so the marks go away.',
  "Give layers the semantics the exported page needs: write_html keeps the tags and class attributes you write, and set_html_element changes a layer's tag (h1, nav, a, button) or classes without changing its look.",
  'Share styles through classes: a <style> rule for one class in write_html becomes a document class, update_css_class creates or changes one for every layer that has it, and get_css_classes lists them.',
  'For responsive pages, add_breakpoint gives a top-level artboard narrower copies (810 for tablet, 390 for phone); change layers inside a breakpoint to make what differs there, which the HTML export writes as @media rules.'
].join('\n\n')

/** The server info and options every Kalka MCP server is created with. */
export function createServerIdentity(version: string) {
  return [{ name: MCP_SERVER_NAME, version }, { instructions: MCP_SERVER_INSTRUCTIONS }] as const
}
