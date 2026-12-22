import type {
  HarnessAdapterID,
  HarnessProviderCapability,
  HarnessSessionConfiguration,
  HarnessTurnEvent,
  JSONValue
} from '../protocol'

export type BackendEvent = HarnessTurnEvent

/** What a backend needs to take a session up again. Only the backend that wrote it reads it. */
export type HarnessResumeState = {
  type: 'resume-session'
  specificationVersion: 'harness-v1'
  harnessId: string
} & Record<'data', JSONValue> &
  Partial<Record<'continueFrom', JSONValue>>

export interface BackendSession {
  /** Whether it goes on from a saved state. */
  readonly isResume: boolean
  readonly sessionId: string
  runTurn(prompt: string, signal?: AbortSignal): AsyncIterable<BackendEvent>
  /** Ends the session, and tells how to resume it. */
  stop(): Promise<HarnessResumeState>
  /** Ends the session for good. */
  destroy(): Promise<void>
}

export interface SessionOptions {
  sessionId: string
  configuration?: HarnessSessionConfiguration
  resumeState?: HarnessResumeState
  signal?: AbortSignal
}

/** An agent the companion can run sessions of. */
export interface HarnessBackend {
  readonly id: HarnessAdapterID
  readonly capabilities: HarnessProviderCapability
  createSession(options: SessionOptions): Promise<BackendSession>
}
