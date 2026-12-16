/** Thumbs down on the current text before a prompt is flagged. Changing the text starts again from zero. */
export const NEEDS_IMPROVING_AT = 3

export type Feedback = { uses: number; thumbsUp: number; thumbsDown: number }

export const NO_FEEDBACK: Feedback = { uses: 0, thumbsUp: 0, thumbsDown: 0 }

export const needsImproving = (feedback: Pick<Feedback, "thumbsDown"> | undefined) =>
  (feedback?.thumbsDown ?? 0) >= NEEDS_IMPROVING_AT
