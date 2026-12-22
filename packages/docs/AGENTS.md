# Developer documentation

A VitePress site in English, for people who build on Kalka or change it. It is not online. What people need to use the app is on kalka.design, in its own repository. `bun run docs:dev` serves it, `bun run docs:build` builds it as CI does, `bun run docs:build:production` adds what a real site needs.

- Pages live under `programmable`, `reference` or `development`. When one moves or goes, say where it went in `packages/docs/public/_redirects`, and update `packages/docs/.vitepress/navigation.ts`; `bun run check:docs` finds what you forgot.
- What the code can tell is not typed by hand. The command line, the MCP tools, the shortcuts, design JSX and the table of layers and CSS come from `bun run generate:authoring-reference` (`tools/generate/authoring-reference`), and `check:docs` fails when one is behind. To change them, change the description in the code.
- The Vue SDK pages read their tables from the components and their comments while the site builds, and show the examples kept in `packages/vue`. Code marked `twoslash` is type-checked there.
- Write what the code does today, after reading it, and try each command. Leave out plans and past designs.
- A change of documentation alone skips the tests of the app in CI (`tools/AGENTS.md`).
