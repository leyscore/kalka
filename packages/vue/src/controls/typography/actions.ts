import { range } from 'es-toolkit/math'
import type { ComputedRef } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { weightToStyle } from '@kalka/core/text'
import { paragraphCount, withListType, type SceneNode, type TextListType } from '@kalka/scene-graph'

import { createTextHover } from '#vue/controls/typography/hover'
import { BOLD } from '#vue/controls/typography/state'
import type { UseTypographyOptions } from '#vue/controls/typography/use'

type FieldValue = number | string | null

interface TypographyActionOptions {
  editor: Editor
  node: ComputedRef<SceneNode | null>
  currentWeightLabel: ComputedRef<string>
  activeFormatting: ComputedRef<string[]>
  options: UseTypographyOptions
}

/** Edits of the selected text layer. Each is one undo step. */
export function createTypographyActions({
  activeFormatting,
  currentWeightLabel,
  editor,
  node,
  options
}: TypographyActionOptions) {
  async function loadFace(family: string, style: string) {
    await options.fontLoader?.load(family, style)
  }

  const { endPreview, ...previews } = createTextHover({
    editor,
    node,
    loadFace,
    currentWeightLabel
  })

  function change(label: string, changes: (layer: SceneNode) => Partial<SceneNode>) {
    if (node.value) editor.updateNodeWithUndo(node.value.id, changes(node.value), label)
  }

  /** The last choice of each kind for each layer, while its face is on its way. */
  const chosen = new Map<string, symbol>()

  /**
   * Loads a face before the layer takes it: a layer naming a face still on its way would read as
   * a missing font for that moment. The selection may move meanwhile; the layer stays the same.
   * The last choice wins: a face that comes after a newer one was chosen is not taken.
   */
  async function changeFace(
    label: string,
    changes: Partial<SceneNode>,
    face: (layer: SceneNode) => [family: string, style: string]
  ) {
    const layer = node.value
    if (!layer) return
    const choice = Symbol(label)
    const place = `${label} ${layer.id}`
    chosen.set(place, choice)
    await loadFace(...face(layer))
    if (chosen.get(place) !== choice) return
    chosen.delete(place)
    if (editor.graph.getNode(layer.id)) editor.updateNodeWithUndo(layer.id, changes, label)
  }

  function setFamily(fontFamily: string) {
    endPreview()
    return changeFace('Change font', { fontFamily }, () => [fontFamily, currentWeightLabel.value])
  }

  const setWeight = (fontWeight: number) =>
    changeFace('Change font weight', { fontWeight }, ({ fontFamily }) => [
      fontFamily,
      weightToStyle(fontWeight)
    ])

  function toggleBold() {
    if (node.value) void setWeight(node.value.fontWeight >= BOLD ? 400 : BOLD)
  }

  const toggleItalic = () => change('Toggle italic', ({ italic }) => ({ italic: !italic }))

  const toggleDecoration = (decoration: 'UNDERLINE' | 'STRIKETHROUGH') =>
    change(`Toggle ${decoration.toLowerCase()}`, ({ textDecoration }) => ({
      textDecoration: textDecoration === decoration ? 'NONE' : decoration
    }))

  /** Switches the marks that a toggle group's new list adds or leaves out. */
  function onFormattingChange(marks: string[]) {
    const current = activeFormatting.value
    const switched = (mark: string) => marks.includes(mark) !== current.includes(mark)
    if (switched('bold')) toggleBold()
    if (switched('italic')) toggleItalic()
    if (switched('underline')) toggleDecoration('UNDERLINE')
    if (switched('strikethrough')) toggleDecoration('STRIKETHROUGH')
  }

  /**
   * Figma's list buttons: the paragraphs the text edit's selection touches, or every paragraph
   * of the layer, become a list of the type, or leave it when they all are one already.
   */
  function setListType(type: TextListType) {
    if (!node.value || editor.listTextSelection(node.value.id, type)) return
    change('Set list', (layer) => ({
      listLines: withListType(layer, range(paragraphCount(layer.text)), type)
    }))
  }

  /** The field being dragged, with what the layer had before. A drag lets go of the text style. */
  let dragged: { field: keyof SceneNode; before: Partial<SceneNode> } | undefined

  /** Shows a field's value while it is dragged; `commitProp` records it. */
  function updateProp(field: keyof SceneNode, value: FieldValue) {
    const layer = node.value
    if (!layer) return
    if (dragged?.field !== field)
      dragged = { field, before: { [field]: layer[field], textStyleId: layer.textStyleId } }
    editor.updateNode(layer.id, { [field]: value })
  }

  function commitProp(field: keyof SceneNode, _value: FieldValue, previous: FieldValue) {
    if (!node.value) return
    const before = dragged?.field === field ? dragged.before : { [field]: previous }
    dragged = undefined
    editor.commitNodeUpdate(node.value.id, before, `Change ${field}`)
  }

  return {
    ...previews,
    setFamily,
    setWeight,
    setAlign(textAlignHorizontal: SceneNode['textAlignHorizontal']) {
      endPreview()
      change('Change text alignment', () => ({ textAlignHorizontal }))
    },
    setVerticalAlign(textAlignVertical: SceneNode['textAlignVertical']) {
      endPreview()
      change('Change vertical text alignment', () => ({ textAlignVertical }))
    },
    setDirection: (textDirection: SceneNode['textDirection']) =>
      change('Change text direction', () => ({ textDirection })),
    setTextCase: (textCase: SceneNode['textCase']) =>
      change('Change text case', () => ({ textCase })),
    setTruncation: (textTruncation: SceneNode['textTruncation']) =>
      change('Change text truncation', () => ({ textTruncation })),
    setFontFeature: (tag: string, enabled: boolean) =>
      change(`Change ${tag} feature`, ({ fontFeatures }) => ({
        fontFeatures: [...fontFeatures.filter((other) => other.tag !== tag), { tag, enabled }]
      })),
    setListType,
    toggleBold,
    toggleItalic,
    toggleDecoration,
    onFormattingChange,
    updateProp,
    commitProp
  }
}
