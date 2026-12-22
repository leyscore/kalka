import type { ControlModel } from './controls'

/** The job a layer does for a control. */
export type ControlRole = { control: ControlModel } & (
  | { type: 'root' }
  | { type: 'part'; part: string }
  | { type: 'trigger' | 'panel'; index: number }
  | { type: 'text'; valueId: string }
  /** Another control, at this place among those the `group` drives. */
  | { type: 'item'; index: number; group: ControlModel }
)

/**
 * The jobs of the layers that have one, by layer path. Several can fall on one layer: being a
 * control's root or a part of one gives way to a more precise job. So an item of a group is an
 * `item`, not a `root`, as the group is what drives it.
 */
export class ControlRoles {
  readonly #jobs = new Map<string, ControlRole>()

  constructor(controls: Iterable<ControlModel>) {
    for (const control of controls) {
      const parts = Object.entries(control.parts)
      this.#suggest(control.path, { type: 'root', control })
      for (const [part, path] of parts) this.#suggest(path, { type: 'part', control, part })
      for (const [valueId, { path }] of Object.entries(control.texts))
        this.#jobs.set(path, { type: 'text', control, valueId })
      for (const [index, path] of control.triggers.entries())
        this.#jobs.set(path, { type: 'trigger', control, index })
      for (const [index, path] of control.panels.entries())
        this.#jobs.set(path, { type: 'panel', control, index })
      for (const [index, item] of control.items.entries())
        this.#jobs.set(item.path, { type: 'item', control: item, index, group: control })
    }
  }

  #suggest(path: string, role: ControlRole): void {
    if (!this.#jobs.has(path)) this.#jobs.set(path, role)
  }

  at(path: string): ControlRole | undefined {
    return this.#jobs.get(path)
  }

  /** The group driving a control, when it is one of a group's items. */
  groupOf({ path }: ControlModel): ControlModel | undefined {
    const role = this.at(path)
    return role?.type === 'item' ? role.group : undefined
  }

  /** What each layer with a job does. */
  types(): Record<string, ControlRole['type']> {
    return Object.fromEntries(Array.from(this.#jobs, ([path, { type }]) => [path, type]))
  }
}
