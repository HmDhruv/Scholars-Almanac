/**
 * The Scholar's Almanac HTTP API. Every route is scoped to the signed-in
 * student (req.student.id) — no client-supplied identifiers are trusted.
 */
const express = require('express');
const {
  hashPassword, verifyPassword, createSession, destroySession,
  setSessionCookie, clearSessionCookie, requireAuth,
} = require('./auth');
const { query } = require('./db');
const {
  getProfile, loadState, createSubjects, getSubjects, getSubjectOwned,
  snapshotSubject, refreshSnapshots,
} = require('./data');
const { skipAdvice, summarise, predict, PASS_THRESHOLD } = require('./compute');
const { buildSystemPrompt, streamChat, AssistantNotConfigured } = require('./assistant');
const { limiter } = require('./limit');
const tracker = require('./tracker');

const router = express.Router();

// Blunt credential stuffing and runaway assistant calls before any route body runs.
const authLimiter = limiter({ max: 20, windowMs: 60_000, message: 'Too many attempts — wait a minute and try again.' });
const chatLimiter = limiter({ max: 20, windowMs: 60_000, message: 'The assistant is being asked too much at once — pause for a moment.' });
router.use('/auth', authLimiter);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function bad(res, message) {
  return res.status(400).json({ error: message });
}

/* ------------------------------------------------------------------ auth */

router.post('/auth/register', async (req, res, next) => {
  try {
    const { email, password, role = 'student', code = '' } = req.body || {};
    if (!email || !EMAIL_RE.test(String(email).trim())) return bad(res, 'A valid email is required.');
    if (!password || String(password).length < 6) return bad(res, 'Password must be at least 6 characters.');

    // Faculty accounts are opt-in: they need the shared code from .env and can
    // only ever read the class roll, never an individual student's record.
    let accountRole = 'student';
    if (role === 'faculty') {
      const expected = process.env.FACULTY_CODE;
      if (!expected) return bad(res, 'Faculty sign-up is disabled on this server (set FACULTY_CODE in .env).');
      if (String(code) !== expected) return bad(res, 'Incorrect faculty code.');
      accountRole = 'faculty';
    }

    const existing = await query('SELECT 1 FROM students WHERE lower(email) = lower($1)', [String(email).trim()]);
    if (existing.rowCount) return res.status(409).json({ error: 'An account with that email already exists.' });

    const password_hash = await hashPassword(String(password));
    const { rows } = await query(
      `INSERT INTO students (email, password_hash, name, role, onboarded) VALUES ($1, $2, '', $3, $4)
       RETURNING id`,
      [String(email).trim(), password_hash, accountRole, accountRole === 'faculty']
    );
    const session = await createSession(rows[0].id);
    setSessionCookie(res, session.token, session.expires);
    res.status(201).json({ id: rows[0].id, email: rows[0].email, onboarded: accountRole === 'faculty', role: accountRole });
  } catch (err) { next(err); }
});

router.post('/auth/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return bad(res, 'Email and password are required.');

    const { rows } = await query('SELECT * FROM students WHERE lower(email) = lower($1)', [String(email).trim()]);
    const student = rows[0];
    if (!student || !(await verifyPassword(String(password), student.password_hash))) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }
    const session = await createSession(student.id);
    setSessionCookie(res, session.token, session.expires);
    res.json({ id: student.id, email: student.email, onboarded: student.onboarded, role: student.role });
  } catch (err) { next(err); }
});

