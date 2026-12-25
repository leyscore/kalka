# Kalka CLI

The command line for [Kalka](https://kalka.design), the design app where every layer is real HTML and CSS. It works on `.fig` and `.kalka` files and on Kalka folders, the plain HTML, CSS and JSON a design is saved as, so it fits in a Git repository and a CI job.

```sh
npx @kalka-design/cli --help
npm install -g @kalka-design/cli   # then: kalka --help

kalka info my-design/                                  # pages, layers, fonts
kalka convert design.fig -f folder -o my-design        # a .fig as a Kalka folder
kalka eval my-design -c "figma.currentPage.name = 'Home'" -w   # script it, save it back
kalka export my-design -f png -o out/                  # images, SVG, HTML, JSX
kalka lint my-design                                   # consistency and accessibility
```

`--write` saves a Kalka folder in place and rewrites only the files whose content changed, so `git diff` shows what the command did. Inspection commands take `--json`. With the Kalka desktop app running, `kalka documents`, `kalka tool` and friends drive the open document.

The package has no browser in it. A design saved by the app keeps the sizes and places it was saved with, and images are drawn with CanvasKit rather than Chromium. A PDF needs the desktop app: open the design there and run `kalka export -f pdf`. `kalka import` keeps the HTML and CSS you give it, but the sizes it saves are approximate: for exact ones, bring the page in with the desktop app, or let an agent do it through [`kalka-mcp`](https://www.npmjs.com/package/kalka-mcp).

- Kalka folder format: https://github.com/leyscore/kalka/blob/main/packages/docs/reference/kalka-folder.md
- CLI reference: https://github.com/leyscore/kalka/blob/main/packages/docs/reference/cli.md
- Scripting with the Plugin API: https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/cli/scripting.md
- Source and issues: https://github.com/leyscore/kalka

MIT License.
