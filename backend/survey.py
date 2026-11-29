"""The new-group survey ("Create Group with Help"): saving a group's answers
and filling its list with what it said it needs.

The survey runs in the browser (frontend/src/utils/survey.js) and nothing is
sent until the group is created: POST /moves takes the answers as `survey`
and calls save_survey in the same transaction, so the group, its answers,
and its items are saved together or not at all.

`fill` says how the list gets filled:
- "plain" or "estimated_prices": placeholder items. For each item the group
  answered 'need', one INSERT ... SELECT adds an item with the quantity the
  group picked, and the size it picked in its notes ("Queen size."). With
  estimated prices, each also gets the preset's typical price scaled for the
  group's price range (budget 0.6x, mid-range 1x, higher-end 1.8x); without,
  the price is left blank.
- "dolly": real products. Nothing is added yet: a shopping run with one task
  per needed item is saved instead, and Dolly works through it in the
  background once the group is committed (dolly_shopping.py), adding each
  item as she finds it, in the sizes the group picked.

Pets listed under "Other" (other_pets, up to 3) are saved in
move_survey_pets, and the per_pet presets (food, dishes, a home) are
answered once for each of them: an item's other_pet says which (1 for the
first). The survey_answer_items view names those items after the pet
("Hamster Food").
"""

import json
from typing import Annotated, Literal

from fastapi import HTTPException
from psycopg import Connection
from psycopg.rows import DictRow
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

MAX_ITEMS = 500  # far more than the survey asks about; stops huge requests
MAX_QUANTITY = 99  # move_survey_items.quantity allows 1 to 99
MAX_OTHER_PETS = 3

# ---------- Sizes ----------

# What each size answer means (the survey's size columns, see db/init.sql),
# for the notes on placeholder items and for Dolly. 'not_sure' isn't here: it
# means no size.
SIZE_NAMES = {
    "bed_size": {"twin": "Twin", "twin_xl": "Twin XL", "full": "Full", "queen": "Queen",
                 "king": "King", "cal_king": "California King"},
    "couch_size": {"loveseat": "Loveseat (2 seats)", "sofa": "Sofa (3 seats)", "sectional": "Sectional"},
    "table_size": {"seats_2": "Seats 2", "seats_4": "Seats 4", "seats_6": "Seats 6", "seats_8": "Seats 8 or more"},
    "desk_size": {"compact": "Compact (under 40 in. wide)", "standard": "Standard (40 to 55 in. wide)",
                  "large": "Large or L-shaped (over 55 in. wide)"},
    "tv_size": {"small": "32 in. or smaller", "medium": "40 to 43 in.", "large": "50 to 55 in.",
                "xlarge": "65 in. or bigger"},
    "rug_size": {"small": "About 4 × 6 ft.", "medium": "About 5 × 8 ft.", "large": "About 8 × 10 ft."},
    # Furniture without standard sizes: medium is the usual size (a 6-drawer
    # dresser, a 5-shelf bookcase, ...), with a smaller and a bigger one.
    "dresser_size": {"small": "About 32 in. wide", "medium": "About 60 in. wide", "large": "About 70 in. wide"},
    "nightstand_size": {"small": "About 18 in. wide", "medium": "About 22 in. wide", "large": "About 28 in. wide"},
    "desk_chair_size": {"small": "Seat about 17 in. wide", "medium": "Seat about 19 in. wide",
                        "large": "Seat about 22 in. wide"},
    "dining_chair_size": {"small": "Seat about 16 in. wide", "medium": "Seat about 18 in. wide",
                          "large": "Seat about 22 in. wide"},
    "coffee_table_size": {"small": "About 32 in. long", "medium": "About 48 in. long", "large": "About 60 in. long"},
    "bookshelf_size": {"small": "About 3 ft. tall", "medium": "About 6 ft. tall", "large": "About 7 ft. tall"},
}

# The items that come in those sizes: which size, and how its note says it.
# (frontend/src/utils/survey.js asks the size questions for the same items.)
SIZED_ITEMS = {
    "bed_frame": ("bed_size", "{} size."),
    "mattress": ("bed_size", "{} size."),
    "sheet_sets": ("bed_size", "{} size."),
    "comforter": ("bed_size", "{} size."),
    "mattress_bags": ("bed_size", "{} size."),
    "couch": ("couch_size", "{}."),
    "dining_table": ("table_size", "{}."),
    "desk": ("desk_size", "{}."),
    "tv": ("tv_size", "{} screen."),
    "tv_stand": ("tv_size", "For a {} TV."),
    "area_rug": ("rug_size", "{}."),
    "dresser": ("dresser_size", "{}."),
    "nightstand": ("nightstand_size", "{}."),
    "desk_chair": ("desk_chair_size", "{}."),
    "dining_chairs": ("dining_chair_size", "{}."),
    "coffee_table": ("coffee_table_size", "{}."),
    "bookshelf": ("bookshelf_size", "{}."),
}


