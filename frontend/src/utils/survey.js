// The survey a new group takes after "Create Group with Help" (see
// NewGroup.jsx). It's a list of cards, each with questions. The answers
// decide which cards come next, and what goes on the list (as placeholder
// items, or real products Dolly finds).
//
// Item questions ask, for each item, whether the group has it, needs it, or
// doesn't use it, and for one it needs, how many. Each item's key must be a
// preset_key in preset_items (db/init.sql), which has the item's name on the
// list, its category, and its typical price. Nothing here is sent until the
// group is created: the answers go to POST /moves as `survey` (see
// surveyBody and backend/survey.py).
//
// Pets listed under "Other" each get a card of their own (otherPetCard), whose
// items are keyed `preset_key@pet id`, since every one of those pets is
// asked about the same presets.
//
// When adding questions: ask directly instead of assuming (some dorms have
// kitchens), only ask follow-ups once they apply (laundry supplies only with
// a washer and dryer), and leave out anything that wouldn't change the list.

export const ITEM_ANSWERS = [
  { value: 'have', label: 'Have It', tone: 'have' },
  { value: 'need', label: 'Need It', tone: 'need' },
  { value: 'dont_use', label: "Don't Use", tone: 'skip' },
]

export const YES_NO = [
  { value: true, label: 'Yes' },
  { value: false, label: 'No' },
]

// The most of one item the survey will add (the list itself has no limit).
export const QUANTITY_MAX = 99

// Everything the wizard asks, before any answers are given. The counts start
// at 1; the yes/no questions start unanswered.
export const NEW_ANSWERS = {
  name: '',
  targetDate: '',
  people: 1,
  pets: null,
  petTypes: [], // 'dog', 'cat'
  otherPets: [], // { id, name }: each checked "Other", with what kind of pet it is
  bedrooms: 1,
  bathrooms: 1,
  livingRoom: null,
  kitchen: null,
  dishwasher: null,
  laundry: null,
  priceTier: null,
  items: {}, // item key -> 'have' | 'need' | 'dont_use'
  quantities: {}, // item key -> how many, once you change it from the suggestion
  // Sizes (SIZE_QUESTIONS), asked only when something needed comes in them
  bedSize: null,
  couchSize: null,
  tableSize: null,
  deskSize: null,
  tvSize: null,
  rugSize: null,
  dresserSize: null,
  nightstandSize: null,
  deskChairSize: null,
  diningChairSize: null,
  coffeeTableSize: null,
  bookshelfSize: null,
}

// Pets listed under "Other": up to this many.
export const MAX_OTHER_PETS = 3
export const PET_NAME_MAX = 40 // move_survey_pets.kind is VARCHAR(40)

const ITEMS_LEAD =
  'For each one: do you have it, need it, or not use it? Even if you won’t be bringing an item with you, if the ' +
  'place you’re moving into has that item, mark that you have it. If you need it, pick how many.'

const hasBathroom = (a) => a.bathrooms > 0
const hasPet = (kind) => (a) => a.pets === true && a.petTypes.includes(kind)

// "guinea pig" -> "Guinea Pig", the way the database names a pet's items
// (initcap in the survey_answer_items view).
function titleCase(text) {
  return text.toLowerCase().replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase())
}

// How many of an item to suggest: some for the whole group, or some for each
// person, bedroom, or bathroom. Items without one suggest 1 for the group.
const forGroup = (n) => ({ n, per: 'group' })
const perPerson = (n) => ({ n, per: 'person' })
const perBedroom = (n) => ({ n, per: 'bedroom' })
const perBathroom = (n) => ({ n, per: 'bathroom' })
const ONE = forGroup(1)

// [preset_key, what to call it, (optional) how many to suggest, (optional)
// when to ask about it]
function itemList(rows) {
  return {
    type: 'items',
    key: 'items',
    items: rows.map(([key, label, suggest = ONE, showIf]) => ({ key, label, suggest, showIf })),
  }
}

// Item cards: one question, the list of items.
function itemCard(id, title, rows, showIf) {
  return { id, title, lead: ITEMS_LEAD, showIf, questions: [itemList(rows)] }
}

