import { useEffect, useId, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { Icon } from '../components/Icons.jsx'
import SurveyQuestion from '../components/SurveyQuestion.jsx'
import { api, clearToken } from '../api.js'
import { useApi } from '../hooks/useApi.js'
import { formatDate } from '../utils/format.js'
import {
  NEW_ANSWERS,
  activeQuestions,
  cardById,
  cardComplete,
  neededCount,
  priceTierLabel,
  stepAfter,
  surveyBody,
  surveyPath,
} from '../utils/survey.js'

// Creating a group, as a wizard: one card at a time, and what you pick on a
// card decides which card comes next. The number of cards depends on your
// answers, so there's no progress bar.
//
// The card you're on is saved in the browser history (location.state), so
// the browser's Back and Forward buttons move between cards too. Your answers
// so far go with it, so refreshing the page doesn't lose them.
//
// The cards:
//   details  the group's name and move-in date
//   start    from scratch (creates the group now), or with help:
//   ...      the survey's cards (utils/survey.js), which depend on the answers,
//            ending with sizes for what needs them
//   finish   add placeholder items for what you need, or have Dolly find real
//            ones
//   prices   add the placeholder items without prices or with estimated ones
//            (creates the group)
//   dolly    send Dolly shopping (creates the group, then shows her
//            shopping: DollyShopping.jsx). She can't be stopped once she
//            starts, so this card asks first.
// prices and dolly are skipped when nothing is needed: then finish creates
// the group with an empty list.
//
// Nothing is sent to the server until a group is created on start, finish,
// prices, or dolly.

const NAME_MAX = 100 // moves.name is VARCHAR(100)

// A new id for each time through the wizard. It travels with the answers, so
// the group made from them can be recognized later (see createdBefore).
function newWizardId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// The groups this tab made with the wizard, by wizard id. Going Back to a
// finished wizard then goes on to its group instead of showing the last card
// again, where a second click would make the group (or send Dolly) twice.
const CREATED_KEY = 'newGroupCreated:'

function createdBefore(wizardId) {
  try {
    return JSON.parse(sessionStorage.getItem(CREATED_KEY + wizardId))
  } catch {
    return null
  }
}

function rememberCreated(wizardId, result) {
  try {
    sessionStorage.setItem(CREATED_KEY + wizardId, JSON.stringify(result))
  } catch {
    // Not being able to remember is fine: it only guards the Back button.
  }
}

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

// The card to show. A card needs the answers before it, so one reached with
// some missing (e.g. Forward after changing an earlier answer) shows the
// first card that still needs answering instead. dollyEnabled: whether Dolly
// can shop for new groups (her card is only reachable then).
function resolveStep(wanted, answers, dollyEnabled) {
  if (!detailsDone(answers)) return 'details'
  if (wanted === 'details' || wanted === 'start') return wanted
  for (const id of surveyPath(answers)) {
    if (id === wanted) return id
    if (id === 'finish') break
    if (!cardComplete(cardById(id, answers), answers)) return id
  }
  // The cards after finish only make sense when something is needed.
  const reachable = wanted === 'prices' || (wanted === 'dolly' && dollyEnabled)
  return reachable && neededCount(answers) > 0 ? wanted : 'finish'
}

function NewGroup() {
  const { moves, selectMove, reloadMoves } = useOutletContext()
  const navigate = useNavigate()
  const location = useLocation()
  const [answers, setAnswers] = useState(() => ({
    ...NEW_ANSWERS,
    wizardId: newWizardId(),
    ...location.state?.answers,
  }))
  // Set when you came Back to a wizard that already made its group.
  const [madeBefore] = useState(() => createdBefore(answers.wizardId))
  const [creating, setCreating] = useState(null) // the button that's creating the group
  const [created, setCreated] = useState(null) // { moveId, itemsAdded, shopping }
  const [error, setError] = useState('')

  // Whether Dolly can shop for new groups (DOLLY_SHOPPER_ENABLED on the server).
  const shopper = useApi('/shopping/enabled')
  const dollyEnabled = shopper.data?.enabled === true

  const step = resolveStep(location.state?.step ?? 'details', answers, dollyEnabled)
  const card = cardById(step, answers)

  // Each new card starts at the top of the page.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [step])

  // Once the group list includes the new group, open it: on Dolly's
  // shopping page if she's shopping for it, or else on the Group page, where
  // the invite code is. (Going sooner would show the old group first.)
  useEffect(() => {
    if (!created || !moves.some((m) => m.move_id === created.moveId)) return
    if (created.shopping) {
      navigate('/group/shopping', { replace: true })
    } else {
      navigate('/group', { replace: true, state: { createdMoveId: created.moveId, itemsAdded: created.itemsAdded } })
    }
  }, [created, moves, navigate])

  function update(changes) {
    setAnswers((current) => ({ ...current, ...changes }))
  }

  function updateItems(changes) {
    setAnswers((current) => ({ ...current, items: { ...current.items, ...changes } }))
  }

  function updateQuantities(changes) {
    setAnswers((current) => ({ ...current, quantities: { ...current.quantities, ...changes } }))
  }

  function goTo(next) {
    setError('')
    navigate(location.pathname, { state: { step: next, answers } })
  }

  // Creates the group, with the survey's answers if there are any. This is
  // the only request the wizard makes. `button` names the one that was
  // pressed ('scratch', 'empty', 'plain', 'priced', or 'dolly'), to show it
  // working.
  async function create(button, survey) {
    if (creating) return
    setError('')
    setCreating(button)
    try {
      const group = await api('/moves', {
        method: 'POST',
        body: { name: answers.name.trim(), target_date: answers.targetDate, ...(survey && { survey }) },
      })
      const result = {
        moveId: group.move_id,
        itemsAdded: group.items_added ?? null,
        shopping: (group.shopping_tasks ?? 0) > 0,
      }
      rememberCreated(answers.wizardId, result)
      selectMove(group.move_id)
      reloadMoves()
      setCreated(result)
    } catch (err) {
      // Logged out in another tab, or the session ran out: log in again,
      // then come back here.
      if (err.status === 401) {
        clearToken()
        navigate('/login', { replace: true, state: { from: location.pathname } })
        return
      }
      setError(`Couldn't create your group: ${err.message}`)
      setCreating(null)
    }
  }

  if (madeBefore) {
    return <Navigate to={madeBefore.shopping ? '/group/shopping' : '/group'} replace />
  }

  return (
    <div className="wizard">
      {step === 'details' ? (
        <Link to="/group" className="wizard-back">
          <Icon name="chevronLeft" size={18} />
          Back
        </Link>
      ) : (
        <button type="button" className="wizard-back" onClick={() => navigate(-1)} disabled={Boolean(creating)}>
          <Icon name="chevronLeft" size={18} />
          Back
        </button>
      )}

      {/* Keyed by card, so each one eases in when it appears */}
      <section className="card wizard-card" key={step}>
        {step === 'details' && <DetailsCard answers={answers} onChange={update} onNext={() => goTo('start')} />}
        {step === 'start' && (
          <StartCard
            answers={answers}
            creating={creating}
            error={error}
            onScratch={() => create('scratch', null)}
            onHelp={() => goTo(surveyPath(answers)[0])}
          />
        )}
        {card && (
          <SurveyCard
            card={card}
            answers={answers}
            onChange={update}
            onItems={updateItems}
            onQuantities={updateQuantities}
            onNext={() => goTo(stepAfter(step, answers))}
          />
        )}
        {step === 'finish' && (
          <FinishCard
            answers={answers}
            creating={creating}
            error={error}
            onPlaceholders={() =>
              neededCount(answers) > 0 ? goTo('prices') : create('empty', surveyBody(answers, 'plain'))
            }
            dollyEnabled={dollyEnabled}
            onDolly={() => goTo('dolly')}
          />
        )}
        {step === 'prices' && (
          <PricesCard
            answers={answers}
            creating={creating}
            error={error}
            onPlain={() => create('plain', surveyBody(answers, 'plain'))}
            onPriced={() => create('priced', surveyBody(answers, 'estimated_prices'))}
          />
        )}
        {step === 'dolly' && (
          <DollyCard
            answers={answers}
            creating={creating}
            error={error}
            onStart={() => create('dolly', surveyBody(answers, 'dolly'))}
            onBack={() => navigate(-1)}
          />
        )}
      </section>
    </div>
  )
}

// Moves keyboard and screen reader focus to a card's question when it
// appears.
function useFocusOnMount() {
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
  }, [])
  return ref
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

