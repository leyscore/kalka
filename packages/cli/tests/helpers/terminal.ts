import { afterEach, beforeEach, expect } from 'bun:test'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { BUILTIN_IO_FORMATS, IORegistry } from '@kalka/core/io'
import { writeKalkaFolder } from '@kalka/core/io/formats/kalka'
import { SceneGraph } from '@kalka/scene-graph'

import { writeFolderFiles } from '#cli/kalka-folder'

import { CLI_ENTRY } from './paths'

/** Said once when the desktop app is not built, which is up to the computer running the tests. */
const NO_RENDER_HOST = /^Kalka: no browser lays out here.*$/m

const io = new IORegistry(BUILTIN_IO_FORMATS)

interface Settings {
  /** Environment variables of every command. */
  env?: Record<string, string>
}

type Draw = (graph: SceneGraph, firstPage: string) => void

/** A shell in a folder of its own, where documents are drawn and `kalka` runs on them. */
export class Terminal {
  dir = ''
  readonly env: Record<string, string>

  constructor({ env = {} }: Settings = {}) {
    this.env = env
  }

  /** The same folder, with more in the environment. */
  with(env: Record<string, string>): Terminal {
    const terminal = new Terminal({ env: { ...this.env, ...env } })
    terminal.dir = this.dir
    return terminal
  }

  path(...parts: string[]): string {
    return join(this.dir, ...parts)
  }

  /** Starts `kalka`, with the Bun that runs the tests rather than another in the PATH. */
  start(args: string[], stdin?: string) {
    return Bun.spawn([process.execPath, CLI_ENTRY, ...args], {
      cwd: this.dir,
      env: { ...process.env, ...this.env },
      stdin: stdin === undefined ? 'ignore' : new TextEncoder().encode(stdin),
      stdout: 'pipe',
      stderr: 'pipe'
    })
  }

  /** Runs `kalka` to its end, whatever that is. */
  async run(args: string[], stdin?: string) {
    const command = this.start(args, stdin)
    const [stdout, stderr] = await Promise.all(
      [command.stdout, command.stderr].map((stream) => new Response(stream).text())
    )
    return {
      exitCode: await command.exited,
      stdout: stdout.trim(),
      stderr: stderr.replace(NO_RENDER_HOST, '').trim()
    }
  }

  /** What a command prints when it succeeds without a word of warning. */
  async print(args: string[], stdin?: string): Promise<string> {
    const { stdout, ...end } = await this.run(args, stdin)
    expect(end).toEqual({ exitCode: 0, stderr: '' })
    return stdout
  }

  /** What a command says of the mistake that ends it. */
  async refusal(args: string[], exitCode = 1): Promise<string> {
    const end = await this.run(args)
    expect(end.exitCode).toBe(exitCode)
    return end.stderr
  }

  /** What a command prints with `--json`. */
  async json(args: string[], stdin?: string): Promise<unknown> {
    return JSON.parse(await this.print([...args, '--json'], stdin))
  }

  async write(name: string, content: string | Uint8Array): Promise<string> {
    const path = this.path(name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content)
    return path
  }

  text(name: string): Promise<string> {
    return readFile(this.path(name), 'utf8')
  }

  async bytes(name: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(this.path(name)))
  }

  /** What a folder shows, without the dot files. */
  async list(folder = '.'): Promise<string[]> {
    const names = await readdir(this.path(folder))
    return names.filter((name) => !name.startsWith('.')).sort()
  }

  /** Writes a document that `draw` fills: a `.fig` file, or a Kalka folder without an extension. */
  async document(name: string, draw: Draw = () => undefined): Promise<string> {
    const graph = new SceneGraph()
    draw(graph, graph.getPages()[0].id)
    if (name.endsWith('.fig')) {
      const { data } = await io.writeDocument('fig', graph)
      return this.write(name, data as Uint8Array)
    }
    await writeFolderFiles(this.path(name), await writeKalkaFolder(graph))
    return this.path(name)
  }

  /** The document that a command wrote. */
  async read(name: string): Promise<SceneGraph> {
    return (await io.readDocument({ name, data: await this.bytes(name) })).graph
  }
}

/** A terminal for the tests of a file, each in a new folder. */
export function openTerminal(settings?: Settings): Terminal {
  const terminal = new Terminal(settings)
  beforeEach(async () => {
    // As the commands see it: a temporary folder can be behind a link.
    terminal.dir = await realpath(await mkdtemp(join(tmpdir(), 'kalka-cli-')))
  })
  afterEach(() => rm(terminal.dir, { recursive: true, force: true }))
  return terminal
}
