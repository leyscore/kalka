/** A language's name in English, which the model reads best: "Spanish" for `es`. */
export function languageName(tag: string): string {
  return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) ?? tag
}
