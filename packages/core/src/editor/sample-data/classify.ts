import { compact } from 'es-toolkit'

import type { SceneNode } from '@kalka/scene-graph'

import { KNOWN_FIRST_NAMES, STATUSES } from './pools'

/** What a text layer holds, read from its characters and its name. */
export type SampleKind =
  | 'email'
  | 'url'
  | 'username'
  | 'phone'
  | 'code'
  | 'price'
  | 'percent'
  | 'stars'
  | 'rating'
  | 'time'
  | 'relative'
  | 'date'
  | 'count'
  | 'person'
  | 'company'
  | 'job'
  | 'city'
  | 'status'
  | 'title'
  | 'description'
  | 'review'

const EMAIL = /^\S+@\S+\.\S+$/
const URL = /^(https?:\/\/|www\.)\S+$|^[a-z0-9-]+\.(com|io|fr|dev|app|co|net|org)(\/\S*)?$/i
const USERNAME = /^@[\w.]+$/
const TIME = /^\d{1,2}[:h]\d{2}(\s?[ap]\.?m\.?)?$/i
const PERCENT = /^[+−-]?\s?\d+([.,]\d+)?\s?%$/
const CURRENCY = /[$€£¥₽₹]|\b(USD|EUR|GBP|CHF|RUB|JPY|CAD)\b/
const PRICE =
  /^[^\p{L}\d]{0,3}\s?(\p{Lu}{3}\s?)?[$€£¥₽₹]?\s?\d[\d\s.,  ']*\s?([$€£¥₽₹]|\p{Lu}{3})?(\s?\/\s?\p{L}+)?$/u
const STARS = /^[★☆⭐]{1,5}$/
const RATING = /^\d([.,]\d)?\s*(\/\s*(5|10)|★|⭐|stars?|étoiles?)$/i
const RELATIVE =
  /\b(ago|il y a|yesterday|hier|today|aujourd['’]hui|just now|à l['’]instant|tomorrow|demain)\b|^\d+\s?(s|sec|min|h|d|j|w|sem|mo|mois)$/i
const MONTHS =
  /\b(jan|feb|fév|fev|mar|apr|avr|may|mai|jun|juin|jul|juil|aug|août|aou|sep|oct|nov|dec|déc)[a-zéû]*\.?\b/i
const NUMERIC_DATE = /^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/
const CODE = /^#\s?[\dA-Z-]{3,}$/
const PHONE = /^\+?[\d\s().-]{7,}$/
const COUNT = /^[(]?[+-]?\d[\d\s.,  ]*[kKmM]?\+?[)]?(\s+\p{L}[\p{L}'’-]*){0,2}$/u
const LOREM = /lorem ipsum|dolor sit amet/i

/** Words a placeholder text is exactly, standing for what it should hold. */
const PLACEHOLDERS: ReadonlyArray<readonly [RegExp, SampleKind]> = [
  [/^(name|full name|nom|nom complet|prénom nom|john doe|jane doe|user ?name|author)$/i, 'person'],
  [/^(e-?mail|email@example\.com|you@example\.com|adresse e-?mail)$/i, 'email'],
  [/^(title|titre|heading|product name|nom du produit|item|article)$/i, 'title'],
  [/^(description|text|texte|body|paragraph|paragraphe|subtitle|sous-titre)$/i, 'description'],
  [/^(company|entreprise|société|organization|organisation)$/i, 'company'],
  [/^(city|ville|location|lieu)$/i, 'city'],
  [/^(role|job title|poste|fonction)$/i, 'job'],
  [/^(status|statut)$/i, 'status'],
  [/^(date|jj\/mm\/aaaa|dd\/mm\/yyyy|mm\/dd\/yyyy)$/i, 'date'],
  [/^(phone|téléphone|tel)$/i, 'phone']
]

/** What a layer's name says it holds, when it was named rather than named after its text. */
const NAME_HINTS: ReadonlyArray<readonly [RegExp, SampleKind]> = [
  [/product|produit|item.?title|title|titre|heading|headline/i, 'title'],
  [/review|avis|testimonial|témoignage|quote|citation|comment/i, 'review'],
  [/desc|excerpt|extrait|summary|résumé|bio\b|body/i, 'description'],
  [/e-?mail|courriel/i, 'email'],
  [/phone|t[ée]l[ée]phone|mobile/i, 'phone'],
  [/company|entreprise|soci[ée]t[ée]|organi[sz]ation/i, 'company'],
  [/\b(role|job|poste|position|fonction)\b/i, 'job'],
  [/city|ville|location|lieu|address|adresse/i, 'city'],
  [/status|statut|badge|tag|pill|chip/i, 'status'],
  [/name|author|auteur|user|customer|client|member|membre|\bnom\b/i, 'person']
]

const STATUS_WORDS = new Set([...STATUSES.en, ...STATUSES.fr].map((word) => word.toLowerCase()))

function wordCount(text: string): number {
  return compact(text.split(/\s+/)).length
}

/** A text that reads as a person's name: two or three capitalised words, the first a known name. */
function looksLikePerson(text: string): boolean {
  const words = text.split(/\s+/)
  if (words.length < 2 || words.length > 3 || text.length > 32) return false
  if (!words.every((word) => /^\p{Lu}[\p{L}'’.-]*$/u.test(word))) return false
  return KNOWN_FIRST_NAMES.has(words[0]?.toLowerCase() ?? '')
}

const digits = (text: string) => text.match(/\d/g)?.length ?? 0

/** What the characters alone say, in the order they are tried. */
const TEXT_KINDS: ReadonlyArray<readonly [(text: string) => boolean, SampleKind]> = [
  [(text) => EMAIL.test(text), 'email'],
  [(text) => URL.test(text), 'url'],
  [(text) => USERNAME.test(text), 'username'],
  [(text) => TIME.test(text), 'time'],
  [(text) => PERCENT.test(text), 'percent'],
  [(text) => STARS.test(text), 'stars'],
  [(text) => RATING.test(text), 'rating'],
  [(text) => CURRENCY.test(text) && PRICE.test(text), 'price'],
  [(text) => NUMERIC_DATE.test(text), 'date'],
  [(text) => /\d/.test(text) && MONTHS.test(text) && wordCount(text) <= 4, 'date'],
  [(text) => RELATIVE.test(text) && wordCount(text) <= 5, 'relative'],
  [(text) => CODE.test(text), 'code'],
  [(text) => PHONE.test(text) && digits(text) >= 7, 'phone'],
  [(text) => COUNT.test(text), 'count'],
  ...PLACEHOLDERS.map(([pattern, kind]) => [(text: string) => pattern.test(text), kind] as const),
  [(text) => STATUS_WORDS.has(text.toLowerCase()), 'status'],
  [looksLikePerson, 'person']
]

/** What the characters alone say, before the layer's name or place is considered. */
function kindOfText(text: string): SampleKind | null {
  const found = TEXT_KINDS.find(([test]) => test(text))
  if (found) return found[1]
  if (LOREM.test(text)) return wordCount(text) > 8 ? 'description' : 'title'
  return null
}

/** Kinds a name may assign only to text that is not already data, such as a number. */
const WORDY = new Set<SampleKind>([
  'title',
  'review',
  'description',
  'company',
  'job',
  'city',
  'status',
  'person'
])

/**
 * What a text layer holds, or null for text examples leave alone, such as a button's label. A
 * layer named for what it holds ("Price", "Author") says so even when its text does not.
 */
export function classifySampleText(node: Pick<SceneNode, 'text' | 'name'>): SampleKind | null {
  const text = node.text.trim()
  if (!text) return null
  const fromText = kindOfText(text)
  if (fromText) return fromText
  const name = node.name.trim()
  if (!name || name === text) return null
  for (const [pattern, kind] of NAME_HINTS) {
    if (!pattern.test(name)) continue
    // A long text is a review or a description whatever its layer is named.
    if (WORDY.has(kind) && kind !== 'review' && kind !== 'description' && wordCount(text) > 8)
      return 'description'
    return kind
  }
  return null
}

/** Unnamed text in a repeated item that may still be its title or its description. */
export function itemTextRole(text: string): 'title' | 'description' | null {
  const words = wordCount(text.trim())
  if (words === 0) return null
  if (words >= 6) return 'description'
  return words <= 10 ? 'title' : null
}
