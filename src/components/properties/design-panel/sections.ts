import type { Component } from 'vue'

import type { LayerTraits } from '@/app/editor/design-panel/subject'
import AppComponentSection from '@/components/properties/app-component/AppComponentSection.vue'
import AppearanceSection from '@/components/properties/AppearanceSection.vue'
import BreakpointsSection from '@/components/properties/BreakpointsSection.vue'
import BehaviourPanel from '@/components/properties/component-properties/behaviour/BehaviourPanel.vue'
import ComponentPropertiesSection from '@/components/properties/component-properties/ComponentPropertiesSection.vue'
import ComponentPropertyListSection from '@/components/properties/component-properties/ComponentPropertyListSection.vue'
import ComponentUsageSection from '@/components/properties/component-properties/ComponentUsageSection.vue'
import SlotAuthoringSection from '@/components/properties/component-properties/slot/SlotAuthoringSection.vue'
import VariantAuthoringSection from '@/components/properties/component-properties/variant/VariantAuthoringSection.vue'
import ConstraintsSection from '@/components/properties/constraints/ConstraintsSection.vue'
import EffectsSection from '@/components/properties/EffectsSection.vue'
import ExportSection from '@/components/properties/ExportSection.vue'
import FillSection from '@/components/properties/FillSection.vue'
import FramePresetSelect from '@/components/properties/frame-presets/FramePresetSelect.vue'
import HTMLSection from '@/components/properties/HTMLSection.vue'
import IconSection from '@/components/properties/IconSection.vue'
import IconSetSection from '@/components/properties/IconSetSection.vue'
import LayoutGridSection from '@/components/properties/layout/guides/LayoutGridSection.vue'
import LayoutSection from '@/components/properties/layout/LayoutSection.vue'
import MaskSection from '@/components/properties/MaskSection.vue'
import DisclosureSection from '@/components/properties/page-elements/DisclosureSection.vue'
import FieldSection from '@/components/properties/page-elements/FieldSection.vue'
import TableSection from '@/components/properties/page-elements/TableSection.vue'
import PageFilesSection from '@/components/properties/page-states/PageFilesSection.vue'
import PageStatesSection from '@/components/properties/page-states/PageStatesSection.vue'
import PositionSection from '@/components/properties/PositionSection.vue'
import ScaleToolSection from '@/components/properties/ScaleToolSection.vue'
import ShaderSection from '@/components/properties/ShaderSection.vue'
import StrokeSection from '@/components/properties/stroke/StrokeSection.vue'
import ThemeSection from '@/components/properties/theme/ThemeSection.vue'
import TweaksSection from '@/components/properties/tweaks/TweaksSection.vue'
import MultiTextSection from '@/components/properties/typography/MultiTextSection.vue'
import TypographySection from '@/components/properties/TypographySection.vue'
import { BREAKPOINTS_UI } from '@/constants'

/** The selection the sections are chosen for. */
export interface SectionTarget {
  /** The selected layer, or nothing while there are several. */
  layer: { id: string; traits: LayerTraits } | null
  /** Every selected layer takes layout guides. */
  guides: boolean
  /** The file is open read-only. */
  viewOnly: boolean
}

export interface ShownSection {
  /** Its name in the list of sections. */
  section: string
  /** A section keeps its state while its key does. */
  key: string
  is: Component
  props?: Record<string, string>
}

type Rule = (target: SectionTarget) => boolean

const always: Rule = () => true
const alone: Rule = ({ layer }) => layer !== null
const several: Rule = ({ layer }) => layer === null
const editable: Rule = ({ viewOnly }) => !viewOnly
const whenLayerIs =
  (trait: 'main' | 'instance' | 'text' | 'variants' | 'sizable' | 'screen'): Rule =>
  ({ layer }) =>
    layer?.traits[trait] ?? false
/** A section still behind a build flag. */
const onlyIf =
  (enabled: boolean, rule: Rule): Rule =>
  (target) =>
    enabled && rule(target)
const whenInstance = whenLayerIs('instance')

/** Every section of a selection, from top to bottom, with when it is shown. */
const SECTIONS: Record<string, [section: Component, shown: Rule]> = {
  // What makes it a component, or an instance of one.
  appComponent: [AppComponentSection, (target) => alone(target) && editable(target)],
  values: [ComponentPropertiesSection, (target) => several(target) || whenInstance(target)],
  variants: [VariantAuthoringSection, whenLayerIs('variants')],
  properties: [ComponentPropertyListSection, alone],
  slots: [SlotAuthoringSection, alone],
  behaviour: [BehaviourPanel, whenLayerIs('main')],
  usage: [ComponentUsageSection, whenLayerIs('main')],
  // What makes it a screen.
  tweaks: [TweaksSection, whenLayerIs('screen')],
  presets: [FramePresetSelect, whenLayerIs('sizable')],
  breakpoints: [BreakpointsSection, onlyIf(BREAKPOINTS_UI, alone)],
  // What it is in a page kept as it was written.
  files: [PageFilesSection, (target) => alone(target) && editable(target)],
  field: [FieldSection, alone],
  table: [TableSection, always],
  disclosure: [DisclosureSection, (target) => alone(target) && editable(target)],
  // Where it is and how it is laid out.
  icon: [IconSection, alone],
  scale: [ScaleToolSection, always],
  position: [PositionSection, always],
  constraints: [ConstraintsSection, always],
  layout: [LayoutSection, alone],
  // How it looks.
  appearance: [AppearanceSection, always],
  mask: [MaskSection, alone],
  typography: [TypographySection, whenLayerIs('text')],
  texts: [MultiTextSection, several],
  fill: [FillSection, always],
  stroke: [StrokeSection, always],
  effects: [EffectsSection, always],
  theme: [ThemeSection, (target) => alone(target) && editable(target)],
  shader: [ShaderSection, alone],
  iconSet: [IconSetSection, editable],
  html: [HTMLSection, alone],
  states: [PageStatesSection, (target) => alone(target) && editable(target)],
  guides: [LayoutGridSection, ({ guides }) => guides],
  export: [ExportSection, editable]
}

export function shownSections(target: SectionTarget): ShownSection[] {
  const { layer } = target
  return Object.entries(SECTIONS)
    .filter(([, [, shown]]) => shown(target))
    .map(([key, [is]]): ShownSection => {
      if (layer && is === ComponentUsageSection) {
        return {
          section: key,
          key,
          is,
          props: { componentId: layer.traits.usageId }
        }
      }
      // Tweaks belong to one screen: another one starts over.
      if (layer && is === TweaksSection) {
        return {
          section: key,
          key: `${key}:${layer.id}`,
          is,
          props: { artboardId: layer.id }
        }
      }
      return { section: key, key, is }
    })
}
