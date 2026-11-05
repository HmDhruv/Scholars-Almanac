# Scholar's Almanac

A web-based **student progress, syllabus and attendance tracker** — one hand-kept
ledger for every score, every syllabus line, and the margin beneath the 75% rule.

Vanilla HTML/CSS/JavaScript on the front, an Express API over **Postgres** at the
back, multi-student login, a weekly timetable that marks its own attendance,
a study log with streaks, analytics and grade prediction, a printable progress
report, a faculty class roll, and an AI study assistant.

---

## 1. What it does

| Area | What you get |
|---|---|
| **Accounts** | Multi-student register/sign-in, bcrypt hashes, opaque session cookies, each record scoped to its owner. Optional **faculty** accounts read a class roll only. |
| **Progress** | Score sliders, 10-point CGPA, syllabus completion at topic level, three-stage course recognition (exact → alias → substring) over 17 curated course templates. |
| **Attendance** | The report's exact 75% skip-advice, a weekly **timetable** whose ticks write straight into the ledger, quick reckoning with undo, an alert rail and browser notifications. |
| **Suggestions** | Tiered reading list ordered by urgency, with curated resources per course. |
| **Planner** | Exam countdowns, study tasks, and a **study log** with a daily streak. |
| **Analytics** | Daily snapshots feeding attendance, score/CGPA and syllabus trend charts. |
| **Predictor** | Name a target CGPA; it works backwards through the final's weightage. |
| **Report** | Print/PDF transcript of the semester, JSON **backup and restore**. |
| **Assistant** | Streaming AI tutor (any OpenAI-compatible API) that is given your record as context; the key never reaches the browser. |

---

## 2. Quick start

```bash
npm install
cp .env.example .env      # then edit .env (see below)
npm run migrate           # optional — the server also migrates on boot
npm start                 # http://localhost:3000
```

`npm test` runs four suites against a running server: API/algorithm, tracker
features, the assistant (against a local mock provider) and a jsdom boot of the
real page.

### `.env`

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | Postgres connection string (Neon, Supabase, or a local instance). |
| `AI_API_KEY` | Z.ai (or any OpenAI-compatible) key. Leave empty to run without the assistant. |
| `AI_BASE_URL` | Default `https://api.z.ai/api/paas/v4`. |
| `AI_MODEL` | Default `glm-4.5`. |
| `FACULTY_CODE` | Shared code for "Account type = Faculty" sign-ups. Delete the line to disable faculty sign-up. |
| `SESSION_SECRET` | Long random string; required in production. |
| `PORT` | Default `3000`. |

`.env` is gitignored — never commit it.

---

## 3. Architecture

```
Browser (public/index.html + styles.css + app.js)
   │  fetch('/api/…')  — session cookie, no tokens in JS
   ▼
Express (server/)
   ├─ index.js   static files, security headers, migrate-on-boot
   ├─ api.js     auth · onboarding · subjects · analytics · predictor · planner · assistant
   ├─ tracker.js timetable · study log · report · backup/restore · class roll
   ├─ auth.js    bcrypt + DB-backed sessions
   ├─ data.js    state assembly, template instantiation, daily snapshots
   ├─ compute.js the 75% algorithm, GPA, tiering, predictor  (pure functions)
   ├─ templates.js  17 curated course compendia
   ├─ assistant.js  system prompt + streaming client
   └─ limit.js   in-memory rate limiter
   ▼
Postgres (db/001_schema.sql + db/002_tracker.sql, applied by db/migrate.js)
```

The browser never computes attendance or CGPA: every number it renders is
produced server-side, stored per student, and re-served on the next login.

### Entity relationship diagram

```mermaid
erDiagram
    students ||--o{ sessions      : "signs in"
    students ||--o{ subjects      : "enrols"
    students ||--o{ planner_items : "plans"
    students ||--o{ snapshots     : "is measured by"
    students ||--o{ chat_messages : "talks"
    students ||--o{ timetable_slots : "attends"
    students ||--o{ session_logs  : "ticks"
    students ||--o{ study_logs    : "logs time"
    subjects ||--o{ modules       : "contains"
    subjects ||--o{ resources     : "links to"
    subjects ||--o{ timetable_slots : "is scheduled as"
    subjects ||--o{ session_logs  : "is counted by"
    subjects ||--o{ planner_items : "is linked to"
    subjects ||--o{ snapshots     : "is tracked in"
    modules ||--o{ topics         : "contains"

    students {
      uuid id PK
      text email UK
      text password_hash
      text name usn college degree programme semester
      text role "student | faculty"
      bool onboarded
    }
    subjects {
      uuid id PK
      uuid student_id FK
      text name symbol descr
      bool recognized
      numeric score
      int attended
      int total
      int position
    }
    modules   { uuid id PK  uuid subject_id FK  int position  text title }
    topics    { uuid id PK  uuid module_id FK  int position  text text  bool done }
    resources { uuid id PK  uuid subject_id FK  text kind label url  int position }
    timetable_slots { uuid id PK  uuid student_id FK  uuid subject_id FK  int day_of_week  text start_time end_time  text label room }
    session_logs    { uuid id PK  uuid student_id FK  uuid slot_id FK  uuid subject_id FK  date session_date  text status }
    study_logs      { bigserial id PK  uuid student_id FK  uuid subject_id FK  date studied_on  int minutes }
    planner_items   { uuid id PK  uuid student_id FK  uuid subject_id FK  text kind title  date due_date  bool done }
    snapshots       { bigserial id PK  uuid student_id FK  uuid subject_id FK  date taken_on  numeric score attendance_pct syllabus_pct }
    chat_messages   { bigserial id PK  uuid student_id FK  text role content }
    sessions        { text token PK  uuid student_id FK  timestamptz expires_at }
```