// The size questions: each is asked when the group needs one of the items in
// `for` (the same items backend/survey.py's SIZED_ITEMS puts the size on).
// field is its column in move_surveys.
// A Small / Medium / Large question, each with about how big it is, e.g.
// "Medium (About 5 × 8 ft.)".
function sizeQuestion(key, field, presetKeys, label, [small, medium, large]) {
  return {
    key,
    field,
    for: presetKeys,
    label,
    options: [['small', `Small (${small})`], ['medium', `Medium (${medium})`], ['large', `Large (${large})`]],
  }
}

const SIZE_QUESTIONS = [
  {
    key: 'bedSize',
    field: 'bed_size',
    for: ['bed_frame', 'mattress', 'sheet_sets', 'comforter', 'mattress_bags'],
    label: 'What size are the beds?',
    hint: 'If they’re different sizes, pick the size most of them are.',
    options: [['twin', 'Twin'], ['twin_xl', 'Twin XL'], ['full', 'Full'], ['queen', 'Queen'], ['king', 'King'],
      ['cal_king', 'California King']],
  },
  // Furniture without standard sizes, like the area rug: medium is the usual
  // size, with a smaller and a bigger one.
  sizeQuestion('dresserSize', 'dresser_size', ['dresser'], 'What size dresser?',
    ['About 32 in. Wide', 'About 60 in. Wide', 'About 70 in. Wide']),
  sizeQuestion('nightstandSize', 'nightstand_size', ['nightstand'], 'What size nightstand?',
    ['About 18 in. Wide', 'About 22 in. Wide', 'About 28 in. Wide']),
  {
    key: 'deskSize',
    field: 'desk_size',
    for: ['desk'],
    label: 'What size desk?',
    options: [['compact', 'Compact (Under 40 in.)'], ['standard', 'Standard (40–55 in.)'],
      ['large', 'Large or L-Shaped']],
  },
  sizeQuestion('deskChairSize', 'desk_chair_size', ['desk_chair'], 'What size desk chair?',
    ['About 17 in. Seat', 'About 19 in. Seat', 'About 22 in. Seat']),
  {
    key: 'tableSize',
    field: 'table_size',
    for: ['dining_table'],
    label: 'How many people should the dining table seat?',
    options: [['seats_2', '2'], ['seats_4', '4'], ['seats_6', '6'], ['seats_8', '8 or More']],
  },
  sizeQuestion('diningChairSize', 'dining_chair_size', ['dining_chairs'], 'What size dining chairs?',
    ['About 16 in. Seat', 'About 18 in. Seat', 'About 22 in. Seat']),
  {
    key: 'couchSize',
    field: 'couch_size',
    for: ['couch'],
    label: 'What size couch?',
    options: [['loveseat', 'Loveseat (2 Seats)'], ['sofa', 'Sofa (3 Seats)'], ['sectional', 'Sectional']],
  },
  sizeQuestion('coffeeTableSize', 'coffee_table_size', ['coffee_table'], 'What size coffee table?',
    ['About 32 in. Long', 'About 48 in. Long', 'About 60 in. Long']),
  {
    key: 'tvSize',
    field: 'tv_size',
    for: ['tv', 'tv_stand'],
    label: 'What size is the TV?',
    options: [['small', '32 in. or Smaller'], ['medium', '40–43 in.'], ['large', '50–55 in.'],
      ['xlarge', '65 in. or Bigger']],
  },
  sizeQuestion('rugSize', 'rug_size', ['area_rug'], 'What size area rug?',
    ['About 4 × 6 ft.', 'About 5 × 8 ft.', 'About 8 × 10 ft.']),
  sizeQuestion('bookshelfSize', 'bookshelf_size', ['bookshelf'], 'What size bookshelf?',
    ['About 3 ft. Tall', 'About 6 ft. Tall', 'About 7 ft. Tall']),
]

