import { appTargetOptions } from '#cli/app/target'
import { flag, option, optionalInput } from '#cli/options'

import { FORMAT_IDS } from './formats'

export const exportOptions = {
  file: optionalInput(
    'Document file path (omit to connect to running app); for storybook, several files or a quoted glob'
  ),
  output: option(
    'Output file path (default: <name>.<format>); for astro, react, shopify and wordpress, a directory or a .zip (default: <name>-<format>); for storybook, a directory (default: <name>-stories)',
    { alias: 'o' }
  ),
  format: option(`Export format: ${FORMAT_IDS.join(', ')} (default: png)`, {
    alias: 'f',
    default: 'png'
  }),
  scale: option('Export scale (default: 1)', { alias: 's', default: '1' }),
  quality: option('Quality 0-100 for JPG/WEBP (default: 90)', { alias: 'q' }),
  page: option(
    'Export a specific page by name (FIG, PPTX, Astro, React, Shopify, WordPress, and Storybook default to the whole document)'
  ),
  node: option('Export a specific node by ID (cannot be combined with --page)'),
  style: option('JSX style: kalka or tailwind (default: kalka)', { default: 'kalka' }),
  html: option('HTML output mode: fragment or standalone (default: fragment)', {
    default: 'fragment'
  }),
  css: option('HTML CSS output: inline or tailwind (default: inline)', { default: 'inline' }),
  assets: option(
    'HTML assets: external writes images, and the CSS of a standalone page, as files in <name>.assets/; inline writes one file with images embedded (default: external)',
    { default: 'external' }
  ),
  fonts: option(
    'HTML, Astro, React, Shopify, WordPress and Storybook font files: assets or none (default: none for HTML, assets for the others)'
  ),
  reset: option('HTML base styles: inline, file (reset.css), or none (default: inline)', {
    default: 'inline'
  }),
  pretty: flag('Indent HTML and CSS; --no-pretty writes them compact (default: true)', {
    default: true
  }),
  framework: option('Storybook framework: react, vue, or html (default: react)', {
    default: 'react'
  }),
  'design-images': flag(
    'Storybook: render each variant to PNG for the Design panel (default: true)',
    { default: true }
  ),
  overwrite: flag(
    'Astro, React, Shopify and WordPress: write into a directory that already has files'
  ),
  watch: flag('Storybook: re-export whenever the document changes'),
  beside: flag("Storybook: write each document's stories into the document's own folder"),
  rules: option(
    'Storybook: rules file for which stories each component gets and its title (default: kalka.stories.json when present)'
  ),
  'font-policy': option('Raster/PDF font policy: warn, strict, or allow (default: warn)', {
    default: 'warn'
  }),
  thumbnail: flag('Export page thumbnail instead of full render'),
  width: option('Thumbnail width (default: 1920)', { default: '1920' }),
  height: option('Thumbnail height (default: 1080)', { default: '1080' }),
  ...appTargetOptions
} as const

type Options = typeof exportOptions

/** The options as they were given: one without a default may be missing. */
export type ExportArgs = {
  [Name in keyof Options]: Options[Name] extends { type: 'boolean' }
    ? boolean
    : Options[Name] extends { default: string }
      ? string
      : string | undefined
}
