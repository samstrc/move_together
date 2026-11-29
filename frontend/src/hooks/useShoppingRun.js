import { useEffect, useState } from 'react'
import { api } from '../api.js'

// How Dolly's shopping for a group's list is going (GET /moves/{id}/shopping,
// see backend/dolly_shopping.py), checked again every `interval` ms until
// she's done. Used by her shopping page and the Shared List's banner.
//
//   const { run, error } = useShoppingRun(moveId)
//
// run is undefined while it loads, null if she isn't shopping for this group,
// and otherwise { total, found, not_found, finished_at, shopping, recent, ... }.
// A failed check (e.g. a network blip) shows as error and is tried again.
export function useShoppingRun(moveId, interval = 2500) {
  const [state, setState] = useState({ moveId, run: undefined, error: '' })

  // Another group: start over instead of showing the last one's run.
  if (state.moveId !== moveId) {
    setState({ moveId, run: undefined, error: '' })
  }

  useEffect(() => {
    if (!moveId) return
    let stopped = false
    let timer
    async function check() {
      try {
        const run = await api(`/moves/${moveId}/shopping`)
        if (stopped) return
        setState({ moveId, run, error: '' })
        if (run && !run.finished_at) timer = setTimeout(check, interval)
      } catch (err) {
        if (stopped) return
        setState((current) => ({ ...current, error: err.message }))
        timer = setTimeout(check, interval * 2)
      }
    }
    check()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [moveId, interval])

  return state.moveId === moveId ? state : { run: undefined, error: '' }
}