export const SURVEY_CARDS = [
  {
    id: 'household',
    title: 'Who’s moving in?',
    questions: [
      { type: 'count', key: 'people', label: 'How many people will live there?', min: 1, max: 20 },
      { type: 'yesNo', key: 'pets', label: 'Will any pets live with you?' },
      {
        type: 'pets',
        key: 'petTypes',
        label: 'What kind?',
        options: [
          { value: 'dog', label: 'Dog' },
          { value: 'cat', label: 'Cat' },
        ],
        showIf: (a) => a.pets === true,
      },
    ],
  },
  {
    id: 'place',
    title: 'What’s the new place like?',
    questions: [
      {
        type: 'count',
        key: 'bedrooms',
        label: 'How many bedrooms will there be?',
        hint: 'Count every bedroom, including the one you’ll be sleeping in.',
        min: 1,
        max: 20,
      },
      {
        type: 'count',
        key: 'bathrooms',
        label: 'How many bathrooms will be just for your group?',
        hint: 'Use 0 if you’ll share bathrooms with people outside your group, like in a dorm.',
        min: 0,
        max: 10,
      },
      { type: 'yesNo', key: 'livingRoom', label: 'Will there be a living room or common area?' },
    ],
  },
  {
    id: 'access',
    title: 'What will you have access to?',
    questions: [
      { type: 'yesNo', key: 'kitchen', label: 'A Kitchen' },
      { type: 'yesNo', key: 'dishwasher', label: 'A Dishwasher', showIf: (a) => a.kitchen === true },
      { type: 'yesNo', key: 'laundry', label: 'A Washer and Dryer' },
    ],
  },
  // Asked before the items, so you know what the estimated prices are for.
  {
    id: 'price',
    title: 'What price range are you shopping in?',
    lead:
      'If you choose to add placeholder items with estimate prices based on your survey answers, we’ll factor this into those estimate prices. '
      + 'If you want Dolly to add real items to your list for you, Dolly will keep this choice in mind when shopping online.',
    questions: [
      {
        type: 'choice',
        key: 'priceTier',
        options: [
          { value: 'budget', mark: '$', label: 'Budget-Friendly', text: 'Simple, low-cost picks.' },
          { value: 'mid', mark: '$$', label: 'Mid-Range', text: 'Good quality at fair prices.' },
          { value: 'premium', mark: '$$$', label: 'Higher-End', text: 'Nicer things built to last.' },
        ],
      },
    ],
  },
  itemCard('bedroom', 'Beds and bedrooms…', [
    ['bed_frame', 'Bed Frame', perBedroom(1)],
    ['mattress', 'Mattress', perBedroom(1)],
    ['sheet_sets', 'Sheet Sets', perBedroom(1)],
    ['pillows', 'Pillows', perBedroom(2)],
    ['comforter', 'Comforter or Duvet', perBedroom(1)],
    ['dresser', 'Dresser', perBedroom(1)],
    ['nightstand', 'Nightstand', perBedroom(1)],
    ['desk', 'Desk', perPerson(1)],
    ['desk_chair', 'Desk Chair', perPerson(1)],
    ['hangers', 'Hangers (Packs of 20)', perPerson(1)],
    ['laundry_hamper', 'Laundry Hamper', perPerson(1)],
  ]),
  itemCard('bathroom', 'Bathroom and towels…', [
    ['bath_towels', 'Bath Towels', perPerson(2)],
    ['shower_caddy', 'Shower Caddy', perPerson(1)],
    ['hand_towels', 'Hand Towels', perBathroom(2), hasBathroom],
    ['shower_curtain', 'Shower Curtain, Liner, and Rings', perBathroom(1), hasBathroom],
    ['bath_mat', 'Bath Mat', perBathroom(1), hasBathroom],
    ['toilet_brush', 'Toilet Brush', perBathroom(1), hasBathroom],
    ['plunger', 'Plunger', perBathroom(1), hasBathroom],
    ['bathroom_trash_can', 'Bathroom Trash Can', perBathroom(1), hasBathroom],
    ['hand_soap', 'Hand Soap', perBathroom(1), hasBathroom],
    ['toilet_paper', 'Toilet Paper', ONE, hasBathroom],
  ]),
  itemCard('kitchen_appliances', 'Kitchen appliances…', [
    ['refrigerator', 'Refrigerator'],
    ['microwave', 'Microwave'],
    ['toaster', 'Toaster'],
    ['coffee_maker', 'Coffee Maker'],
    ['electric_kettle', 'Electric Kettle'],
  ], (a) => a.kitchen === true),
  itemCard('cooking', 'Cooking…', [
    ['pots_pans', 'Pots and Pans Set'],
    ['baking_sheets', 'Baking Sheets', forGroup(2)],
    ['cutting_board', 'Cutting Board'],
    ['knife_set', 'Kitchen Knife Set'],
    ['cooking_utensils', 'Cooking Utensil Set'],
    ['mixing_bowls', 'Mixing Bowl Set'],
    ['colander', 'Colander'],
    ['can_opener', 'Can Opener'],
    ['measuring_cups', 'Measuring Cups and Spoons'],
    ['oven_mitts', 'Oven Mitts'],
  ], (a) => a.kitchen === true),
  itemCard('dining', 'Dishes and dining…', [
    ['plates', 'Plates', perPerson(2)],
    ['bowls', 'Bowls', perPerson(2)],
    ['glasses', 'Drinking Glasses', perPerson(2)],
    ['mugs', 'Mugs', perPerson(1)],
    ['silverware', 'Silverware Place Settings', perPerson(1)],
    ['dining_table', 'Dining Table'],
    ['dining_chairs', 'Dining Chairs', perPerson(1)],
  ], (a) => a.kitchen === true),
  itemCard('kitchen_supplies', 'Kitchen supplies…', [
    ['dish_soap', 'Dish Soap'],
    ['sponges', 'Sponges'],
    ['dish_towels', 'Dish Towels'],
    ['dishwasher_detergent', 'Dishwasher Detergent', ONE, (a) => a.dishwasher === true],
    ['dish_rack', 'Dish Drying Rack', ONE, (a) => a.dishwasher === false],
    ['kitchen_trash_can', 'Kitchen Trash Can'],
    ['food_storage', 'Food Storage Containers'],
  ], (a) => a.kitchen === true),
  // No kitchen: the basics for eating in your room. Same items (and keys)
  // as the kitchen cards, so answers carry over if you change your mind.
  itemCard('food', 'Food and drinks…', [
    ['mini_fridge', 'Mini Fridge'],
    ['microwave', 'Microwave'],
    ['electric_kettle', 'Electric Kettle'],
    ['plates', 'Plates', perPerson(2)],
    ['bowls', 'Bowls', perPerson(2)],
    ['mugs', 'Mugs', perPerson(1)],
    ['silverware', 'Silverware Place Settings', perPerson(1)],
    ['dish_soap', 'Dish Soap'],
    ['sponges', 'Sponges'],
  ], (a) => a.kitchen === false),
  itemCard('laundry', 'Laundry…', [
    ['laundry_detergent', 'Laundry Detergent'],
    ['fabric_softener', 'Fabric Softener'],
    ['dryer_sheets', 'Dryer Sheets'],
    ['stain_remover', 'Stain Remover'],
    ['laundry_basket', 'Laundry Basket'],
  ], (a) => a.laundry === true),
  itemCard('living_room', 'Living room…', [
    ['couch', 'Couch'],
    ['coffee_table', 'Coffee Table'],
    ['tv', 'TV'],
    ['tv_stand', 'TV Stand'],
    ['area_rug', 'Area Rug'],
    ['floor_lamp', 'Floor Lamp'],
    ['bookshelf', 'Bookshelf'],
  ], (a) => a.livingRoom === true),
  itemCard('cleaning', 'Cleaning…', [
    ['vacuum', 'Vacuum'],
    ['broom_dustpan', 'Broom and Dustpan'],
    ['mop_bucket', 'Mop and Bucket'],
    ['all_purpose_cleaner', 'All-Purpose Cleaner'],
    ['disinfecting_wipes', 'Disinfecting Wipes'],
    ['glass_cleaner', 'Glass Cleaner'],
    ['toilet_cleaner', 'Toilet Bowl Cleaner', perBathroom(1), hasBathroom],
    ['trash_bags', 'Trash Bags'],
    ['paper_towels', 'Paper Towels'],
    ['rubber_gloves', 'Rubber Gloves'],
  ]),
  itemCard('home', 'Around the house…', [
    ['wifi_router', 'Wi-Fi Router'],
    ['power_strips', 'Power Strips', forGroup(2)],
    ['extension_cords', 'Extension Cords', forGroup(2)],
    ['light_bulbs', 'Light Bulbs'],
    ['curtains', 'Curtains or Blinds', perBedroom(1)],
    ['toolkit', 'Toolkit'],
    ['first_aid_kit', 'First-Aid Kit'],
    ['flashlight', 'Flashlight'],
    ['fire_extinguisher', 'Fire Extinguisher'],
    ['step_stool', 'Step Stool'],
    ['ladder', 'Ladder'],
    ['fan', 'Fan'],
    ['space_heater', 'Space Heater'],
  ]),
  itemCard('dog', 'For your dog…', [
    ['dog_food', 'Dog Food'],
    ['dog_bowls', 'Food and Water Bowls'],
    ['dog_bed', 'Dog Bed'],
    ['dog_collar', 'Collar'],
    ['dog_leash', 'Leash'],
    ['dog_waste_bags', 'Waste Bags'],
    ['dog_crate', 'Crate'],
  ], hasPet('dog')),
  itemCard('cat', 'For your cat…', [
    ['cat_food', 'Cat Food'],
    ['cat_bowls', 'Food and Water Bowls'],
    ['litter_box', 'Litter Box'],
    ['cat_litter', 'Cat Litter'],
    ['scratching_post', 'Scratching Post'],
    ['cat_collar', 'Collar'],
    ['cat_leash', 'Leash'],
    ['cat_carrier', 'Carrier'],
  ], hasPet('cat')),
  // One card for each pet listed under "Other" (see surveyCards).
  { id: 'other_pets', expand: (a) => (a.pets === true ? namedOtherPets(a).map(otherPetCard) : []) },
  itemCard('moving', 'For the move itself…', [
    ['moving_boxes', 'Moving Boxes', perPerson(10)],
    ['packing_tape', 'Packing Tape (Rolls)', forGroup(3)],
    ['bubble_wrap', 'Bubble Wrap'],
    ['packing_paper', 'Packing Paper'],
    ['markers', 'Permanent Markers'],
    ['mattress_bags', 'Mattress Bags', perBedroom(1)],
  ]),
  // Last: sizes for what they need that comes in sizes. Placeholder items get
  // them in their notes, and Dolly shops for them.
  {
    id: 'sizes',
    title: 'What sizes do you need?',
    lead: 'So what goes on your list fits your new place.',
    showIf: (a) => SIZE_QUESTIONS.some((question) => needsAny(a, question.for)),
    questions: SIZE_QUESTIONS.map((question) => ({
      type: 'pick',
      key: question.key,
      label: question.label,
      hint: question.hint,
      options: [...question.options.map(([value, label]) => ({ value, label })), { value: 'not_sure', label: 'Not Sure' }],
      showIf: (a) => needsAny(a, question.for),
    })),
  },
]

