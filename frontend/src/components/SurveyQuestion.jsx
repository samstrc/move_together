import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import {
  ITEM_ANSWERS,
  MAX_OTHER_PETS,
  PET_NAME_MAX,
  QUANTITY_MAX,
  YES_NO,
  activeItems,
  itemQuantity,
  otherPetProblem,
  suggestedQuantity,
  validQuantity,
} from '../utils/survey.js'

// Anything but a letter (in any alphabet) or a space: kept out of pets'
// names (see PetKindInput).
const NOT_LETTERS = /[^\p{L} ]/u
const NOT_LETTERS_ALL = /[^\p{L} ]/gu

// Pasted text with only its letters and single spaces left: symbols between
// words become a space, and any at the ends go ("Guinea-pig (2)!" -> "Guinea pig").
function lettersOnly(text) {
  return text.replace(/[^\p{L} ]+/gu, ' ').replace(/ {2,}/g, ' ').trim()
}

// One question on a new-group survey card (see utils/survey.js for the
// questions). onChange({ key: value }) updates answers; onItems({ key:
// answer, ... }) updates item answers, and onQuantities({ key: number })
// how many of an item you need. titleId is the card's heading, for
// questions that have no label of their own.
function SurveyQuestion({ question, answers, onChange, onItems, onQuantities, titleId }) {
  switch (question.type) {
    case 'count':
      return <CountQuestion question={question} value={answers[question.key]} onChange={onChange} />
    case 'yesNo':
      return <YesNoQuestion question={question} value={answers[question.key]} onChange={onChange} />
    case 'pets':
      return <PetsQuestion question={question} answers={answers} onChange={onChange} />
    case 'pick':
      return <PickQuestion question={question} value={answers[question.key]} onChange={onChange} />
    case 'choice':
      return <ChoiceQuestion question={question} value={answers[question.key]} onChange={onChange} labelledBy={titleId} />
    case 'items':
      return (
        <ItemsQuestion
          question={question}
          answers={answers}
          onItems={onItems}
          onQuantities={onQuantities}
          labelledBy={titleId}
        />
      )
    default:
      return null
  }
}

// Pill buttons that work like radio buttons (arrow keys move between them).
// selectedContent, if given, shows on the picked pill in place of its text
// (e.g. how many you need, on Need It). It sits on top of the text, which
// stays there unseen, so the pill keeps its size.
export function Segmented({ name, value, options, onChange, labelledBy, selectedContent }) {
  const id = useId()
  return (
    <div className="segmented" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((option, index) => {
        const picked = value === option.value
        const covered = picked && selectedContent != null
        return (
          <div
            key={String(option.value)}
            className={`segment tone-${option.tone ?? 'plain'}${covered ? ' is-covered' : ''}`}
          >
            <input
              type="radio"
              id={`${id}-${index}`}
              name={name}
              checked={picked}
              onChange={() => onChange(option.value)}
            />
            <label htmlFor={`${id}-${index}`}>{option.label}</label>
            {covered && <div className="segment-content">{selectedContent}</div>}
          </div>
        )
      })}
    </div>
  )
}

// A number with - and + buttons, e.g. how many people.
function CountQuestion({ question, value, onChange }) {
  const id = useId()
  const { key, min, max } = question
  const valid = Number.isInteger(value) && value >= min && value <= max
  const current = valid ? value : min
  const set = (next) => onChange({ [key]: next })

  return (
    <div className="survey-question">
      <label className="question-label" htmlFor={id}>{question.label}</label>
      {question.hint && <p className="question-hint" id={`${id}-hint`}>{question.hint}</p>}
      <div className="stepper">
        <button
          type="button"
          className="stepper-btn"
          onClick={() => set(Math.max(min, current - 1))}
          disabled={valid && value <= min}
          aria-label="Fewer"
          aria-controls={id}
        >
          <Icon name="minus" size={18} />
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))}
          aria-describedby={question.hint ? `${id}-hint` : undefined}
          aria-invalid={!valid}
        />
        <button
          type="button"
          className="stepper-btn"
          onClick={() => set(Math.min(max, valid ? value + 1 : min))}
          disabled={valid && value >= max}
          aria-label="More"
          aria-controls={id}
        >
          <Icon name="plus" size={18} />
        </button>
      </div>
      {!valid && value !== '' && (
        <p className="field-error" role="alert">Pick a whole number from {min} to {max}.</p>
      )}
    </div>
  )
}

