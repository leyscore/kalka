#!/usr/bin/env bun
import path from 'node:path'

import { EN, EN_PROG } from '#docs-config/labels'
import { sdkSidebar } from '#docs-config/sdk-sidebar'
import { developmentSidebar, programmableSidebar, referenceSidebar } from '#docs-config/sidebars'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

import { guideErrors, guidesOf } from './guides.ts'
import { linkErrors } from './links.ts'
import { openSite } from './pages.ts'
import { redirectErrors } from './redirects.ts'
import { sidebarErrors } from './sidebars.ts'

const root = await resolveWorkspaceRoot(import.meta.dir)
const site = await openSite(path.join(root, 'packages/docs'))
const guides = await guidesOf(root)

const errors = [
  ...(await linkErrors(site)),
  ...sidebarErrors(site, [
    ...programmableSidebar('', EN_PROG),
    ...sdkSidebar(''),
    ...referenceSidebar('', 'Reference', EN),
    ...developmentSidebar('', 'Development', EN)
  ]),
  ...(await redirectErrors(site)),
  ...guideErrors(guides)
]

if (errors.length > 0) {
  console.error(['Documentation check failed:', ...errors.sort()].join('\n- '))
  process.exit(1)
}
console.log(
  `Documentation check passed: ${site.pages.length} pages, ${guides.found.length} guides.`
)