// Whether the group needs any of these items (by preset_key).
function needsAny(answers, presetKeys) {
  return itemAnswers(answers).some(
    (entry) => entry.answer === 'need' && !entry.other_pet && presetKeys.includes(entry.preset_key),
  )
}

// The pets listed under "Other" that have a name so far.
function namedOtherPets(answers) {
  return answers.otherPets.filter((pet) => pet.name.trim())
}

// An item key for one of those pets, e.g. "pet_food@2".
function otherPetKey(presetKey, petId) {
  return `${presetKey}@${petId}`
}

// The card for one pet listed under "Other": the per_pet presets (db/init.sql),
// named after the pet. The title has the pet in lowercase however it was
// typed ("For your hamster…"); item names are in Title Case like the rest.
function otherPetCard(pet) {
  const name = pet.name.trim()
  return itemCard(`other_pet_${pet.id}`, `For your ${name.toLowerCase()}…`, [
    [otherPetKey('pet_food', pet.id), `${titleCase(name)} Food`],
    [otherPetKey('pet_bowls', pet.id), 'Food and Water Dishes'],
    [otherPetKey('pet_home', pet.id), 'Bed, Cage, or Tank'],
  ])
}

// What's wrong with the pets listed under "Other", if anything: one without
// a name yet, or two with the same name.
export function otherPetProblem(answers) {
  const names = answers.otherPets.map((pet) => pet.name.trim().toLowerCase())
  if (names.some((name) => !name)) return 'unnamed'
  if (new Set(names).size !== names.length) return 'repeated'
  return null
}