def size_note(preset_key: str, sizes: dict) -> str | None:
    """The size an item should be, as a note ("Queen size."), from the
    survey's size answers; None if it doesn't come in a size, or they weren't
    asked or weren't sure.
    """
    if preset_key not in SIZED_ITEMS:
        return None
    column, note = SIZED_ITEMS[preset_key]
    name = SIZE_NAMES[column].get(sizes.get(column) or "")
    if not name:
        return None
    note = note.format(name)
    # A size ending in "ft." already ends the sentence: "About 5 × 8 ft."
    return note[:-1] if note.endswith("..") else note


# ---------- The request ----------

class SurveyItemIn(BaseModel):
    """What the group said about one preset item, and how many it needs."""

    model_config = ConfigDict(extra="forbid")

    preset_key: str = Field(min_length=1, max_length=40)
    # For a per_pet item: which of other_pets it's for (1 = the first).
    other_pet: int | None = Field(default=None, ge=1, le=MAX_OTHER_PETS)
    answer: Literal["have", "need", "dont_use"]
    quantity: int | None = Field(default=None, ge=1, le=MAX_QUANTITY)

    @model_validator(mode="after")
    def check_quantity(self):
        if (self.answer == "need") != (self.quantity is not None):
            raise ValueError("Give a quantity for items you need, and only for those")
        return self


class SizesIn(BaseModel):
    """Sizes for things that come in them (each only asked when the group
    needs one of those things)."""

    model_config = ConfigDict(extra="forbid")

    bed_size: Literal["twin", "twin_xl", "full", "queen", "king", "cal_king", "not_sure"] | None = None
    couch_size: Literal["loveseat", "sofa", "sectional", "not_sure"] | None = None
    table_size: Literal["seats_2", "seats_4", "seats_6", "seats_8", "not_sure"] | None = None
    desk_size: Literal["compact", "standard", "large", "not_sure"] | None = None
    tv_size: Literal["small", "medium", "large", "xlarge", "not_sure"] | None = None
    rug_size: Literal["small", "medium", "large", "not_sure"] | None = None
    dresser_size: Literal["small", "medium", "large", "not_sure"] | None = None
    nightstand_size: Literal["small", "medium", "large", "not_sure"] | None = None
    desk_chair_size: Literal["small", "medium", "large", "not_sure"] | None = None
    dining_chair_size: Literal["small", "medium", "large", "not_sure"] | None = None
    coffee_table_size: Literal["small", "medium", "large", "not_sure"] | None = None
    bookshelf_size: Literal["small", "medium", "large", "not_sure"] | None = None


PetKind = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]


class SurveyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    people: int = Field(ge=1, le=20)
    bedrooms: int = Field(ge=1, le=20)
    bathrooms: int = Field(ge=0, le=10)  # 0 = they share one, e.g. in a dorm
    has_living_room: bool  # a living room or common area
    has_kitchen: bool
    has_dishwasher: bool | None = None  # only asked when there's a kitchen
    has_laundry: bool  # access to a washer and dryer
    pets: list[Literal["dog", "cat"]] = Field(default_factory=list)
    other_pets: list[PetKind] = Field(default_factory=list, max_length=MAX_OTHER_PETS)  # e.g. ["hamster"]
    price_tier: Literal["budget", "mid", "premium"]
    items: list[SurveyItemIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    sizes: SizesIn = Field(default_factory=SizesIn)
    # Not an answer: how to fill the list with what they need (see above).
    fill: Literal["plain", "estimated_prices", "dolly"]

    @model_validator(mode="after")
    def check_answers(self):
        if self.has_kitchen != (self.has_dishwasher is not None):
            raise ValueError("Answer the dishwasher question only when there's a kitchen")
        if len(set(self.pets)) != len(self.pets):
            raise ValueError("List each kind of pet once")
        if any(not (char.isalpha() or char == " ") for kind in self.other_pets for char in kind):
            raise ValueError("A kind of pet can only have letters and spaces")
        if len({kind.lower() for kind in self.other_pets}) != len(self.other_pets):
            raise ValueError("Give each other pet a different name")
        if any(item.other_pet is not None and item.other_pet > len(self.other_pets) for item in self.items):
            raise ValueError("An item is for an other pet that isn't listed")
        answered = [(item.preset_key, item.other_pet) for item in self.items]
        if len(set(answered)) != len(answered):
            raise ValueError("Answer each item once (once per pet)")
        return self


# ---------- Saving it ----------

# Adds an item for every preset the group needs, as many as it said, named
# like the survey_answer_items view says ("Hamster Food" for an other pet).
# Its notes are the size it picked, from `notes` (preset_key -> note). With
# estimated prices, the price is the preset's typical (mid-range) price
# scaled for the group's price range; without, it's left blank (NULL). Rows
# go in in reverse category/name order, so the list (newest first) shows them
# A to Z by category.
ADD_NEEDED_ITEMS = """
    INSERT INTO items (move_id, name, category_id, quantity, est_cost, added_by, notes)
    SELECT v.move_id, v.name, v.category_id, v.quantity,
           CASE WHEN %(estimate_prices)s THEN
               ROUND(v.typical_price * CASE s.price_tier
                                           WHEN 'budget'  THEN 0.6
                                           WHEN 'premium' THEN 1.8
                                           ELSE 1.0
                                       END, 2)
           END,
           m.created_by,
           n.note
    FROM survey_answer_items v
    JOIN move_surveys s ON s.move_id = v.move_id
    JOIN moves m        ON m.move_id = v.move_id
    JOIN categories c   ON c.category_id = v.category_id
    LEFT JOIN jsonb_each_text(%(notes)s::jsonb) AS n(preset_key, note) ON n.preset_key = v.preset_key
    WHERE v.move_id = %(move_id)s
      AND v.answer = 'need'
    ORDER BY c.name DESC, v.name DESC
    RETURNING item_id
"""

# Dolly's shopping run: the run, and a task for every "need" answer. (One
# statement: the run's row exists by the time the tasks' foreign key is
# checked, at the end of the statement.)
START_SHOPPING = """
    WITH run AS (
        INSERT INTO ai_shopping_runs (move_id) VALUES (%(move_id)s)
        RETURNING move_id
    )
    INSERT INTO ai_shopping_tasks (answer_id, move_id)
    SELECT a.answer_id, run.move_id
    FROM run
    JOIN move_survey_items a ON a.move_id = run.move_id
    WHERE a.answer = 'need'
    RETURNING answer_id
"""

SIZE_COLUMNS = list(SIZE_NAMES)


def save_survey(db: Connection[DictRow], move_id: int, survey: SurveyIn) -> dict:
    """Save the group's survey answers and fill its list. Returns how many
    items were added now (items_added) and how many Dolly will shop for
    (shopping_tasks).
    """
    keys = sorted({item.preset_key for item in survey.items})
    per_pet = {
        row["preset_key"]: row["per_pet"]
        for row in db.execute(
            "SELECT preset_key, per_pet FROM preset_items WHERE preset_key = ANY(%s)", (keys,)
        ).fetchall()
    }
    unknown = sorted(set(keys) - per_pet.keys())
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown survey items: {', '.join(unknown)}")
    misplaced = sorted({item.preset_key for item in survey.items
                        if per_pet[item.preset_key] != (item.other_pet is not None)})
    if misplaced:
        raise HTTPException(
            status_code=400,
            detail=f"These are answered once for each other pet (with other_pet), and nothing else is: "
                   f"{', '.join(misplaced)}",
        )

    sizes = survey.sizes.model_dump()
    db.execute(
        f"""
        INSERT INTO move_surveys (move_id, people, bedrooms, bathrooms, has_living_room,
                                  has_kitchen, has_dishwasher, has_laundry, has_dog, has_cat,
                                  price_tier, {", ".join(SIZE_COLUMNS)})
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s{", %s" * len(SIZE_COLUMNS)})
        """,
        (move_id, survey.people, survey.bedrooms, survey.bathrooms, survey.has_living_room,
         survey.has_kitchen, survey.has_dishwasher, survey.has_laundry,
         "dog" in survey.pets, "cat" in survey.pets, survey.price_tier,
         *(sizes[column] for column in SIZE_COLUMNS)),
    )
    with db.cursor() as cur:
        if survey.other_pets:
            cur.executemany(
                "INSERT INTO move_survey_pets (move_id, pet_no, kind) VALUES (%s, %s, %s)",
                [(move_id, number, kind) for number, kind in enumerate(survey.other_pets, start=1)],
            )
        if survey.items:
            cur.executemany(
                """
                INSERT INTO move_survey_items (move_id, preset_key, pet_no, answer, quantity)
                VALUES (%s, %s, %s, %s, %s)
                """,
                [(move_id, item.preset_key, item.other_pet, item.answer, item.quantity) for item in survey.items],
            )

    if survey.fill == "dolly":
        # A run with nothing to shop for would have nothing to do.
        if not any(item.answer == "need" for item in survey.items):
            return {"items_added": 0, "shopping_tasks": 0}
        tasks = db.execute(START_SHOPPING, {"move_id": move_id}).fetchall()
        return {"items_added": 0, "shopping_tasks": len(tasks)}

    notes = {key: note for key in keys if (note := size_note(key, sizes))}
    added = db.execute(
        ADD_NEEDED_ITEMS,
        {"move_id": move_id, "estimate_prices": survey.fill == "estimated_prices", "notes": json.dumps(notes)},
    ).fetchall()
    return {"items_added": len(added), "shopping_tasks": 0}
