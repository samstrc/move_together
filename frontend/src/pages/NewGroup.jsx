import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { Icon } from '../components/Icons.jsx'
import { api, clearToken } from '../api.js'
import { formatDate } from '../utils/format.js'

// Creating a group, as a wizard: one card at a time, and what you pick on a
// card decides which card comes next. The number of cards depends on your
// answers, so there's no progress bar.
//
// The card you're on is saved in the browser history (location.state), so
// the browser's Back and Forward buttons move between cards too. Your answers
// so far go with it, so refreshing the page doesn't lose them.
//
// The cards so far:
//   details  the group's name and move-in date       -> start
//   start    from scratch (creates the group now), or with help (coming soon)
const STEPS = ['details', 'start']

const NAME_MAX = 100 // moves.name is VARCHAR(100)

// Today as YYYY-MM-DD in local time, the same format a date box gives back.
function today() {
  return new Date().toLocaleDateString('en-CA')
}

// What's wrong with an answer, or '' if the database will accept it.
function nameProblem(name) {
  const trimmed = name.trim()
  if (!trimmed) return 'Give your group a name.'
  // Count characters the way the database does (an emoji is one).
  if ([...trimmed].length > NAME_MAX) return `Keep it to ${NAME_MAX} characters or fewer.`
  return ''
}

function dateProblem(value) {
  // A date box reports '' while the date is only partly typed in.
  if (!value) return "Pick the date you're moving in."
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  const date = match && new Date(Date.UTC(match[1], match[2] - 1, match[3]))
  if (!date || date.getUTCMonth() !== match[2] - 1 || date.getUTCDate() !== Number(match[3])) {
    return 'Enter a real date.'
  }
  if (value < today()) return 'Pick today or a later date.'
  return ''
}

function detailsDone(answers) {
  return !nameProblem(answers.name) && !dateProblem(answers.targetDate)
}

function NewGroup() {
  const { moves, selectMove, reloadMoves } = useOutletContext()
  const navigate = useNavigate()
  const location = useLocation()
  const [answers, setAnswers] = useState(() => ({ name: '', targetDate: '', ...location.state?.answers }))
  const [creating, setCreating] = useState(false)
  const [createdId, setCreatedId] = useState(null)
  const [error, setError] = useState('')

  // A card that builds on earlier answers needs them, or it's back to the
  // first card (e.g. Forward after clearing the name).
  const wanted = STEPS.includes(location.state?.step) ? location.state.step : 'details'
  const step = wanted === 'details' || detailsDone(answers) ? wanted : 'details'

  // Each new card starts at the top of the page.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [step])

  // Once the group list includes the new group, open it on the Group page,
  // where the invite code is. (Going sooner would show the old group first.)
  useEffect(() => {
    if (createdId !== null && moves.some((m) => m.move_id === createdId)) {
      navigate('/group', { replace: true, state: { createdMoveId: createdId } })
    }
  }, [createdId, moves, navigate])

  function update(changes) {
    setAnswers((current) => ({ ...current, ...changes }))
  }

  function goTo(next) {
    setError('')
    navigate(location.pathname, { state: { step: next, answers } })
  }

  async function createFromScratch() {
    if (creating) return
    setError('')
    setCreating(true)
    try {
      const created = await api('/moves', {
        method: 'POST',
        body: { name: answers.name.trim(), target_date: answers.targetDate },
      })
      selectMove(created.move_id)
      reloadMoves()
      setCreatedId(created.move_id)
    } catch (err) {
      // Logged out in another tab, or the session ran out: log in again,
      // then come back here.
      if (err.status === 401) {
        clearToken()
        navigate('/login', { replace: true, state: { from: location.pathname } })
        return
      }
      setError(`Couldn't create your group: ${err.message}`)
      setCreating(false)
    }
  }

  return (
    <div className="wizard">
      {step === 'details' ? (
        <Link to="/group" className="wizard-back">
          <Icon name="chevronLeft" size={18} />
          Back
        </Link>
      ) : (
        <button type="button" className="wizard-back" onClick={() => navigate(-1)} disabled={creating}>
          <Icon name="chevronLeft" size={18} />
          Back
        </button>
      )}

      {/* Keyed by card, so each one eases in when it appears */}
      <section className="card wizard-card" key={step}>
        {step === 'details' && <DetailsCard answers={answers} onChange={update} onNext={() => goTo('start')} />}
        {step === 'start' && (
          <StartCard answers={answers} creating={creating} error={error} onScratch={createFromScratch} />
        )}
      </section>
    </div>
  )
}

