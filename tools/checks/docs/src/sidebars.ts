import { uniq } from 'es-toolkit'

import { isServed, type Site } from './pages.ts'

export interface SidebarEntry {
  link?: string
  items?: SidebarEntry[]
}

function linksOf({ items = [], link }: SidebarEntry): string[] {
  return [...(link ? [link] : []), ...items.flatMap(linksOf)]
}

export function sidebarErrors(site: Site, sidebar: SidebarEntry[]): string[] {
  return uniq(sidebar.flatMap(linksOf))
    .filter((link) => /^\/(?!\/)/.test(link) && !isServed(site, link))
    .map((link) => `Sidebar links to missing page '${link}'.`)
}
