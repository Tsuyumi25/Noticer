PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tags_dict (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name  TEXT NOT NULL UNIQUE,
  emoji TEXT NOT NULL DEFAULT '',
  color TEXT,
  note  TEXT
);

-- `root_id` is the card's own tag: every record of a card carries it, nobody picks it, and it is in `event_tags` of none.
-- A quick note belongs to no card and has none.
CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id     TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
  time_offset INTEGER NOT NULL DEFAULT 0,
  event_at    INTEGER GENERATED ALWAYS AS (created_at + time_offset) STORED,
  note        TEXT,
  root_id     INTEGER REFERENCES tags_dict(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_events_event_at ON events (event_at);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON events (created_at);
CREATE INDEX IF NOT EXISTS idx_events_card_id ON events (card_id);
CREATE INDEX IF NOT EXISTS idx_events_root_id ON events (root_id);

CREATE TABLE IF NOT EXISTS unit_dict (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
) STRICT;

-- A tag someone picked for a record, in the order they picked them; the card's root is on the record itself.
CREATE TABLE IF NOT EXISTS event_tags (
  id       INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  tag_id   INTEGER NOT NULL REFERENCES tags_dict(id) ON DELETE RESTRICT,
  UNIQUE (event_id, tag_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_event_tags_tag_id ON event_tags (tag_id);

-- A number a record carries, in the unit its owner carries numbers in: on one of its tags, or on the record itself
-- when `tag_id` is NULL, which is what the card's root tag carries. One number per owner.
CREATE TABLE IF NOT EXISTS event_values (
  id       INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  tag_id   INTEGER REFERENCES tags_dict(id) ON DELETE RESTRICT,
  unit_id  INTEGER NOT NULL REFERENCES unit_dict(id) ON DELETE RESTRICT,
  value    ANY NOT NULL CHECK (typeof(value) IN ('integer', 'real'))
) STRICT;

CREATE INDEX IF NOT EXISTS idx_event_values_event_id ON event_values (event_id);
CREATE INDEX IF NOT EXISTS idx_event_values_unit_id ON event_values (unit_id);
-- One number per tag, and one that belongs to the record itself.
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_values_tag ON event_values (event_id, tag_id) WHERE tag_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_values_own ON event_values (event_id) WHERE tag_id IS NULL;

-- The answers to a card's single-choice questions, such as a mood, under the keys its settings name.
CREATE TABLE IF NOT EXISTS event_facts (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  key      TEXT NOT NULL,
  value    TEXT NOT NULL,
  PRIMARY KEY (event_id, key)
) STRICT;

-- Any file kept with an event; its bytes sit in the attachments folder under `id`, and a thumbnail the browser drew
-- under `id.thumb` when `thumb` is 1; `width`/`height` are a picture's or video's pixels when known. An upload belongs
-- to no event until the checkin or edit carrying it is saved.
CREATE TABLE IF NOT EXISTS checkin_attachments (
  id          TEXT    PRIMARY KEY,
  checkin_id  INTEGER REFERENCES events(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  type        TEXT    NOT NULL,
  size        INTEGER NOT NULL,
  thumb       INTEGER NOT NULL DEFAULT 0,
  width       INTEGER,
  height      INTEGER,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkin_attachments_checkin_id ON checkin_attachments (checkin_id);

CREATE TABLE IF NOT EXISTS event_versions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  device     TEXT    NOT NULL,
  edited_at  INTEGER NOT NULL,
  shown      INTEGER NOT NULL DEFAULT 0 CHECK (shown IN (0, 1)),
  deleted    INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  event_at   INTEGER,
  note       TEXT,
  -- The tags and the numbers that version carried, as JSON: ["跑步"] and [{"tag":"跑步","value":20,"unit":"分鐘"}].
  tags       TEXT    NOT NULL DEFAULT '[]',
  amounts    TEXT    NOT NULL DEFAULT '[]',
  facts      TEXT    NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_event_versions_event_id ON event_versions (event_id);

CREATE TABLE IF NOT EXISTS cards (
  id       TEXT PRIMARY KEY,
  position INTEGER NOT NULL,
  def      TEXT NOT NULL CHECK (json_valid(def))
) STRICT;

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL CHECK (json_valid(value))
) STRICT;

-- A day whose productivity card holds other than its default number of cells; `day_key` as the card names its days.
CREATE TABLE IF NOT EXISTS day_denominators (
  card_id TEXT    NOT NULL,
  day_key TEXT    NOT NULL,
  denom   INTEGER NOT NULL CHECK (denom > 0),
  PRIMARY KEY (card_id, day_key)
) STRICT;

-- How long a record lasted, in seconds: what a timer measured. A number on a tag is a separate thing.
CREATE TABLE IF NOT EXISTS event_durations (
  event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  seconds  INTEGER NOT NULL CHECK (seconds >= 0)
) STRICT;

-- The one timer running, if any: the card it records to, the tags picked before it started, as JSON names, and when.
CREATE TABLE IF NOT EXISTS timers (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  card_id    TEXT    NOT NULL,
  tags       TEXT    NOT NULL CHECK (json_valid(tags)),
  started_at INTEGER NOT NULL
) STRICT;

-- Every tag a record carries: its card's root plus the tags someone picked, each once.
CREATE VIEW IF NOT EXISTS record_tags (event_id, tag_id) AS
  SELECT id, root_id FROM events WHERE root_id IS NOT NULL
  UNION
  SELECT event_id, tag_id FROM event_tags;

PRAGMA user_version = 3;
