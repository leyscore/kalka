import { isAbsolute } from 'node:path'

import type { WebContents } from 'electron'

import { startHost, type HostProcess } from '../app-components/process'
import type { AppProject, SourceChange } from '../app-components/protocol'
import { Stage } from '../app-components/stage'
import { emit, type CallContext } from '../ipc'
import { loginShellEnv } from './login-env'

// A project of the person's own whose components are on the canvas. Opening one runs its tools, as
// starting it from a terminal would, so the editor asks before it does.

export { isStageContents } from '../app-components/stage'

interface OpenProject {
  project: AppProject
  address: string
  host: HostProcess
  stage: Stage
  /** The editors that show it, told when its files change. */
  editors: Set<WebContents>
}

const projects = new Map<string, Promise<OpenProject>>()

async function start(folder: string, editors: Set<WebContents>): Promise<OpenProject> {
  const tell = (event: string, payload: object) => {
    for (const editor of editors) emit(editor, event, { folder, ...payload })
  }
  const stage = new Stage()
  const stopped = () => {
    projects.delete(folder)
    stage.close()
    tell('app-project-stopped', {})
  }
  const environment = { ...process.env, ...(await loginShellEnv()) }
  const host = await startHost(folder, environment, {
    changed: (files) => tell('app-project-changed', { files }),
    stopped
  })
  try {
    const { address, ...project } = await host.ask('open', { root: folder })
    return { project, address, host, stage, editors }
  } catch (error) {
    host.stop()
    throw error
  }
}

function openProject(folder: string): Promise<OpenProject> {
  const open = projects.get(folder)
  if (!open) throw new Error('This project is not open.')
  return open
}

/** Stops a project no editor shows any more. */
async function leave(folder: string, editor: WebContents): Promise<void> {
  const open = await projects.get(folder)?.catch(() => null)
  open?.editors.delete(editor)
  if (open?.editors.size === 0) {
    projects.delete(folder)
    open.host.stop()
    open.stage.close()
  }
}

export const appComponentCommands = {
  async open_app_project({ folder }: { folder: unknown }, { sender }: CallContext) {
    if (typeof folder !== 'string' || !isAbsolute(folder)) throw new Error('Not a folder')
    const editors = new Set([sender])
    const starting = projects.get(folder) ?? start(folder, editors)
    projects.set(folder, starting)
    try {
      const { editors: known, project } = await starting
      known.add(sender)
      sender.once('destroyed', () => void leave(folder, sender))
      return project
    } catch (error) {
      if (projects.get(folder) === starting) projects.delete(folder)
      throw error
    }
  },
  close_app_project: ({ folder }: { folder: string }, { sender }: CallContext) =>
    leave(folder, sender),
  async list_app_components({ folder }: { folder: string }) {
    return (await openProject(folder)).host.ask('list', {})
  },
  async draw_app_component({
    folder,
    id,
    props,
    picture
  }: {
    folder: string
    id: string
    props: object
    picture: boolean
  }) {
    const { address, stage } = await openProject(folder)
    const url = new URL(address)
    url.searchParams.set('component', id)
    url.searchParams.set('props', JSON.stringify(props))
    return stage.draw(url.href, picture)
  },
  async write_app_components({ folder, changes }: { folder: string; changes: SourceChange[] }) {
    return (await openProject(folder)).host.ask('write', { changes })
  },
  async swap_app_change(args: { folder: string; written: number; to: 'before' | 'after' }) {
    const { written, to } = args
    return (await openProject(args.folder)).host.ask('swap', { written, to })
  }
}