**Why `snapshots`?** One row per subject per day, written on every edit. That is
what turns "my CGPA is 7.5" into a line you can look at, and it is what the
analytics charts read.

---

## 4. The 75% rule, exactly as implemented

For a course with `a` classes attended out of `t` held (`server/compute.js`):

- **At or above the threshold** (`100·a/t ≥ 75`) — classes you may still miss:

  ```
  k_max = floor(a / 0.75 − t)
  ```

  `k_max ≤ 0` means *attend every remaining class*.

- **Below the threshold** — consecutive classes you must attend to recover:

  ```
  m_min = ceil(3t − 4a)
  ```

Verification cases asserted in `test/api.test.js`:

| Attended / Held | % | Counsel |
|---|---|---|
| 30 / 40 | 75.0 | may skip 0 — attend every class |
| 35 / 40 | 87.5 | may skip **6** |
| 25 / 30 | 83.3 | may skip **3** |
| 31 / 41 | 75.6 | may skip 0 |
| 20 / 40 | 50.0 | must attend the next **40** |

Tiering (§3.2.3): `≥ 85` strong · `65–84` mid · `< 65` weak — drives the card
tint and the wording of every suggestion.

GPA uses the standard 10-point Indian engineering scale (`90→10 … 40→3`),
and the predictor solves `target = current·(1−w) + exam·w` for `exam`.

### Timetable arithmetic

Each tick of a timetable slot moves one course's counters:

| Action | `attended` | `total` |
|---|---|---|
| mark present | +1 | +1 |
| mark absent | — | +1 |
| switch present ↔ absent | ±1 | — |
| clear the tick | −1 if it was present | −1 |
| delete the whole slot | −(its present ticks) | −(its sessions) |

Logging on the wrong weekday is rejected, and a second student cannot tick
someone else's slot — both asserted in `test/tracker.test.js`.

---

## 5. API

All routes are `/api/…`, JSON, session-cookie authenticated.

| Method | Route | Purpose |
|---|---|---|
| POST | `/auth/register` · `/auth/login` · `/auth/logout` | accounts (`role: 'faculty'` + `code` for faculty) |
| GET | `/auth/session` | who am I |
| POST | `/onboarding` | profile + first courses (creates the module trees) |
| GET/POST/PATCH/DELETE | `/subjects[/:id]` | courses, scores, attendance counters |
| PATCH | `/topics/:id` | tick a syllabus topic |
| GET | `/analytics?days=` | daily snapshot series |
| GET | `/predict?target=&weight=` | finals required per course |
| POST/PATCH/DELETE | `/planner[/:id]` | tasks and exams |
| GET/POST/DELETE | `/timetable[/:id]` | weekly timetable |
| POST | `/timetable/log` | tick one occurrence (`present` / `absent` / `null`) |
| GET/POST/DELETE | `/study[/:id]` | study minutes + streak |
| GET | `/report` | everything the printable report needs |
| GET | `/backup` · POST | `/restore` | JSON export and import |
| GET | `/class` | faculty class roll (faculty role only) |
| GET/POST/DELETE | `/assistant/history` · POST `/assistant/chat` | AI tutor (SSE stream) |

Auth and assistant routes are rate-limited (20 requests/minute/IP/endpoint).

---

## 6. Tests

```bash
npm start &          # server must be running
npm test             # api · tracker · assistant · dom  (≈213 checks)
```

- `test/api.test.js` — the 75% boundary cases, auth, onboarding, syllabus,
  analytics, predictor, planner, account isolation, static assets.
- `test/tracker.test.js` — timetable arithmetic, study streak, report,
  backup/restore, faculty roll, rate limiter.
- `test/assistant.test.js` — streaming path against a local mock provider.
- `test/dom.test.js` — boots the real page in jsdom and exercises the ledger,
  drawer, sliders, charts, countdown, timetable tick, study log, report print.

---

## 7. Running it for other people

Any Node host with a Postgres connection string works.

**Render (free tier, easiest)**

1. Push this folder to GitHub.
2. render.com → **New → Web Service** → pick the repo.
3. Build command `npm install`, start command `npm start`.
4. **Environment** → add `DATABASE_URL`, `SESSION_SECRET`, `FACULTY_CODE`,
   and optionally `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` → **Save**.
5. Deploy; your app lives at `https://<your-service>.onrender.com`.
   Every visitor opens that URL and clicks **Create account**.

**Docker**

```bash
docker build -t almanac .
docker run -p 3000:3000 --env-file .env almanac
```

**Railway / Fly / any VPS** — same shape: set the environment variables, run
`npm start`, put it behind HTTPS. Set `NODE_ENV=production` so the session
cookie becomes `Secure`.

> Hosted Postgres: create a project on neon.tech or supabase.com, copy the
> pooled connection string into `DATABASE_URL`, and add your own network to the
> allowed list if the provider asks.

---

## 8. Project layout

```
public/    index.html · styles.css · app.js      the almanac itself
server/    index · api · tracker · auth · data · compute · templates · assistant · limit · db
db/        001_schema.sql · 002_tracker.sql · migrate.js
test/      api · tracker · assistant · dom
```

Report fidelity: the onboarding flow, dashboard, Progress, Suggestions,
Attendance, Course Compendium drawer and the parchment theme follow the project
report; the report's own verification cases are asserted in the test suite.
