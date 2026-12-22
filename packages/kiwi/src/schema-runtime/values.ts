/** A struct or message as an object of its fields; a message leaves out those it does not set. */
export interface RuntimeMessage {
  [name: string]: RuntimeValue
}

/** What a field can hold: an enum's member is its name, and an array of `byte` its bytes. */
export type RuntimeValue =
  | boolean
  | number
  | bigint
  | string
  | Uint8Array
  | RuntimeMessage
  | RuntimeValue[]
