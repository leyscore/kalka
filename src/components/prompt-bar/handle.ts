/** What a caller of the prompt field reaches through its template ref. */
export interface PromptBarHandle {
  focus: () => void
  /** Starts listening, as the microphone does. */
  dictate: () => void
  /** What has been typed so far, for a caller that takes the draft elsewhere. */
  draft: () => string
}

/** One line of a menu of the bar under a screen. */
export interface SelectionChoice {
  label: string
  hint?: string
  /** Stands apart from the lines before it. */
  apart?: boolean
  run: () => void
}
