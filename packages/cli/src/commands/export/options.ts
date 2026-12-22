import { appTargetOptions } from '#cli/app/target'

import { FORMAT_IDS } from './formats'

export const exportOptions = {
  file: {
    type: 'positional',
    description:
      'Document file path (omit to connect to running app); for storybook, several files or a quoted glob',
    required: false
  },
  output: {
    type: 'string',
    alias: 'o',
    description:
      'Output file path (default: <name>.<format>); for storybook, a directory (default: <name>-stories)',
    required: false
  },
  format: {
    type: 'string',
    alias: 'f',
    description: `Export format: ${FORMAT_IDS.join(', ')} (default: png)`,
    default: 'png'
  },
  scale: { type: 'string', alias: 's', description: 'Export scale (default: 1)', default: '1' },
  quality: {
    type: 'string',
    alias: 'q',
    description: 'Quality 0-100 for JPG/WEBP (default: 90)',
    required: false
  },
  page: {
    type: 'string',
    description:
      'Export a specific page by name (FIG, PPTX, and Storybook default to the whole document)',
    required: false
  },
  node: {
    type: 'string',
    description: 'Export a specific node by ID (cannot be combined with --page)',
    required: false
  },
  style: {
    type: 'string',
    description: 'JSX style: kalka or tailwind (default: kalka)',
    default: 'kalka'
  },
  html: {
    type: 'string',
    description: 'HTML output mode: fragment or standalone (default: fragment)',
    default: 'fragment'
  },
  css: {
    type: 'string',
    description: 'HTML CSS output: inline or tailwind (default: inline)',
    default: 'inline'
  },
  assets: {
    type: 'string',
    description:
      'HTML assets: external writes images, and the CSS of a standalone page, as files in <name>.assets/; inline writes one file with images embedded (default: external)',
    default: 'external'
  },
  fonts: {
    type: 'string',
    description:
      'HTML and Storybook font files: assets or none (default: none for HTML, assets for Storybook)'
  },
  reset: {
    type: 'string',
    description: 'HTML base styles: inline, file (reset.css), or none (default: inline)',
    default: 'inline'
  },
  pretty: {
    type: 'boolean',
    description: 'Indent HTML and CSS; --no-pretty writes them compact (default: true)',
    default: true
  },
  framework: {
    type: 'string',
    description: 'Storybook framework: react, vue, or html (default: react)',
    default: 'react'
  },
  'design-images': {
    type: 'boolean',
    description: 'Storybook: render each variant to PNG for the Design panel (default: true)',
    default: true
  },
  watch: {
    type: 'boolean',
    description: 'Storybook: re-export whenever the document changes'
  },
  beside: {
    type: 'boolean',
    description: "Storybook: write each document's stories into the document's own folder"
  },
  rules: {
    type: 'string',
    description:
      'Storybook: rules file for which stories each component gets and its title (default: kalka.stories.json when present)'
  },
  'font-policy': {
    type: 'string',
    description: 'Raster/PDF font policy: warn, strict, or allow (default: warn)',
    default: 'warn'
  },
  thumbnail: { type: 'boolean', description: 'Export page thumbnail instead of full render' },
  width: { type: 'string', description: 'Thumbnail width (default: 1920)', default: '1920' },
  height: { type: 'string', description: 'Thumbnail height (default: 1080)', default: '1080' },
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
