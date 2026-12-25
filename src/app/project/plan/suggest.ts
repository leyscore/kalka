import { compact } from 'es-toolkit'
import * as v from 'valibot'

import {
  projectKindName,
  type ProjectBrief,
  type ProjectKind,
  type ProjectPageInput
} from '@kalka/scene-graph'
import { locale } from '@kalka/vue'

import { askWriter } from '@/app/ai/writer'
import { languageName } from '@/app/i18n/language'

import SUGGEST_PROMPT from './suggest-prompt.md?raw'

/** Room for the thinking of a model that thinks before it answers. */
const MAX_ANSWER_TOKENS = 4000

/** What the pages are suggested from. */
export interface PlanSource {
  name: string
  kind: ProjectKind | null
  brief: ProjectBrief
}

const answerSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(v.object({ name: v.string(), sections: v.optional(v.array(v.string()), []) })),
  v.minLength(1)
)

/** Whether there is enough to suggest pages from. */
export const canPlanFrom = ({ brief }: PlanSource): boolean =>
  Object.values(brief).some((value: string) => value.trim() !== '')

function questionFor({ name, kind, brief }: PlanSource): string {
  const facts = compact([
    name.trim() && `Its name: ${JSON.stringify(name.trim())}`,
    kind && `It is ${projectKindName(kind)}.`,
    brief.about.trim() && `What it is: ${JSON.stringify(brief.about.trim())}`,
    brief.audience.trim() && `Who it is for: ${JSON.stringify(brief.audience.trim())}`,
    brief.problem.trim() && `The problem it solves: ${JSON.stringify(brief.problem.trim())}`,
    brief.goal.trim() && `What it should make them do: ${JSON.stringify(brief.goal.trim())}`
  ])
  return [
    SUGGEST_PROMPT.trim(),
    `Write the names in the language of the brief, or in ${languageName(locale.get())} when it is unclear.`,
    facts.join('\n')
  ].join('\n\n')
}

/** The pages and sections the person's own model or agent proposes for a brief. */
export async function suggestPages(
  source: PlanSource,
  signal: AbortSignal
): Promise<ProjectPageInput[]> {
  const answer = await askWriter(
    { text: questionFor(source), maxTokens: MAX_ANSWER_TOKENS },
    signal
  )
  // Some models put a fence or a sentence around the list all the same.
  const list = answer.slice(answer.indexOf('['), answer.lastIndexOf(']') + 1)
  const parsed = v.safeParse(answerSchema, list)
  if (!parsed.success) throw new Error('The model gave no list of pages')
  return parsed.output
}
