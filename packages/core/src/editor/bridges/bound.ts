/** A command as it is once what it works on is known: the same without its first argument. */
type Bound<Command> = Command extends (on: never, ...rest: infer Rest) => infer Result
  ? (...rest: Rest) => Result
  : never

/** The `names` among some commands, run on whatever `find` finds at the time. */
export function boundTo<
  Layers,
  const Name extends string,
  Commands extends Record<Name, (layers: Layers, ...rest: never[]) => unknown>
>(find: () => Layers, commands: Commands, names: readonly Name[]) {
  const bound = names.map((name) => {
    const command = commands[name]
    return [name, (...rest: never[]) => command(find(), ...rest)]
  })
  return Object.fromEntries(bound) as { [Each in Name]: Bound<Commands[Each]> }
}
