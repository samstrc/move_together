import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { Icon } from '../components/Icons.jsx'
import NoGroup from '../components/NoGroup.jsx'
import { useShoppingRun } from '../hooks/useShoppingRun.js'
import { formatMoney } from '../utils/format.js'

// Dolly shopping for the selected group's list, after "Have Dolly Find Real
// Items" at the end of the new-group survey. She shops on the server, a few
// items at a time, and each item goes on the Shared List as soon as she's
// done with it (backend/dolly_shopping.py); this page shows her at it until
// she's finished. Nothing here can stop her: the survey said so before she
// started, and leaving the page doesn't stop her either.
//
// Not in the sidebar: the survey comes here, and so does the Shared List's
// banner while she's shopping.

// What the line under the picture says, a few seconds each.
const STATUS_LINES = [
  'Strolling down the aisles…',
  'Comparing prices…',
  'Checking what’s in stock…',
  'Reading the fine print…',
  'Hunting for good deals…',
  'Loading up the dolly…',
]

const MISSED_SHOWN = 8 // names listed when she couldn't find some things

function DollyShopping() {
  const { move } = useOutletContext()
  const { run, error } = useShoppingRun(move?.move_id, 2000)

  if (!move) return <NoGroup title="Dolly’s Shopping" />

  let content
  if (run === undefined) {
    content = error ? null : <p className="muted">Checking on Dolly…</p>
  } else if (run === null) {
    content = <NotShopping move={move} />
  } else if (run.finished_at) {
    content = <DoneShopping run={run} move={move} />
  } else {
    content = <StillShopping run={run} move={move} />
  }

  return (
    <div className="wizard">
      <section className="card wizard-card shopping-card">
        {content}
        {error && (
          <p className="form-error" role="alert">Couldn’t check on Dolly ({error}). Trying again…</p>
        )}
      </section>
    </div>
  )
}

function StillShopping({ run, move }) {
  const done = run.found + run.not_found
  const line = useRotatingLine(STATUS_LINES)
  return (
    <>
      <h1 className="wizard-title">Dolly’s out shopping!</h1>
      <p className="wizard-lead">
        She’s finding real products for <strong>{move.name}</strong>, a few at a time.
      </p>

      <ShoppingScene found={run.found} />
      {/* Keyed so each new line eases in */}
      <p className="shopping-line" key={line}>{line}</p>

      <div className="shopping-progress">
        <p className="shopping-count">
          <strong>{done}</strong> of {run.total} done
        </p>
        <div
          className="shopping-bar"
          role="progressbar"
          aria-label="Items Dolly has finished"
          aria-valuemin={0}
          aria-valuemax={run.total}
          aria-valuenow={done}
        >
          <span style={{ width: `${run.total ? (done / run.total) * 100 : 0}%` }} />
        </div>
        {run.shopping.length > 0 && (
          <p className="shopping-looking">Looking for: {run.shopping.join(', ')}</p>
        )}
      </div>

      <RecentFinds title="Just added" recent={run.recent} />

      <p className="shopping-leave">
        You can leave this page: Dolly keeps shopping, and everything she finds goes straight onto
        your <Link to="/items">Shared List</Link>.
      </p>
    </>
  )
}

function DoneShopping({ run, move }) {
  const total = Number(run.total_cost)
  const missed = run.missed
  return (
    <>
      <h1 className="wizard-title">Dolly’s done shopping!</h1>
      <p className="wizard-lead">
        She found real products for <strong>{run.found} of {run.total}</strong> things {move.name} needs
        {total > 0 && (
          <>, adding up to about <strong>{formatMoney(total)}</strong></>
        )}
        . Everything’s on your Shared List.
      </p>

      <ShoppingScene found={run.found} done />

      <RecentFinds title="Her last few finds" recent={run.recent} />

      {missed.length > 0 && (
        <p className="shopping-missed">
          She couldn’t find a good match for {missed.length === 1 ? 'one thing' : `${missed.length} things`}:{' '}
          {missed.slice(0, MISSED_SHOWN).join(', ')}
          {missed.length > MISSED_SHOWN && `, and ${missed.length - MISSED_SHOWN} more`}.{' '}
          {missed.length === 1 ? 'It’s' : 'They’re'} on your list without a store link, so you can shop for{' '}
          {missed.length === 1 ? 'it' : 'them'} yourself or ask Dolly in the chat.
        </p>
      )}

      <div className="wizard-actions">
        <Link to="/items" className="btn btn-primary btn-large">
          See Your Shared List
          <Icon name="chevronRight" size={18} />
        </Link>
        <Link to="/assistant" className="btn btn-ghost btn-large">Chat with Dolly</Link>
      </div>
    </>
  )
}

function NotShopping({ move }) {
  return (
    <>
      <h1 className="wizard-title">Dolly isn’t shopping for {move.name}</h1>
      <p className="wizard-lead">
        She shops for a group’s whole list when it’s made with her help. You can still ask her to find
        things for you in the chat.
      </p>
      <div className="wizard-actions">
        <Link to="/assistant" className="btn btn-primary btn-large">Chat with Dolly</Link>
        <Link to="/items" className="btn btn-ghost btn-large">See Your Shared List</Link>
      </div>
    </>
  )
}

