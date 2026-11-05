/**
 * Round-two tracker features: the weekly timetable that marks attendance,
 * the study log with its streak, the printable report, JSON backup/restore,
 * and the faculty class roll. Mounted by server/api.js.
 */
const express = require('express');
const { query, tx } = require('./db');
const { requireAuth } = require('./auth');
const { getProfile, getSubjects, getPlanner, loadState, insertSubject, refreshSnapshots } = require('./data');
const { summarise, syllabusPct } = require('./compute');

const router = express.Router();

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function bad(res, message) {
  return res.status(400).json({ error: message });
}

/** 'YYYY-MM-DD' -> { iso, day } where day is the JS weekday (0 = Sunday). */
function parseDate(value) {
  if (!value || !DATE_RE.test(String(value))) return null;
  const [y, m, d] = String(value).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return { iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, day: date.getUTCDay() };
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/* ───────────────────────────── timetable ───────────────────────────── */

router.get('/timetable', requireAuth, async (req, res, next) => {
  try {
    const { rows: slots } = await query(
      `SELECT t.id, t.subject_id, t.day_of_week, t.start_time, t.end_time, t.label, t.room,
              s.name AS subject_name, s.symbol AS subject_symbol
         FROM timetable_slots t
         JOIN subjects s ON s.id = t.subject_id
        WHERE t.student_id = $1
        ORDER BY t.day_of_week, t.start_time`,
      [req.student.id]
    );
    const { rows: logs } = await query(
      `SELECT slot_id, session_date::text AS session_date, status
         FROM session_logs
        WHERE student_id = $1 AND session_date >= current_date - 7
        ORDER BY session_date DESC`,
      [req.student.id]
    );
    const today = todayIso();
    const statusBySlot = new Map(logs.map((l) => [`${l.slot_id}|${l.session_date}`, l.status]));
    const recent = {};
    for (const l of logs) recent[l.session_date] = (recent[l.session_date] || 0) + 1;

    res.json({
      today,
      todayDay: new Date().getUTCDay(),
      days: DAY_NAMES,
      slots: slots.map((s) => ({ ...s, today_status: statusBySlot.get(`${s.id}|${today}`) || null })),
      recent,
    });
  } catch (err) { next(err); }
});

router.post('/timetable', requireAuth, async (req, res, next) => {
  try {
    const { subject_id, day_of_week, start_time, end_time, label = '', room = '' } = req.body || {};
    const day = Number(day_of_week);
    if (!subject_id) return bad(res, 'Choose a course.');
    if (!Number.isInteger(day) || day < 0 || day > 6) return bad(res, 'Choose a day of the week.');
    if (!TIME_RE.test(String(start_time)) || !TIME_RE.test(String(end_time))) return bad(res, 'Times must look like 09:00.');
    if (String(end_time) <= String(start_time)) return bad(res, 'The class must end after it starts.');
    const owned = await getSubjects(req.student.id);
    if (!owned.some((s) => s.id === subject_id)) return bad(res, 'Unknown course.');

    const { rows } = await query(
      `INSERT INTO timetable_slots (student_id, subject_id, day_of_week, start_time, end_time, label, room)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.student.id, subject_id, day, start_time, end_time, String(label).slice(0, 80), String(room).slice(0, 80)]
    );
    const subject = owned.find((s) => s.id === subject_id);
    res.status(201).json({
      slot: { ...rows[0], subject_name: subject.name, subject_symbol: subject.symbol, today_status: null },
    });
  } catch (err) { next(err); }
});

router.delete('/timetable/:id', requireAuth, async (req, res, next) => {
  try {
    const result = await tx(async (client) => {
      const { rows } = await client.query(
        'SELECT id, subject_id FROM timetable_slots WHERE id = $1 AND student_id = $2',
        [req.params.id, req.student.id]
      );
      if (!rows[0]) return null;
      const { rows: counts } = await client.query(
        `SELECT COUNT(*)::int AS held,
                COUNT(*) FILTER (WHERE status = 'present')::int AS attended
           FROM session_logs WHERE slot_id = $1`,
        [rows[0].id]
      );
      await client.query('DELETE FROM timetable_slots WHERE id = $1', [rows[0].id]);
      await client.query(
        `UPDATE subjects
            SET attended = GREATEST(0, attended - $1),
                total    = GREATEST(0, total - $2)
          WHERE id = $3 AND student_id = $4`,
        [counts[0].attended, counts[0].held, rows[0].subject_id, req.student.id]
      );
      return counts[0];
    });
    if (!result) return res.status(404).json({ error: 'That class is not on your timetable.' });
    await refreshSnapshots(req.student.id);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

/**
 * Marks one occurrence of a slot. status: 'present' | 'absent' | null (clears).
 * The subject's attended/held counters move with it, so the 75% counsel stays true.
 */
router.post('/timetable/log', requireAuth, async (req, res, next) => {
  try {
    const { slot_id, date, status = null } = req.body || {};
    const when = parseDate(date);
    if (!when) return bad(res, 'Give the session date as YYYY-MM-DD.');
    if (status !== null && status !== 'present' && status !== 'absent') return bad(res, 'Status must be present, absent or null.');

    const outcome = await tx(async (client) => {
      const { rows } = await client.query(
        'SELECT id, subject_id, day_of_week FROM timetable_slots WHERE id = $1 AND student_id = $2',
        [slot_id, req.student.id]
      );
      const slot = rows[0];
      if (!slot) return { error: 'That class is not on your timetable.' };
      if (slot.day_of_week !== when.day) {
        return { error: `That class runs on ${DAY_NAMES[slot.day_of_week]}, not ${DAY_NAMES[when.day]}.` };
      }

      const { rows: existingRows } = await client.query(
        'SELECT id, status FROM session_logs WHERE slot_id = $1 AND session_date = $2',
        [slot.id, when.iso]
      );
      const existing = existingRows[0];
      let heldDelta = 0;
      let attendedDelta = 0;

      if (status === null) {
        if (!existing) return { ok: true, changed: false };
        heldDelta = -1;
        if (existing.status === 'present') attendedDelta = -1;
        await client.query('DELETE FROM session_logs WHERE id = $1', [existing.id]);
      } else if (existing) {
        if (existing.status === status) return { ok: true, changed: false };
        if (status === 'present') attendedDelta = 1;
        else if (status === 'absent') attendedDelta = -1;
        else attendedDelta = -1;
        await client.query('UPDATE session_logs SET status = $1 WHERE id = $2', [status, existing.id]);
      } else {
        heldDelta = 1;     if (status === 'present') attendedDelta = 1;
        else if (status === 'absent') attendedDelta = 0;
        await client.query(
          `INSERT INTO session_logs (student_id, slot_id, subject_id, session_date, status)
           VALUES ($1,$2,$3,$4,$5)`,
          [req.student.id, slot.id, slot.subject_id, when.iso, status]
        );
      }

      await client.query(
        `UPDATE subjects
            SET attended = GREATEST(0, LEAST(total + $1, attended + $2)),
                total    = GREATEST(0, total + $1)
          WHERE id = $3 AND student_id = $4`,
        [heldDelta, attendedDelta, slot.subject_id, req.student.id]
      );
      return { ok: true, changed: true, heldDelta, attendedDelta };
    });

    if (outcome.error) return bad(res, outcome.error);
    await refreshSnapshots(req.student.id);
    const subjects = await getSubjects(req.student.id);
    res.json({ ok: true, changed: outcome.changed, subjects, summary: summarise(subjects) });
  } catch (err) { next(err); }
});

/* ────────────────────────────── study log ────────────────────────────── */

async function studyStats(studentId) {
  const { rows } = await query(
    `SELECT studied_on::text AS studied_on, SUM(minutes)::int AS minutes
       FROM study_logs
      WHERE student_id = $1 AND studied_on >= current_date - 60
      GROUP BY studied_on
      ORDER BY studied_on DESC`,
    [studentId]
  );
  const days = new Set(rows.filter((r) => r.minutes > 0).map((r) => r.studied_on));
  const cursor = new Date();
  // a streak survives until yesterday, so today not being logged yet does not break it
  if (!days.has(cursor.toISOString().slice(0, 10))) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  const last7 = rows.filter((r) => r.studied_on >= new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10));
  return {
    streak,
    today: rows.find((r) => r.studied_on === todayIso())?.minutes || 0,
    last7Minutes: last7.reduce((a, r) => a + r.minutes, 0),
    activeDays7: last7.length,
    history: rows.slice(0, 30).reverse(),
  };
}

router.get('/study', requireAuth, async (req, res, next) => {
  try {
    const { rows: logs } = await query(
      `SELECT l.id, l.studied_on::text AS studied_on, l.minutes, l.note, l.subject_id,
              s.name AS subject_name, s.symbol AS subject_symbol
         FROM study_logs l
         LEFT JOIN subjects s ON s.id = l.subject_id
        WHERE l.student_id = $1
        ORDER BY l.studied_on DESC, l.id DESC
        LIMIT 60`,
      [req.student.id]
    );
    res.json({ ...await studyStats(req.student.id), logs });
  } catch (err) { next(err); }
});

router.post('/study', requireAuth, async (req, res, next) => {
  try {
    const { minutes, subject_id = null, note = '', date = todayIso() } = req.body || {};
    const mins = Math.floor(Number(minutes));
    const when = parseDate(date);
    if (!when) return bad(res, 'Give the date as YYYY-MM-DD.');
    if (Number.isNaN(mins) || mins <= 0 || mins > 1440) return bad(res, 'Study time must be between 1 and 1440 minutes.');
    if (subject_id) {
      const owned = await getSubjects(req.student.id);
      if (!owned.some((s) => s.id === subject_id)) return bad(res, 'Unknown course.');
    }

    await query(
      `INSERT INTO study_logs (student_id, subject_id, studied_on, minutes, note)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (student_id, studied_on, COALESCE(subject_id, '00000000-0000-0000-0000-000000000000'::uuid))
       DO UPDATE SET minutes = study_logs.minutes + EXCLUDED.minutes,
                     note    = EXCLUDED.note`,
      [req.student.id, subject_id || null, when.iso, mins, String(note).slice(0, 200)]
    );
    res.status(201).json(await studyStats(req.student.id));
  } catch (err) { next(err); }
});

router.delete('/study/:id', requireAuth, async (req, res, next) => {
  try {
    const { rowCount } = await query('DELETE FROM study_logs WHERE id = $1 AND student_id = $2', [req.params.id, req.student.id]);
    if (!rowCount) return res.status(404).json({ error: 'No such study entry.' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

/* ─────────────────────────────── report ─────────────────────────────── */

/** Everything the printable report and a backup need, for one student. */
async function assembleReport(studentId) {
  const [profile, subjects, planner] = await Promise.all([
    getProfile(studentId), getSubjects(studentId), getPlanner(studentId),
  ]);
  const { rows: slots } = await query(
    `SELECT t.id, t.subject_id, t.day_of_week, t.start_time, t.end_time, t.label, t.room,
            s.name AS subject_name
       FROM timetable_slots t JOIN subjects s ON s.id = t.subject_id
      WHERE t.student_id = $1 ORDER BY t.day_of_week, t.start_time`,
    [studentId]
  );
  const study = await studyStats(studentId);
  return {
    generated_at: new Date().toISOString(),
    profile,
    summary: summarise(subjects),
    subjects,
    planner,
    timetable: slots,
    study,
  };
}

router.get('/report', requireAuth, async (req, res, next) => {
  try {
    await refreshSnapshots(req.student.id);
    res.json(await assembleReport(req.student.id));
  } catch (err) { next(err); }
});

/* ─────────────────────────── backup / restore ─────────────────────────── */

router.get('/backup', requireAuth, async (req, res, next) => {
  try {
    const report = await assembleReport(req.student.id);
    const { rows: chat } = await query(
      'SELECT role, content FROM chat_messages WHERE student_id = $1 ORDER BY id',
      [req.student.id]
    );
    const { rows: studyLogs } = await query(
      `SELECT l.studied_on::text AS studied_on, l.minutes, l.note, l.subject_id,
              s.name AS subject_name
         FROM study_logs l
         LEFT JOIN subjects s ON s.id = l.subject_id
        WHERE l.student_id = $1
        ORDER BY l.studied_on`,
      [req.student.id]
    );
    const payload = {
      app: 'scholars-almanac',
      version: 2,
      exported_at: report.generated_at,
      ...report,
      study_logs: studyLogs,
      chat,
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="almanac-backup-${todayIso()}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) { next(err); }
});

/** Restores a backup over this account: courses, syllabus ticks, planner,
 *  timetable, study log and profile. Nothing outside this student is touched. */
router.post('/restore', requireAuth, async (req, res, next) => {
  try {
    const data = req.body || {};
    if (data.app !== 'scholars-almanac' || !Array.isArray(data.subjects)) {
      return bad(res, 'That file does not look like an Almanac backup.');
    }
    if (data.subjects.length > 40) return bad(res, 'Backup holds too many courses.');

    const idByName = new Map(); // old course name → rebuilt course id

    await tx(async (client) => {
      if (data.profile) {
        await client.query(
          `UPDATE students SET name=$1, usn=$2, college=$3, degree=$4, programme=$5, semester=$6, onboarded=TRUE
            WHERE id=$7`,
          [
            String(data.profile.name || '').slice(0, 120),
            String(data.profile.usn || '').slice(0, 40),
            String(data.profile.college || '').slice(0, 160),
            String(data.profile.degree || '').slice(0, 120),
            String(data.profile.programme || '').slice(0, 160),
            String(data.profile.semester || 'I').slice(0, 8),
            req.student.id,
          ]
        );
      }

      await client.query('DELETE FROM planner_items WHERE student_id = $1', [req.student.id]);
      await client.query('DELETE FROM timetable_slots WHERE student_id = $1', [req.student.id]);
      await client.query('DELETE FROM study_logs WHERE student_id = $1', [req.student.id]);
      await client.query('DELETE FROM subjects WHERE student_id = $1', [req.student.id]);

      for (let i = 0; i < data.subjects.length; i++) {
        const s = data.subjects[i];
        if (!s || !s.name) continue;
        const { subject } = await insertSubject(client, req.student.id, String(s.name), i, {
          name: String(s.name).slice(0, 120),
          symbol: String(s.symbol || '📘').slice(0, 8),
          score: Number(s.score) || 75,
          attended: Math.max(0, Number(s.attended) || 0),
          total: Math.max(0, Number(s.total) || 0),
          notes: String(s.notes || '').slice(0, 4000),
        });
        idByName.set(String(s.name), subject.id);

        // restore syllabus ticks by module/topic position (the template is rebuilt identically)
        if (Array.isArray(s.modules)) {
          for (let mi = 0; mi < s.modules.length; mi++) {
            const m = s.modules[mi];
            if (!m || !Array.isArray(m.topics)) continue;
            const modulePos = Number.isInteger(m.position) ? m.position : mi;
            for (let j = 0; j < m.topics.length; j++) {
              if (!m.topics[j] || !m.topics[j].done) continue;
              await client.query(
                `UPDATE topics t SET done = TRUE, done_at = now()
                   FROM modules mo
                  WHERE mo.id = t.module_id AND mo.subject_id = $1 AND mo.position = $2 AND t.position = $3`,
                [subject.id, modulePos, j]
              );
            }
          }
        }
      }

      for (const p of data.planner || []) {
        if (!p || !p.title) continue;
        if (p.kind !== 'task' && p.kind !== 'exam') continue;
        await client.query(
          `INSERT INTO planner_items (student_id, subject_id, kind, title, due_date, done)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [req.student.id, idByName.get(String(p.subject_name || '')) || null, p.kind,
           String(p.title).slice(0, 200), p.due_date || null, Boolean(p.done)]
        );
      }

      for (const t of data.timetable || []) {
        if (!t || !t.subject_id) continue;
        const subjectId = idByName.get(String(t.subject_name || ''));
        if (!subjectId) continue;
        const day = Number(t.day_of_week);
        if (!Number.isInteger(day) || day < 0 || day > 6) continue;
        if (!TIME_RE.test(String(t.start_time)) || !TIME_RE.test(String(t.end_time))) continue;
        await client.query(
          `INSERT INTO timetable_slots (student_id, subject_id, day_of_week, start_time, end_time, label, room)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [req.student.id, subjectId, day, t.start_time, t.end_time,
           String(t.label || '').slice(0, 80), String(t.room || '').slice(0, 80)]
        );
      }

    });

    const studyEntries = Array.isArray(data.study_logs)
      ? data.study_logs
      : (Array.isArray(data.study) ? data.study : []);

    await tx(async (client) => {
      for (const l of studyEntries) {
        const entry = l && l.studied_on ? l : null;
        if (!entry || !DATE_RE.test(String(entry.studied_on))) continue;
        const minutes = Math.floor(Number(entry.minutes));
        if (Number.isNaN(minutes) || minutes <= 0 || minutes > 1440) continue;
        await client.query(
          `INSERT INTO study_logs (student_id, subject_id, studied_on, minutes, note)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
          [req.student.id, idByName.get(String(entry.subject_name || '')) || null,
           entry.studied_on, minutes, String(entry.note || '').slice(0, 200)]
        );
      }
    });

    await refreshSnapshots(req.student.id);
    const state = await loadState(req.student.id);
    res.json({ ok: true, ...state });
  } catch (err) { next(err); }
});

