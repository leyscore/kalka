import { parts } from '../parts'
import { noteText } from '../vocabulary'

/** A line on how something went, such as a connection test, under the control that ran it. */
const statusTheme = parts(
  {
    text: {
      base: [noteText, 'leading-snug'],
      on: {
        tone: {
          error: 'text-[var(--color-error)]',
          warning: 'text-[var(--color-warning-text)]',
          success: 'text-[var(--color-success)]',
          neutral: 'text-muted'
        }
      }
    }
  },
  { tone: 'neutral' }
)

export type StatusTheme = typeof statusTheme
export default statusTheme
