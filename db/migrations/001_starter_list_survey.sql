-- The new-group survey and Dolly's shopping for it (pull request #33): its
-- tables, view, and index, and the preset items it asks about. Only adds:
-- nothing that's already there is changed.
--
-- backend/init_db.py runs this on a database made before it (e.g. the one on
-- Render). A new database gets all of it from db/init.sql instead.

-- ============================================================
-- Starter list survey
-- ============================================================

-- Placeholder items the new-group survey can put on a group's list. The
-- survey asks about each one by preset_key (frontend/src/utils/survey.js uses
-- the same keys, and suggests how many). `name` is what goes on the list, and
-- `typical_price` is a mid-range price for one, from when the presets were
-- written; a group that wants estimated prices gets it adjusted for the
-- price range it picked. per_pet items are asked about once for each pet the
-- group listed under "Other", with "Pet" in the name swapped for the kind of
-- pet ("Pet Food" -> "Hamster Food").
CREATE TABLE IF NOT EXISTS preset_items (
    preset_key    VARCHAR(40)   PRIMARY KEY,
    name          VARCHAR(150)  NOT NULL,
    category_id   INT           NOT NULL REFERENCES categories(category_id),
    typical_price NUMERIC(10,2) NOT NULL CHECK (typical_price >= 0),
    per_pet       BOOLEAN       NOT NULL DEFAULT false
);

-- A group's answers about its household and place. Only groups made with
-- "Create Group with Help" have one.
CREATE TABLE IF NOT EXISTS move_surveys (
    move_id         INT          PRIMARY KEY REFERENCES moves(move_id) ON DELETE CASCADE,
    people          INT          NOT NULL CHECK (people BETWEEN 1 AND 20),
    bedrooms        INT          NOT NULL CHECK (bedrooms BETWEEN 1 AND 20),
    bathrooms       INT          NOT NULL CHECK (bathrooms BETWEEN 0 AND 10),  -- 0 = shared, e.g. a dorm's
    has_living_room BOOLEAN      NOT NULL,
    has_kitchen     BOOLEAN      NOT NULL,
    has_dishwasher  BOOLEAN,                -- only asked when there's a kitchen
    has_laundry     BOOLEAN      NOT NULL,  -- access to a washer and dryer
    has_dog         BOOLEAN      NOT NULL DEFAULT false,
    has_cat         BOOLEAN      NOT NULL DEFAULT false,   -- other pets: move_survey_pets
    price_tier      VARCHAR(10)  NOT NULL CHECK (price_tier IN ('budget', 'mid', 'premium')),
    -- Sizes, asked only when the group needs things that come in sizes
    -- (NULL: not asked). Placeholder items get them in their notes, and Dolly
    -- shops for them.
    bed_size        VARCHAR(10)  CHECK (bed_size IN ('twin', 'twin_xl', 'full', 'queen', 'king', 'cal_king', 'not_sure')),
    couch_size      VARCHAR(10)  CHECK (couch_size IN ('loveseat', 'sofa', 'sectional', 'not_sure')),
    table_size      VARCHAR(10)  CHECK (table_size IN ('seats_2', 'seats_4', 'seats_6', 'seats_8', 'not_sure')),
    desk_size       VARCHAR(10)  CHECK (desk_size IN ('compact', 'standard', 'large', 'not_sure')),
    tv_size         VARCHAR(10)  CHECK (tv_size IN ('small', 'medium', 'large', 'xlarge', 'not_sure')),
    rug_size        VARCHAR(10)  CHECK (rug_size IN ('small', 'medium', 'large', 'not_sure')),
    -- Furniture without standard sizes: small, the usual (medium), or large.
    dresser_size      VARCHAR(10)  CHECK (dresser_size IN ('small', 'medium', 'large', 'not_sure')),
    nightstand_size   VARCHAR(10)  CHECK (nightstand_size IN ('small', 'medium', 'large', 'not_sure')),
    desk_chair_size   VARCHAR(10)  CHECK (desk_chair_size IN ('small', 'medium', 'large', 'not_sure')),
    dining_chair_size VARCHAR(10)  CHECK (dining_chair_size IN ('small', 'medium', 'large', 'not_sure')),
    coffee_table_size VARCHAR(10)  CHECK (coffee_table_size IN ('small', 'medium', 'large', 'not_sure')),
    bookshelf_size    VARCHAR(10)  CHECK (bookshelf_size IN ('small', 'medium', 'large', 'not_sure')),
    taken_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CHECK (has_kitchen = (has_dishwasher IS NOT NULL))
);

