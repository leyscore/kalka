import { expect, test } from 'bun:test'

import { ANTI_SLOP_GUIDE, DESIGN_BRIEF, DESIGN_GUIDE, STYLE_SYSTEM } from '@kalka/core/tools'
import { JSX_REFERENCE } from '@kalka/design-jsx'

import SYSTEM_PROMPT, { CONNECTED_AGENT_PROMPT } from '@/app/ai/chat/system-prompt'
import { isAIToolEnabled } from '@/app/ai/tools/catalog'

test('every agent of the chat gets the brief MCP agents read, once, without the longer guides', () => {
  expect(SYSTEM_PROMPT.split(DESIGN_BRIEF)).toHaveLength(2)
  expect(CONNECTED_AGENT_PROMPT.split(DESIGN_BRIEF)).toHaveLength(2)
  for (const guide of [DESIGN_GUIDE, ANTI_SLOP_GUIDE, STYLE_SYSTEM])
    expect(SYSTEM_PROMPT).not.toContain(guide)
})

test('an agent of the app gets the design JSX reference, once', () => {
  expect(SYSTEM_PROMPT.split(JSX_REFERENCE)).toHaveLength(2)
})

test('a connected agent reads a short prompt, since each turn reads it again', () => {
  expect(CONNECTED_AGENT_PROMPT).not.toContain(JSX_REFERENCE)
  expect(CONNECTED_AGENT_PROMPT.length).toBeLessThan(15_000)
})

test('the tools the design process names are on by default in the chat', () => {
  const steps = [
    'list_variables',
    'create_collection',
    'create_variable',
    'create_page',
    'write_html',
    'update_css_class',
    'create_component',
    'combine_as_variants',
    'create_instance',
    'get_screenshot',
    'add_breakpoint',
    'finish_working_on_nodes',
    'plan_sections',
    'read_style',
    'find_references',
    'ask_user'
  ]
  expect(steps.filter((name) => !isAIToolEnabled(name, {}))).toEqual([])
})
