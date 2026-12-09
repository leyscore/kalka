import { onMounted, shallowRef, type Ref } from 'vue'

/**
 * A container inside a shadow root of `host`, created once `host` mounts, with `css` as the
 * shadow root's only styles: the app's styles do not reach into it, nor its styles out.
 */
export function useShadowContainer(host: Readonly<Ref<HTMLElement | null>>, css: string) {
  const container = shallowRef<HTMLElement | null>(null)
  onMounted(() => {
    if (!host.value) return
    const shadow = host.value.attachShadow({ mode: 'open' })
    // A constructed sheet adopts only into its own window's documents, and the host may sit in
    // another window, such as a presentation opened in a window of its own.
    const view = host.value.ownerDocument.defaultView ?? window
    const sheet = new view.CSSStyleSheet()
    sheet.replaceSync(css)
    shadow.adoptedStyleSheets = [sheet]
    const mount = document.createElement('div')
    shadow.append(mount)
    container.value = mount
  })
  return container
}
