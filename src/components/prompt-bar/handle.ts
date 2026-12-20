/** What a caller of the prompt field reaches through its template ref. */
export interface PromptBarHandle {
  focus: () => void
  /** What has been typed so far, for a caller that takes the draft elsewhere. */
  draft: () => string
}
