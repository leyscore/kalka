import type { ControlModel } from './controls'

/** The job a layer does for a control. */
export type ControlRole =
  | { type: 'root'; control: ControlModel }
  | { type: 'part'; control: ControlModel; part: string }
  | { type: 'item'; group: ControlModel; control: ControlModel; index: number }
  | { type: 'trigger' | 'panel'; control: ControlModel; index: number }
  | { type: 'text'; control: ControlModel; valueId: string }

/**
 * The job of each layer that has one, by layer path. Several claims can fall on one layer: being
 * a control's root or a part of one gives way to a more precise job. So an item of a group is an
 * `item`, not a `root`, as the group is what drives it.
 */
export function controlRoles(
  controls: ReadonlyMap<string, ControlModel>
): Map<string, ControlRole> {
  const roles = new Map<string, ControlRole>()
  const suggest = (path: string, role: ControlRole) => {
    if (!roles.has(path)) roles.set(path, role)
  }
  for (const control of controls.values()) {
    suggest(control.path, { type: 'root', control })
    for (const part of Object.keys(control.parts))
      suggest(control.parts[part], { type: 'part', control, part })
    for (const valueId of Object.keys(control.texts))
      roles.set(control.texts[valueId].path, { type: 'text', control, valueId })
    control.triggers.forEach((path, index) => roles.set(path, { type: 'trigger', control, index }))
    control.panels.forEach((path, index) => roles.set(path, { type: 'panel', control, index }))
    control.items.forEach((item, index) =>
      roles.set(item.path, { type: 'item', group: control, control: item, index })
    )
  }
  return roles
}

/** The group driving a control, when it is one of a group's items. */
export function groupOf(
  roles: ReadonlyMap<string, ControlRole>,
  control: ControlModel
): ControlModel | undefined {
  const role = roles.get(control.path)
  return role?.type === 'item' ? role.group : undefined
}
