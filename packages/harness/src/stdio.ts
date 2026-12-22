#!/usr/bin/env node

import { once } from 'node:events'
import { homedir } from 'node:os'
import path from 'node:path'

import packageJSON from '../package.json' with { type: 'json' }
import { PiHarnessBackend } from './backends/pi'
import { reserveProtocolOutput } from './output'
import { HarnessSessionService } from './service'
import { FileResumeStateStore } from './session-store'
import { messageOf, startSidecar } from './sidecar'
import { loadTypeScriptDependencies } from './typescript-dependencies'

// The app asks for the version to check that the companion matches it, before it starts one.
if (process.argv.includes('--version')) {
  process.stdout.write(`${packageJSON.version}\n`)
  process.exit(0)
}

const writeProtocol = reserveProtocolOutput()
loadTypeScriptDependencies()

const {
  KALKA_HARNESS_STATE_DIR: stateDir = path.join(homedir(), '.kalka', 'harness-sessions'),
  KALKA_HARNESS_AGENT_DIR: agentDir,
  KALKA_HARNESS_API_KEY: apiKey
} = process.env

const pi = new PiHarnessBackend({ ...(agentDir && { agentDir }), ...(apiKey && { apiKey }) })
const sidecar = startSidecar({
  service: new HarnessSessionService(new Map([[pi.id, pi]]), new FileResumeStateStore(stateDir)),
  input: process.stdin,
  write: async (text) => {
    if (!writeProtocol(text)) await once(process.stdout, 'drain')
  }
})

for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, sidecar.stop)

sidecar.finished.catch((error: unknown) => {
  process.stderr.write(`${messageOf(error)}\n`)
  process.exitCode = 1
})