// Second card: start empty, or take the survey for help filling the list.
function StartCard({ answers, creating, error, onScratch, onHelp }) {
  const headingRef = useFocusOnMount()
  return (
    <>
      <h1 className="wizard-title" ref={headingRef} tabIndex={-1}>How would you like to start?</h1>
      <p className="wizard-lead">
        Setting up <strong>{answers.name.trim()}</strong>, moving in {formatDate(answers.targetDate)}.
      </p>

      <div className="wizard-options">
        <BigChoice
          icon="box"
          title={creating === 'scratch' ? 'Creating Your Group…' : 'Create Group from Scratch'}
          text="Create an empty group with no items in it, and add everything your group will need to move yourself!"
          onClick={onScratch}
          disabled={Boolean(creating)}
          busy={creating === 'scratch'}
        />
        <BigChoice
          icon="clipboardSparkle"
          title="Create Group with Help"
          text="Take a survey about your move and start off with placeholder items based on your answers, or have Dolly fill your list with real items to buy for your move!"
          onClick={onHelp}
          disabled={Boolean(creating)}
        />
      </div>

      {error && <p className="form-error wizard-error" role="alert">{error}</p>}
    </>
  )
}

// A survey card: its questions, then Next once they're all answered.
function SurveyCard({ card, answers, onChange, onItems, onQuantities, onNext }) {
  const id = useId()
  const headingRef = useFocusOnMount()
  const ready = cardComplete(card, answers)

  function handleSubmit(event) {
    event.preventDefault()
    if (ready) onNext()
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <h1 className="wizard-title" id={`${id}-title`} ref={headingRef} tabIndex={-1}>{card.title}</h1>
      {card.lead && <p className="wizard-lead">{card.lead}</p>}

      <div className="survey-questions">
        {activeQuestions(card, answers).map((question) => (
          <SurveyQuestion
            key={question.key}
            question={question}
            answers={answers}
            onChange={onChange}
            onItems={onItems}
            onQuantities={onQuantities}
            titleId={`${id}-title`}
          />
        ))}
      </div>

      <button type="submit" className="btn btn-primary btn-large wizard-next survey-next" disabled={!ready}>
        Next
        <Icon name="chevronRight" size={18} />
      </button>
    </form>
  )
}

