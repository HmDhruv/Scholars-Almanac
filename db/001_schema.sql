-- Scholar's Almanac — Postgres schema
-- Applied idempotently by db/migrate.js (tracked in schema_migrations).

CREATE TABLE IF NOT EXISTS students (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  usn           TEXT NOT NULL DEFAULT '',
  college       TEXT NOT NULL DEFAULT '',
  degree        TEXT NOT NULL DEFAULT '',
  programme     TEXT NOT NULL DEFAULT '',
  semester      TEXT NOT NULL DEFAULT 'I',
  onboarded     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_student_idx ON sessions (student_id);

CREATE TABLE IF NOT EXISTS subjects (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  symbol      TEXT NOT NULL DEFAULT '📘',
  descr       TEXT NOT NULL DEFAULT '',
  recognized  BOOLEAN NOT NULL DEFAULT FALSE,
  score       NUMERIC(5,2) NOT NULL DEFAULT 75,
  attended    INTEGER NOT NULL DEFAULT 30,
  total       INTEGER NOT NULL DEFAULT 40,
  notes       TEXT NOT NULL DEFAULT '',
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subjects_student_idx ON subjects (student_id, position);

CREATE TABLE IF NOT EXISTS modules (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL DEFAULT 0,
  title      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS modules_subject_idx ON modules (subject_id, position);

CREATE TABLE IF NOT EXISTS topics (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id  UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL DEFAULT 0,
  text       TEXT NOT NULL,
  done       BOOLEAN NOT NULL DEFAULT FALSE,
  done_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS topics_module_idx ON topics (module_id, position);

CREATE TABLE IF NOT EXISTS resources (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'web' CHECK (kind IN ('youtube','web')),
  label      TEXT NOT NULL,
  url        TEXT NOT NULL,
  position   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS resources_subject_idx ON resources (subject_id, position);

-- One row per subject per day: the raw material for the trend charts.
CREATE TABLE IF NOT EXISTS snapshots (
  id            BIGSERIAL PRIMARY KEY,
  student_id    UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id    UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  taken_on      DATE NOT NULL,
  score         NUMERIC(5,2) NOT NULL,
  attendance_pct NUMERIC(6,2) NOT NULL,
  syllabus_pct  NUMERIC(6,2) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, subject_id, taken_on)
);
CREATE INDEX IF NOT EXISTS snapshots_student_idx ON snapshots (student_id, taken_on);

-- Study planner: ordinary tasks and exam dates (kind = 'exam' shows a countdown).
CREATE TABLE IF NOT EXISTS planner_items (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id UUID REFERENCES subjects(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'task' CHECK (kind IN ('task','exam')),
  title      TEXT NOT NULL,
  due_date   DATE,
  done       BOOLEAN NOT NULL DEFAULT FALSE,
  position   INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS planner_student_idx ON planner_items (student_id, due_date);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         BIGSERIAL PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_student_idx ON chat_messages (student_id, id);
