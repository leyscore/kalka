<script setup lang="ts">
import { compact } from 'es-toolkit'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { toolDisplayName, toolSummary, type ToolCallPart } from '@/app/ai/chat/tool-calls/display'
import { plannedSections, toolSteps, type ToolPhase } from '@/app/ai/chat/tool-calls/phase'
import { toolCallState, type ToolDisplayState } from '@/app/ai/chat/tool-calls/state'
import ToolCallCard from '@/components/chat/tool/ToolCallCard.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatToolTheme } from '@/theme/chat/tool'
import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

/** `undone`: the calls whose edit the user undid. */
const { parts, undone } = defineProps<{ parts: ToolCallPart[]; undone?: ReadonlySet<string> }>()
const t = useAIMessages()
const classes = slotClasses(chatToolTheme())

/** A bar's height for a section's: a hero reads taller than a footer, within a small strip. */
const BAR = { min: 8, max: 24, perPixel: 1 / 34 }

/** The sections the agent announced, as small bars: filled once built, dashed until then. */
const sections = computed(() =>
  plannedSections(parts)?.map((section, index) => ({
    key: `${index}:${section.name}`,
    name: section.name,
    state: section.done ? 'done' : 'todo',
    height: `${Math.round(Math.min(BAR.max, Math.max(BAR.min, section.height * BAR.perPixel)))}px`
  }))
)

const phaseNames = computed<Record<ToolPhase, string>>(() => ({
  ask: t.value.stepAsk,
  references: t.value.stepReferences,
  style: t.value.stepStyle,
  check: t.value.stepCheck,
  read: t.value.stepRead,
  build: t.value.stepBuild
}))

/**
 * A run of calls reads as a constellation: one star for each step of the work, named for what the
 * step is for. A step says what the agent is doing while it works and how much it did once it
 * rests; its calls open on a click.
 */
const steps = computed(() => {
  const cut = toolSteps(parts)
  const lastBuild = cut.findLastIndex((step) => step.phase === 'build')
  return cut.map((step, index) => {
    const latest = step.parts.at(-1)
    const failed = step.parts.filter((part) => toolCallState(part) === 'error').length
    let state: ToolDisplayState = 'done'
    if (latest && toolCallState(latest) === 'pending') state = 'pending'
    else if (failed === step.parts.length) state = 'error'
    const count = t.value.toolActions({ count: step.parts.length })
    let summary = count
    if (latest && (state === 'pending' || step.parts.length === 1)) {
      summary = compact([toolDisplayName(latest), toolSummary(latest)]).join(' ')
    }
    return {
      key: step.parts[0]?.toolCallId ?? step.phase,
      name: phaseNames.value[step.phase],
      state,
      summary,
      // One failed call among several is still worth a glance; a step that failed whole says so with its star.
      failed: failed && state === 'done' ? t.value.toolStepsFailed({ count: failed }) : '',
      parts: step.parts,
      // What the page will be made of sits under the step that builds it now.
      sections: index === lastBuild ? sections.value : null,
      // A step whose every edit the user undid reads as undone, like its calls.
      undone: step.parts.every((part) => undone?.has(part.toolCallId)),
      someUndone: step.parts.some((part) => undone?.has(part.toolCallId))
    }
  })
})
const stateLabels = computed<Record<ToolDisplayState, string>>(() => ({
  pending: t.value.toolRunning,
  done: t.value.toolFinished,
  error: t.value.toolError
}))
</script>

<template>
  <div :class="classes.steps" data-slot="chat-tool-group">
    <CollapsibleRoot
      v-for="step in steps"
      :key="step.key"
      :class="classes.step"
      :data-step="step.state"
      :data-undone="step.undone"
      data-slot="chat-tool-step"
    >
      <span :class="classes.stepRail">
        <span aria-hidden="true" :class="classes.stepLine" />
        <span v-if="step.state === 'pending'" aria-hidden="true" :class="classes.stepGlow" />
        <span
          :class="classes.stepStar"
          :data-state="step.state"
          :aria-label="stateLabels[step.state]"
          role="img"
        />
      </span>
      <div :class="classes.stepBody">
        <CollapsibleTrigger :class="classes.stepTrigger">
          <span :class="classes.stepName">{{ step.name }}</span>
          <span :class="classes.stepSummary">{{ step.summary }}</span>
          <span v-if="step.failed" :class="classes.stepFailed">{{ step.failed }}</span>
          <span v-if="step.someUndone" :class="classes.undone" data-slot="chat-tool-undone">
            <icon-hugeicons-undo-02 :class="classes.undoneIcon" aria-hidden="true" />
            {{ t.toolUndone }}
          </span>
        </CollapsibleTrigger>
        <ul
          v-if="step.sections"
          :class="classes.stepSections"
          :aria-label="t.stepSections"
          data-slot="chat-tool-sections"
        >
          <li v-for="section in step.sections" :key="section.key">
            <Tip :label="section.name">
              <span
                :class="classes.stepSection"
                :data-state="section.state"
                :style="{ height: section.height }"
                role="img"
                :aria-label="
                  section.state === 'done'
                    ? t.stepSectionBuilt({ name: section.name })
                    : t.stepSectionPlanned({ name: section.name })
                "
              />
            </Tip>
          </li>
        </ul>
        <CollapsibleContent :class="collapsibleContentMotion">
          <div :class="classes.calls">
            <ToolCallCard
              v-for="part in step.parts"
              :key="part.toolCallId"
              :part="part"
              :undone="undone?.has(part.toolCallId)"
            />
          </div>
        </CollapsibleContent>
      </div>
    </CollapsibleRoot>
  </div>
</template>