router.post('/auth/logout', async (req, res, next) => {
  try {
    await destroySession(req.sessionToken);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/auth/session', (req, res) => {
  if (!req.student) return res.status(401).json({ error: 'Not signed in' });
  res.json({ id: req.student.id, email: req.student.email, onboarded: req.student.onboarded, role: req.student.role });
});

/* -------------------------------------------------------------- onboarding */

router.post('/onboarding', requireAuth, async (req, res, next) => {
  try {
    const { profile = {}, courses = [] } = req.body || {};
    const required = ['name', 'usn', 'college', 'degree', 'programme'];
    for (const field of required) {
      if (!profile[field] || !String(profile[field]).trim()) return bad(res, `Please complete ${field}.`);
    }
    if (!Array.isArray(courses) || !courses.length) return bad(res, 'Enrol at least one course.');

    await query(
      `UPDATE students SET name=$1, usn=$2, college=$3, degree=$4, programme=$5, semester=$6, onboarded=TRUE
        WHERE id=$7`,
      [
        String(profile.name).trim(), String(profile.usn).trim(), String(profile.college).trim(),
        String(profile.degree).trim(), String(profile.programme).trim(),
        String(profile.semester || 'I'), req.student.id,
      ]
    );

    const created = await createSubjects(req.student.id, courses);
    await refreshSnapshots(req.student.id);

    const state = await loadState(req.student.id);
    res.json({
      ...state,
      recognised: created.filter((c) => c.recognized).length,
      scaffolded: created.filter((c) => !c.recognized).length,
    });
  } catch (err) { next(err); }
});

router.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const { name, usn, college, degree, programme, semester } = req.body || {};
    const current = await getProfile(req.student.id);
    const next_vals = {
      name: name != null ? String(name).trim() : current.name,
      usn: usn != null ? String(usn).trim() : current.usn,
      college: college != null ? String(college).trim() : current.college,
      degree: degree != null ? String(degree).trim() : current.degree,
      programme: programme != null ? String(programme).trim() : current.programme,
      semester: semester != null ? String(semester) : current.semester,
    };
    if (!next_vals.name) return bad(res, 'Name cannot be empty.');
    await query(
      `UPDATE students SET name=$1, usn=$2, college=$3, degree=$4, programme=$5, semester=$6 WHERE id=$7`,
      [next_vals.name, next_vals.usn, next_vals.college, next_vals.degree, next_vals.programme, next_vals.semester, req.student.id]
    );
    res.json({ profile: await getProfile(req.student.id) });
  } catch (err) { next(err); }
});

/* ------------------------------------------------------------------ state */

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const state = await loadState(req.student.id);
    res.json({ ...state, passThreshold: PASS_THRESHOLD });
  } catch (err) { next(err); }
});

/* --------------------------------------------------------------- subjects */

router.post('/subjects', requireAuth, async (req, res, next) => {
  try {
    const { name } = req.body || {};
    if (!name || !String(name).trim()) return bad(res, 'Course name is required.');
    const [created] = await createSubjects(req.student.id, [String(name).trim()]);
    await snapshotSubject(req.student.id, {
      id: created.subject.id, score: created.subject.score,
      attended: created.subject.attended, total: created.subject.total,
      done_topics: 0, topic_count: 0,
    });
    const subjects = await getSubjects(req.student.id);
    const subject = subjects.find((s) => s.id === created.subject.id);
    res.status(201).json({ subject, recognized: created.recognized, summary: summarise(subjects) });
  } catch (err) { next(err); }
});

router.patch('/subjects/:id', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const subject = await getSubjectOwned(req.student.id, req.params.id);
    if (!subject) return res.status(404).json({ error: 'Course not found.' });

    const score = body.score != null ? Number(body.score) : Number(subject.score);
    let attended = body.attended != null ? Math.max(0, Math.floor(Number(body.attended))) : subject.attended;
    let total = body.total != null ? Math.max(0, Math.floor(Number(body.total))) : subject.total;
    const notes = body.notes != null ? String(body.notes).slice(0, 4000) : subject.notes;

    if (Number.isNaN(score) || score < 0 || score > 100) return bad(res, 'Score must be between 0 and 100.');
    if (Number.isNaN(attended) || Number.isNaN(total)) return bad(res, 'Attendance must be a number.');
    if (attended > total) {
      // keep the ledger coherent: you cannot have attended more classes than were held
      attended = total;
    }
    if (body.name != null && !String(body.name).trim()) return bad(res, 'Course name cannot be empty.');

    await query(
      `UPDATE subjects SET score=$1, attended=$2, total=$3, notes=$4, name=COALESCE($5, name)
        WHERE id=$6 AND student_id=$7`,
      [score, attended, total, notes, body.name != null ? String(body.name).trim() : null, subject.id, req.student.id]
    );

    const subjects = await getSubjects(req.student.id);
    const updated = subjects.find((s) => s.id === subject.id);
    await snapshotSubject(req.student.id, updated);
    res.json({ subject: updated, advice: updated.advice, summary: summarise(subjects) });
  } catch (err) { next(err); }
});

