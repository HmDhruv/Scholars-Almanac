-- Scholar's Almanac — round 2: timetable attendance, study log, faculty view.
-- A separate file so db/migrate.js applies it exactly once, on top of 001.

-- Role is 'student' for everyone who keeps an almanac; 'faculty' accounts can
-- only read the class roll (GET /api/class) and never an individual record.
ALTER TABLE students ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'student';

-- A weekly recurring class: Monday 09:00–10:00, DBMS, Lab 2.
CREATE TABLE IF NOT EXISTS timetable_slots (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id  UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0 = Sunday
  start_time  TEXT NOT NULL CHECK (start_time ~ '^[0-9]{2}:[0-9]{2}$'),
  end_time    TEXT NOT NULL CHECK (end_time   ~ '^[0-9]{2}:[0-9]{2}$'),
  label       TEXT NOT NULL DEFAULT '',
  room        TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS timetable_student_day_idx ON timetable_slots (student_id, day_of_week, start_time);

-- One tick per slot per date. Writing a row here advances the subject's
-- attended/held counters; deleting it walks them back.
CREATE TABLE IF NOT EXISTS session_logs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id   UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  slot_id      UUID NOT NULL REFERENCES timetable_slots(id) ON DELETE CASCADE,
  subject_id   UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  session_date DATE NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('present','absent')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (slot_id, session_date)
);
CREATE INDEX IF NOT EXISTS session_logs_student_idx ON session_logs (student_id, session_date);

-- Minutes studied per day (optionally per course) — feeds the streak counter.
CREATE TABLE IF NOT EXISTS study_logs (
  id         BIGSERIAL PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id UUID REFERENCES subjects(id) ON DELETE CASCADE,
  studied_on DATE NOT NULL,
  minutes    INTEGER NOT NULL CHECK (minutes > 0 AND minutes <= 1440),
  note       TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS study_logs_unique_idx
  ON study_logs (student_id, studied_on, COALESCE(subject_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS study_logs_student_idx ON study_logs (student_id, studied_on);