-- The pets a group listed under "Other" (up to 3), by what kind they are.
CREATE TABLE IF NOT EXISTS move_survey_pets (
    move_id INT          NOT NULL REFERENCES move_surveys(move_id) ON DELETE CASCADE,
    pet_no  SMALLINT     NOT NULL CHECK (pet_no BETWEEN 1 AND 3),
    kind    VARCHAR(40)  NOT NULL CHECK (btrim(kind) <> '' AND kind ~ '^[[:alpha:] ]+$'),  -- letters and spaces
    PRIMARY KEY (move_id, pet_no)
);

-- What the group said about each preset item it was asked about, and for
-- one it needs, how many. 'have' and 'dont_use' are kept too, so later
-- suggestions (e.g. Dolly's) can skip them. A per_pet item is answered once
-- for each "other" pet (pet_no); everything else once for the household
-- (pet_no NULL), which is why it has its own id rather than a key of
-- (move_id, preset_key, pet_no): a primary key can't include a NULL.
CREATE TABLE IF NOT EXISTS move_survey_items (
    answer_id  SERIAL      PRIMARY KEY,
    move_id    INT         NOT NULL REFERENCES move_surveys(move_id) ON DELETE CASCADE,
    preset_key VARCHAR(40) NOT NULL REFERENCES preset_items(preset_key),
    pet_no     SMALLINT,
    answer     VARCHAR(10) NOT NULL CHECK (answer IN ('have', 'need', 'dont_use')),
    quantity   INT         CHECK (quantity BETWEEN 1 AND 99),
    -- One answer per item (per pet), counting NULL pet_no as the same.
    UNIQUE NULLS NOT DISTINCT (move_id, preset_key, pet_no),
    -- Only checked when pet_no is set: the household's rows skip it.
    FOREIGN KEY (move_id, pet_no) REFERENCES move_survey_pets(move_id, pet_no) ON DELETE CASCADE,
    CHECK ((answer = 'need') = (quantity IS NOT NULL))  -- a quantity only for what it needs
);

-- Every survey answer with the name its item goes on the list under: the
-- preset's name, or for an "other" pet, with "Pet" swapped for its kind.
CREATE OR REPLACE VIEW survey_answer_items AS
SELECT a.answer_id, a.move_id, a.preset_key, a.pet_no, a.answer, a.quantity,
       CASE WHEN pet.kind IS NULL THEN p.name
            ELSE replace(p.name, 'Pet', initcap(btrim(pet.kind)))
       END AS name,
       p.category_id, p.typical_price
FROM move_survey_items a
JOIN preset_items p            ON p.preset_key = a.preset_key
LEFT JOIN move_survey_pets pet ON pet.move_id = a.move_id AND pet.pet_no = a.pet_no;

-- Dolly shopping for the group's list after the survey ("Have Dolly Find
-- Real Items"): one run per group, and one task per item it needs. A
-- background job (backend/dolly_shopping.py) works through the tasks a few
-- at a time and puts each item on the list as soon as she's done with it.
CREATE TABLE IF NOT EXISTS ai_shopping_runs (
    move_id     INT          PRIMARY KEY REFERENCES move_surveys(move_id) ON DELETE CASCADE,
    started_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ             -- NULL while she's still shopping
);

-- One item Dolly shops for (one "need" answer). status: 'pending' (waiting its turn), 'shopping'
-- (a worker claimed it at claimed_at), 'found' (on the list with a real
-- product), or 'not_found' (on the list as a plain item: nothing she found
-- worked). attempts counts claims: a claim whose server stopped is taken
-- over after a few minutes, and the count tells a late worker it no longer
-- owns the task.
CREATE TABLE IF NOT EXISTS ai_shopping_tasks (
    answer_id   INT          PRIMARY KEY REFERENCES move_survey_items(answer_id) ON DELETE CASCADE,
    move_id     INT          NOT NULL REFERENCES ai_shopping_runs(move_id) ON DELETE CASCADE,
    status      VARCHAR(10)  NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'shopping', 'found', 'not_found')),
    attempts    INT          NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    claimed_at  TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    item_id     INT          REFERENCES items(item_id) ON DELETE SET NULL,  -- what went on the list
    image_url   TEXT,                   -- the product's picture, for the progress page
    CHECK (status <> 'shopping' OR claimed_at IS NOT NULL),
    CHECK ((status IN ('found', 'not_found')) = (finished_at IS NOT NULL))
);