// Every card, with each "Other" pet's card in place of 'other_pets'.
export function surveyCards(answers) {
  return SURVEY_CARDS.flatMap((card) => (card.expand ? card.expand(answers) : [card]))
}

const shown = (thing, answers) => !thing.showIf || thing.showIf(answers)

export function cardById(id, answers) {
  return surveyCards(answers).find((card) => card.id === id)
}

export function activeQuestions(card, answers) {
  return card.questions.filter((question) => shown(question, answers))
}

export function activeItems(question, answers) {
  return question.items.filter((item) => shown(item, answers))
}

// How many of an item the survey suggests, from how many people, bedrooms,
// and bathrooms there are.
export function suggestedQuantity(item, answers) {
  const { n, per } = item.suggest
  const count = { person: answers.people, bedroom: answers.bedrooms, bathroom: answers.bathrooms }[per] ?? 1
  const each = Number.isInteger(count) ? count : 1
  return Math.min(QUANTITY_MAX, Math.max(1, n * each))
}

// How many of an item you'll get: what you picked, or else the suggestion.
// '' while the number box is empty.
export function itemQuantity(item, answers) {
  return answers.quantities[item.key] ?? suggestedQuantity(item, answers)
}

export function validQuantity(value) {
  return Number.isInteger(value) && value >= 1 && value <= QUANTITY_MAX
}

