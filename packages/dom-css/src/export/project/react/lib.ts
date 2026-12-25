import type { ExportHTMLFile } from '#dom-css/export/bundle'
import dedent from 'dedent'

import { textFile } from '../files'

/** What a project has in `src/lib` when its markup needs it. */

const PAGE_SCRIPT_CODE = dedent`
  import { useEffect, useRef, type ComponentProps } from 'react'

  type PageScriptProps = ComponentProps<'script'> & { code?: string }

  /** The scripts run one after the other, as they would in a page of HTML. */
  let last: Promise<void> = Promise.resolve()

  /**
   * Events that say the page is ready are over by the time React has drawn it. A script that
   * waits for one is told at once.
   */
  function announceReady(target: Document | Window, run: () => void) {
    const listen = target.addEventListener
    target.addEventListener = (
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions
    ) => {
      const isOver =
        type === 'DOMContentLoaded'
          ? document.readyState !== 'loading'
          : type === 'load' && target === window && document.readyState === 'complete'
      if (!listener) return
      if (!isOver) return listen.call(target, type, listener, options)
      const event = new Event(type)
      queueMicrotask(() => {
        if (typeof listener === 'function') listener.call(target, event)
        else listener.handleEvent(event)
      })
    }
    try {
      run()
    } finally {
      target.addEventListener = listen
    }
  }

  function run(place: HTMLScriptElement, code?: string): Promise<void> {
    const script = document.createElement('script')
    for (const { name, value } of place.attributes)
      if (name !== 'type' && name !== 'data-type') script.setAttribute(name, value)
    script.type = place.dataset.type ?? ''
    script.async = place.hasAttribute('async')
    script.text = code ?? ''
    const onload = window.onload
    announceReady(document, () => announceReady(window, () => place.after(script)))
    if (window.onload !== onload && document.readyState === 'complete')
      window.onload?.call(window, new Event('load'))
    if (!script.src) {
      script.remove()
      return Promise.resolve()
    }
    if (script.async) return Promise.resolve()
    return new Promise((resolve) => {
      script.addEventListener('load', () => resolve())
      script.addEventListener('error', () => resolve())
    })
  }

  /**
   * A script of the design. It runs once React has taken over the page, so what it changes in it
   * stays. To write the same in React, use state and effects in the component it is about.
   */
  export function PageScript({ code, type, ...props }: PageScriptProps) {
    const place = useRef<HTMLScriptElement>(null)
    const hasRun = useRef(false)
    useEffect(() => {
      const element = place.current
      if (!element || hasRun.current) return
      hasRun.current = true
      last = last.then(() => run(element, code))
    }, [code])
    return <script {...props} ref={place} type="text/plain" data-type={type} />
  }
`

const INLINE_EVENTS_CODE = dedent`
  /**
   * Gives an element the code the design had for its events, such as \`onclick\`, as HTML does:
   * \`ref={inlineEvents({ onclick: 'openMenu(this)' })}\`. To write the same in React, give the
   * element an \`onClick\`.
   */
  export const inlineEvents =
    (events: Record<string, string | undefined>) => (element: Element | null) => {
      for (const [name, code] of Object.entries(events))
        if (code !== undefined) element?.setAttribute(name, code)
    }
`

export const pageScriptFile = (): ExportHTMLFile =>
  textFile('src/lib/page-script.tsx', PAGE_SCRIPT_CODE)

export const inlineEventsFile = (): ExportHTMLFile =>
  textFile('src/lib/inline-events.ts', INLINE_EVENTS_CODE)
