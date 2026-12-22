import { strToU8, zipSync, type Zippable } from 'fflate'
import { computed, ref, shallowRef } from 'vue'

import { folderFileMarkdown, openFolderFile } from '@/app/document/folder/view'
import { downloadBlob } from '@/app/document/io/download'
import { joinFolderPath } from '@/app/document/io/kalka-folder'
import {
  commitFiles,
  createGitBranch,
  pushVersions,
  readGitBranches,
  readGitRemote,
  readGitStatus,
  switchGitBranch
} from '@/app/document/versions/git'
import type { EditorStore } from '@/app/editor/active-store'

import { bytesOf, changedHandoffPaths, handoffBase, recordedContents, writeHandoff } from './disk'
import { HANDOFF_DIR, HANDOFF_PAGE, handoffFiles, type HandoffFile } from './files'
import { diffPreview, handoffBranchName, pullRequestURL, type DiffPreview } from './git'
import type { HandoffLabels } from './markdown'
import { handoffSummary, type HandoffSummary } from './summary'

/** Where the handoff can go from this document: its folder on this computer, or a download. */
export type HandoffTarget = 'folder' | 'download'

/** A pull request ready to send: its branch, what it changes, and where it will be opened. */
export interface PullRequestPlan {
  branch: string
  preview: DiffPreview
  remote: string
}

export type HandoffBusy = 'write' | 'download' | 'plan' | 'send' | null

/** How many screens, components, states and interactions the handoff covers. */
export function handoffCounts(summary: HandoffSummary | null) {
  return {
    screens: summary?.screens.length ?? 0,
    components: summary?.components.length ?? 0,
    states: summary?.components.reduce((sum, item) => sum + item.states.length, 0) ?? 0,
    interactions: summary?.interactions.length ?? 0
  }
}

/**
 * Preparing a page for developers: what the handoff holds, and writing it next to the design,
 * downloading it, or sending it as a branch and a pull request when the design is in Git.
 */
export function useHandoff(store: EditorStore, labels: () => HandoffLabels) {
  const summary = shallowRef<HandoffSummary | null>(null)
  const target = ref<HandoffTarget>('download')
  const base = ref<string | null>(null)
  const remote = ref<string | null>(null)
  const inGit = ref(false)
  const plan = shallowRef<PullRequestPlan | null>(null)
  const busy = ref<HandoffBusy>(null)
  const error = ref('')
  /** The last pull request page opened, or the branch pushed when the host has none. */
  const sent = shallowRef<{ branch: string; url: string | null } | null>(null)

  async function refresh(): Promise<void> {
    summary.value = handoffSummary(store.graph, store.state.currentPageId)
    plan.value = null
    sent.value = null
    error.value = ''
    const path = store.getDocumentFilePath()
    base.value = await handoffBase(path)
    target.value = base.value ? 'folder' : 'download'
    inGit.value = false
    remote.value = null
    if (!path || !base.value) return
    try {
      const status = await readGitStatus(path)
      inGit.value = status !== null
      remote.value = status ? await readGitRemote(path) : null
    } catch {
      inGit.value = false
    }
  }

  async function files(): Promise<HandoffFile[]> {
    const current = summary.value ?? handoffSummary(store.graph, store.state.currentPageId)
    return handoffFiles(store.graph, store.state.documentName, current, labels())
  }

  async function run<T>(kind: Exclude<HandoffBusy, null>, action: () => Promise<T>) {
    if (busy.value) return null
    busy.value = kind
    error.value = ''
    try {
      return await action()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      return null
    } finally {
      busy.value = null
    }
  }

  /** Writes the handoff beside the design and opens its page in place of the canvas. */
  const writePage = () =>
    run('write', async () => {
      const folder = base.value
      if (!folder) return false
      const list = await files()
      await writeHandoff(folder, list)
      const page = list[0]
      openFolderFile.value = {
        path: page.path,
        name: HANDOFF_PAGE,
        kind: 'text',
        bytes: bytesOf(page.content)
      }
      folderFileMarkdown.value = 'preview'
      return true
    })

  /** The handoff as one `.zip`, for a design with no folder on this computer. */
  const download = () =>
    run('download', async () => {
      const zip: Zippable = {}
      for (const file of await files())
        zip[file.path] = typeof file.content === 'string' ? strToU8(file.content) : file.content
      const slug = store.state.documentName.trim().replaceAll(/[\\/:*?"<>|]+/g, '-') || 'design'
      downloadBlob(zipSync(zip), `${slug}-handoff.zip`, 'application/zip')
      return true
    })

  /** Works out the branch and what it would change, for the person to look at before sending. */
  const preparePullRequest = () =>
    run('plan', async () => {
      const path = store.getDocumentFilePath()
      const folder = base.value
      if (!path || !folder || !remote.value) return null
      const [list, branches, status] = await Promise.all([
        files(),
        readGitBranches(path),
        readGitStatus(path)
      ])
      const changed = status
        ? changedHandoffPaths(
            status.root,
            folder,
            status.files.map((file) => ({ path: file.path }))
          )
        : new Set<string>()
      const before = await recordedContents(folder, list, changed)
      plan.value = {
        branch: handoffBranchName(new Date(), branches.branches),
        preview: diffPreview(list, before),
        remote: remote.value
      }
      return plan.value
    })

  /**
   * Sends the plan: a branch from the current version holding the handoff alone, pushed, then
   * back to the branch the person was on. Opens the host's pull request page when it has one.
   */
  const sendPullRequest = () =>
    run('send', async () => {
      const path = store.getDocumentFilePath()
      const folder = base.value
      const chosen = plan.value
      if (!path || !folder || !chosen) return null
      const list = await files()
      const { current } = await readGitBranches(path)
      await createGitBranch(path, chosen.branch)
      try {
        await writeHandoff(folder, list)
        await commitFiles(path, labels().commit({ name: store.state.documentName }), [
          joinFolderPath(folder, HANDOFF_DIR)
        ])
        await pushVersions(path)
      } finally {
        if (current) await switchGitBranch(path, current)
      }
      const url = pullRequestURL(chosen.remote, chosen.branch)
      sent.value = { branch: chosen.branch, url }
      plan.value = null
      return sent.value
    })

  const counts = computed(() => handoffCounts(summary.value))

  return {
    summary,
    counts,
    target,
    inGit,
    remote,
    plan,
    busy,
    error,
    sent,
    refresh,
    writePage,
    download,
    preparePullRequest,
    sendPullRequest,
    cancelPullRequest: () => {
      plan.value = null
    }
  }
}