// After the survey: fill the list with placeholder items, or have Dolly find
// real ones.
function FinishCard({ answers, creating, error, dollyEnabled, onPlaceholders, onDolly }) {
  const headingRef = useFocusOnMount()
  const needed = neededCount(answers)
  return (
    <>
      <h1 className="wizard-title" ref={headingRef} tabIndex={-1}>How should we fill your list?</h1>
      <p className="wizard-lead">
        {needed === 0 ? (
          <>You already have everything we asked about for <strong>{answers.name.trim()}</strong>.</>
        ) : (
          <>
            You need <strong>{needed} {needed === 1 ? 'thing' : 'things'}</strong> for{' '}
            <strong>{answers.name.trim()}</strong>.
          </>
        )}
      </p>

      <div className="wizard-options">
        <BigChoice
          icon="boxes"
          title={creating === 'empty' ? 'Creating Your Group…' : 'Add Placeholder Items'}
          text={
            needed === 0
              ? 'Create your group with an empty list. You can add anything you think of later.'
              : 'Fill your list with placeholder items for everything you need, to swap for real products as you shop. You can change anything later.'
          }
          onClick={onPlaceholders}
          disabled={Boolean(creating)}
          busy={creating === 'empty'}
        />
        {/* Off on the server (DOLLY_SHOPPER_ENABLED): shown, but not available */}
        <BigChoice
          icon="bagSparkle"
          title="Have Dolly Find Real Items"
          text={
            dollyEnabled && needed === 0
              ? 'You already have everything, so there’s nothing for Dolly to shop for.'
              : 'Dolly shops real stores for everything you need and adds actual products to your list, with prices and links.'
          }
          badge={dollyEnabled ? null : 'Coming Soon'}
          onClick={onDolly}
          disabled={!dollyEnabled || Boolean(creating) || needed === 0}
        />
      </div>

      {error && <p className="form-error wizard-error" role="alert">{error}</p>}
    </>
  )
}

