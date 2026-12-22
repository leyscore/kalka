import { IS_TAURI } from '@kalka/core/constants'

import type { SupportLink, SupportNotice } from './guidance'
import { removeBootSplash } from './splash'

/** Styled by the inline `#boot-notice` rules in `index.html`. */
export const BOOT_NOTICE_ID = 'boot-notice'

type Attributes = Record<string, string>

/** Builds elements with plain DOM: the notice shows before Vue, Tailwind and the catalogs load. */
function builder(doc: Document) {
  return (tag: string, attributes: Attributes = {}, ...children: (Node | string)[]) => {
    const element = doc.createElement(tag)
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
    element.append(...children)
    return element
  }
}

/** The desktop window must not navigate away from the app, so its links go to the system. */
async function openOnDesktop(event: Event, url: string): Promise<void> {
  if (!IS_TAURI) return
  event.preventDefault()
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  await openUrl(url)
}

/**
 * Shows a support notice in place of the app: in its mount point, so it takes over whatever the
 * splash or a half-mounted app left behind.
 */
export function renderSupportNotice(notice: SupportNotice, doc: Document = document): void {
  const build = builder(doc)
  const link = ({ label, url }: SupportLink) => {
    const anchor = build('a', { href: url, target: '_blank', rel: 'noreferrer' }, label)
    anchor.addEventListener('click', (event) => void openOnDesktop(event, url))
    return anchor
  }
  const links = notice.links.flatMap((entry, index) => [...(index > 0 ? [' · '] : []), link(entry)])
  const details =
    notice.details.length > 0
      ? [
          build(
            'details',
            {},
            build('summary', {}, 'Details'),
            build('pre', {}, notice.details.join('\n'))
          )
        ]
      : []

  removeBootSplash(doc)
  const place = doc.querySelector('#app') ?? doc.body
  place.replaceChildren(
    build(
      'section',
      { id: BOOT_NOTICE_ID, role: 'alert' },
      build('img', { src: '/brand/app-icon.svg', alt: '', width: '40', height: '40' }),
      build('h1', {}, notice.heading),
      ...notice.paragraphs.map((text) => build('p', {}, text)),
      build('nav', {}, ...links),
      ...details
    )
  )
}