-- Dolly's shopping queue: only the tasks still waiting or in progress, which
-- is all the workers ever look for.
CREATE INDEX IF NOT EXISTS idx_ai_shopping_open   ON ai_shopping_tasks(move_id) WHERE status IN ('pending', 'shopping');

-- The generic items the new-group survey can add (see preset_items).
-- typical_price is a mid-range US price for one. Grouped like the survey.
INSERT INTO preset_items (preset_key, name, category_id, typical_price)
SELECT v.preset_key, v.name, c.category_id, v.typical_price
FROM (VALUES
    -- Beds and bedrooms
    ('bed_frame',            'Bed Frame',                          'Furniture',    180.00),
    ('mattress',             'Mattress',                           'Bedroom',      400.00),
    ('sheet_sets',           'Sheet Sets',                         'Bedroom',       35.00),
    ('pillows',              'Pillows',                            'Bedroom',       20.00),
    ('comforter',            'Comforter or Duvet',                 'Bedroom',       70.00),
    ('dresser',              'Dresser',                            'Furniture',    200.00),
    ('nightstand',           'Nightstand',                         'Furniture',     60.00),
    ('desk',                 'Desk',                               'Furniture',    150.00),
    ('desk_chair',           'Desk Chair',                         'Furniture',    100.00),
    ('hangers',              'Hangers (Pack of 20)',               'Bedroom',       15.00),
    ('laundry_hamper',       'Laundry Hamper',                     'Bedroom',       25.00),
    -- Bathroom and towels
    ('bath_towels',          'Bath Towels',                        'Bathroom',      15.00),
    ('shower_caddy',         'Shower Caddy',                       'Bathroom',      15.00),
    ('hand_towels',          'Hand Towels',                        'Bathroom',       8.00),
    ('shower_curtain',       'Shower Curtain, Liner, and Rings',   'Bathroom',      30.00),
    ('bath_mat',             'Bath Mat',                           'Bathroom',      15.00),
    ('toilet_brush',         'Toilet Brush',                       'Bathroom',      10.00),
    ('plunger',              'Plunger',                            'Bathroom',      12.00),
    ('bathroom_trash_can',   'Bathroom Trash Can',                 'Bathroom',      12.00),
    ('hand_soap',            'Hand Soap',                          'Bathroom',       4.00),
    ('toilet_paper',         'Toilet Paper',                       'Bathroom',      20.00),
    -- Kitchen appliances (and the no-kitchen basics)
    ('refrigerator',         'Refrigerator',                       'Kitchen',      900.00),
    ('microwave',            'Microwave',                          'Kitchen',      100.00),
    ('toaster',              'Toaster',                            'Kitchen',       30.00),
    ('coffee_maker',         'Coffee Maker',                       'Kitchen',       50.00),
    ('electric_kettle',      'Electric Kettle',                    'Kitchen',       30.00),
    ('mini_fridge',          'Mini Fridge',                        'Kitchen',      150.00),
    -- Cooking
    ('pots_pans',            'Pots and Pans Set',                  'Kitchen',      120.00),
    ('baking_sheets',        'Baking Sheets',                      'Kitchen',       12.00),
    ('cutting_board',        'Cutting Board',                      'Kitchen',       15.00),
    ('knife_set',            'Kitchen Knife Set',                  'Kitchen',       60.00),
    ('cooking_utensils',     'Cooking Utensil Set',                'Kitchen',       25.00),
    ('mixing_bowls',         'Mixing Bowl Set',                    'Kitchen',       20.00),
    ('colander',             'Colander',                           'Kitchen',       12.00),
    ('can_opener',           'Can Opener',                         'Kitchen',       10.00),
    ('measuring_cups',       'Measuring Cups and Spoons',          'Kitchen',       12.00),
    ('oven_mitts',           'Oven Mitts',                         'Kitchen',       12.00),
    -- Dishes and dining
    ('plates',               'Plates',                             'Kitchen',        5.00),
    ('bowls',                'Bowls',                              'Kitchen',        4.00),
    ('glasses',              'Drinking Glasses',                   'Kitchen',        4.00),
    ('mugs',                 'Mugs',                               'Kitchen',        6.00),
    ('silverware',           'Silverware Place Settings',          'Kitchen',        8.00),
    ('dining_table',         'Dining Table',                       'Furniture',    250.00),
    ('dining_chairs',        'Dining Chairs',                      'Furniture',     60.00),
    -- Kitchen supplies
    ('dish_soap',            'Dish Soap',                          'Kitchen',        4.00),
    ('sponges',              'Sponges',                            'Kitchen',        5.00),
    ('dish_towels',          'Dish Towels',                        'Kitchen',       12.00),
    ('dishwasher_detergent', 'Dishwasher Detergent',               'Kitchen',       15.00),
    ('dish_rack',            'Dish Drying Rack',                   'Kitchen',       25.00),
    ('kitchen_trash_can',    'Kitchen Trash Can',                  'Kitchen',       40.00),
    ('food_storage',         'Food Storage Containers',            'Kitchen',       25.00),
    -- Laundry (with a washer and dryer)
    ('laundry_detergent',    'Laundry Detergent',                  'Cleaning',      15.00),
    ('fabric_softener',      'Fabric Softener',                    'Cleaning',       8.00),
    ('dryer_sheets',         'Dryer Sheets',                       'Cleaning',       8.00),
    ('stain_remover',        'Stain Remover',                      'Cleaning',       6.00),
    ('laundry_basket',       'Laundry Basket',                     'Cleaning',      15.00),
    -- Living room
    ('couch',                'Couch',                              'Furniture',    700.00),
    ('coffee_table',         'Coffee Table',                       'Furniture',    120.00),
    ('tv',                   'TV',                                 'Electronics',  400.00),
    ('tv_stand',             'TV Stand',                           'Furniture',    120.00),
    ('area_rug',             'Area Rug',                           'Living room',  120.00),
    ('floor_lamp',           'Floor Lamp',                         'Living room',   50.00),
    ('bookshelf',            'Bookshelf',                          'Furniture',     80.00),
    -- Cleaning
    ('vacuum',               'Vacuum',                             'Cleaning',     150.00),
    ('broom_dustpan',        'Broom and Dustpan',                  'Cleaning',      20.00),
    ('mop_bucket',           'Mop and Bucket',                     'Cleaning',      30.00),
    ('all_purpose_cleaner',  'All-Purpose Cleaner',                'Cleaning',       5.00),
    ('disinfecting_wipes',   'Disinfecting Wipes',                 'Cleaning',       6.00),
    ('glass_cleaner',        'Glass Cleaner',                      'Cleaning',       5.00),
    ('toilet_cleaner',       'Toilet Bowl Cleaner',                'Cleaning',       4.00),
    ('trash_bags',           'Trash Bags',                         'Cleaning',      12.00),
    ('paper_towels',         'Paper Towels',                       'Cleaning',      15.00),
    ('rubber_gloves',        'Rubber Gloves',                      'Cleaning',       5.00),
    -- Around the house
    ('wifi_router',          'Wi-Fi Router',                       'Electronics',   90.00),
    ('power_strips',         'Power Strips',                       'Electronics',   15.00),
    ('extension_cords',      'Extension Cords',                    'Electronics',   10.00),
    ('light_bulbs',          'Light Bulbs',                        'Other',         15.00),
    ('curtains',             'Curtains or Blinds',                 'Other',         40.00),
    ('toolkit',              'Toolkit',                            'Other',         40.00),
    ('first_aid_kit',        'First-Aid Kit',                      'Other',         25.00),
    ('flashlight',           'Flashlight',                         'Other',         15.00),
    ('fire_extinguisher',    'Fire Extinguisher',                  'Other',         40.00),
    ('step_stool',           'Step Stool',                         'Other',         25.00),
    ('ladder',               'Ladder',                             'Other',         90.00),
    ('fan',                  'Fan',                                'Electronics',   40.00),
    ('space_heater',         'Space Heater',                       'Electronics',   50.00),
    -- Pets
    ('dog_food',             'Dog Food',                           'Other',         50.00),
    ('dog_bowls',            'Dog Food and Water Bowls',           'Other',         20.00),
    ('dog_bed',              'Dog Bed',                            'Other',         50.00),
    ('dog_collar',           'Dog Collar',                         'Other',         15.00),
    ('dog_leash',            'Dog Leash',                          'Other',         15.00),
    ('dog_waste_bags',       'Dog Waste Bags',                     'Other',         10.00),
    ('dog_crate',            'Dog Crate',                          'Other',         80.00),
    ('cat_food',             'Cat Food',                           'Other',         30.00),
    ('cat_bowls',            'Cat Food and Water Bowls',           'Other',         15.00),
    ('litter_box',           'Litter Box',                         'Other',         25.00),
    ('cat_litter',           'Cat Litter',                         'Other',         20.00),
    ('scratching_post',      'Scratching Post',                    'Other',         35.00),
    ('cat_collar',           'Cat Collar',                         'Other',         10.00),
    ('cat_leash',            'Cat Leash',                          'Other',         15.00),
    ('cat_carrier',          'Cat Carrier',                        'Other',         35.00),
    ('pet_food',             'Pet Food',                           'Other',         25.00),
    ('pet_bowls',            'Pet Food and Water Dishes',          'Other',         15.00),
    ('pet_home',             'Pet Bed, Cage, or Tank',             'Other',         60.00),
    -- The move itself
    ('moving_boxes',         'Moving Boxes',                       'Moving costs',   2.50),
    ('packing_tape',         'Packing Tape',                       'Moving costs',   5.00),
    ('bubble_wrap',          'Bubble Wrap',                        'Moving costs',  20.00),
    ('packing_paper',        'Packing Paper',                      'Moving costs',  15.00),
    ('markers',              'Permanent Markers',                  'Moving costs',   5.00),
    ('mattress_bags',        'Mattress Bags',                      'Moving costs',  10.00)
) AS v(preset_key, name, category, typical_price)
JOIN categories c ON c.name = v.category
ON CONFLICT (preset_key) DO NOTHING;

-- Asked once for each pet the group lists under "Other".
UPDATE preset_items SET per_pet = true WHERE preset_key IN ('pet_food', 'pet_bowls', 'pet_home');
