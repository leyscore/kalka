import { onMounted, shallowRef } from 'vue'

import type { MessagePresentation } from '@/app/ai/chat/transcript'

const SIZE = { x: 160, y: 100 }
const CREAM = '#fef3c7'
const VIOLET = '#9747ff'

/** Three cards on cream, drawn here so that no image file is needed. */
async function drawCards(): Promise<Blob | null> {
  const canvas = Object.assign(document.createElement('canvas'), {
    height: SIZE.y,
    width: SIZE.x
  })
  const pen = canvas.getContext('2d')
  if (!pen) return null
  pen.fillStyle = CREAM
  pen.fillRect(0, 0, SIZE.x, SIZE.y)
  pen.fillStyle = VIOLET
  for (const left of [12, 60, 108]) pen.fillRect(left, 12, 40, 24)
  return new Promise((done) => {
    canvas.toBlob(done, 'image/png')
  })
}

/** What the dashboard request carried: a picture and a frame. */
export function useSampleAttachments(messageId: string) {
  const presentations = shallowRef<Record<string, MessagePresentation>>({})
  onMounted(async () => {
    const preview = await drawCards()
    if (!preview) return
    const shared = { messageId, originalSize: SIZE, preview }
    presentations.value = {
      [messageId]: {
        attachments: [
          {
            ...shared,
            kind: 'image',
            id: 'reference',
            name: 'reference.png',
            mediaType: 'image/png'
          },
          {
            ...shared,
            kind: 'node',
            id: 'frame',
            name: 'Dashboard frame',
            nodeId: 'preview-frame',
            nodeType: 'FRAME'
          }
        ]
      }
    }
  })
  return presentations
}
