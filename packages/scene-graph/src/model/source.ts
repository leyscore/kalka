import type { Matrix, Vector } from '../primitives'

type AlignmentField =
  | `stack${'Justify' | 'CounterAlign' | 'CounterAlignItems' | 'PrimaryAlignItems' | 'ChildAlignSelf'}`
  | `stack${'Primary' | 'Counter'}Sizing`
  | `stack${'Mode' | 'Wrap' | 'Positioning'}`

type SpacingField =
  | `stack${'' | 'Counter'}Spacing`
  | `stack${'' | 'Vertical' | 'Horizontal'}Padding`
  | `stackPadding${'Right' | 'Bottom'}`
  | 'stackChildPrimaryGrow'

/** The auto layout of a `.fig` record under its own field names, as the file wrote it. */
export type FigmaLayoutMetadata = Partial<
  Record<AlignmentField, string> &
    Record<SpacingField, number> &
    Record<'bordersTakeSpace' | 'stackReverseZIndex', boolean>
>

/** What a `.fig` record says of a layer that no field of the layer holds. */
export interface FigmaSourcePayload extends Record<
  'symbolOverrides' | 'componentPropAssignments' | 'derivedSymbolData',
  unknown[]
> {
  derivedSymbolDataLayoutVersion: number | null
  uniformScaleFactor: number | null
  layout: FigmaLayoutMetadata | null
  /** The record's fields that Kalka does not read, to write back as they were. */
  rawNodeFields: Record<string, unknown>
  rawSize: Vector | null
  rawTransform: Matrix | null
}

/** What a layer keeps of the file it was read from. */
export interface SourceMetadata {
  format: 'fig' | null
  id: string | null
  orderKey: string | null
  /** The fields changed here since, whose value in the file no longer counts. */
  editedFields: string[]
  fig: FigmaSourcePayload
}