function YesNoQuestion({ question, value, onChange }) {
  const id = useId()
  return (
    <div className="survey-question answer-row">
      <span className="question-label" id={id}>{question.label}</span>
      <Segmented name={id} value={value} options={YES_NO} onChange={(v) => onChange({ [question.key]: v })} labelledBy={id} />
    </div>
  )
}

// Which kinds of pets: Dog and Cat, plus "Other". Checking Other opens a box
// in its chip for what kind of pet it is ("Other: hamster"), and puts a new
// Other next to it, up to MAX_OTHER_PETS. Each named one gets its own card.
function PetsQuestion({ question, answers, onChange }) {
  const id = useId()
  const values = answers[question.key]
  const others = answers.otherPets
  const [typingIn, setTypingIn] = useState(null) // the Other just checked
  const problem = otherPetProblem(answers)

  function toggle(value) {
    const next = values.includes(value) ? values.filter((v) => v !== value) : [...values, value]
    onChange({ [question.key]: next })
  }

  function addOther() {
    const petId = Math.max(0, ...others.map((pet) => pet.id)) + 1
    onChange({ otherPets: [...others, { id: petId, name: '' }] })
    setTypingIn(petId)
  }

  function removeOther(petId) {
    onChange({ otherPets: others.filter((pet) => pet.id !== petId) })
  }

  function rename(petId, name) {
    onChange({ otherPets: others.map((pet) => (pet.id === petId ? { ...pet, name } : pet)) })
  }

  return (
    <div className="survey-question">
      <span className="question-label" id={id}>{question.label}</span>
      <div className="choice-chips" role="group" aria-labelledby={id}>
        {question.options.map((option) => {
          const on = values.includes(option.value)
          return (
            <label key={option.value} className={on ? 'chip choice-chip is-on' : 'chip choice-chip'}>
              <input type="checkbox" checked={on} onChange={() => toggle(option.value)} />
              {on && <Icon name="check" size={16} />}
              {option.label}
            </label>
          )
        })}
        {others.map((pet, index) => (
          <div key={pet.id} className="chip choice-chip is-on other-chip">
            <label>
              <input type="checkbox" checked onChange={() => removeOther(pet.id)} />
              <Icon name="check" size={16} />
              Other:
            </label>
            <PetKindInput
              value={pet.name}
              onChange={(name) => rename(pet.id, name)}
              placeholder="kind of pet"
              autoComplete="off"
              // Just opened: ready to type in
              autoFocus={pet.id === typingIn}
              aria-label={`What kind of pet is other pet ${index + 1}?`}
              aria-invalid={!pet.name.trim() || undefined}
            />
          </div>
        ))}
        {others.length < MAX_OTHER_PETS && (
          <label className="chip choice-chip">
            <input type="checkbox" checked={false} onChange={addOther} />
            Other
          </label>
        )}
      </div>
      {problem === 'unnamed' && (
        <p className="question-hint">Say what kind of pet each Other is, or uncheck it.</p>
      )}
      {problem === 'repeated' && <p className="field-error" role="alert">Give each pet a different name.</p>}
    </div>
  )
}

