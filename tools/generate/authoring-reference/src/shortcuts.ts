import { table } from '#authoring-reference/table'

import { messageDefaults } from '@kalka/vue'

import {
  buildShortcutCatalog,
  SHORTCUT_CATEGORIES,
  type ShortcutCategory,
  type ShortcutEntry
} from '@/app/shell/keyboard/catalog'
import { editorShortcutDefinitions } from '@/app/shell/keyboard/registry'
import { APP_MENU_ITEMS } from '@/app/shell/menu/schema'
import { TOOL_MESSAGES } from '@/components/Toolbar/tools'

const messages = messageDefaults.shortcuts

/** A key. Markdown would read a backslash before a tag as an escape. */
const cap = (key: string) => `<kbd>${key.replaceAll('\\', '&#92;')}</kbd>`

const HEADINGS: Record<ShortcutCategory, string> = {
  tools: messages.categoryTools,
  view: messages.categoryView,
  zoom: messages.categoryZoom,
  text: messages.categoryText,
  shape: messages.categoryShape,
  selection: messages.categorySelection,
  edit: messages.categoryEdit,
  transform: messages.categoryTransform,
  arrange: messages.categoryArrange,
  components: messages.categoryComponents,
  file: messages.categoryFile,
  ai: messages.categoryAI
}

function nameOf({ title }: ShortcutEntry): string {
  if ('tool' in title) return messageDefaults.tools[TOOL_MESSAGES[title.tool]]
  if ('label' in title) return messages[title.label]
  const label = APP_MENU_ITEMS.get(title.menu)?.label ?? title.menu
  return label.replace(/…$/, '')
}

const keysText = ({ keys }: ShortcutEntry) =>
  keys.map((caps) => caps.map(cap).join(' ')).join(' or ')

const INTRODUCTION = `---
title: Keyboard Shortcuts
description: Every keyboard shortcut of the Kalka editor, on a Mac and on Windows or Linux.
---

# Keyboard Shortcuts

The keys follow Figma's wherever Kalka has the same command. In the app, the shortcuts panel lists them too, under the menu that asks for help, and draws a keyboard that shows what each key does. Letters follow your keyboard's layout.`

const MOUSE = `## With the mouse

| Gesture | What it does |
| --- | --- |
| Shift and click | Adds a layer to the selection, or takes it out |
| Alt and drag | Leaves the layers where they are and drags a copy |
| Shift while drawing | Keeps the shape as wide as it is high |
| Shift while resizing | Keeps the proportions |
| Shift while rotating | Turns by steps of 15° |
| Scroll, or drag with the middle button | Moves the canvas |
| Pinch, or Ctrl and scroll | Zooms where the pointer is |
| Double-click | Enters a group, or edits the text under the pointer |`

/** The page that lists the shortcuts, from what the desktop app binds and its menus show. */
export function shortcutReference(): string {
  const definitions = editorShortcutDefinitions()
  const [mac, other] = (['mac', 'windows'] as const).map(
    (platform) => buildShortcutCatalog(definitions, platform, true).entries
  )
  const elsewhere = new Map(other.map((entry) => [entry.ids[0], entry]))
  const sections = SHORTCUT_CATEGORIES.map((category) => {
    const rows = mac
      .filter((entry) => entry.category === category)
      .map((entry) => {
        const same = elsewhere.get(entry.ids[0])
        return [nameOf(entry), keysText(entry), same ? keysText(same) : '']
      })
    return `## ${HEADINGS[category]}\n\n${table(['Command', 'Mac', 'Windows and Linux'], rows)}`
  })
  return `${[INTRODUCTION, ...sections, MOUSE].join('\n\n')}\n`
}
