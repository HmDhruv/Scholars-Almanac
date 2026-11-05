/**
 * Round-two tracker features, end to end against a running server:
 * timetable attendance maths, the study streak, the printable report,
 * backup/restore, the faculty class roll and the rate limiter.
 *
 *   node test/tracker.test.js
 */
require('dotenv').config();

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';

let passed = 0;
const failures = [];
const TEST_EMAILS = [];
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failures.push(name); console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
};

function client() {
  let cookie = null;
  return async function call(path, { method = 'GET', body } = {}) {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (_) { /* non-json */ }
    return { status: res.status, data, text, headers: res.headers };
  };
}

/** counters for a single subject, straight from /api/me */
async function counters(call, subjectId) {
  const me = await call('/api/me');
  const s = (me.data.subjects || []).find((x) => x.id === subjectId);
  return s ? { attended: s.attended, total: s.total } : null;
}

const today = () => new Date().toISOString().slice(0, 10);
const weekdayToday = () => new Date().getUTCDay();

(async () => {
  console.log(`Tracker tests against ${BASE}`);
  const stamp = Date.now();
  const email = `tt${stamp}@nhce.edu`;
  TEST_EMAILS.push(email, `fac${stamp}@nhce.edu`);

  try {
    /* ── fixture ── */
    const alice = client();
    const reg = await alice('/api/auth/register', { method: 'POST', body: { email, password: 'secret123' } });
    check('student registered', reg.status === 201, JSON.stringify(reg.data));
    check('registering as a student is the default', reg.data.role === 'student', String(reg.data.role));

    const onb = await alice('/api/onboarding', {
      method: 'POST',
      body: {
        profile: { name: 'Adhi Anoop', usn: '1NH24CD006', college: 'NHCE', degree: 'B.E.', programme: 'CSE', semester: 'IV' },
        courses: ['Operating Systems', 'DBMS'],
      },
    });
    check('onboarded', onb.status === 200, JSON.stringify(onb.data).slice(0, 160));
    const os = onb.data.subjects.find((s) => s.name.toLowerCase().includes('operating'));
    check('course found', Boolean(os));

    /* ── timetable ── */
    console.log('\n[timetable]');
    const start = await counters(alice, os.id);
    check('ledger starts at 30/40', start.attended === 30 && start.total === 40, JSON.stringify(start));

    const empty = await alice('/api/timetable');
    check('empty timetable returned', empty.status === 200 && empty.data.slots.length === 0, JSON.stringify(empty.data).slice(0, 160));
    check('today reported as YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(empty.data.today), String(empty.data.today));

    const badDay = await alice('/api/timetable', {
      method: 'POST', body: { subject_id: os.id, day_of_week: 9, start_time: '09:00', end_time: '10:00' },
    });
    check('invalid weekday rejected', badDay.status === 400, String(badDay.status));

    const badTime = await alice('/api/timetable', {
      method: 'POST', body: { subject_id: os.id, day_of_week: 1, start_time: '10:00', end_time: '09:00' },
    });
    check('class ending before it starts rejected', badTime.status === 400, String(badTime.status));

    const day = weekdayToday();
    const slot = await alice('/api/timetable', {
      method: 'POST',
      body: { subject_id: os.id, day_of_week: day, start_time: '09:00', end_time: '10:00', label: 'Lecture', room: 'Lab 2' },
    });
    check('slot added', slot.status === 201, JSON.stringify(slot.data).slice(0, 200));
    const slotId = slot.data.slot.id;

    const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10); // never today's weekday
    const wrongDay = await alice('/api/timetable/log', {
      method: 'POST', body: { slot_id: slotId, date: tomorrow, status: 'present' },
    });
    check('logging on the wrong weekday rejected', wrongDay.status === 400, `${wrongDay.status} ${wrongDay.text}`);

    const present = await alice('/api/timetable/log', {
      method: 'POST', body: { slot_id: slotId, date: today(), status: 'present' },
    });
    check('present log → 200', present.status === 200, present.text.slice(0, 160));
    const afterPresent = await counters(alice, os.id);
    check('present advances attended and held (31/41)',
      afterPresent.attended === 31 && afterPresent.total === 41, JSON.stringify(afterPresent));
    check('log response carries the recomputed summary',
      present.data.summary && typeof present.data.summary.attendance === 'number',
      JSON.stringify(present.data.summary));

    const again = await alice('/api/timetable/log', {
      method: 'POST', body: { slot_id: slotId, date: today(), status: 'present' },
    });
    check('re-marking the same session does not double count', again.data.changed === false, JSON.stringify(again.data));
    check('counters unchanged', JSON.stringify(await counters(alice, os.id)) === JSON.stringify(afterPresent));

    const absent = await alice('/api/timetable/log', {
      method: 'POST', body: { slot_id: slotId, date: today(), status: 'absent' },
    });
    check('switching to absent takes a mark off (30/41)',
      JSON.stringify(await counters(alice, os.id)) === '{"attended":30,"total":41}',
      JSON.stringify(await counters(alice, os.id)));
    check('absent log accepted', absent.status === 200);

    const cleared = await alice('/api/timetable/log', {
      method: 'POST', body: { slot_id: slotId, date: today(), status: null },
    });
    check('clearing the session restores the ledger (30/40)',
      JSON.stringify(await counters(alice, os.id)) === '{"attended":30,"total":40}',
      JSON.stringify(await counters(alice, os.id)));
    check('clear reported as changed', cleared.data.changed === true, JSON.stringify(cleared.data));

    const view = await alice('/api/timetable');
    const seen = view.data.slots.find((s) => s.id === slotId);
    check('slot lists its course name', seen && seen.subject_name === os.name, JSON.stringify(seen).slice(0, 160));
    check('today status cleared', seen.today_status === null, String(seen.today_status));

    const other = client();
    const otherReg = await other('/api/auth/register', { method: 'POST', body: { email: `tt2${stamp}@nhce.edu`, password: 'secret123' } });
    TEST_EMAILS.push(`tt2${stamp}@nhce.edu`);
    check('second student registered', otherReg.status === 201);
    const foreign = await other('/api/timetable/log', {
      method: 'POST', body: { slot_id: slotId, date: today(), status: 'absent' },
    });
    check("another student cannot tick someone else's slot", foreign.status === 400, `${foreign.status} ${foreign.text}`);

    const removed = await alice(`/api/timetable/${slotId}`, { method: 'DELETE' });
    check('slot removed', removed.status === 200, removed.text.slice(0, 120));
    check('removing the slot rewinds its sessions (30/40)',
      JSON.stringify(await counters(alice, os.id)) === '{"attended":30,"total":40}',
      JSON.stringify(await counters(alice, os.id)));

    /* ── study log ── */
    console.log('\n[study log]');
    const s1 = await alice('/api/study', { method: 'POST', body: { minutes: 45, subject_id: os.id, note: 'Deadlocks' } });
    check('study entry created', s1.status === 201, s1.text.slice(0, 160));
    check('streak is 1 after the first day', s1.data.streak === 1, String(s1.data.streak));
    check('today minutes counted', s1.data.today === 45, String(s1.data.today));

    const s2 = await alice('/api/study', { method: 'POST', body: { minutes: 30, subject_id: os.id } });
    check('a second entry the same day accumulates', s2.data.today === 75, String(s2.data.today));
    check('week total accumulates', s2.data.last7Minutes === 75, String(s2.data.last7Minutes));

    const tooMuch = await alice('/api/study', { method: 'POST', body: { minutes: 99999 } });
    check('absurd study time rejected', tooMuch.status === 400, String(tooMuch.status));

    const studyView = await alice('/api/study');
    check('study history returns entries', studyView.data.logs.length === 1, String(studyView.data.logs.length));
    check('entry names its course', studyView.data.logs[0].subject_name === os.name,
      String(studyView.data.logs[0].subject_name));

    /* ── report + backup ── */
    console.log('\n[report & backup]');
    const report = await alice('/api/report');
    check('report → 200', report.status === 200, report.text.slice(0, 160));
    check('report carries the profile', report.data.profile && report.data.profile.usn === '1NH24CD006',
      JSON.stringify(report.data.profile).slice(0, 160));
    check('report carries summary, subjects, planner and timetable',
      Boolean(report.data.summary) && Array.isArray(report.data.subjects) &&
      Array.isArray(report.data.planner) && Array.isArray(report.data.timetable));
    check('report carries the study record', report.data.study && typeof report.data.study.streak === 'number',
      JSON.stringify(report.data.study).slice(0, 120));

    const backup = await alice('/api/backup');
    check('backup → 200', backup.status === 200, backup.text.slice(0, 120));
    check('backup is an Almanac file', backup.data && backup.data.app === 'scholars-almanac', String(backup.data && backup.data.app));
    check('backup holds both courses with their syllabus tree',
      backup.data.subjects.length === 2 && Array.isArray(backup.data.subjects[0].modules),
      String(backup.data.subjects.length));
    check('backup suggests a download filename',
      (backup.headers.get('content-disposition') || '').includes('almanac-backup-'),
      String(backup.headers.get('content-displacement')));

    const garbage = await alice('/api/restore', { method: 'POST', body: { hello: 'world' } });
    check('a foreign file is refused', garbage.status === 400, `${garbage.status} ${garbage.text}`);

    // tick a topic, export again, and prove a restore puts the tick back
    const topicId = backup.data.subjects[0].modules[0].topics[0].id;
    await alice(`/api/topics/${topicId}`, { method: 'PATCH', body: { done: true } });
    const afterTick = await alice('/api/backup');
    const ticked = afterTick.data.subjects.some((s) => s.done_topics > 0);
    check('a ticked topic appears in a fresh backup', ticked,
      JSON.stringify(afterTick.data.subjects.map((s) => [s.name, s.done_topics])));

    const restored = await alice('/api/restore', { method: 'POST', body: afterTick.data });
    const restoredList = (restored.data && restored.data.subjects) || [];
    check('restore → 200', restored.status === 200, restored.text.slice(0, 200));
    check('restore rebuilds both courses', restoredList.length === 2, String(restoredList.length));
    check('restore preserves syllabus ticks',
      restoredList.some((s) => s.done_topics > 0),
      JSON.stringify(restoredList.map((s) => [s.name, s.done_topics])));
    check('restore keeps attendance counters',
      restoredList.every((s) => s.attended === 30 && s.total === 40),
      JSON.stringify(restoredList.map((s) => [s.attended, s.total])));

    /* ── faculty roll ── */
    console.log('\n[faculty roll]');
    const studentBlocked = await alice('/api/class');
    check('a student cannot read the class roll', studentBlocked.status === 403, String(studentBlocked.status));

    const fac = client();
    const wrongCode = await fac('/api/auth/register', {
      method: 'POST', body: { email: `fac${stamp}@nhce.edu`, password: 'secret123', role: 'faculty', code: 'not-the-code' },
    });
    check('wrong faculty code refused', wrongCode.status === 400, `${wrongCode.status} ${wrongCode.text}`);

    const code = process.env.FACULTY_CODE;
    const facReg = code
      ? await fac('/api/auth/register', {
          method: 'POST', body: { email: `fac${stamp}@nhce.edu`, password: 'secret123', role: 'faculty', code },
        })
      : { status: 0, data: null };
    if (code) {
      check('faculty registered with the code', facReg.status === 201, JSON.stringify(facReg.data));
      check('faculty accounts skip onboarding', facReg.data.onboarded === true && facReg.data.role === 'faculty',
        JSON.stringify(facReg.data));
      const roll = await fac('/api/class');
      check('class roll → 200', roll.status === 200, roll.text.slice(0, 160));
      check('roll lists students', roll.data.students.length >= 1, String(roll.data.students.length));
      const mine = roll.data.students.find((s) => s.email === email);
      check('roll shows the fixture student', Boolean(mine), String(roll.data.students.map((s) => s.email)));
      if (mine) {
        check('roll computes attendance %', typeof mine.attendancePct === 'number' && mine.attendancePct > 0,
          JSON.stringify(mine));
        check('roll computes CGPA', typeof mine.cgpa === 'number' && mine.cgpa > 0, String(mine.cgpa));
        check('roll reports a standing', ['short', 'clear', 'no-records'].includes(mine.status), String(mine.status));
      }
      check('roll counts are consistent',
        roll.data.counts.total >= 1 &&
        roll.data.counts.clear + roll.data.counts.short <= roll.data.counts.total,
        JSON.stringify(roll.data.counts));
    } else {
      console.log('  skip  faculty checks (FACULTY_CODE not set in .env)');
    }

    /* ── rate limiter, unit-checked so it cannot disturb other suites ── */
    console.log('\n[rate limiter]');
    const { limiter } = require('../server/limit');
    const guard = limiter({ max: 2, windowMs: 60_000, message: 'slow down' });
    const fakeRes = () => ({
      headers: {}, statusCode: 200, body: null,
      setHeader(k, v) { this.headers[k] = v; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; },
    });
    const counts = { n: 0 };
    const req = { ip: '10.0.0.1', path: '/login' };
    const outcomes = [];
    for (let i = 0; i < 3; i++) {
      const res = fakeRes();
      let allowed = false;
      guard(req, res, () => { allowed = true; counts.n++; });
      outcomes.push(allowed);
    }
    check('first two requests pass', outcomes[0] && outcomes[1], JSON.stringify(outcomes));
    check('the third is refused', outcomes[2] === false, JSON.stringify(outcomes));
  } catch (err) {
    failures.push('unhandled: ' + err.message);
    console.error('\nUNHANDLED ERROR:', err);
  }

  try {
    const { pool } = require('../server/db');
    await pool.query('DELETE FROM students WHERE email = ANY($1)', [TEST_EMAILS]);
    await pool.end();
  } catch (_) { /* best effort */ }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log('Failures:\n - ' + failures.join('\n - ')); process.exit(1); }
  process.exit(0);
})();
