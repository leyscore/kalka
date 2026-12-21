import type { GridTrack, SceneNode } from '@kalka/scene-graph'

export type GridTrackProp = 'gridTemplateColumns' | 'gridTemplateRows'

const UNITS = { FR: 'fr', FIXED: 'px' } as const

export function trackLabel({ sizing, value }: GridTrack): string {
  return sizing === 'AUTO' ? 'Auto' : `${value}${UNITS[sizing]}`
}

/** One edit of a layer's tracks: the tracks it leaves, and its name in the undo history. */
type TrackEdit = (tracks: readonly GridTrack[]) => GridTrack[]

/** A grid's rows and columns, edited through `change`, which makes one undo step of each. */
export function trackEdits(
  change: (label: string, changes: (layer: SceneNode) => Partial<SceneNode>) => void
) {
  const edit = (label: string, prop: GridTrackProp, tracks: TrackEdit) =>
    change(label, (layer) => ({ [prop]: tracks(layer[prop]) }))

  return {
    updateGridTrack(prop: GridTrackProp, index: number, updates: Partial<GridTrack>) {
      edit('Change grid track', prop, (tracks) =>
        tracks.map((track, at) => (at === index ? { ...track, ...updates } : track))
      )
    },
    addTrack(prop: GridTrackProp) {
      edit('Add grid track', prop, (tracks) => [...tracks, { sizing: 'FR', value: 1 }])
    },
    removeTrack(prop: GridTrackProp, index: number) {
      edit('Remove grid track', prop, (tracks) => tracks.filter((_track, at) => at !== index))
    }
  }
}