router.delete('/subjects/:id', requireAuth, async (req, res, next) => {
  try {
    const subject = await getSubjectOwned(req.student.id, req.params.id);
    if (!subject) return res.status(404).json({ error: 'Course not found.' });
    await query('DELETE FROM subjects WHERE id = $1 AND student_id = $2', [subject.id, req.student.id]);
    const subjects = await getSubjects(req.student.id);
    res.json({ ok: true, summary: summarise(subjects) });
  } catch (err) { next(err); }
});

/* ----------------------------------------------------------------- topics */

router.patch('/topics/:id', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const { rows } = await query(
      `SELECT t.id, t.done, m.subject_id, s.student_id
         FROM topics t
         JOIN modules m ON m.id = t.module_id
         JOIN subjects s ON s.id = m.subject_id
        WHERE t.id = $1`,
      [req.params.id]
    );
    const topic = rows[0];
    if (!topic || topic.student_id !== req.student.id) return res.status(404).json({ error: 'Topic not found.' });

    const done = body.done != null ? Boolean(body.done) : !topic.done;
    await query('UPDATE topics SET done = $1, done_at = $2 WHERE id = $3', [done, done ? new Date().toISOString() : null, topic.id]);

    const subjects = await getSubjects(req.student.id);
    const subject = subjects.find((s) => s.id === topic.subject_id);
    await snapshotSubject(req.student.id, subject);
    res.json({ subject, summary: summarise(subjects) });
  } catch (err) { next(err); }
});

/* -------------------------------------------------------------- analytics */

router.get('/analytics', requireAuth, async (req, res, next) => {
  try {
    const days = Math.min(365, Math.max(7, Number(req.query.days) || 60));
    await refreshSnapshots(req.student.id);

    const { rows } = await query(
      `SELECT sn.subject_id, sub.name, sn.taken_on::text AS taken_on,
              sn.score::float AS score, sn.attendance_pct::float AS attendance_pct, sn.syllabus_pct::float AS syllabus_pct
         FROM snapshots sn
         JOIN subjects sub ON sub.id = sn.subject_id
        WHERE sn.student_id = $1 AND sn.taken_on >= current_date - ($2::int - 1)
        ORDER BY sn.taken_on`,
      [req.student.id, days]
    );

    const byDate = new Map();
    const bySubject = new Map();
    for (const r of rows) {
      if (!byDate.has(r.taken_on)) byDate.set(r.taken_on, []);
      byDate.get(r.taken_on).push(r);
      if (!bySubject.has(r.subject_id)) bySubject.set(r.subject_id, { id: r.subject_id, name: r.name, points: [] });
      bySubject.get(r.subject_id).points.push({ date: r.taken_on, score: r.score, attendance: r.attendance_pct, syllabus: r.syllabus_pct });
    }

    const overall = [...byDate.entries()].map(([date, list]) => {
      const avg = (key) => list.reduce((a, r) => a + r[key], 0) / list.length;
      return {
        date,
        score: Math.round(avg('score') * 100) / 100,
        cgpa: Math.round((avg('score') / 10) * 100) / 100,
        attendance: Math.round(avg('attendance_pct') * 100) / 100,
        syllabus: Math.round(avg('syllabus_pct') * 100) / 100,
      };
    });

    res.json({ days, overall, subjects: [...bySubject.values()], rows: rows.length });
  } catch (err) { next(err); }
});

/* --------------------------------------------------------------- predictor */

router.get('/predict', requireAuth, async (req, res, next) => {
  try {
    const targetGpa = Number(req.query.target);
    const weight = req.query.weight != null ? Number(req.query.weight) : 0.6;
    if (Number.isNaN(targetGpa) || targetGpa <= 0 || targetGpa > 10) return bad(res, 'Target CGPA must be between 0 and 10.');
    const subjects = await getSubjects(req.student.id);
    if (!subjects.length) return bad(res, 'No courses enrolled yet.');
    res.json(predict(subjects, targetGpa * 10, weight));
  } catch (err) { next(err); }
});

/* ----------------------------------------------------------------- planner */

