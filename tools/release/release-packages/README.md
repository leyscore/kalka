# npm packages and release notes

Kalka's desktop installers come from `bun run package:desktop` (`electron/AGENTS.md`), and the `kalka` CLI and `kalka-mcp` have their own workflows. This package covers the public workspace packages (`@kalka/*`) and the changelog. They are not on npm: the `@kalka` scope there belongs to another account, and Kalka's own is `@kalka-design`, so they need other names first. Nothing in CI publishes the packages: the commands below are run by hand, in this order, from a commit whose versions are aligned.

| Command (`bun tools/release/release-packages/src/cli.ts …`) | What it does                                                                                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `build`                                                     | Builds the public packages, dependencies first.                                                                                                              |
| `prepare`                                                   | Copies what npm would ship of each package to `.publish/`, with the manifest consumers get: exact versions, no scripts, the root `LICENSE` if it has none.   |
| `pack`                                                      | Packs `.publish/` into `.npm-packages/` and refuses an archive that lacks a file its manifest promises.                                                      |
| `publish`                                                   | Installs those archives in an empty project, imports and type-checks them under Node and Bun, then publishes the versions that npm does not have yet, as is. |

- Published bytes are the verified archives; never run `npm publish` in a package folder.
- Packages always go to the public npm registry with provenance (`src/policy.ts`), whatever the local npm configuration says. A manifest that asks for something else is refused, and so is one whose `publishConfig` changes where imports resolve.
- Publishing several packages is not atomic. After a failure, run `publish` again: it verifies the same archives and skips the versions that are already on npm.

`src/check-changelog.ts` (`bun run check:changelog`) checks the sections of `CHANGELOG.md`, and `src/extract-release-notes.ts <version> <file>` writes the notes of one version for its GitHub release.
