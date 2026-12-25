import type { HostMessage, HostRequest, HostRequests } from './protocol'
import { readPalette } from './serve/palette'
import { readProject, type Project } from './serve/project'
import { serveProject, type ProjectServer } from './serve/server'
import { SourceWriter } from './write'

// Runs the components of one project, in a process of its own with the project as its folder: the
// project's Vite and its plugins expect both, and what they do cannot reach the app. It answers
// the main process over the channel between them, never on its output, where the project writes.

let open: { project: Project; server: ProjectServer; writer: SourceWriter } | null = null

const send = (message: HostMessage) => process.send?.(message)

function opened() {
  if (!open) throw new Error('No project is open.')
  return open
}

type Answers = {
  [K in keyof HostRequests]: (args: HostRequests[K]['args']) => Promise<HostRequests[K]['answer']>
}

const answers: Answers = {
  async open({ root }) {
    const project = await readProject(root)
    const server = await serveProject(project, (changed) => send({ changed }))
    open = { project, server, writer: new SourceWriter(root, server) }
    const { name, framework } = project
    return {
      name,
      framework,
      hasTailwind: project.has('tailwindcss'),
      colors: await readPalette(project),
      address: server.address,
      components: await server.components()
    }
  },
  list: async () => ({ components: await opened().server.components() }),
  write: ({ changes }) => opened().writer.write(changes),
  swap: async ({ written, to }) => ({ done: await opened().writer.swap(written, to) })
}

function answer(request: HostRequest): Promise<unknown> {
  switch (request.type) {
    case 'open':
      return answers.open(request)
    case 'list':
      return answers.list(request)
    case 'write':
      return answers.write(request)
    case 'swap':
      return answers.swap(request)
  }
}

async function reply(request: HostRequest): Promise<void> {
  const { id } = request
  try {
    send({ id, answer: await answer(request) })
  } catch (error) {
    send({ id, error: error instanceof Error ? error.message : String(error) })
  }
}

process.on('message', (request: HostRequest) => void reply(request))
// The app that asked is gone.
process.on('disconnect', () => process.exit(0))
// A plugin that fails in the background is the project's own concern, and stops nothing here.
process.on('unhandledRejection', (error) => console.error(error))
