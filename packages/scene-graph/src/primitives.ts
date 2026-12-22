/** Names a record of a `.fig` file, across everyone who edited it. */
export interface GUID {
  sessionID: number
  localID: number
}

/** Each channel from 0 to 1, in the profile of the document that holds the color. */
export type Color = Record<'r' | 'g' | 'b' | 'a', number>

export interface Vector {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

/** A box by its top left corner. */
export interface Rect extends Vector, Size {}

/** An affine transform, row by row; the last row, always 0 0 1, is left out. */
export type Matrix = Record<`m${0 | 1}${0 | 1 | 2}`, number>

export type JSONPrimitive = string | number | boolean | null
export type JSONObject = { [key: string]: unknown }
export type JSONArray = unknown[]
export type JSONValue = JSONPrimitive | JSONObject | JSONArray
