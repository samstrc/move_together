import { useEffect, useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icons.jsx'

// The account menu. On phones it slides up from the bottom as a sheet (with
// Group and Profile, which aren't in the tab bar); on tablets it opens beside
// the rail's Account button.
//
// anchor: the button that opened it (null when closed).
function AccountMenu({ anchor, onClose, onLogOut }) {
  const open = Boolean(anchor)
  const menuRef = useRef(null)

  // Put it beside the button that opened it (phones: a sheet at the bottom,
  // positioned by CSS).
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!anchor) return
    const vars = ['--sx', '--sy', '--sheet-origin']
    if (window.innerWidth < 600) {
      vars.forEach((v) => menu.style.removeProperty(v))
      return
    }
    const r = anchor.getBoundingClientRect()
    const pad = 12
    const y = Math.max(pad, Math.min(r.top, window.innerHeight - menu.offsetHeight - pad))
    menu.style.setProperty('--sx', `${r.right + pad}px`)
    menu.style.setProperty('--sy', `${y}px`)
    menu.style.setProperty('--sheet-origin', `left ${r.top + r.height / 2 - y}px`)
  }, [anchor])

  // Escape closes it and puts focus back on the button; focus moves in on open.
  useEffect(() => {
    if (!open) return
    const first = [...menuRef.current.querySelectorAll('a, button')].find((el) => el.offsetParent !== null)
    first?.focus({ preventScroll: true })
    function onKey(e) {
      if (e.key === 'Escape') {
        onClose()
        anchor.focus({ preventScroll: true })
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, anchor, onClose])

  let i = 0 // stagger index for the items' entrance
  const next = () => ({ '--i': i++ })

  return (
    <>
      <div className={open ? 'sheet-scrim open' : 'sheet-scrim'} onClick={onClose} aria-hidden="true" />
      <div
        ref={menuRef}
        className={open ? 'sheet open' : 'sheet'}
        role="dialog"
        aria-label="Account"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="sheet-list sheet-nav">
          <Link to="/group" className="sheet-item" style={next()} onClick={onClose}>
            <Icon name="users" />Group
          </Link>
          <Link to="/profile" className="sheet-item" style={next()} onClick={onClose}>
            <Icon name="user" />Profile
          </Link>
        </div>


        <button type="button" className="btn btn-ghost" style={next()} onClick={() => { onClose(); onLogOut() }}>
          <Icon name="logout" size={18} />Log out
        </button>
      </div>
    </>
  )
}

export default AccountMenu