// Answered, and for an item you need, a number of them that works.
function itemDone(item, answers) {
  const answer = answers.items[item.key]
  return answer === 'need' ? validQuantity(itemQuantity(item, answers)) : Boolean(answer)
}

function answered(question, answers) {
  const value = answers[question.key]
  switch (question.type) {
    case 'count':
      return Number.isInteger(value) && value >= question.min && value <= question.max
    case 'yesNo':
      return typeof value === 'boolean'
    case 'pets':
      return value.length + answers.otherPets.length > 0 && !otherPetProblem(answers)
    case 'choice':
    case 'pick':
      return question.options.some((option) => option.value === value)
    case 'items':
      return activeItems(question, answers).every((item) => itemDone(item, answers))
    default:
      return false
  }
}

export function cardComplete(card, answers) {
  return activeQuestions(card, answers).every((question) => answered(question, answers))
}

// The survey cards these answers lead through, then the last card.
export function surveyPath(answers) {
  return [...surveyCards(answers).filter((card) => shown(card, answers)).map((card) => card.id), 'finish']
}

export function stepAfter(id, answers) {
  const path = surveyPath(answers)
  return path[path.indexOf(id) + 1] ?? 'finish'
}

// What the group said about every item it was asked about (items on cards
// it skipped, or answered before changing its mind, are left out), as
// POST /moves takes them: [{ preset_key, answer, quantity, other_pet }], with
// a quantity only for items it needs, and other_pet (1 for the first) only
// for an "Other" pet's items.
export function itemAnswers(answers) {
  const pets = namedOtherPets(answers)
  const result = []
  for (const card of surveyCards(answers)) {
    // Cards without items first: the sizes card asks this function whether
    // to show itself.
    if (!card.questions.some((question) => question.type === 'items')) continue
    if (!shown(card, answers)) continue
    for (const question of activeQuestions(card, answers)) {
      if (question.type !== 'items') continue
      for (const item of activeItems(question, answers)) {
        const answer = answers.items[item.key]
        if (!answer) continue
        const [presetKey, petId] = item.key.split('@')
        const entry = { preset_key: presetKey, answer }
        if (petId) entry.other_pet = pets.findIndex((pet) => String(pet.id) === petId) + 1
        if (answer === 'need') entry.quantity = itemQuantity(item, answers)
        result.push(entry)
      }
    }
  }
  return result
}

export function neededCount(answers) {
  return itemAnswers(answers).filter((entry) => entry.answer === 'need').length
}

export function priceTierLabel(answers) {
  const question = cardById('price', answers).questions[0]
  return question.options.find((option) => option.value === answers.priceTier)?.label ?? ''
}

// The answers as POST /moves takes them (`survey`, see backend/survey.py).
// fill: how to fill the list with what's needed: 'plain' (placeholder
// items), 'estimated_prices' (placeholder items with estimated prices), or
// 'dolly' (Dolly shops for real ones in the background).
export function surveyBody(answers, fill) {
  const sizes = SIZE_QUESTIONS.filter((question) => needsAny(answers, question.for) && answers[question.key])
  return {
    people: answers.people,
    bedrooms: answers.bedrooms,
    bathrooms: answers.bathrooms,
    has_living_room: answers.livingRoom,
    has_kitchen: answers.kitchen,
    has_dishwasher: answers.kitchen ? answers.dishwasher : null,
    has_laundry: answers.laundry,
    pets: answers.pets ? answers.petTypes.filter((kind) => kind === 'dog' || kind === 'cat') : [],
    other_pets: answers.pets ? namedOtherPets(answers).map((pet) => pet.name.trim()) : [],
    price_tier: answers.priceTier,
    items: itemAnswers(answers),
    sizes: Object.fromEntries(sizes.map((question) => [question.field, answers[question.key]])),
    fill,
  }
}
