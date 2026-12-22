import { progressPercent } from '@/components/ui/feedback/progress'

import type { UpdaterMessages } from './messages'

export interface DownloadProgress {
  downloaded: number
  /** Unknown when the server does not say how large the release is. */
  total?: number
}

const LARGER_UNITS = ['KiB', 'MiB']

export function formatBytes(bytes: number): string {
  let [size, label] = [bytes, `${bytes} B`]
  for (const unit of LARGER_UNITS) {
    if (size < 1024) break
    size /= 1024
    label = `${size.toFixed(1)} ${unit}`
  }
  return label
}

export function downloadProgressLabel(
  messages: UpdaterMessages,
  progress: DownloadProgress
): string {
  const downloaded = formatBytes(progress.downloaded)
  if (!progress.total) return messages.downloadProgressUnknown({ downloaded })
  const percent = progressPercent({ value: progress.downloaded, max: progress.total }) ?? 0
  return messages.downloadProgress({ percent, downloaded, total: formatBytes(progress.total) })
}
