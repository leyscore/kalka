import { afterEach, expect, test } from 'bun:test'

import { effectScope } from 'vue'

import { closeFolderFile, openFolderFile } from '@/app/document/folder/view'
import { useInstructions } from '@/app/document/instructions/use'

import { memoryFileSystem } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  closeFolderFile()
  await clearTauriMocks()
})

test("a project's first skill brings its summary and rules, and opens ready to write", async () => {
  const files = await memoryFileSystem({ '/shop.kalka/project.json': '{}' })
  const scope = effectScope()
  try {
    const project = scope.run(() => useInstructions({ getDocumentFilePath: () => '/shop.kalka' }))
    await project?.refresh()
    expect(project?.state.value).toBe('empty')

    await project?.add('skill', 'Pricing page')

    expect(project?.error.value).toBe('')
    expect(project?.state.value).toBe('ready')
    expect(project?.listing.value).toEqual({
      standing: ['rules.md', 'summary.md'],
      skills: ['pricing-page.md'],
      documents: []
    })
    const path = '/shop.kalka/instructions/skills/pricing-page.md'
    expect(new TextDecoder().decode(files.get(path))).toBe('# Pricing page\n\n')
    expect(openFolderFile.value?.editablePath).toBe(path)
  } finally {
    scope.stop()
  }
})
