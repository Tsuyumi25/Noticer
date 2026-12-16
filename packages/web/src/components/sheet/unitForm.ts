/** A unit as someone keeps it: its name, how many decimals its numbers take, and how far one step moves them. */
export interface UnitDraft {
  name: string
  decimals: number
  step: number
}

/** A unit while it is being typed: the step stays text until it reads as a number. */
export interface UnitForm {
  name: string
  decimals: number
  step: string
}

export const unitForm = (unit?: UnitDraft): UnitForm => ({ name: unit?.name ?? '', decimals: unit?.decimals ?? 0, step: String(unit?.step ?? 1) })

/** The step, when it is above zero and the decimals can show it. */
export function stepOf(form: UnitForm): number | null {
  const n = Number(form.step)
  return form.step.trim() !== '' && Number.isFinite(n) && n > 0 && Number(n.toFixed(form.decimals)) === n ? n : null
}

/** The unit the form holds, once it has a name and a step it can keep. */
export function readUnit(form: UnitForm): UnitDraft | null {
  const name = form.name.trim()
  const step = stepOf(form)
  return name !== '' && step !== null ? { name, decimals: form.decimals, step } : null
}
