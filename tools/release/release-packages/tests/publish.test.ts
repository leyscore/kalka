import { expect, spyOn, test } from 'bun:test'

import { publishPackages, type Publication } from '#release/publish'

import type { WorkspacePackage } from '@kalka/package-artifacts-tools'

spyOn(console, 'log').mockImplementation(() => undefined)

const app: WorkspacePackage = {
  directory: 'packages/app',
  manifest: { name: 'app', version: '1.0.0', dependencies: { library: 'workspace:*' } }
}
const library: WorkspacePackage = {
  directory: 'packages/library',
  manifest: { name: 'library', version: '1.0.0' }
}

/** Publishes `app` and `library`, and returns the steps that touch the archives, in order. */
async function publish(changes: Partial<Publication> = {}) {
  const steps: string[] = []
  const work = publishPackages('/repo', {
    packages: async () => [app, library],
    isPublished: async () => false,
    archives: async (folder) => {
      expect(folder).toBe('/repo/.npm-packages')
      return new Map([
        ['app@1.0.0', '/app.tgz'],
        ['library@1.0.0', '/library.tgz']
      ])
    },
    verify: async (_root, archives) => {
      steps.push(`verify ${archives.join(' ')}`)
    },
    run: async (argv) => {
      steps.push(argv.join(' '))
      return { stdout: '', stderr: '' }
    },
    ...changes
  })
  const error = await work.then(() => undefined, String)
  return { steps, error }
}

const npm = (archive: string) =>
  `npm publish ${archive} --access public --provenance --registry https://registry.npmjs.org/`

test('verified archives are published after their dependencies', async () => {
  expect(await publish()).toEqual({
    steps: ['verify /app.tgz /library.tgz', npm('/library.tgz'), npm('/app.tgz')],
    error: undefined
  })
})

test('a retry verifies everything again and publishes what is missing', async () => {
  const { steps } = await publish({ isPublished: async ({ name }) => name === 'library' })
  expect(steps).toEqual(['verify /app.tgz /library.tgz', npm('/app.tgz')])
})

test('nothing is published when consumers would break', async () => {
  const verify = async () => {
    throw new Error('broken import')
  }
  expect(await publish({ verify })).toEqual({ steps: [], error: 'Error: broken import' })
})

test('archives of another version stop the publication', async () => {
  const archives = async () =>
    new Map([
      ['library@1.0.0', ''],
      ['app@0.9.0', '/old.tgz']
    ])
  expect(await publish({ archives })).toEqual({
    steps: [],
    error:
      'Error: Missing verified package artifact for app@1.0.0\nUnexpected package artifact for app@0.9.0'
  })
})