/* ──────────────────────────── faculty class roll ──────────────────────────── */

router.get('/class', requireAuth, async (req, res, next) => {
  try {
    if (req.student.role !== 'faculty') {
      return res.status(403).json({ error: 'Only faculty accounts can read the class roll.' });
    }
    const { rows } = await query(
      `SELECT st.id, st.name, st.email, st.usn, st.programme, st.semester,
              COALESCE(a.attended, 0)::int  AS attended,
              COALESCE(a.total, 0)::int     AS total,
              COALESCE(a.courses, 0)::int   AS courses,
              COALESCE(a.avg_score, 0)::float AS score,
              COALESCE(t.done, 0)::int      AS done_topics,
              COALESCE(t.all, 0)::int       AS all_topics
         FROM students st
         LEFT JOIN (
           SELECT student_id, SUM(attended) AS attended, SUM(total) AS total,
                  COUNT(*) AS courses, AVG(score) AS avg_score
             FROM subjects GROUP BY student_id
         ) a ON a.student_id = st.id
         LEFT JOIN (
           SELECT s2.student_id,
                  COUNT(*) FILTER (WHERE tp.done)::int AS done,
                  COUNT(*)::int                        AS all
             FROM topics tp
             JOIN modules m  ON m.id = tp.module_id
             JOIN subjects s2 ON s2.id = m.subject_id
            GROUP BY s2.student_id
         ) t ON t.student_id = st.id
        WHERE st.role = 'student' AND st.onboarded = TRUE
        ORDER BY st.name`,
      []
    );
    const roll = rows.map((r) => {
      const attendancePct = r.total ? Math.round((r.attended / r.total) * 10000) / 100 : 0;
      return {
        id: r.id,
        name: r.name || r.email,
        email: r.email,
        usn: r.usn,
        programme: r.programme,
        semester: r.semester,
        courses: r.courses,
        attended: r.attended,
        total: r.total,
        attendancePct,
        cgpa: Math.round((r.score / 10) * 100) / 100,
        score: Math.round(r.score * 100) / 100,
        syllabusPct: Math.round(syllabusPct(r.done_topics, r.all_topics) * 100) / 100,
        status: attendancePct === 0 ? 'no-records' : attendancePct < 75 ? 'short' : 'clear',
      };
    });
    res.json({
      students: roll,
      counts: {
        total: roll.length,
        short: roll.filter((r) => r.status === 'short').length,
        clear: roll.filter((r) => r.status === 'clear').length,
        avgAttendance: roll.length
          ? Math.round((roll.reduce((a, r) => a + r.attendancePct, 0) / roll.length) * 100) / 100
          : 0,
      },
    });
  } catch (err) { next(err); }
});

module.exports = router;
