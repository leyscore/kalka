/**
 * The speech models Kalka offers to download when the computer has none it can use: three per
 * language, from small to precise, each run on this computer by the bundled whisper.cpp.
 * Parakeet is the smallest of the precise ones but only knows 25 European languages.
 */
export type CatalogModelID = 'parakeet' | 'whisper-turbo' | 'whisper-small' | 'whisper-base'

export interface CatalogModel {
  id: CatalogModelID
  /** The file's name once downloaded, in the format the bundled tools read. */
  file: string
  url: string
  /** About how much it downloads, for the person to choose; the server's length wins. */
  bytes: number
  /** Which bundled tool runs it. */
  engine: 'whisper' | 'parakeet'
}

const WHISPER = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main'
const PARAKEET = 'https://huggingface.co/ggml-org/parakeet-GGUF/resolve/main'

export const CATALOG: Record<CatalogModelID, CatalogModel> = {
  parakeet: {
    id: 'parakeet',
    file: 'ggml-parakeet-tdt-0.6b-v3-q4_0.bin',
    url: `${PARAKEET}/ggml-parakeet-tdt-0.6b-v3-q4_0.bin`,
    bytes: 356_000_000,
    engine: 'parakeet'
  },
  'whisper-turbo': {
    id: 'whisper-turbo',
    file: 'ggml-large-v3-turbo-q5_0.bin',
    url: `${WHISPER}/ggml-large-v3-turbo-q5_0.bin`,
    bytes: 574_000_000,
    engine: 'whisper'
  },
  'whisper-small': {
    id: 'whisper-small',
    file: 'ggml-small-q5_1.bin',
    url: `${WHISPER}/ggml-small-q5_1.bin`,
    bytes: 190_000_000,
    engine: 'whisper'
  },
  'whisper-base': {
    id: 'whisper-base',
    file: 'ggml-base-q5_1.bin',
    url: `${WHISPER}/ggml-base-q5_1.bin`,
    bytes: 60_000_000,
    engine: 'whisper'
  }
}

export const CATALOG_IDS = Object.keys(CATALOG) as CatalogModelID[]

/** The languages Parakeet TDT 0.6B v3 transcribes. */
const PARAKEET_LANGUAGES = new Set([
  'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'hr', 'hu', 'it', 'lt', 'lv', 'mt',
  'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'uk'
])

function baseLanguage(language: string): string {
  return language.slice(0, 2).toLowerCase()
}

export function parakeetSpeaks(language: string): boolean {
  return PARAKEET_LANGUAGES.has(baseLanguage(language))
}

/** The three models offered for `language`, the recommended one first. */
export function catalogFor(language: string): CatalogModelID[] {
  return parakeetSpeaks(language)
    ? ['parakeet', 'whisper-turbo', 'whisper-small']
    : ['whisper-turbo', 'whisper-small', 'whisper-base']
}
