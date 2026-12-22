/// <reference types="@figma/plugin-typings" />

import type { FigmaNodeProxy } from './proxy'

/** One of Figma's node types over Kalka's proxy. */
type Figma<Node> = FigmaNodeProxy & Node

// Containers.
export type FigmaFrameNode = Figma<FrameNode>
export type FigmaSectionNode = Figma<SectionNode>
export type FigmaGroupNode = Figma<GroupNode>
export type FigmaBooleanOperationNode = Figma<BooleanOperationNode>

// Components, and what is made of them.
export type FigmaComponentNode = Figma<ComponentNode>
export type FigmaComponentSetNode = Figma<ComponentSetNode>
export type FigmaInstanceNode = Figma<InstanceNode>
export type FigmaSlotNode = Figma<SlotNode>

// Shapes and text.
export type FigmaRectangleNode = Figma<RectangleNode>
export type FigmaEllipseNode = Figma<EllipseNode>
export type FigmaPolygonNode = Figma<PolygonNode>
export type FigmaStarNode = Figma<StarNode>
export type FigmaLineNode = Figma<LineNode>
export type FigmaVectorNode = Figma<VectorNode>
export type FigmaTextNode = Figma<TextNode>
