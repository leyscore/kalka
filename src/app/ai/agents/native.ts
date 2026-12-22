import * as v from 'valibot'

import { createDeferred } from '@/app/runtime/deferred'
import { resolvePlatformCommand } from '@/app/tauri/command'

const INSTALL_TIMEOUT_MS = 120_000

const perName = v.record(v.string(), v.nullable(v.string()))

const agentLookup = v.object({
  /** Where each command was found, or null. */
  executables: perName,
  /** Versions of Kalka's own companions, by package name. */
  versions: perName,
  searchPath: v.string(),
  /** The app ships its MCP server (desktop builds), so no global install is needed. */
  bundledMCP: v.optional(v.boolean())
})

export type AgentLookup = v.InferOutput<typeof agentLookup>

export async function lookupAgents(): Promise<AgentLookup> {
  const { invoke } = await import('@tauri-apps/api/core')
  return v.parse(agentLookup, await invoke<unknown>('agent_lookup'))
}

/** Agents and Kalka's own programs are public, whatever registry the person's npm is set to. */
const PUBLIC_REGISTRY = 'https://registry.npmjs.org'

/** How npm installs a program for the whole computer. The desktop shell allows only these words. */
export const npmInstallArgs = (packageName: string) =>
  `install --global ${packageName} --registry=${PUBLIC_REGISTRY}`.split(' ')

/** Runs npm to its end, or stops it when it fails or takes too long. */
export async function installPackage(packageName: string, searchPath: string): Promise<void> {
  const { Command } = await import('@tauri-apps/plugin-shell')
  const npm = resolvePlatformCommand('npm', npmInstallArgs(packageName))
  const command = Command.create(npm.command, npm.args, { env: { PATH: searchPath } })
  const finished = createDeferred<undefined>()
  const giveUp = (reason: string) => finished.reject(new Error(`Adapter installation ${reason}.`))
  let exited = false
  command.on('close', ({ code }) => {
    exited = true
    if (code === 0) finished.resolve(undefined)
    else giveUp('failed')
  })
  command.on('error', () => giveUp('failed'))
  const timer = setTimeout(() => giveUp('timed out'), INSTALL_TIMEOUT_MS)
  const spawned = command.spawn()
  spawned.catch(finished.reject)
  /** npm may still be starting when it fails, so it is stopped as soon as its process is known. */
  function stopUnfinished(): void {
    if (!exited) void spawned.then((npmProcess) => npmProcess.kill()).catch(() => undefined)
  }
  try {
    await finished.promise
  } finally {
    clearTimeout(timer)
    stopUnfinished()
  }
}
