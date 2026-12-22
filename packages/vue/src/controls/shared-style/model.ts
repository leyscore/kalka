import {
  sharedStyleRefKey,
  sharedStyleValues,
  type SceneNode,
  type SharedStyle,
  type SharedStyleKind
} from '@kalka/scene-graph'

/** What following a style changes in a layer: its values, when its source is there, and the link. */
export function sharedStylePatch(
  kind: SharedStyleKind,
  layer: SceneNode,
  styleId: string,
  source: SceneNode | null
): Partial<SceneNode> {
  const values = source ? sharedStyleValues(kind, layer, source) : {}
  return { ...values, [sharedStyleRefKey(kind)]: styleId }
}

/** Removes the link and nothing else, so the layer keeps the style's values. */
export function sharedStyleDetachPatch(kind: SharedStyleKind): Partial<SceneNode> {
  return { [sharedStyleRefKey(kind)]: null }
}

/** Styles filed under one folder: the part of their names before the last `/`. */
export interface SharedStyleGroup {
  /** The folder path, empty for styles at the top level. */
  folder: string
  styles: Array<SharedStyle & { label: string }>
}

/** Styles grouped by folder in the order they are listed, as Figma groups `Heading/H1`. */
export function groupSharedStyles(styles: readonly SharedStyle[]): SharedStyleGroup[] {
  const groups: SharedStyleGroup[] = []
  for (const style of styles) {
    const slash = style.name.lastIndexOf('/')
    const folder = slash > 0 ? style.name.slice(0, slash).trim() : ''
    const label = slash > 0 ? style.name.slice(slash + 1).trim() || style.name : style.name
    let group = groups.find((entry) => entry.folder === folder)
    if (!group) {
      group = { folder, styles: [] }
      groups.push(group)
    }
    group.styles.push({ ...style, label })
  }
  return groups
}