// First card: what the group is called and when it moves in. Next stays off
// until both answers are ones the database will accept.
function DetailsCard({ answers, onChange, onNext }) {
  const id = useId()
  const [touched, setTouched] = useState({ name: false, date: false })
  const nameError = nameProblem(answers.name)
  const dateError = dateProblem(answers.targetDate)
  // Problems show once you've left the box, or as soon as something you've
  // typed or picked won't work (e.g. a date in the past).
  const showNameError = Boolean(nameError) && (touched.name || answers.name !== '')
  const showDateError = Boolean(dateError) && (touched.date || answers.targetDate !== '')
  const ready = !nameError && !dateError

  function handleSubmit(event) {
    event.preventDefault()
    if (ready) onNext()
    else setTouched({ name: true, date: true })
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <span className="box-label">New group</span>
      <h1 className="visually-hidden">Create a group</h1>

      <div className="field wizard-question">
        <label htmlFor={`${id}-name`}>What would you like to call your group?</label>
        <input
          id={`${id}-name`}
          value={answers.name}
          onChange={(e) => onChange({ name: e.target.value })}
          onBlur={() => setTouched((t) => ({ ...t, name: true }))}
          placeholder="e.g. Our First Apartment"
          maxLength={NAME_MAX}
          autoComplete="off"
          autoFocus
          required
          aria-invalid={showNameError}
          aria-describedby={showNameError ? `${id}-name-error` : undefined}
        />
        {showNameError && <p className="field-error" id={`${id}-name-error`}>{nameError}</p>}
      </div>

      <div className="field wizard-question">
        <label htmlFor={`${id}-date`}>When will your group be moving in?</label>
        <input
          id={`${id}-date`}
          type="date"
          value={answers.targetDate}
          onChange={(e) => onChange({ targetDate: e.target.value })}
          onBlur={() => setTouched((t) => ({ ...t, date: true }))}
          min={today()}
          max="9999-12-31"
          required
          aria-invalid={showDateError}
          aria-describedby={showDateError ? `${id}-date-error` : undefined}
        />
        {showDateError && <p className="field-error" id={`${id}-date-error`}>{dateError}</p>}
      </div>

      <button type="submit" className="btn btn-primary btn-large wizard-next" disabled={!ready}>
        Next
        <Icon name="chevronRight" size={18} />
      </button>
    </form>
  )
}

// Second card: start empty, or get help filling the list (coming later).
function StartCard({ answers, creating, error, onScratch }) {
  const headingRef = useRef(null)

  // Screen readers and keyboards start on the new question.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <>
      <span className="box-label">New group</span>
      <h1 className="wizard-title" ref={headingRef} tabIndex={-1}>How would you like to start?</h1>
      <p className="wizard-lead">
        Setting up <strong>{answers.name.trim()}</strong>, moving in {formatDate(answers.targetDate)}.
      </p>

      <div className="wizard-options">
        <StartOption
          icon="box"
          title={creating ? 'Creating your group…' : 'Create Group from Scratch'}
          text="Create an empty group with no items in it, and add everything your group will need to move yourself!"
          onClick={onScratch}
          disabled={creating}
          busy={creating}
        />
        {/* Not ready yet: the survey and Dolly's help come later */}
        <StartOption
          icon="clipboardSparkle"
          title="Create Group with Help"
          text="Take a survey about your move and start off with generic preset items based on your answers, or have Dolly fill your list with real items to buy for your move!"
          badge="Coming soon"
          disabled
        />
      </div>

      {error && <p className="form-error wizard-error" role="alert">{error}</p>}
    </>
  )
}

// A big square choice: icon, title, and a sentence about it.
function StartOption({ icon, title, text, badge, onClick, disabled = false, busy = false }) {
  const id = useId()
  return (
    <button
      type="button"
      className={busy ? 'wizard-option is-busy' : 'wizard-option'}
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-labelledby={badge ? `${id}-title ${id}-badge` : `${id}-title`}
      aria-describedby={`${id}-text`}
    >
      <span className="wizard-option-icon">
        <Icon name={icon} size={30} />
      </span>
      <span className="wizard-option-title" id={`${id}-title`}>{title}</span>
      <span className="wizard-option-text" id={`${id}-text`}>{text}</span>
      {badge && <span className="box-label" id={`${id}-badge`}>{badge}</span>}
    </button>
  )
}

export default NewGroup