// The box in an "Other" chip for what kind of pet it is. A kind of pet is
// only letters and spaces, so nothing else gets in: a typed number or symbol
// is stopped before it reaches the box (the browser's own beforeinput event,
// which every way of typing goes through, so the cursor doesn't move), and
// pasted text goes in with only its letters and spaces. Changes come back
// through onChange(name).
function PetKindInput({ value, onChange, ...props }) {
  const ref = useRef(null)

  useEffect(() => {
    const input = ref.current
    function keepToLetters(event) {
      const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? ''
      if (!NOT_LETTERS.test(text)) return
      event.preventDefault()
      const kept = text.length > 1 ? lettersOnly(text) : '' // one typed symbol: just stop it
      if (kept) {
        // The rest of what was pasted, at the cursor, then tell React.
        input.setRangeText(kept, input.selectionStart, input.selectionEnd, 'end')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }
    input.addEventListener('beforeinput', keepToLetters)
    return () => input.removeEventListener('beforeinput', keepToLetters)
  }, [])

  return (
    <input
      ref={ref}
      type="text"
      className="other-chip-input"
      value={value}
      // Anything that still slips through (e.g. autofill) is dropped here.
      onChange={(e) => onChange(e.target.value.replace(NOT_LETTERS_ALL, '').slice(0, PET_NAME_MAX))}
      maxLength={PET_NAME_MAX}
      {...props}
    />
  )
}

// Pick one of a few short options, as chips, e.g. a size.
function PickQuestion({ question, value, onChange }) {
  const id = useId()
  return (
    <div className="survey-question">
      <span className="question-label" id={id}>{question.label}</span>
      {question.hint && <p className="question-hint">{question.hint}</p>}
      <div className="choice-chips" role="radiogroup" aria-labelledby={id}>
        {question.options.map((option) => {
          const on = value === option.value
          return (
            <label key={option.value} className={on ? 'chip choice-chip is-on' : 'chip choice-chip'}>
              <input
                type="radio"
                name={id}
                checked={on}
                onChange={() => onChange({ [question.key]: option.value })}
              />
              {on && <Icon name="check" size={16} />}
              {option.label}
            </label>
          )
        })}
      </div>
    </div>
  )
}

// Pick one of a few described options, e.g. the price range.
function ChoiceQuestion({ question, value, onChange, labelledBy }) {
  const id = useId()
  return (
    <div className="tier-options" role="radiogroup" aria-labelledby={labelledBy}>
      {question.options.map((option) => (
        <label key={option.value} className="tier-option">
          <input
            type="radio"
            name={id}
            checked={value === option.value}
            onChange={() => onChange({ [question.key]: option.value })}
          />
          <span className="tier-mark" aria-hidden="true">{option.mark}</span>
          <span className="tier-title">{option.label}</span>
          <span className="tier-text">{option.text}</span>
        </label>
      ))}
    </div>
  )
}

// A list of items, each answered Have It / Need It / Don't Use, plus a way
// to answer all the ones left at once. Picking Need It turns its pill into a
// number box for how many, starting at the survey's suggestion.
function ItemsQuestion({ question, answers, onItems, onQuantities, labelledBy }) {
  const id = useId()
  const items = activeItems(question, answers)
  const left = items.filter((item) => !answers.items[item.key])

  return (
    <>
      <ul className="item-answers" aria-labelledby={labelledBy}>
        {items.map((item) => (
          <li key={item.key} className="item-row">
            <span className="answer-name" id={`${id}-${item.key}`}>{item.label}</span>
            <Segmented
              name={`${id}-${item.key}`}
              value={answers.items[item.key]}
              options={ITEM_ANSWERS}
              onChange={(answer) => onItems({ [item.key]: answer })}
              labelledBy={`${id}-${item.key}`}
              selectedContent={
                answers.items[item.key] === 'need' ? (
                  <QuantityStepper item={item} answers={answers} onQuantities={onQuantities} />
                ) : null
              }
            />
          </li>
        ))}
      </ul>
      {left.length > 0 && (
        <div className="answer-rest">
          <span>{left.length === items.length ? `Mark all ${left.length} as` : `Mark the ${left.length} left as`}</span>
          <div className="button-row">
            {ITEM_ANSWERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => onItems(Object.fromEntries(left.map((item) => [item.key, option.value])))}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

// How many of an item you need: - and + around a number, on the Need It
// pill.
function QuantityStepper({ item, answers, onQuantities }) {
  const value = itemQuantity(item, answers)
  const valid = validQuantity(value)
  // A number that works, for when the box has one that doesn't: the most
  // allowed if it's too big, or else the suggestion.
  const current = valid ? value : value > QUANTITY_MAX ? QUANTITY_MAX : suggestedQuantity(item, answers)
  const set = (next) => onQuantities({ [item.key]: next })

  // Leaving the box empty or out of range puts back a number that works.
  function handleBlur() {
    if (!valid) set(current)
  }

  return (
    <div className="pill-stepper">
      <button
        type="button"
        className="pill-step"
        onClick={() => set(Math.max(1, current - 1))}
        disabled={valid && value <= 1}
        aria-label={`Fewer: ${item.label}`}
      >
        <Icon name="minus" size={14} />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={QUANTITY_MAX}
        step={1}
        value={value}
        onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))}
        onBlur={handleBlur}
        aria-label={`How many: ${item.label}`}
        aria-invalid={!valid}
      />
      <button
        type="button"
        className="pill-step"
        onClick={() => set(Math.min(QUANTITY_MAX, current + 1))}
        disabled={valid && value >= QUANTITY_MAX}
        aria-label={`More: ${item.label}`}
      >
        <Icon name="plus" size={14} />
      </button>
    </div>
  )
}

export default SurveyQuestion
