import { useQuery } from '@tanstack/vue-query'
import { computed, ref, watchEffect } from 'vue'
import { api } from './api.ts'

export const timerQuery = {
  queryKey: ['timer'],
  queryFn: async () => {
    const res = await api.timer.$get()
    if (!res.ok) throw new Error(`timer: ${res.status}`)
    return res.json()
  },
}

/** The running timer, if any, and the seconds it has run, ticking while it runs. */
export function useTimer() {
  const { data } = useQuery(timerQuery)
  const now = ref(Date.now())
  watchEffect((onCleanup) => {
    if (!data.value?.running) return
    now.value = Date.now()
    const tick = setInterval(() => (now.value = Date.now()), 1000)
    onCleanup(() => clearInterval(tick))
  })
  const running = computed(() => data.value?.running ?? null)
  const elapsed = computed(() => (running.value ? Math.max(0, Math.floor(now.value / 1000) - running.value.startedAt) : 0))
  return { data, running, elapsed, now }
}

/** 4:05 under an hour, 1:04:05 past it. */
export function clockText(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}
