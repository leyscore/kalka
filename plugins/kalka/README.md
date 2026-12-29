# Kalka

Kalka is a design editor whose canvas is real HTML and CSS. This plugin connects Claude to the Kalka desktop app on your computer, so you can design with Claude in the document you have open.

It adds two things:

- **The Kalka MCP server** (`@kalka-design/mcp`), which runs on your computer and talks to the open Kalka app. Claude can read the page and its layers, create and edit frames, text, components and variables, render a design from JSX, check spacing and contrast, and export PNG, SVG, PDF or code.
- **The Kalka skill**, which teaches Claude how to work in Kalka: inspect before editing, build with auto layout and variables, and keep designs clear of common AI tells.

## Requirements

- The Kalka desktop app for macOS, Windows or Linux, from [kalka.design](https://kalka.design), open with a document.
- Node.js 20 or later, which runs the MCP server.

Nothing is sent to a Kalka server: the MCP server talks to the app on `127.0.0.1` only. Changes Claude makes land in your document as ordinary edits, and Kalka's undo takes them back.

## Use it

Open a document in Kalka, then ask Claude, for example:

- "Show me the layer tree of this page."
- "Add a pricing section with three plans under the hero, using the page's colors."
- "Check the selected frame for spacing problems and fix them."
- "Export the Landing frame as a PNG."

## Learn more

- [MCP server guide](https://github.com/leyscore/kalka/blob/electron/packages/docs/programmable/mcp-server.md)
- [Kalka on GitHub](https://github.com/leyscore/kalka)
- Privacy: [kalka.design/privacy](https://kalka.design/privacy)

## License

MIT. See `LICENSE`.
