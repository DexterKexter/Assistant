'use client'

import { useCallback, useState, type SetStateAction } from 'react'

// ponytail: lives in memory until the tab is reloaded, no expiry — every page still refetches on open, the cache only fills the wait
const cache = new Map<string, unknown>()

export const hasCached = (key: string) => cache.has(key)
export const getCached = <T,>(key: string) => cache.get(key) as T | undefined
export const setCached = (key: string, value: unknown) => { cache.set(key, value) }
/** Called on logout: the next user must not see the previous one's lists. */
export const clearCachedState = () => cache.clear()

/** useState that outlives the page: on return the last data shows at once while the fresh request runs. */
export function useCachedState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (cache.has(key) ? (cache.get(key) as T) : initial))
  const set = useCallback((next: SetStateAction<T>) => setValue(prev => {
    const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
    cache.set(key, v)
    return v
  }), [key])
  return [value, set] as const
}
