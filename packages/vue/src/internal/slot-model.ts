import { pick } from 'es-toolkit/object'
import { proxyRefs, type ShallowUnwrapRef } from 'vue'

/**
 * What a renderless root hands its slot from a control composable: the named state, read through
 * its refs each time the slot renders, and the named functions as `actions`.
 */
export function slotModel<
  Controls extends object,
  State extends keyof Controls,
  Action extends keyof Controls
>(
  controls: Controls,
  state: readonly State[],
  actions: readonly Action[]
): { state: ShallowUnwrapRef<Pick<Controls, State>>; actions: Pick<Controls, Action> } {
  return { state: proxyRefs(pick(controls, state)), actions: pick(controls, actions) }
}