router.post('/planner', requireAuth, async (req, res, next) => {
  try {
    const { title, kind = 'task', due_date = null, subject_id = null } = req.body || {};
    if (!title || !String(title).trim()) return bad(res, 'A title is required.');
    if (!['task', 'exam'].includes(kind)) return bad(res, 'Kind must be task or exam.');
    if (subject_id) {
      const owner = await getSubjectOwned(req.student.id, subject_id);
      if (!owner) return bad(res, 'Unknown course.');
    }
    const { rows } = await query(
      `INSERT INTO planner_items (student_id, subject_id, kind, title, due_date)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.student.id, subject_id || null, kind, String(title).trim(), due_date || null]
    );
    res.status(201).json({ item: rows[0] });
  } catch (err) { next(err); }
});

router.patch('/planner/:id', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const { rows } = await query('SELECT * FROM planner_items WHERE id = $1 AND student_id = $2', [req.params.id, req.student.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Item not found.' });
    const item = rows[0];
    const updated = await query(
      `UPDATE planner_items SET title=$1, due_date=$2, done=$3, kind=$4 WHERE id=$5 RETURNING *`,
      [
        body.title != null ? String(body.title).trim() : item.title,
        body.due_date !== undefined ? body.due_date : item.due_date,
        body.done != null ? Boolean(body.done) : item.done,
        body.kind && ['task', 'exam'].includes(body.kind) ? body.kind : item.kind,
        item.id,
      ]
    );
    res.json({ item: updated.rows[0] });
  } catch (err) { next(err); }
});

router.delete('/planner/:id', requireAuth, async (req, res, next) => {
  try {
    const { rowCount } = await query('DELETE FROM planner_items WHERE id = $1 AND student_id = $2', [req.params.id, req.student.id]);
    if (!rowCount) return res.status(404).json({ error: 'Item not found.' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

/* --------------------------------------------------------------- assistant */

router.get('/assistant/history', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT id, role, content, created_at FROM chat_messages WHERE student_id = $1 ORDER BY id DESC LIMIT 60',
      [req.student.id]
    );
    res.json({ messages: rows.reverse(), configured: Boolean(process.env.AI_API_KEY) });
  } catch (err) { next(err); }
});

router.delete('/assistant/history', requireAuth, async (req, res, next) => {
  try {
    await query('DELETE FROM chat_messages WHERE student_id = $1', [req.student.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post('/assistant/chat', authLimiter, chatLimiter, requireAuth, async (req, res, next) => {
  let persistedUser = false;
  try {
    const { messages = [] } = req.body || {};
    const usable = messages
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && m.content)
      .slice(-16)
      .map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));

    if (!usable.length || usable[usable.length - 1].role !== 'user') return bad(res, 'Send a message first.');
    if (usable[usable.length - 1].content.length > 4000) return bad(res, 'Message too long.');
    if (!process.env.AI_API_KEY) {
      return res.status(503).json({ error: 'The AI key is not configured yet. Add AI_API_KEY to .env and restart the server.' });
    }

    const state = await loadState(req.student.id);
    const system = buildSystemPrompt(state.profile, state.subjects, state.planner);

    await query('INSERT INTO chat_messages (student_id, role, content) VALUES ($1, $2, $3)',
      [req.student.id, 'user', usable[usable.length - 1].content]);
    persistedUser = true;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (res.flushHeaders) res.flushHeaders();

    let full = '';
    try {
      const deltas = await streamChat({ system, messages: usable });
      for await (const delta of deltas) {
        full += delta;
        res.write(`data: ${JSON.stringify({ delta })}\n\n`);
      }
    } catch (streamErr) {
      if (streamErr instanceof AssistantNotConfigured || streamErr.code === 'no_key') {
        res.write(`data: ${JSON.stringify({ error: 'no_key', message: 'The AI key is not configured yet. Add AI_API_KEY to .env and restart the server.' })}\n\n`);
        res.end();
        return;
      }
      res.write(`data: ${JSON.stringify({ error: 'provider', message: streamErr.message })}\n\n`);
      res.end();
      return;
    }

    if (full) {
      await query('INSERT INTO chat_messages (student_id, role, content) VALUES ($1, $2, $3)',
        [req.student.id, 'assistant', full]);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: 'server', message: err.message })}\n\n`);
      res.end();
      return;
    }
    if (persistedUser) { /* user message already stored; harmless */ }
    next(err);
  }
});

// Round-two tracker features (timetable, study log, report, backup, class roll).
router.use(tracker);

module.exports = router;
