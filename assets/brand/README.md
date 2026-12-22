# Kalka brand sources

- `mark.svg` is the Kalka K from the brand kit: a stem, an arm and a curved leg, each with a `data-part` attribute that derived dark and monochrome artwork recolor. It uses a tight `14 14 72 72` viewBox.
- `mark-micro.svg` is the same geometry at a 16px intrinsic size.
- The K is Kalka blue (`#2F5BEA`) on light surfaces, paper (`#EFEFEC`) on dark ones; monochrome artwork is ink (`#121214`) or paper.

Edit these SVGs, not generated files. The tile color, radius and scales live in `tools/generate/brand/src/config.ts`. The app icon puts the paper K on a blue tile with a 22% corner radius, the K spanning 72% of the tile, as in the brand kit. Any-purpose PWA icons and larger in-app branding share this composition; use `BrandMark` with `variant="app-icon"` for larger placements. The editor header uses a 24px tile. Favicons use the same tile with the micro master inside, in both browser themes. Apple Touch keeps an opaque square for platform rounding; maskable artwork stays opaque and inside the central 80%-diameter safe circle. Electron takes its development icon from `electron/build/`, copied from the brand kit's `app/` folder.

## Generation

```sh
bun run generate:icons                    # All targets
bun run generate:icons --target web       # App/browser/PWA
bun run generate:icons --target docs      # Documentation
bun run generate:icons --force            # Ignore the content cache
bun run check:icons                       # Draw afresh twice, compare, and check every icon's contract
bun test tools/generate/brand
```

Icons are drawn locally by the pinned RealFaviconGenerator and Sharp, without a hosted generator or credentials. Generated assets and the cache are ignored by Git; only the two masters, the settings, the code, the tests and the Playwright baseline are tracked.

Vite ensures the web assets before the app starts or builds, VitePress ensures the docs assets, and Storybook prepares the ones its stories show. The shipped application draws no icon, and the desktop installers read `electron/build/`.

`tools/generate/brand/src/config.ts` names every output: `public/brand/`, `packages/docs/public/brand/`, and the ICO and Apple Touch files at the root of each public directory. The app's manifest stays in `vite/pwa.ts`; the docs get no installable-app manifest on purpose.

`tools/generate/build-cache` decides what to draw again. It fingerprints the artwork, the generator, its settings and the runtime, checks the outputs' hashes, and skips a target nothing changed; a missing or damaged output is drawn again. A lock serializes concurrent builds, every file is published atomically, the cache is written last, and a destination that is a symlink is refused.

## Review

Use the **Brand/Mark** Storybook stories for main, micro, dark, and monochrome appearances. `tests/e2e/brand/icons.spec.ts` checks the browser assets, app theme selection, and the main mark's visual baseline. Review intentional changes before updating its snapshot. Run at actual 16/24/32 pixel sizes as well as large sizes.

Do not mechanically replace generic pencil/tool icons or historical screenshots. Social artwork, external profile avatars, and Apple Icon Composer layered icons are separate design/export tasks.
