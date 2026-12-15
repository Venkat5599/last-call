import { useCallback, useEffect, useRef, useState } from "react"

/** A clock that ticks every `ms`; used by countdowns. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export type Load<T> = { data: T | undefined; error: Error | null; loading: boolean; reload: () => void }

/**
 * Fetches on mount and every `pollMs`. Keeps the last good data while a refresh runs or fails, so
 * the page never blanks or jumps. `key` changes restart it.
 */
export function useLoad<T>(fn: (signal: AbortSignal) => Promise<T>, key: string, pollMs = 0): Load<T> {
  const [state, setState] = useState<{ data: T | undefined; error: Error | null; loading: boolean; key: string }>({ data: undefined, error: null, loading: true, key })
  const fnRef = useRef(fn)
  fnRef.current = fn
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  if (state.key !== key) setState({ data: undefined, error: null, loading: true, key })

  useEffect(() => {
    const ctl = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const run = async () => {
      try {
        const data = await fnRef.current(ctl.signal)
        if (!ctl.signal.aborted) setState({ data, error: null, loading: false, key })
      } catch (e) {
        if (ctl.signal.aborted) return
        setState((s) => ({ ...s, error: e as Error, loading: false }))
      }
      if (pollMs > 0 && !ctl.signal.aborted) timer = setTimeout(run, pollMs)
    }
    run()
    return () => {
      ctl.abort()
      if (timer) clearTimeout(timer)
    }
  }, [key, pollMs, tick])

  return { data: state.key === key ? state.data : undefined, error: state.error, loading: state.loading, reload }
}
