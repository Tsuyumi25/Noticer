import { useQuery } from '@tanstack/vue-query'
import type { Appearance } from 'server/config'
import { ref, watchEffect } from 'vue'
import { drawJpeg } from './attachments.ts'
import './appearance.css'
import { configQuery } from './queries.ts'

export type AppearancePart = 'palette' | 'indicator' | 'background' | 'cardLayout' | 'statusWord'
export type HomeBackground = 'gradient' | 'image'

// Palette and tab style live in the database; the last ones seen are kept on the device only to paint the first frame.
const HINT_KEY = 'appearance'
// The home background belongs to the device: a phone and a desktop screen want different pictures.
const BACKGROUND_KEY = 'home-background'

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
}

function applyAppearance({ palette, indicator }: Appearance) {
  document.documentElement.dataset.palette = palette
  document.documentElement.dataset.indicator = indicator
}

try {
  const hint = JSON.parse(readLocal(HINT_KEY) ?? 'null') as Appearance | null
  if (hint) applyAppearance(hint)
} catch {}

/** Follows the saved palette and tab style; called once from the app root. */
export function useAppearance() {
  const { data: config } = useQuery(configQuery)
  watchEffect(() => {
    if (!config.value) return
    applyAppearance(config.value.appearance)
    writeLocal(HINT_KEY, JSON.stringify(config.value.appearance))
  })
}

export const homeBackground = ref<HomeBackground>(readLocal(BACKGROUND_KEY) === 'image' ? 'image' : 'gradient')
export const homeImage = ref<string | null>(null)
/** Why the last picked image is not the background: the browser could not read it, or it shows but could not be kept on this device. */
export const homeImageProblem = ref<'unreadable' | 'unsaved' | null>(null)

function imageStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('noticer', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('home')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('home', mode)
      const request = run(tx.objectStore('home'))
      tx.oncomplete = () => {
        db.close()
        resolve(request.result)
      }
      tx.onerror = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}

function showImage(blob: Blob) {
  if (homeImage.value) URL.revokeObjectURL(homeImage.value)
  homeImage.value = URL.createObjectURL(blob)
}

imageStore<Blob | undefined>('readonly', (store) => store.get('image'))
  .then((blob) => blob && showImage(blob))
  .catch(() => {})

export function setHomeBackground(next: HomeBackground) {
  homeBackground.value = next
  writeLocal(BACKGROUND_KEY, next)
}

/** Scales the picked file down to the size a phone screen can use before keeping it on the device. */
export async function pickHomeImage(file: File) {
  const blob = await createImageBitmap(file).then(
    async (bitmap) => {
      const jpeg = await drawJpeg(bitmap, bitmap.width, bitmap.height, 2560)
      bitmap.close()
      return jpeg
    },
    () => null,
  )
  if (!blob) {
    homeImageProblem.value = 'unreadable'
    return
  }
  showImage(blob)
  setHomeBackground('image')
  homeImageProblem.value = await imageStore('readwrite', (store) => store.put(blob, 'image')).then(
    () => null,
    () => 'unsaved' as const,
  )
}

watchEffect(() => {
  const root = document.documentElement
  root.dataset.bg = homeBackground.value === 'image' && homeImage.value ? 'image' : 'gradient'
  if (homeImage.value) root.style.setProperty('--home-image', `url("${homeImage.value}")`)
  else root.style.removeProperty('--home-image')
})
