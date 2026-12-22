const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

/** A size as file lists show it, with a decimal only where it says something: `820 KB`, `1.2 MB`. */
export function fileSizeText(bytes: number): string {
  if (!(bytes >= 1 && Number.isFinite(bytes))) return '0 B'
  const unit = Math.min(Math.floor(Math.log2(bytes) / 10), UNITS.length - 1)
  const amount = bytes / 1024 ** unit
  return `${amount.toFixed(unit > 1 && amount < 10 ? 1 : 0)} ${UNITS[unit]}`
}
