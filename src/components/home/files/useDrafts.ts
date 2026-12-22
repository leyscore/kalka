import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { draftsPersist } from '@/app/document/recovery/drafts'
import { recoveryEnabled } from '@/app/document/recovery/preferences'
import { draftPreview, listDrafts, type DraftDocument } from '@/app/home/drafts'
import { activeTab } from '@/app/tabs'

interface DraftPicture {
  url: string | null
  /** When the draft it shows last changed. */
  updatedAt: string
}

/**
 * Documents never saved anywhere, listed on Home as Figma lists its drafts, with a picture of
 * each. They are read when Home comes to the front, which picks up what changed in the documents,
 * never behind an open one, whose work drawing every draft would slow.
 */
export function useDrafts() {
  const { files } = useI18n()
  const drafts = shallowRef<DraftDocument[]>([])
  const pictures = shallowRef<ReadonlyMap<string, DraftPicture>>(new Map())
  let reading = 0

  function release(
    dropped: ReadonlyMap<string, DraftPicture>,
    kept?: ReadonlyMap<string, DraftPicture>
  ) {
    for (const [id, { url }] of dropped)
      if (url && kept?.get(id)?.url !== url) URL.revokeObjectURL(url)
  }

  async function picture(draft: DraftDocument): Promise<DraftPicture> {
    const { id, tabId, updatedAt } = draft
    const last = pictures.value.get(id)
    // What recovery keeps changes only with its date; an open draft is drawn as it is now.
    if (!tabId && last?.url && last.updatedAt === updatedAt) return last
    const png = await draftPreview(draft)
    const url = png && URL.createObjectURL(new Blob([Uint8Array.from(png)], { type: 'image/png' }))
    return { url, updatedAt }
  }

  async function refresh(): Promise<void> {
    const turn = ++reading
    const listed = await listDrafts()
    if (turn !== reading) return
    drafts.value = listed
    void drawPictures(listed, turn)
  }

  async function drawPictures(listed: readonly DraftDocument[], turn: number): Promise<void> {
    const next = new Map<string, DraftPicture>()
    // One at a time: each may read a whole document or draw one.
    for (const draft of listed) {
      next.set(draft.id, await picture(draft))
      if (turn === reading) continue
      release(next, pictures.value)
      return
    }
    const shown = pictures.value
    pictures.value = next
    release(shown, next)
  }

  watch(
    () => activeTab.value?.kind,
    (kind) => {
      if (kind === 'home') void refresh()
    },
    { immediate: true }
  )
  onBeforeUnmount(() => {
    reading++
    release(pictures.value)
  })

  /** Said once there are drafts that a reload would lose. */
  const notice = computed(() => {
    if (drafts.value.length === 0 || draftsPersist.value) return null
    return recoveryEnabled.value
      ? files.value.draftsNotKeptStorage
      : files.value.draftsNotKeptRecoveryOff
  })

  return { drafts, notice, refresh, pictureURL: (id: string) => pictures.value.get(id)?.url }
}
