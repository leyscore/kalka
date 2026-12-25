import { uniq } from 'es-toolkit/array'
import { kebabCase } from 'es-toolkit/string'

import {
  behaviourControls,
  canBe,
  ControlClasses,
  ControlRoles,
  controlsAround,
  liveScreen,
  onValue,
  overlayElement,
  TOUCHES,
  withOpeners,
  type ArtboardDrawings,
  type ControlModel,
  type DesignDocument,
  type DesignNode,
  type DrawnState,
  type StateDrawing
} from '@kalka/dom-css/export'
import {
  behaviourOwner,
  documentCSSClasses,
  findLayerByPath,
  instanceMainComponent,
  responsiveArtboards,
  type SceneGraph
} from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

import { controlState } from '#core/editor/play/controls'
import { resolvePlayState, type InstanceState } from '#core/editor/play/states'
import { pageDocument } from '#core/io/formats/html'

import type { SiteOverlays } from './overlays'

/** The controls that run by themselves: a tab is run by the tabs it is in, whatever it is. */
function runningControls(graph: SceneGraph, rootId: string): Map<string, ControlModel> {
  const controls = behaviourControls(graph, rootId)
  const tabs = new Set([...controls.values()].flatMap(({ triggers }) => triggers))
  return new Map([...controls].filter(([path]) => path !== '' && !tabs.has(path)))
}

/** Every state to draw, the controls at each depth being the only ones to change at once. */
function drawnStates(around: ReadonlyMap<ControlModel, ControlModel[]>): DrawnState[] {
  const depths = uniq(Array.from(around.values(), ({ length }) => length)).toSorted((a, b) => a - b)
  const isDrawn = (state: DrawnState) =>
    [...around].some(([control, { length }]) => length === state.depth && canBe(control, state))
  return depths
    .flatMap((depth) =>
      [false, true].flatMap((isOn) =>
        [null, ...TOUCHES].map((touch): DrawnState => ({ depth, isOn, touch }))
      )
    )
    .filter(isDrawn)
}

/** How each control is shown in a drawing about those at one depth. */
function instancesIn(
  around: ReadonlyMap<ControlModel, ControlModel[]>,
  { depth, isOn, touch }: DrawnState
): Map<string, InstanceState> {
  return new Map(
    Array.from(around, ([control, { length }]) => {
      const value = onValue(control)
      const values = { ...control.designed }
      if (value !== undefined) values[value] = length < depth || (length === depth && isOn)
      const rest = values.disabled || control.states?.designedDisabled ? 'disabled' : 'rest'
      const shown = length === depth && touch && rest === 'rest' ? touch : rest
      return [control.path, controlState(control, values, shown)]
    })
  )
}

/** Has the controls and the overlays of drawn screens work on their pages. */
export class LiveSite {
  readonly #classes: ControlClasses

  constructor(
    private readonly graph: SceneGraph,
    private readonly tokens: DesignDocument['tokens'],
    private readonly links: ReadonlyMap<string, string>,
    private readonly overlays: SiteOverlays
  ) {
    this.#classes = new ControlClasses(new Set(documentCSSClasses(graph).map(({ name }) => name)))
  }

  #artboard(rootId: string, width: number): ArtboardDrawings {
    const { graph, tokens } = this
    const controls = runningControls(graph, rootId)
    const around = controlsAround(controls)
    const states = drawnStates(around).flatMap((state): StateDrawing[] => {
      const drawn = resolvePlayState(graph, rootId, instancesIn(around, state))
      const root = pageDocument(drawn, [rootId], { includeSourceIds: true, tokens }).children.at(0)
      return root?.type === 'element' ? [{ ...state, graph: drawn, root }] : []
    })
    return { rootId, width, controls, roles: new ControlRoles(controls.values()), states }
  }

  /** The screen or overlay that a layer draws, with its controls at work. */
  screen(rootId: string, drawn: DesignNode): DesignNode {
    const { graph, links, overlays } = this
    let live = drawn
    if (drawn.type === 'element' && runningControls(graph, rootId).size > 0) {
      const artboards = responsiveArtboards(graph, rootId).map(({ id, width }) =>
        this.#artboard(id, width)
      )
      live = liveScreen(drawn, artboards, {
        classes: this.#classes,
        componentOf: ({ path }) => {
          const instance = findLayerByPath(graph, rootId, path)
          const main = instance && instanceMainComponent(graph, instance)
          return (main && behaviourOwner(graph, main)?.name) ?? kebabCase(path)
        },
        isLink: (id) => links.has(id) || overlays.openers.has(id)
      })
    }
    return withOpeners(live, overlays.openers)
  }

  /** The overlay of a frame, for the end of a page. */
  overlay(frameId: string, drawn: DesignNode): DesignNode {
    const frame = this.graph.getNode(frameId)
    const { id, closes } = this.overlays.frames.get(frameId) ?? { id: frameId, closes: false }
    return overlayElement(id, this.screen(frameId, drawn), {
      position: frame?.overlayPositionType ?? 'CENTER',
      background: frame?.overlayBackground ? colorToCSS(frame.overlayBackground) : null,
      // One that nothing in it closes would stay open for good.
      closesOnClickOutside:
        frame?.overlayBackgroundInteraction === 'CLOSE_ON_CLICK_OUTSIDE' || !closes
    })
  }
}
