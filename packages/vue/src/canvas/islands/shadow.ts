import { onMounted, shallowRef, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue'

import { HTML_TAG_RESET_CSS } from '@kalka/dom-css/export'

/**
 * The base styles of layers drawn in a shadow root, as `ARTBOARD_CSS` is an artboard's: a layer
 * written as a `p` or an `h1` sits where the canvas has it, without the browser's margins.
 */
const LAYER_ROOT_CSS = `:host{all:initial;display:block}*,*::before,*::after{box-sizing:border-box}${HTML_TAG_RESET_CSS}`

/**
 * A container for layers inside a shadow root of `host`, created once `host` mounts. The base
 * styles of layers and `css` are its only styles: the app's do not reach in, nor these out.
 */
export function useShadowContainer(
  host: Readonly<Ref<HTMLElement | null>>,
  css: MaybeRefOrGetter<string> = ''
) {
  const container = shallowRef<HTMLElement | null>(null)
  let styles: CSSStyleSheet | undefined
  onMounted(() => {
    if (!host.value) return
    const opened = openShadow(host.value, LAYER_ROOT_CSS + toValue(css))
    styles = opened.styles
    container.value = opened.container
  })
  watch(
    () => toValue(css),
    (rules) => styles?.replaceSync(LAYER_ROOT_CSS + rules)
  )
  return container
}

/** Gives an element a shadow root with these styles, and gives both it holds: container and sheet. */
function openShadow(host: HTMLElement, css: string) {
  // A constructed sheet adopts only into its own window's documents, and the host may sit in
  // another window, such as a presentation opened in a window of its own.
  const { CSSStyleSheet } = host.ownerDocument.defaultView ?? window
  const styles = new CSSStyleSheet()
  styles.replaceSync(css)
  const container = document.createElement('div')
  const root = host.attachShadow({ mode: 'open' })
  root.adoptedStyleSheets = [styles]
  root.append(container)
  return { container, styles }
}
