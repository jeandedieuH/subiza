/* biome-ignore-all lint/correctness/useExhaustiveDependencies: Panel data reloads intentionally use caller-controlled dependency passthrough. */
import { useEffect, useState } from 'react'

export function useAsyncData<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function reload() {
    try {
      setData(await loader())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  useEffect(() => {
    void reload()
  }, deps)

  return { data, error, reload }
}
