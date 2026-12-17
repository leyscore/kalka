import type { Rect } from '@kalka/scene-graph/primitives'

import type { AgentPresence } from './types'

/** A section that does not exist yet, drawn as an outline where it will be, in world units. */
export interface PlanGhost extends Rect {
  key: string
  agentId: string
  /** Its place in the agent's plan, or -1 for the unnamed outline of an agent with no plan. */
  index: number
  name: string
}

/**
 * The outlines to draw for an agent that has written nothing yet, stacked at `start`, where its
 * page will be: the sections it announced, or, when it announced none, one unnamed outline the
 * size of its page. Never an invented structure.
 */
export function planGhosts(agent: Pick<AgentPresence, 'id' | 'plan'>, start: Rect): PlanGhost[] {
  const plan = agent.plan ?? []
  if (plan.length === 0)
    return [{ key: `${agent.id}:page`, agentId: agent.id, index: -1, name: '', ...start }]
  let y = start.y
  return plan.map((section, index) => {
    const ghost: PlanGhost = {
      key: `${agent.id}:${index}`,
      agentId: agent.id,
      index,
      name: section.name,
      x: start.x,
      y,
      width: start.width,
      height: section.height
    }
    y += section.height
    return ghost
  })
}

/** How tall the announced sections are together, for the place a page takes before it exists. */
export function planHeight(agent: Pick<AgentPresence, 'plan'>): number {
  return (agent.plan ?? []).reduce((total, section) => total + section.height, 0)
}
