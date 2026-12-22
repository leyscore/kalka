/** What the tests use of the helper Yjs ships without types. */
declare module 'yjs/testHelper' {
  import type { PRNG } from 'lib0/prng'
  import type { Doc } from 'yjs'

  /** A document on the network below, whose edits wait there until they are passed on. */
  export class TestYInstance extends Doc {
    connect(): void
    disconnect(): void
  }

  export class TestConnector {
    constructor(random: PRNG)
    createY(client: number): TestYInstance
    syncAll(): void
    flushAllMessages(): boolean
    flushRandomMessage(): boolean
  }
}