// The last few items she finished, newest first.
function RecentFinds({ title, recent }) {
  if (recent.length === 0) return null
  return (
    <div className="recent-finds">
      <h2 className="recent-finds-title">{title}</h2>
      <ul>
        {recent.map((find) => (
          <li key={find.answer_id} className="recent-find">
            <FindPicture find={find} />
            <span className="recent-find-text">
              <span className="recent-find-name">
                {find.name}
                {find.quantity > 1 && <span className="muted"> ×{find.quantity}</span>}
              </span>
              <span className="recent-find-detail">
                {find.status === 'found'
                  ? [find.product_retailer, find.est_cost !== null && formatMoney(Number(find.est_cost))]
                      .filter(Boolean)
                      .join(' · ')
                  : 'No good match: added without a product'}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function FindPicture({ find }) {
  const [failed, setFailed] = useState(false)
  if (!find.image_url || failed) {
    return (
      <span className={find.status === 'found' ? 'recent-find-picture' : 'recent-find-picture is-missed'}>
        <Icon name={find.status === 'found' ? 'bagSparkle' : 'box'} size={20} />
      </span>
    )
  }
  return (
    <span className="recent-find-picture">
      {/* Some stores refuse pictures requested from other sites */}
      <img src={find.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    </span>
  )
}

// Dolly wheeling her dolly down a store aisle. Every time she finds
// something, another box drops onto her stack. Still when she's done (or
// when the system asks for less motion).
function ShoppingScene({ found, done = false }) {
  return (
    <div className={done ? 'shop-scene is-done' : 'shop-scene'} aria-hidden="true">
      <svg viewBox="0 0 320 160" focusable="false">
        <g className="shop-aisle">
          {[0, 160, 320].map((x) => (
            <Shelves key={x} x={x} />
          ))}
        </g>
        <line className="shop-floor" x1="0" y1="149.5" x2="320" y2="149.5" />
        <g className="shop-floor-marks">
          {Array.from({ length: 18 }, (_, i) => (
            <line key={i} x1={i * 20} y1="155" x2={i * 20 + 8} y2="155" />
          ))}
        </g>

        <g className="shop-dolly">
          <g className="shop-box">
            <rect x="116" y="100" width="56" height="36" rx="3" />
            <path d="M116 109H172M144 100v9" />
          </g>
          <g className="shop-box">
            <rect x="122" y="70" width="44" height="30" rx="3" />
            <path d="M122 78H166M144 70v8" />
          </g>
          <g className="shop-box shop-box-mt">
            <rect x="128" y="46" width="32" height="24" rx="3" />
            <text x="144" y="62.5" textAnchor="middle">MT</text>
          </g>
          {/* Keyed by the count, so each find replays the drop */}
          {found > 0 && !done && (
            <g key={found} className="shop-drop">
              <rect x="134" y="32" width="20" height="14" rx="2" />
              <path d="M134 37H154" />
            </g>
          )}
          <path className="shop-frame" d="M98 30H110V136H178" />
          <g className="shop-wheel">
            <circle cx="112" cy="141" r="8" />
            <path d="M112 134v14M105 141h14" />
          </g>
        </g>

        {done && (
          <g className="shop-done">
            <circle cx="184" cy="42" r="15" />
            <path d="m177 42.5 5 5 9-10" />
          </g>
        )}
      </svg>
    </div>
  )
}

// One stretch of store shelves, 160 wide, starting at x. The aisle repeats it.
function Shelves({ x }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <rect className="shop-shelf" x="6" y="12" width="148" height="128" rx="3" />
      <path className="shop-shelf-board" d="M6 56H154M6 100H154" />
      <rect className="shop-goods goods-a" x="16" y="34" width="16" height="22" rx="2" />
      <rect className="shop-goods goods-b" x="36" y="42" width="26" height="14" rx="2" />
      <rect className="shop-goods goods-c" x="66" y="28" width="12" height="28" rx="2" />
      <rect className="shop-goods goods-a" x="82" y="38" width="22" height="18" rx="2" />
      <rect className="shop-goods goods-b" x="108" y="30" width="18" height="26" rx="2" />
      <rect className="shop-goods goods-c" x="130" y="44" width="16" height="12" rx="2" />
      <rect className="shop-goods goods-b" x="14" y="80" width="24" height="20" rx="2" />
      <rect className="shop-goods goods-c" x="42" y="72" width="14" height="28" rx="2" />
      <rect className="shop-goods goods-a" x="60" y="84" width="30" height="16" rx="2" />
      <rect className="shop-goods goods-b" x="94" y="76" width="14" height="24" rx="2" />
      <rect className="shop-goods goods-a" x="112" y="70" width="18" height="30" rx="2" />
      <rect className="shop-goods goods-c" x="134" y="86" width="14" height="14" rx="2" />
      <rect className="shop-goods goods-a" x="14" y="114" width="40" height="26" rx="3" />
      <rect className="shop-goods goods-b" x="58" y="120" width="28" height="20" rx="3" />
      <rect className="shop-goods goods-c" x="90" y="110" width="22" height="30" rx="3" />
      <rect className="shop-goods goods-b" x="116" y="118" width="32" height="22" rx="3" />
    </g>
  )
}

// One line after another from `lines`, changing every few seconds.
function useRotatingLine(lines, every = 3200) {
  const [index, setIndex] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setIndex((i) => (i + 1) % lines.length), every)
    return () => clearInterval(timer)
  }, [lines, every])
  return lines[index]
}

export default DollyShopping
