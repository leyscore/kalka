export const UPDATER_WINDOW_LABEL = 'updater'
/** Separate Vite entry, so the window never boots the editor. */
export const UPDATER_WINDOW_URL = 'updater.html'

/** Its opening size is also its smallest: the release notes scroll inside. */
const SIZE = { width: 560, height: 520 }

/** Shows the Software Update window, focusing it when it is already open. */
export async function openUpdaterWindow(title: string): Promise<void> {
  const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow')
  const open = await WebviewWindow.getByLabel(UPDATER_WINDOW_LABEL)
  if (open) {
    await open.unminimize()
    return open.setFocus()
  }

  const opening = new WebviewWindow(UPDATER_WINDOW_LABEL, {
    ...SIZE,
    minWidth: SIZE.width,
    minHeight: SIZE.height,
    url: UPDATER_WINDOW_URL,
    title,
    center: true,
    focus: true,
    minimizable: false,
    maximizable: false,
    dragDropEnabled: false
  })
  await opening.once<unknown>('tauri://error', ({ payload }) => {
    console.error('Could not open the Software Update window', payload)
  })
}
