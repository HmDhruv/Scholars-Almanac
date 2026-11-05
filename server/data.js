/**
 * Data access for the almanac itself: assembling a student's full state
 * from the relational tables, creating subjects from the template library,
 * recording daily snapshots for the trend charts, and planner queries.
 */
const { query, tx } = require('./db');
const { lookupTemplate, genericTemplate } = require('./templates');
const { skipAdvice, syllabusPct, summarise } = require('./compute');

/* ------------------------------------------------------------------ read */

async function getProfile(studentId) {
  const { rows } = await query(
    `SELECT id, email, name, usn, college, degree, programme, semester, onboarded, created_at
       FROM students WHERE id = $1`,
    [studentId]
  );
  return rows[0] || null;
}

async function getSubjects(studentId) {
  const { rows: subjects } = await query(
    `SELECT s.id, s.name, s.symbol, s.descr, s.recognized, s.score, s.attended, s.total,
            s.notes, s.position,
            COALESCE(tc.total, 0)::int  AS topic_count,
            COALESCE(tc.done, 0)::int   AS done_topics
       FROM subjects s
       LEFT JOIN (
         SELECT m.subject_id,
                COUNT(*)                     AS total,
                COUNT(*) FILTER (WHERE t.done) AS done
           FROM modules m
           JOIN topics t ON t.module_id = m.id
          GROUP BY m.subject_id
       ) tc ON tc.subject_id = s.id
      WHERE s.student_id = $1
      ORDER BY s.position, s.name`,
    [studentId]
  );

  if (!subjects.length) return [];

  const { rows: modules } = await query(
    `SELECT m.id, m.subject_id, m.title, m.position
       FROM modules m
       JOIN subjects s ON s.id = m.subject_id
      WHERE s.student_id = $1
      ORDER BY m.position`,
    [studentId]
  );
  const { rows: topics } = await query(
    `SELECT t.id, t.module_id, t.text, t.done, t.position
       FROM topics t
       JOIN modules m ON m.id = t.module_id
       JOIN subjects s ON s.id = m.subject_id
      WHERE s.student_id = $1
      ORDER BY t.position`,
    [studentId]
  );
  const { rows: resources } = await query(
    `SELECT r.id, r.subject_id, r.kind, r.label, r.url, r.position
       FROM resources r
       JOIN subjects s ON s.id = r.subject_id
      WHERE s.student_id = $1
      ORDER BY r.position`,
    [studentId]
  );

  const modulesBySubject = new Map();
  for (const m of modules) {
    if (!modulesBySubject.has(m.subject_id)) modulesBySubject.set(m.subject_id, []);
    modulesBySubject.get(m.subject_id).push({ ...m, topics: [] });
  }
  const topicsByModule = new Map();
  for (const t of topics) {
    if (!topicsByModule.has(t.module_id)) topicsByModule.set(t.module_id, []);
    topicsByModule.get(t.module_id).push(t);
  }
  const resourcesBySubject = new Map();
  for (const r of resources) {
    if (!resourcesBySubject.has(r.subject_id)) resourcesBySubject.set(r.subject_id, []);
    resourcesBySubject.get(r.subject_id).push(r);
  }

  return subjects.map((s) => {
    const mods = (modulesBySubject.get(s.id) || []).map((m) => ({
      id: m.id,
      title: m.title,
      position: m.position,
      topics: (topicsByModule.get(m.id) || []).map((t) => ({
        id: t.id, text: t.text, done: t.done,
      })),
      done: (topicsByModule.get(m.id) || []).filter((t) => t.done).length,
      total: (topicsByModule.get(m.id) || []).length,
    }));
    const pct = syllabusPct(s.done_topics, s.topic_count);
    return {
      ...s,
      score: Number(s.score),
      modules: mods,
      resources: resourcesBySubject.get(s.id) || [],
      syllabusPct: Math.round(pct * 100) / 100,
      advice: skipAdvice(s.attended, s.total),
      grade: null, // filled by caller if needed
    };
  });
}

async function getPlanner(studentId) {
  const { rows } = await query(
    `SELECT p.id, p.kind, p.title, p.due_date, p.done, p.subject_id, p.position,
            s.name AS subject_name, s.symbol AS subject_symbol
       FROM planner_items p
       LEFT JOIN subjects s ON s.id = p.subject_id
      WHERE p.student_id = $1
      ORDER BY p.done, p.due_date NULLS LAST, p.position, p.created_at`,
    [studentId]
  );
  return rows;
}