// Last card: add the placeholder items without prices, or with estimated ones
// for the price range picked in the survey. Either one creates the group.
function PricesCard({ answers, creating, error, onPlain, onPriced }) {
  const headingRef = useFocusOnMount()
  const needed = neededCount(answers)
  const tier = priceTierLabel(answers).toLowerCase()
  return (
    <>
      <h1 className="wizard-title" ref={headingRef} tabIndex={-1}>Should we add estimated prices?</h1>
      <p className="wizard-lead">
        Adding <strong>{needed} placeholder {needed === 1 ? 'item' : 'items'}</strong> to{' '}
        <strong>{answers.name.trim()}</strong>. You can add or change any price on your list later.
      </p>

      <div className="wizard-options">
        <BigChoice
          icon="checklist"
          title={creating === 'plain' ? 'Adding Your Items…' : 'Add Items without Prices'}
          text="Your placeholder items go on the list with no prices, so you can fill in what things actually cost as you shop."
          onClick={onPlain}
          disabled={Boolean(creating)}
          busy={creating === 'plain'}
        />
        <BigChoice
          icon="money"
          title={creating === 'priced' ? 'Adding Your Items…' : 'Add Items with Estimated Prices'}
          text={`Each placeholder item starts with a rough ${tier} price to help you plan. These are estimates from when Move Together was created, so consider updating them with the real prices you find.`}
          onClick={onPriced}
          disabled={Boolean(creating)}
          busy={creating === 'priced'}
        />
      </div>

      {error && <p className="form-error wizard-error" role="alert">{error}</p>}
    </>
  )
}

// Before Dolly starts: what she'll do, and that she can't be stopped once
// she starts. Starting creates the group and sends her shopping.
function DollyCard({ answers, creating, error, onStart, onBack }) {
  const headingRef = useFocusOnMount()
  const needed = neededCount(answers)
  const range = priceTierLabel(answers).toLowerCase()
  const starting = creating === 'dolly'
  return (
    <>
      <h1 className="wizard-title" ref={headingRef} tabIndex={-1}>Send Dolly shopping?</h1>
      <p className="wizard-lead">
        She’ll find real products for <strong>{answers.name.trim()}</strong> and put them on your Shared List.
      </p>

      <ul className="dolly-plan">
        <li>
          <span className="dolly-plan-icon"><Icon name="bagSparkle" size={22} /></span>
          <span>
            Shops real stores for the <strong>{needed} {needed === 1 ? 'thing' : 'things'}</strong> you need, keeping
            your {range} price range in mind.
          </span>
        </li>
        <li>
          <span className="dolly-plan-icon"><Icon name="boxes" size={22} /></span>
          <span>Works out how many to get for the amounts you picked, so a 4-pack counts as 4.</span>
        </li>
        <li>
          <span className="dolly-plan-icon"><Icon name="checklist" size={22} /></span>
          <span>Adds each one to your Shared List as soon as she finds it, with its price and a link to the store.</span>
        </li>
        <li>
          <span className="dolly-plan-icon"><Icon name="money" size={22} /></span>
          <span>
            Adds things that are on sale at their sale price. Sales can end after she adds them, so a price may be
            higher by the time you buy.
          </span>
        </li>
        <li>
          <span className="dolly-plan-icon"><Icon name="storeOff" size={22} /></span>
          <span>Can’t shop at every online store: some, like Amazon, don’t let AI assistants browse them.</span>
        </li>
        <li>
          <span className="dolly-plan-icon"><Icon name="usFlag" size={22} /></span>
          <span>Shops at US stores only. She can’t shop in other countries yet.</span>
        </li>
      </ul>

      <p className="wizard-notice">
        <Icon name="clock" size={20} />
        <span>
          This takes a few minutes. <strong>Once Dolly starts, she can’t be stopped</strong>, but you can leave the
          page: she’ll keep shopping, and everything she finds will be on your list.
        </span>
      </p>

      <div className="wizard-actions">
        <button
          type="button"
          className="btn btn-primary btn-large"
          onClick={onStart}
          disabled={Boolean(creating)}
          aria-busy={starting || undefined}
        >
          <Icon name="bagSparkle" size={20} />
          {starting ? 'Starting…' : 'Start Shopping'}
        </button>
        <button type="button" className="btn btn-ghost btn-large" onClick={onBack} disabled={Boolean(creating)}>
          Go Back
        </button>
      </div>

      {error && <p className="form-error wizard-error" role="alert">{error}</p>}
    </>
  )
}

// A big choice card: icon, title, and a sentence about it.
function BigChoice({ icon, title, text, badge, onClick, disabled = false, busy = false }) {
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
