import type { Meta, StoryObj } from '@storybook/vue3-vite'
import IconCircle from '~icons/hugeicons/circle'
import IconFrame from '~icons/hugeicons/frame'
import IconSquare from '~icons/hugeicons/square'
import IconType from '~icons/hugeicons/type'

import type { LintFixRequest } from '@kalka/core/lint'

import type { DesignIssue } from '@/app/editor/design-check/issues'
import { safeFixes } from '@/app/editor/design-check/listing'

import IssueGroup from './IssueGroup.vue'
import type { IssueLine, IssueListHost, RuleIssues } from './types'

/** Each story's lines by layer; what a line leaves out reads as a plain, untouched layer. */
type Lines = Record<string, Pick<IssueLine, 'layer'> & Partial<IssueLine>>

function hostFor(lines: Lines): IssueListHost {
  const plain = {
    icon: IconSquare,
    detail: null,
    swatch: null,
    action: null,
    page: null,
    hidden: false,
    missing: false,
    selected: false
  }
  return {
    describe: ({ nodeId }) => ({ ...plain, ...lines[nodeId] }),
    open: () => undefined,
    point: () => undefined,
    fix: () => undefined,
    turnOff: () => undefined
  }
}

type RuleText = Pick<RuleIssues, 'ruleId' | 'severity' | 'title' | 'help'>

/** A rule that found one issue on each layer of `lines`, with the fixes given for some. */
function ruleOn(lines: Lines, text: RuleText, fixes: LintFixRequest[] = []): RuleIssues {
  const issues = Object.keys(lines).map((nodeId): DesignIssue => ({
    id: `${text.ruleId}:${nodeId}:0`,
    ruleId: text.ruleId,
    severity: text.severity,
    message: text.title,
    nodeId,
    nodeName: nodeId,
    nodePath: [nodeId],
    pageId: 'page',
    fix: fixes.find((request) => request.nodeId === nodeId)?.fix
  }))
  return { ...text, issues, fixes: safeFixes(issues, (id) => !lines[id].missing) }
}

const LOW_CONTRAST: Lines = {
  caption: {
    layer: 'Caption',
    icon: IconType,
    detail: '2.8:1',
    swatch: { kind: 'contrast', foreground: '#FFFFFF', background: '#F97316' },
    selected: true
  }
}

const bind = (nodeId: string): LintFixRequest => ({
  nodeId,
  fix: {
    kind: 'bind-variable',
    path: 'fills/0/color',
    variableId: 'brand',
    variableName: 'Colors/Blue/600'
  }
})
const blue = (nodeId: string) => ({
  detail: 'Blue/600',
  swatch: { kind: 'color' as const, color: '#2563EB' },
  action: { kind: 'bind-variable' as const, label: 'Bind to Blue/600', request: bind(nodeId) }
})
const LOOSE_COLORS: Lines = {
  card: { layer: 'Pricing card with a long descriptive name', icon: IconFrame, ...blue('card') },
  dot: { layer: 'Status dot', icon: IconCircle, hidden: true, ...blue('dot') },
  removed: {
    layer: 'Removed',
    missing: true,
    detail: 'Gray/800',
    swatch: { kind: 'color', color: '#1F2937' }
  }
}
const looseColors = ruleOn(
  LOOSE_COLORS,
  {
    ruleId: 'no-hardcoded-colors',
    severity: 'warning',
    title: 'Unbound color',
    help: 'This color matches a color variable. Bind it so theme and palette changes reach this layer.'
  },
  [bind('card'), bind('dot')]
)

const ODD_RADIUS: Lines = {
  card: {
    layer: 'Card',
    icon: IconFrame,
    detail: '10 px',
    action: {
      kind: 'set',
      label: 'Change to 12 px',
      request: { nodeId: 'card', fix: { kind: 'set', changes: { cornerRadius: 12 } } }
    }
  }
}

interface StoryArgs {
  rule: RuleIssues
  host: IssueListHost
  open?: boolean
}

const meta = {
  title: 'App/Editor/Design Check/Issue Group',
  component: IssueGroup,
  args: {
    host: hostFor(LOW_CONTRAST),
    rule: ruleOn(LOW_CONTRAST, {
      ruleId: 'color-contrast',
      severity: 'error',
      title: 'Low text contrast',
      help: 'Text needs a contrast ratio of at least 4.5:1 with its background to meet WCAG AA.'
    })
  },
  // As wide as the panel it sits in.
  render: (args) => ({
    components: { IssueGroup },
    setup: () => ({ args }),
    template: '<div class="w-60 bg-panel py-1"><IssueGroup v-bind="args" /></div>'
  })
} satisfies Meta<StoryArgs>

export default meta
type Story = StoryObj<StoryArgs>

export const ContrastError: Story = {}

const looseColorArgs: StoryArgs = { host: hostFor(LOOSE_COLORS), rule: looseColors }

export const FixableColors: Story = { args: looseColorArgs }

export const Collapsed: Story = { args: { ...looseColorArgs, open: false } }

export const Suggestion: Story = {
  args: {
    host: hostFor(ODD_RADIUS),
    rule: ruleOn(ODD_RADIUS, {
      ruleId: 'consistent-radius',
      severity: 'info',
      title: 'Off-scale corner radius',
      help: 'Corner radius should come from the radius scale or a variable.'
    })
  }
}
