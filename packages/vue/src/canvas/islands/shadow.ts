import { onMounted, shallowRef, type Ref } from 'vue'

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
export function useShadowContainer(host: Readonly<Ref<HTMLElement | null>>, css = '') {
  const container = shallowRef<HTMLElement | null>(null)
  onMounted(() => {
    if (!host.value) return
    const shadow = host.value.attachShadow({ mode: 'open' })
    // A constructed sheet adopts only into its own window's documents, and the host may sit in
    // another window, such as a presentation opened in a window of its own.
    const view = host.value.ownerDocument.defaultView ?? window
    const sheet = new view.CSSStyleSheet()
    sheet.replaceSync(LAYER_ROOT_CSS + css)
    shadow.adoptedStyleSheets = [sheet]
    const mount = document.createElement('div')
    shadow.append(mount)
    container.value = mount
  })
  return container
}
