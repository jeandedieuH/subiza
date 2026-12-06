/* biome-ignore-all lint/correctness/useExhaustiveDependencies: Panel data reloads intentionally use caller-controlled dependency passthrough. */
import { useCallback, useEffect, useRef, useState } from 'react'

export function useAsyncData<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const requestIdRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const reload = useCallback(async () => {
    const reqId = ++requestIdRef.current
    try {
      const result = await loader()
      if (!mountedRef.current || reqId !== requestIdRef.current) return
      setData(result)
      setError(null)
    } catch (err) {
      if (!mountedRef.current || reqId !== requestIdRef.current) return
      setError(err instanceof Error ? err.message : String(err))
    }
  }, deps)

  useEffect(() => {
    void reload()
  }, [reload])

  return { data, error, reload }
}
