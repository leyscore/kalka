/// <reference types="@figma/plugin-typings" />

import type { FigmaAPI } from './index'
import type {
  FigmaComponentNode,
  FigmaComponentSetNode,
  FigmaInstanceNode,
  FigmaSlotNode
} from './node-types'
import type { FigmaNodeProxy } from './proxy'
import type { UNSUPPORTED_PLUGIN_API, UnsupportedPluginAPIMember } from './unsupported'
import type { FigmaVariable, FigmaVariableCollection, FigmaVariablesAPI } from './variables'

/** The members `Names` whose type in Kalka cannot stand for Figma's; none when all can. */
type Misfits<Ours, Figmas, Names extends keyof Ours & keyof Figmas> = {
  [Name in Names]: Ours[Name] extends Figmas[Name] ? never : Name
}[Names]

/** `Name`, unless both types accept exactly the same values. */
type Differs<Name, Ours, Figmas> = [Ours, Figmas] extends [Figmas, Ours] ? never : Name

/**
 * What scripts typed for Figma's Plugin API rely on, checked against Figma's own typings: every
 * member here is `never` as long as Kalka keeps to them, and otherwise names what does not fit.
 */
interface Incompatible {
  api: Misfits<
    FigmaAPI,
    PluginAPI,
    // The node methods return Figma's node types over Kalka's proxy.
    | `create${'Component' | 'Frame' | 'Section' | 'NodeFromSvg'}`
    | `create${'Ellipse' | 'Line' | 'Polygon' | 'Rectangle' | 'Star' | 'Text' | 'Vector'}`
    | ('union' | 'subtract' | 'intersect' | 'exclude')
    | ('flatten' | 'group' | 'ungroup')
    | ('loadAllPagesAsync' | 'loadFontAsync' | 'notify')
    | ('base64Decode' | 'base64Encode')
  >
  // `UNSUPPORTED_PLUGIN_API` names every member `FigmaAPI` lacks, and no member it has.
  unsupported: Differs<
    'UNSUPPORTED_PLUGIN_API',
    keyof typeof UNSUPPORTED_PLUGIN_API,
    UnsupportedPluginAPIMember
  >

  css: Misfits<FigmaNodeProxy, FrameNode, 'getCSSAsync'>
  // Figma's effects; Kalka reads and writes a subset of them.
  effects: Misfits<FigmaNodeProxy['effects'], readonly Effect[], number>
  // Width profiles and brushes read back in Figma's shapes, brush names widened to Kalka's own.
  strokes: Misfits<FigmaNodeProxy, VectorNode, 'variableWidthStrokeProperties'>

  definitions: Differs<
    'componentPropertyDefinitions',
    FigmaComponentNode['componentPropertyDefinitions'],
    ComponentPropertyDefinitions
  >
  component: Misfits<FigmaComponentNode, ComponentNode, 'addComponentProperty' | 'createSlot'>
  componentSet: Misfits<FigmaComponentSetNode, ComponentSetNode, 'editComponentProperty'>
  instance: Misfits<
    FigmaInstanceNode,
    InstanceNode,
    | ('componentProperties' | 'componentPropertyReferences' | 'setProperties')
    | ('exposedInstances' | 'isExposedInstance')
    | ('detachInstance' | 'getMainComponentAsync' | 'swapComponent')
  >
  slot: Misfits<FigmaSlotNode, SlotNode, 'limitViolations' | 'resetSlot' | 'type'>

  // Variables and collections are handles on a subset of Figma's.
  variables: Misfits<
    FigmaVariablesAPI,
    VariablesAPI,
    'createVariableAlias' | 'createVariableAliasByIdAsync'
  >
  variable: Misfits<
    FigmaVariable,
    Variable,
    'description' | 'id' | 'key' | 'name' | 'remote' | 'variableCollectionId'
  >
  collection: Misfits<
    FigmaVariableCollection,
    VariableCollection,
    | ('id' | 'name' | 'variableIds')
    | ('addMode' | 'defaultModeId' | 'modes' | 'removeMode' | 'renameMode')
  >
}

type Fits<Problem extends never> = Problem

/** Stops compiling when something above does not fit; the error names it. */
export type PluginAPICompatibility = Fits<Incompatible[keyof Incompatible]>
