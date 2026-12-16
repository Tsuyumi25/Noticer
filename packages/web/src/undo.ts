import { shallowRef } from 'vue'

/** How long a step stays undoable. */
const UNDO_MS = 4000

/** The one step that can still be taken back; a newer one replaces it. */
export const undoable = shallowRef<{ message: string; undo: () => void } | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

export function offerUndo(message: string, undo: () => void) {
  clearTimeout(timer)
  undoable.value = { message, undo }
  timer = setTimeout(dismissUndo, UNDO_MS)
}

export function dismissUndo() {
  clearTimeout(timer)
  undoable.value = null
}

export function takeUndo() {
  const step = undoable.value
  dismissUndo()
  step?.undo()
}

/** What a sheet closed with changes it never saved hands to whoever opened it: what to say, and what to reopen it with. */
export interface Discarded<D> {
  message: string
  draft: D
}

/**
 * What a sheet is open on, and the draft it comes back with. Closing with a discarded draft offers to open the same
 * sheet again with it; closing clears the draft, so a sheet opened afresh by setting `target` starts empty.
 */
export function useReopenable<T, D>() {
  const target = shallowRef<T | null>(null)
  const draft = shallowRef<D>()
  function close(discarded?: Discarded<D>) {
    const was = target.value
    target.value = null
    draft.value = undefined
    if (!discarded || was === null) return
    offerUndo(discarded.message, () => {
      draft.value = discarded.draft
      target.value = was
    })
  }
  return { target, draft, close }
}
