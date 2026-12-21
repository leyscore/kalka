/**
 * The ids of the open rows, as the list Reka's tree takes. The tree asks it about every row each
 * time one opens or closes, so it answers from a set: looking through the list for each of
 * twenty thousand rows took most of the time a fold needs.
 */
export class OpenLayers extends Array<string> {
  readonly #ids: ReadonlySet<string>

  /** What filters or maps the list gets a plain one, which holds no set. */
  static override get [Symbol.species]() {
    return Array
  }

  constructor(ids: Iterable<string> = []) {
    super()
    this.#ids = new Set(ids)
    for (const id of this.#ids) this.push(id)
  }

  override includes(id: string): boolean {
    return this.#ids.has(id)
  }
}
