export interface AxisTick {
  at: number
  label: string
  /** A smaller line under the label, for example the year at the first month. */
  sub?: string
}

export type MarkerShape = 'square' | 'circle' | 'diamond' | 'triangle' | 'hexagon'

export interface LaneEvent {
  id: string
  at: number
  name: string
  /** The date as text. Only times are shown, never a number or index. */
  date: string
  selected?: boolean
  conflict?: boolean
}

/** The colour and shape of a lane belong to the user, so they come in as data. */
export interface LaneDef {
  id: string
  name: string
  color: string
  shape?: MarkerShape
  events: LaneEvent[]
}
