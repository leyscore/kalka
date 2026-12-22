import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ChatMarkdown from './ChatMarkdown.vue'
import { framed } from './stories/frame'

interface Args {
  content: string
  mode?: 'static' | 'streaming'
}

/**
 * Each code block comes in a <header> and a <main> of vue-stream-markdown, which read as page
 * landmarks and which its component overrides cannot replace.
 */
const LANDMARK_RULES = [
  'landmark-banner-is-top-level',
  'landmark-main-is-top-level',
  'landmark-no-duplicate-banner',
  'landmark-no-duplicate-main',
  'landmark-unique'
]
const withCodeBlock = {
  a11y: { config: { rules: LANDMARK_RULES.map((id) => ({ enabled: false, id })) } }
}

const meta = {
  title: 'App/Chat/Markdown',
  parameters: { layout: 'centered' },
  args: { content: '' },
  render: framed(ChatMarkdown, 'w-80 rounded-xl bg-hover px-3 py-2 text-surface')
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

const writing = (content: string): Story => ({ args: { content } })

/** Lines of Markdown, as a model writes them. */
const lines = (...written: string[]) => written.join('\n')
const fenced = (language: string, code: string) => lines(`\`\`\`${language}`, code, '```')

export const Prose: Story = writing(
  lines(
    '# Landing page',
    '',
    'The hero is **twice as tall** and *calmer*. See [Kalka](https://kalka.design).',
    '',
    '## What moved',
    '',
    '- The sign-up form, under the title',
    '- The logos, to the footer',
    '',
    '---',
    '',
    'Nothing else changed.'
  )
)

/** Names with braces and underscores stay as written: neither is emphasis nor a template. */
export const InlineCode: Story = writing(
  'Each plan is a `Plan_{tier}` frame, from `Plan_free` to `Plan_team`, and `gap={24}` parts them.'
)

export const CodeBlock: Story = {
  parameters: withCodeBlock,
  args: { content: fenced('css', '.hero {\n  padding: 96px 64px;\n  gap: 24px;\n}') }
}

/** A quote and a heading keep their distance from a code block between them. */
export const MixedContent: Story = {
  parameters: withCodeBlock,
  args: {
    content: lines(
      '## New spacing',
      '',
      'Sections now use the `--space-section` token:',
      '',
      fenced('css', ':root {\n  --space-section: 96px;\n}'),
      '',
      '> Phones keep the smaller one.'
    )
  }
}

/** Three columns are wider than the chat, so the table scrolls inside the message. */
export const Table: Story = writing(
  lines(
    'Prices as they stand:',
    '',
    '| Plan | Price | What it adds |',
    '| --- | --- | --- |',
    '| Free | `$0` | One project and its history |',
    '| Pro | `$12` | Every project, and versions side by side |',
    '| Team | `$20` | Comments, shared libraries and review links |'
  )
)

export const TaskList: Story = writing(
  lines('- [x] Hero', '- [x] Prices', '- [ ] Footer, waiting for the logos')
)

/** Bold text and a link whose ends have not arrived read as if they had. */
export const Streaming: Story = {
  args: {
    mode: 'streaming',
    content: 'The hero is done. Now the **prices**, with `Plan_free` first, then the [foot'
  }
}
