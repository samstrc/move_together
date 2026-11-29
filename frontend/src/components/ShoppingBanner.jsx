import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icons.jsx'
import { useShoppingRun } from '../hooks/useShoppingRun.js'

// On the Shared List while Dolly is still shopping for it (after "Have Dolly
// Find Real Items" in the new-group survey). onProgress runs each time she
// finishes another item, so the list can show it.
function ShoppingBanner({ moveId, onProgress }) {
  const { run } = useShoppingRun(moveId, 3000)
  const done = run ? run.found + run.not_found : 0
  const finished = Boolean(run?.finished_at)

  // Only on a change: the list already loaded what was there to begin with.
  const seen = useRef(null)
  useEffect(() => {
    if (!run) return
    const now = `${done}:${finished}`
    if (seen.current !== null && seen.current !== now) onProgress()
    seen.current = now
  }, [run, done, finished, onProgress])

  if (!run || finished) return null
  return (
    <div className="shopping-banner" role="status">
      <span className="shopping-banner-icon">
        <Icon name="dolly" size={22} />
      </span>
      <span className="shopping-banner-text">
        Dolly is shopping for your list: <strong>{done} of {run.total}</strong> done so far. New items show up
        here as she finds them.
      </span>
      <Link to="/group/shopping" className="btn btn-ghost btn-small">Watch Her Shop</Link>
    </div>
  )
}

export default ShoppingBanner
