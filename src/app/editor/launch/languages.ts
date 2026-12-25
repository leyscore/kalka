/** The languages offered for a site; another one stays as the document has it. */
const CODES =
  'ar bg cs da de el en es et fa fi fr he hi hr hu id it ja ko lt lv ms nb nl pl pt pt-BR ro ru sk sl sr sv th tr uk vi zh-CN zh-TW'.split(
    ' '
  )

/** Every language a site can say it is in, named in the interface's own and in its order. */
export function siteLanguages(locale: string, current?: string) {
  const names = new Intl.DisplayNames([locale], { type: 'language', fallback: 'code' })
  const nameOf = (code: string) => {
    try {
      return names.of(code) ?? code
    } catch {
      return code
    }
  }
  const codes = !current || CODES.includes(current) ? CODES : [...CODES, current]
  return codes
    .map((value) => ({ value, label: nameOf(value) }))
    .sort((a, b) => a.label.localeCompare(b.label, locale))
}
