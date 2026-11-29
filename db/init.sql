-- Move Together database schema + seed data (Stage 3 design).
--
-- Docker runs this automatically the first time the database is created.
-- To rebuild from scratch after editing it:
--   docker compose down -v && docker compose up -d
--
-- `moves` is the hub: almost every table has a move_id, which keeps each
-- household's data separate. (The app UI calls a move a "group".)
--
-- Conventions:
--   * Deleting a move deletes everything that belongs to it (ON DELETE CASCADE).
--   * Columns that point to users are named for the role that person played
--     (created_by, added_by, paid_by, actor_id, ...). A NULL added_by or
--     actor_id means the AI assistant or the system did it.
--   * Users who have history (created a move, paid an expense, ...) can't be
--     deleted outright; the app should deactivate them instead.

-- ============================================================
-- People & groups
-- ============================================================

-- Accounts.
CREATE TABLE users (
    user_id       SERIAL PRIMARY KEY,
    email         VARCHAR(255) NOT NULL UNIQUE,
    name          VARCHAR(100) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- One household move.
CREATE TABLE moves (
    move_id     SERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    destination VARCHAR(255),
    target_date DATE,
    created_by  INT          NOT NULL REFERENCES users(user_id),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Which users are in which move. The composite key stops someone joining the
-- same move twice. split_weight controls cost sharing: 2 pays twice as much as 1.
CREATE TABLE move_members (
    move_id      INT          NOT NULL REFERENCES moves(move_id) ON DELETE CASCADE,
    user_id      INT          NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    role         VARCHAR(20)  NOT NULL DEFAULT 'member'
                 CHECK (role IN ('owner', 'member')),
    move_in_date DATE,
    split_weight NUMERIC(5,2) NOT NULL DEFAULT 1 CHECK (split_weight > 0),
    joined_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (move_id, user_id)
);

-- Pending invites to join a move. `code` is what gets shared (e.g. MOVE-4821).
CREATE TABLE invitations (
    invite_id     SERIAL PRIMARY KEY,
    move_id       INT          NOT NULL REFERENCES moves(move_id) ON DELETE CASCADE,
    invited_by    INT          NOT NULL REFERENCES users(user_id),
    invited_email VARCHAR(255),
    code          VARCHAR(20)  NOT NULL UNIQUE,
    status        VARCHAR(10)  NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    expires_at    TIMESTAMPTZ
);

-- ============================================================
-- Item list
-- ============================================================

-- Lookup list shared by every move (Kitchen, Furniture, ...).
CREATE TABLE categories (
    category_id SERIAL PRIMARY KEY,
    name        VARCHAR(50) NOT NULL UNIQUE
);

-- Optional rooms within a move, for organizing items.
CREATE TABLE rooms (
    room_id SERIAL PRIMARY KEY,
    move_id INT         NOT NULL REFERENCES moves(move_id) ON DELETE CASCADE,
    name    VARCHAR(50) NOT NULL,
    UNIQUE (move_id, name)
);

-- Real products found online by the AI assistant.
-- (Created before items because items.selected_product_id points here.)
CREATE TABLE products (
    product_id SERIAL PRIMARY KEY,
    retailer   VARCHAR(100) NOT NULL,
    title      VARCHAR(255) NOT NULL,
    url        TEXT         NOT NULL UNIQUE,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Price history: one row each time a product's price is checked.
CREATE TABLE product_prices (
    product_id INT           NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
    fetched_at TIMESTAMPTZ   NOT NULL DEFAULT now(),
    price      NUMERIC(10,2) NOT NULL CHECK (price >= 0),
    PRIMARY KEY (product_id, fetched_at)
);

-- The shared list. room, responsible person, and chosen product are optional.
CREATE TABLE items (
    item_id             SERIAL PRIMARY KEY,
    move_id             INT           NOT NULL REFERENCES moves(move_id) ON DELETE CASCADE,
    name                VARCHAR(150)  NOT NULL,
    category_id         INT           REFERENCES categories(category_id),
    room_id             INT           REFERENCES rooms(room_id) ON DELETE SET NULL,
    quantity            INT           NOT NULL DEFAULT 1 CHECK (quantity > 0),
    est_cost            NUMERIC(10,2) CHECK (est_cost >= 0),
    status              VARCHAR(10)   NOT NULL DEFAULT 'needed'
                        CHECK (status IN ('needed', 'bought')),
    responsible_user_id INT           REFERENCES users(user_id),
    added_by            INT           REFERENCES users(user_id),
    selected_product_id INT           REFERENCES products(product_id) ON DELETE SET NULL,
    notes               TEXT,
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- Products the assistant suggested for a given item.
CREATE TABLE item_product_options (
    item_id      INT         NOT NULL REFERENCES items(item_id) ON DELETE CASCADE,
    product_id   INT         NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
    suggested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (item_id, product_id)
);

-- ============================================================
-- Budget & expenses
-- ============================================================

-- Spending limit per category for a move (one per category per move).
CREATE TABLE budgets (
    move_id     INT           NOT NULL REFERENCES moves(move_id) ON DELETE CASCADE,
    category_id INT           NOT NULL REFERENCES categories(category_id),
    amount      NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
    PRIMARY KEY (move_id, category_id)
);

-- Money actually spent. item_id is optional: not every expense is a list
-- item (e.g. a moving truck deposit).
CREATE TABLE expenses (
    expense_id   SERIAL PRIMARY KEY,
    move_id      INT           NOT NULL REFERENCES moves(move_id) ON DELETE CASCADE,
    item_id      INT           REFERENCES items(item_id) ON DELETE SET NULL,
    category_id  INT           REFERENCES categories(category_id),
    description  VARCHAR(255)  NOT NULL,
    amount       NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    paid_by      INT           NOT NULL REFERENCES users(user_id),
    expense_date DATE          NOT NULL DEFAULT CURRENT_DATE,
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- Who owes what for each expense.
CREATE TABLE expense_splits (
    expense_id  INT           NOT NULL REFERENCES expenses(expense_id) ON DELETE CASCADE,
    user_id     INT           NOT NULL REFERENCES users(user_id),
    amount_owed NUMERIC(10,2) NOT NULL CHECK (amount_owed >= 0),
    PRIMARY KEY (expense_id, user_id)
);

-- Money paid back between members to settle up ("Caius paid Sam $20").
-- Not an expense: it doesn't count toward spending, it only moves balances.
CREATE TABLE settlements (
    settlement_id SERIAL PRIMARY KEY,
    move_id       INT           NOT NULL REFERENCES moves(move_id) ON DELETE CASCADE,
    from_user     INT           NOT NULL REFERENCES users(user_id),
    to_user       INT           NOT NULL REFERENCES users(user_id),
    amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    recorded_by   INT           REFERENCES users(user_id),
    settled_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CHECK (from_user <> to_user)
);

-- ============================================================
-- AI assistant (Dolly)
-- ============================================================

-- One chat session with the assistant for a move.
CREATE TABLE ai_conversations (
    conversation_id SERIAL PRIMARY KEY,
    move_id         INT          NOT NULL REFERENCES moves(move_id) ON DELETE CASCADE,
    started_by      INT          NOT NULL REFERENCES users(user_id),
    title           VARCHAR(150),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Individual messages and tool actions in a chat. For role = 'tool',
-- tool_name/tool_input record what the assistant did (e.g. add_item).
CREATE TABLE ai_messages (
    message_id      SERIAL PRIMARY KEY,
    conversation_id INT         NOT NULL REFERENCES ai_conversations(conversation_id) ON DELETE CASCADE,
    role            VARCHAR(10) NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
    content         TEXT,
    tool_name       VARCHAR(50),
    tool_input      JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- Sync
-- ============================================================

-- Log of every change. Clients poll "WHERE move_id = ? AND activity_id > ?"
-- for near-real-time updates. actor_id NULL = the AI or system made the change.
CREATE TABLE activity (
    activity_id BIGSERIAL PRIMARY KEY,
    move_id     INT         NOT NULL REFERENCES moves(move_id) ON DELETE CASCADE,
    actor_id    INT         REFERENCES users(user_id),
    action      VARCHAR(50) NOT NULL,   -- e.g. 'item_added', 'expense_logged'
    entity_type VARCHAR(30),            -- e.g. 'item', 'expense'
    entity_id   INT,
    details     JSONB,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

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
CREATE TABLE preset_items (
    preset_key    VARCHAR(40)   PRIMARY KEY,
    name          VARCHAR(150)  NOT NULL,
    category_id   INT           NOT NULL REFERENCES categories(category_id),
    typical_price NUMERIC(10,2) NOT NULL CHECK (typical_price >= 0),
    per_pet       BOOLEAN       NOT NULL DEFAULT false
);

-- A group's answers about its household and place. Only groups made with
-- "Create Group with Help" have one.
CREATE TABLE move_surveys (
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
CREATE TABLE move_survey_pets (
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
CREATE TABLE move_survey_items (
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
CREATE VIEW survey_answer_items AS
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
CREATE TABLE ai_shopping_runs (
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
CREATE TABLE ai_shopping_tasks (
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

-- ============================================================
-- Indexes
-- ============================================================

-- "Everything for this move" lookups the app does constantly.
CREATE INDEX idx_move_members_user  ON move_members(user_id);  -- "my moves"
CREATE UNIQUE INDEX idx_move_members_single_owner ON move_members(move_id) WHERE role = 'owner';
CREATE INDEX idx_invitations_move   ON invitations(move_id);
CREATE INDEX idx_rooms_move         ON rooms(move_id);
CREATE INDEX idx_items_move         ON items(move_id);
CREATE INDEX idx_expenses_move      ON expenses(move_id);
CREATE INDEX idx_settlements_move   ON settlements(move_id);
CREATE INDEX idx_ai_conv_move       ON ai_conversations(move_id);
CREATE INDEX idx_ai_messages_conv   ON ai_messages(conversation_id);
CREATE INDEX idx_activity_move      ON activity(move_id, activity_id);

-- Dolly's shopping queue: only the tasks still waiting or in progress, which
-- is all the workers ever look for.
CREATE INDEX idx_ai_shopping_open   ON ai_shopping_tasks(move_id) WHERE status IN ('pending', 'shopping');

-- Full-text search on the item list.
CREATE INDEX idx_items_search ON items
    USING GIN (to_tsvector('english', name || ' ' || coalesce(notes, '')));

-- ============================================================
-- Seed data (based on frontend/src/data/sampleData.js)
-- ============================================================

INSERT INTO categories (name) VALUES
    ('Furniture'),     -- 1
    ('Kitchen'),       -- 2
    ('Bathroom'),      -- 3
    ('Bedroom'),       -- 4
    ('Living room'),   -- 5
    ('Cleaning'),      -- 6
    ('Utilities'),     -- 7
    ('Electronics'),   -- 8
    ('Moving costs'),  -- 9
    ('Other');         -- 10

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
JOIN categories c ON c.name = v.category;

-- Asked once for each pet the group lists under "Other".
UPDATE preset_items SET per_pet = true WHERE preset_key IN ('pet_food', 'pet_bowls', 'pet_home');

-- Every seed account's password is: password123
-- (Argon2 hash made with pwdlib; see backend/auth_routes.py.)
INSERT INTO users (email, name, password_hash) VALUES
    ('sam@example.com',     'Sam Strickler', '$argon2id$v=19$m=65536,t=3,p=4$xNuU/z9dbnDGFKZXWUcM1A$iNiV3q91wL1Qa4O43ubVCIpTZrWoEoOPn3Z2Gsveo0w'),  -- 1
    ('caius@example.com',   'Caius Price',   '$argon2id$v=19$m=65536,t=3,p=4$xNuU/z9dbnDGFKZXWUcM1A$iNiV3q91wL1Qa4O43ubVCIpTZrWoEoOPn3Z2Gsveo0w'),  -- 2
    ('qiaozhi@example.com', 'Qiaozhi Yong',  '$argon2id$v=19$m=65536,t=3,p=4$xNuU/z9dbnDGFKZXWUcM1A$iNiV3q91wL1Qa4O43ubVCIpTZrWoEoOPn3Z2Gsveo0w');  -- 3

INSERT INTO moves (name, destination, target_date, created_by) VALUES
    ('Our First Apartment', '123 Main St, Akron, OH', '2026-12-15', 1);

INSERT INTO move_members (move_id, user_id, role, move_in_date) VALUES
    (1, 1, 'owner',  '2026-12-15'),
    (1, 2, 'member', '2026-12-15'),
    (1, 3, 'member', '2026-12-20');

-- An open invite code anyone can use to join (shown on the Group page).
INSERT INTO invitations (move_id, invited_by, code) VALUES
    (1, 1, 'MOVE-4821');

INSERT INTO rooms (move_id, name) VALUES
    (1, 'Living room'),  -- 1
    (1, 'Kitchen'),      -- 2
    (1, 'Bathroom');     -- 3

INSERT INTO products (retailer, title, url) VALUES
    ('IKEA', 'KIVIK Sofa, Tibbleby beige/gray', 'https://www.ikea.com/us/en/p/kivik-sofa-tibbleby-beige-gray-s69440581/');

INSERT INTO product_prices (product_id, fetched_at, price) VALUES
    (1, '2026-10-01 12:00-04', 699.00),
    (1, '2026-10-05 12:00-04', 649.00);

INSERT INTO items (move_id, name, category_id, room_id, est_cost, status, responsible_user_id, added_by) VALUES
    (1, 'Couch',             1, 1,    650.00, 'needed', 2,    2),  -- 1
    (1, 'Shower curtain',    3, 3,     25.00, 'bought', 1,    1),  -- 2
    (1, 'Pots and pans set', 2, 2,    120.00, 'needed', 3,    3),  -- 3
    (1, 'Wi-Fi router',      8, NULL,  90.00, 'bought', 1,    1),  -- 4
    (1, 'Dining table',      1, 2,    300.00, 'needed', NULL, 2);  -- 5

INSERT INTO item_product_options (item_id, product_id) VALUES
    (1, 1);

-- Category budgets for the move ($2,500 total).
INSERT INTO budgets (move_id, category_id, amount) VALUES
    (1, 1, 1200.00),  -- Furniture
    (1, 2,  400.00),  -- Kitchen
    (1, 3,  150.00),  -- Bathroom
    (1, 8,  200.00),  -- Electronics
    (1, 9,  550.00);  -- Moving costs

INSERT INTO expenses (move_id, item_id, category_id, description, amount, paid_by, expense_date) VALUES
    (1, 2,    3, 'Shower curtain',        25.00, 1, '2026-09-20'),  -- 1
    (1, 4,    8, 'Wi-Fi router',          90.00, 1, '2026-09-24'),  -- 2
    (1, NULL, 9, 'Moving truck deposit', 150.00, 3, '2026-09-28');  -- 3

-- Everyone has split_weight 1, so each expense is split evenly three ways.
INSERT INTO expense_splits (expense_id, user_id, amount_owed) VALUES
    (1, 1,  8.34), (1, 2,  8.33), (1, 3,  8.33),
    (2, 1, 30.00), (2, 2, 30.00), (2, 3, 30.00),
    (3, 1, 50.00), (3, 2, 50.00), (3, 3, 50.00);

INSERT INTO ai_conversations (move_id, started_by, title) VALUES
    (1, 2, 'Finding a couch');

INSERT INTO ai_messages (conversation_id, role, content, tool_name, tool_input) VALUES
    (1, 'user',      'Can you find us a couch under $700?', NULL, NULL),
    (1, 'tool',      NULL, 'search_products', '{"query": "sofa", "max_price": 700}'),
    (1, 'assistant', 'I found the IKEA KIVIK sofa for $649 and added it as an option on your Couch item.', NULL, NULL);

INSERT INTO activity (move_id, actor_id, action, entity_type, entity_id, details) VALUES
    (1, 2,    'item_added',       'item',    1, '{"name": "Couch"}'),
    (1, 1,    'expense_logged',   'expense', 1, '{"amount": 25.00}'),
    (1, NULL, 'product_suggested','item',    1, '{"product_id": 1}');

-- A group must have exactly one owner at transaction commit. The unique index
-- above prevents multiple owners; this deferred trigger prevents zero owners.
CREATE OR REPLACE FUNCTION enforce_exactly_one_move_owner()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    affected_move_id INTEGER;
    affected_move_ids INTEGER[];
    owner_count INTEGER;
BEGIN
    IF TG_TABLE_NAME = 'moves' THEN
        affected_move_ids := ARRAY[NEW.move_id];
    ELSIF TG_OP = 'DELETE' THEN
        affected_move_ids := ARRAY[OLD.move_id];
    ELSIF TG_OP = 'UPDATE' AND OLD.move_id IS DISTINCT FROM NEW.move_id THEN
        affected_move_ids := ARRAY[OLD.move_id, NEW.move_id];
    ELSE
        affected_move_ids := ARRAY[NEW.move_id];
    END IF;

    FOREACH affected_move_id IN ARRAY affected_move_ids LOOP
        IF NOT EXISTS (SELECT 1 FROM moves WHERE move_id = affected_move_id) THEN
            CONTINUE;
        END IF;

        SELECT COUNT(*) INTO owner_count
        FROM move_members
        WHERE move_id = affected_move_id AND role = 'owner';

        IF owner_count <> 1 THEN
            RAISE EXCEPTION 'Move % must have exactly one owner', affected_move_id
                USING ERRCODE = '23514';
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER moves_require_exactly_one_owner
AFTER INSERT ON moves
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_exactly_one_move_owner();

CREATE CONSTRAINT TRIGGER members_require_exactly_one_owner
AFTER INSERT OR UPDATE OR DELETE ON move_members
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_exactly_one_move_owner();
