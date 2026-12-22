import { omitBy } from 'es-toolkit/object'

import type { NodeChange, Paint } from '@kalka/kiwi/fig/codec'
import {
  runsWithHyperlink,
  styleToWeight,
  type CharacterStyleOverride,
  type StyleRun,
  type TextHyperlink
} from '@kalka/scene-graph'

import { convertFontFeatures } from '../font/features'
import { convertFontVariations } from '../font/variations'
import { convertFills } from '../paint'
import { convertLetterSpacing, convertLineHeight, mapTextDecoration } from '../text/values'

const UNSTYLED = 0

function filled<T>(list: T[]): T[] | undefined {
  return list.length > 0 ? list : undefined
}

/** A measure of a decoration. One without a value is automatic, which a layer says with null. */
function lengthOf(measure: { value?: number } | undefined): number | null | undefined {
  return measure ? (measure.value ?? null) : undefined
}

/** A record's link to a web page. Links to layers are left out. */
function webLink({ hyperlink }: NodeChange): TextHyperlink | undefined {
  return hyperlink?.url ? { type: 'URL', value: hyperlink.url } : undefined
}

/** What a style changes from the rest of its text, whose size relative spacings go by. */
function readStyle(record: NodeChange, textSize: number | undefined): CharacterStyleOverride {
  const { fontName, textDecoration } = record
  const fontSize = record.fontSize ?? textSize
  const fills = (paints: Paint[] | undefined) => filled(convertFills(paints))
  const style: CharacterStyleOverride = {
    fontFamily: fontName?.family,
    fontWeight: fontName && styleToWeight(fontName.style),
    italic: fontName && /italic/i.test(fontName.style),
    fontSize: record.fontSize,
    fontVariations: filled(convertFontVariations(record)),
    fontFeatures: filled(convertFontFeatures(record)),
    letterSpacing: record.letterSpacing && convertLetterSpacing(record.letterSpacing, fontSize),
    lineHeight: convertLineHeight(record.lineHeight, fontSize) ?? undefined,
    textDecoration: textDecoration ? mapTextDecoration(textDecoration) : undefined,
    textDecorationStyle:
      record.textDecorationStyle as CharacterStyleOverride['textDecorationStyle'],
    textDecorationThickness: lengthOf(record.textDecorationThickness),
    textDecorationSkipInk: record.textDecorationSkipInk,
    textUnderlineOffset: lengthOf(record.textUnderlineOffset),
    textDecorationFills: fills(record.textDecorationFillPaints),
    hyperlink: webLink(record),
    fills: fills(record.fillPaints)
  }
  return omitBy(style, (value) => value === undefined)
}

/** The ranges of a text whose characters have a style, by the number of the style of each. */
function styledRanges({ textData, fontSize }: NodeChange): StyleRun[] {
  const { characterStyleIDs = [], styleOverrideTable = [] } = textData ?? {}
  const styles = new Map<number, CharacterStyleOverride>()
  for (const record of styleOverrideTable) {
    const style = readStyle(record, fontSize)
    const id = record.styleID as number | undefined
    if (id && Object.keys(style).length > 0) styles.set(id, style)
  }
  const runs: StyleRun[] = []
  if (styles.size === 0) return runs
  let run: StyleRun | undefined
  let current = UNSTYLED
  for (const [start, id] of characterStyleIDs.entries()) {
    if (id !== current) {
      const style = styles.get(id)
      run = style && { start, length: 0, style }
      if (run) runs.push(run)
      current = id
    }
    if (run) run.length++
  }
  return runs
}

/** The styled ranges of a text. A link on the whole text is on all its characters. */
export function importStyleRuns(record: NodeChange): StyleRun[] {
  const runs = styledRanges(record)
  const link = webLink(record)
  // A text can come without its characters.
  const { length } = record.textData?.characters ?? ''
  return link && length > 0 ? runsWithHyperlink(runs, length, link) : runs
}
