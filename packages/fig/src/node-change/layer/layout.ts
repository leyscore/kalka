import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { KALKA_PLUGIN_DATA, type SceneNode } from '@kalka/scene-graph'

import { convertGridContainer, mapGridChildAlign } from '../grid'
import { readNodeChangePluginData } from '../plugin-data'
import { savedSize } from './placement'
import { alignSelf, axisSizing, constraint, counterAlign, layoutMode, primaryAlign } from './values'

type Sizing = Pick<SceneNode, 'layoutMode' | 'primaryAxisSizing' | 'counterAxisSizing'>

/** A row or a column that saves no sizing along its length fits its children. */
function sizingFields(nc: NodeChange): Sizing {
  const mode = layoutMode(nc.stackMode)
  const fitsUnsaid = nc.stackPrimarySizing === undefined && mode !== 'NONE' && mode !== 'GRID'
  return {
    layoutMode: mode,
    primaryAxisSizing: fitsUnsaid ? 'HUG' : axisSizing(nc.stackPrimarySizing),
    counterAxisSizing: axisSizing(nc.stackCounterSizing)
  }
}

/**
 * The box Figma gave a container that fits its children, kept where its paint shows it: the box
 * is seen before the children are laid out again.
 */
function savedBox(nc: NodeChange, sizing: Sizing): Pick<SceneNode, 'derivedLayout'> | null {
  const fits = sizing.primaryAxisSizing === 'HUG' || sizing.counterAxisSizing === 'HUG'
  if (sizing.layoutMode === 'NONE' || !fits) return null
  const painted = [nc.fillPaints, nc.strokePaints].some((paints) =>
    paints?.some((paint) => paint.visible !== false)
  )
  if (!painted) return null
  return {
    derivedLayout: { x: nc.transform?.m02 ?? 0, y: nc.transform?.m12 ?? 0, ...savedSize(nc) }
  }
}

/** The space inside a container and between its children. */
function gapFields(nc: NodeChange) {
  const { stackPadding: padding = 0, stackSpacing: spacing = 0, stackCounterSpacing: lines } = nc
  return {
    paddingLeft: nc.stackHorizontalPadding ?? padding,
    paddingTop: nc.stackVerticalPadding ?? padding,
    paddingRight: nc.stackPaddingRight ?? padding,
    paddingBottom: nc.stackPaddingBottom ?? padding,
    itemSpacing: spacing,
    // Figma saves NaN while wrapped lines are as far apart as the children.
    counterAxisSpacing: Number.isNaN(lines) ? spacing : (lines ?? 0)
  } satisfies Partial<SceneNode>
}

/** How a layer sits in its parent. Down a grid cell, that is its `align-self`. */
function childFields(nc: NodeChange) {
  const downCell = mapGridChildAlign(nc.gridChildVerticalAlign)
  return {
    horizontalConstraint: constraint(nc.horizontalConstraint),
    verticalConstraint: constraint(nc.verticalConstraint),
    layoutPositioning: nc.stackPositioning === 'ABSOLUTE' ? 'ABSOLUTE' : 'AUTO',
    layoutGrow: nc.stackChildPrimaryGrow ?? 0,
    layoutAlignSelf: downCell === 'AUTO' ? alignSelf(nc.stackChildAlignSelf) : downCell,
    gridChildHorizontalAlign: mapGridChildAlign(nc.gridChildHorizontalAlign)
  } satisfies Partial<SceneNode>
}

export function layoutFields(nc: NodeChange) {
  const sizing = sizingFields(nc)
  return {
    ...sizing,
    ...gapFields(nc),
    ...childFields(nc),
    // Older files name the alignments after the axes' older names.
    primaryAxisAlign: primaryAlign(nc.stackPrimaryAlignItems ?? nc.stackJustify),
    counterAxisAlign: counterAlign(nc.stackCounterAlignItems ?? nc.stackCounterAlign),
    counterAxisAlignContent:
      nc.stackCounterAlignContent === 'SPACE_BETWEEN' ? 'SPACE_BETWEEN' : 'AUTO',
    layoutWrap: nc.stackWrap === 'WRAP' ? 'WRAP' : 'NO_WRAP',
    layoutDirection: readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.layoutDirection) ?? 'AUTO',
    itemReverseZIndex: nc.stackReverseZIndex === true,
    strokesIncludedInLayout: nc.bordersTakeSpace === true,
    ...convertGridContainer(nc, sizing.layoutMode),
    ...savedBox(nc, sizing)
  } satisfies Partial<SceneNode>
}