/** The complete state object the frontend renders from. */
async function loadState(studentId) {
  const [profile, subjects, planner] = await Promise.all([
    getProfile(studentId),
    getSubjects(studentId),
    getPlanner(studentId),
  ]);
  return { profile, subjects, planner, summary: summarise(subjects) };
}

/* ----------------------------------------------------------------- write */

/** Creates a subject (and its module/topic/resource tree) inside a transaction. */
async function insertSubject(client, studentId, rawName, position, seed = {}) {
  const lookup = lookupTemplate(rawName);
  const t = lookup.template || genericTemplate(rawName);

  const { rows } = await client.query(
    `INSERT INTO subjects (student_id, name, symbol, descr, recognized, score, attended, total, notes, position)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      studentId,
      seed.name || t.name,
      seed.symbol || t.symbol,
      t.desc,
      lookup.recognized,
      seed.score != null ? seed.score : 75,
      seed.attended != null ? seed.attended : 30,
      seed.total != null ? seed.total : 40,
      seed.notes || '',
      position,
    ]
  );
  const subject = rows[0];

  for (let i = 0; i < t.modules.length; i++) {
    const m = t.modules[i];
    const { rows: mrows } = await client.query(
      'INSERT INTO modules (subject_id, position, title) VALUES ($1,$2,$3) RETURNING id',
      [subject.id, i, m.title]
    );
    const moduleId = mrows[0].id;
    for (let j = 0; j < m.topics.length; j++) {
      await client.query(
        'INSERT INTO topics (module_id, position, text) VALUES ($1,$2,$3)',
        [moduleId, j, m.topics[j]]
      );
    }
  }

  for (let i = 0; i < t.resources.length; i++) {
    const r = t.resources[i];
    await client.query(
      'INSERT INTO resources (subject_id, kind, label, url, position) VALUES ($1,$2,$3,$4,$5)',
      [subject.id, r.kind, r.label, r.url, i]
    );
  }

  return { subject, recognized: lookup.recognized };
}

async function createSubjects(studentId, courses) {
  return tx(async (client) => {
    const { rows: existing } = await client.query(
      'SELECT COALESCE(MAX(position), -1) AS max_pos FROM subjects WHERE student_id = $1',
      [studentId]
    );
    let position = existing[0].max_pos + 1;
    const created = [];
    for (const course of courses) {
      const name = typeof course === 'string' ? course : course.name;
      if (!name || !String(name).trim()) continue;
      const seed = typeof course === 'string' ? {} : course;
      const result = await insertSubject(client, studentId, String(name).trim(), position++, seed);
      created.push(result);
    }
    return created;
  });
}

/** Records today's numbers for one subject (the raw material for charts). */
async function snapshotSubject(studentId, subject) {
  const syll = syllabusPct(subject.done_topics ?? subject.doneTopics ?? 0, subject.topic_count ?? subject.topicCount ?? 0);
  const advice = skipAdvice(subject.attended, subject.total);
  await query(
    `INSERT INTO snapshots (student_id, subject_id, taken_on, score, attendance_pct, syllabus_pct)
     VALUES ($1, $2, current_date, $3, $4, $5)
     ON CONFLICT (student_id, subject_id, taken_on)
     DO UPDATE SET score = EXCLUDED.score,
                   attendance_pct = EXCLUDED.attendance_pct,
                   syllabus_pct = EXCLUDED.syllabus_pct`,
    [studentId, subject.id, Number(subject.score), Math.round((advice.pct || 0) * 100) / 100, Math.round(syll * 100) / 100]
  );
}

async function getSubjectOwned(studentId, subjectId) {
  const { rows } = await query(
    'SELECT * FROM subjects WHERE id = $1 AND student_id = $2',
    [subjectId, studentId]
  );
  return rows[0] || null;
}

async function refreshSnapshots(studentId) {
  const subjects = await getSubjects(studentId);
  for (const s of subjects) await snapshotSubject(studentId, s);
  return subjects;
}

module.exports = {
  getProfile,
  getSubjects,
  getPlanner,
  loadState,
  insertSubject,
  createSubjects,
  snapshotSubject,
  getSubjectOwned,
  refreshSnapshots,
};
