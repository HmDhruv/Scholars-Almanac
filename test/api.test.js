/**
 * End-to-end checks against a running server (npm start first).
 * Covers: attendance mathematics, auth, onboarding, edits, syllabus,
 * analytics, predictor, planner, multi-student isolation, assistant,
 * and the static assets.
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';

let passed = 0;
const failures = [];
const TEST_EMAILS = [];
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failures.push(name); console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}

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
    try { data = JSON.parse(text); } catch (_) { /* non-json (e.g. SSE) */ }
    return { status: res.status, data, text, headers: res.headers };
  };
}

/* ── 1. the report's skip-advice boundary cases, computed in-process ── */
async function testAlgorithms() {
  console.log('\n[algorithms]');
  const { skipAdvice, predict, summarise, gpaFromPct } = require('../server/compute');

  check('30/40 exactly 75% → 0 skippable', skipAdvice(30, 40).skippable === 0, JSON.stringify(skipAdvice(30, 40)));
  check('35/40 (87.5%) → can skip 6', skipAdvice(35, 40).skippable === 6, String(skipAdvice(35, 40).skippable));
  check('25/30 (83.3%) → can skip 3', skipAdvice(25, 30).skippable === 3, String(skipAdvice(25, 30).skippable));
  check('20/40 (50%) → must attend 40', skipAdvice(20, 40).needed === 40, String(skipAdvice(20, 40).needed));
  check('0/0 → no classes recorded', skipAdvice(0, 0).level === 'none');
  check('76/100 just above 75% → 1 skippable', skipAdvice(76, 100).skippable === 1, String(skipAdvice(76, 100).skippable));
  check('31/41 → 0 skippable (76/42 would drop below)', skipAdvice(31, 41).skippable === 0, String(skipAdvice(31, 41).skippable));

  check('gpa 90% → 10', gpaFromPct(90) === 10);
  check('gpa 62% → 7', gpaFromPct(62) === 7);

  const p = predict([{ id: '1', name: 'X', symbol: 'x', score: 80 }], 85, 0.5);
  check('predict: 80% now, 50% finals → needs 90%', Math.round(p.rows[0].required) === 90, String(p.rows[0].required));

  const s = summarise([{ id: '1', name: 'A', score: 80, attended: 30, total: 40, done_topics: 10, topic_count: 20 }]);
  check('summarise: cgpa = 8.00', Number(s.cgpa) === 8.0, String(s.cgpa));
  check('summarise: attendance 75%', Number(s.attendance) === 75, String(s.attendance));
  check('summarise: syllabus 50%', Number(s.syllabus) === 50, String(s.syllabus));
}

/* ── 2. static assets ── */
async function testStatic() {
  console.log('\n[static assets]');
  for (const path of ['/', '/styles.css', '/app.js']) {
    const res = await fetch(BASE + path);
    const type = res.headers.get('content-type') || '';
    check(`${path} → 200`, res.status === 200, String(res.status));
    if (path === '/') check('index served as HTML', type.includes('text/html'), type);
    if (path === '/styles.css') check('css content type', type.includes('text/css'), type);
    if (path === '/app.js') check('js content type', (type.includes('javascript') || type.includes('ecmascript')), type);
  }
  const html = await (await fetch(BASE + '/')).text();
  check('page mentions the app title', html.includes("Scholar&#39;s Almanac") || html.includes("Scholar's Almanac"));
  check('assistant panel present in DOM', html.includes('assistantPanel'));
  check('attendance section present in DOM', html.includes('id="attendance"'));
  check('planner section present in DOM', html.includes('id="planner"'));
  check('predictor section present in DOM', html.includes('id="predictor"'));
}

/* ── 3. auth + onboarding + data flow ── */
async function testFlow() {
  console.log('\n[api flow]');
  const stamp = Date.now();
  TEST_EMAILS.push(`alice${stamp}@nhce.edu`, `bob${stamp}@nhce.edu`);
  const alice = client();
  const bob = client();

  const reg = await alice('/api/auth/register', { method: 'POST', body: { email: `alice${stamp}@nhce.edu`, password: 'secret123' } });
  check('register → 201', reg.status === 201, JSON.stringify(reg.data));

  const badReg = await alice('/api/auth/register', { method: 'POST', body: { email: 'not-an-email', password: 'x' } });
  check('invalid email rejected', badReg.status === 400, String(badReg.status));

  const dup = client();
  const dupReg = await dup('/api/auth/register', { method: 'POST', body: { email: `alice${stamp}@nhce.edu`, password: 'secret123' } });
  check('duplicate email → 409', dupReg.status === 409, String(dupReg.status));

  const wrongPass = await dup('/api/auth/login', { method: 'POST', body: { email: `alice${stamp}@nhce.edu`, password: 'wrongpass' } });
  check('wrong password → 401', wrongPass.status === 401, String(wrongPass.status));

  const noSession = await dup('/api/me');
  check('anonymous /api/me → 401', noSession.status === 401, String(noSession.status));

  const onb = await alice('/api/onboarding', {
    method: 'POST',
    body: {
      profile: { name: 'Adhi Anoop', usn: '1NH24CD006', college: 'NHCE', degree: 'B.E.', programme: 'CSE (Data Science)', semester: 'IV' },
      courses: ['Operating Systems', 'DBMS', 'Machine Learning', 'Underwater Basket Weaving'],
    },
  });
  check('onboarding → 200', onb.status === 200, JSON.stringify(onb.data).slice(0, 200));
  check('4 subjects created', (onb.data.subjects || []).length === 4, String((onb.data.subjects || []).length));
  check('3 recognised, 1 scaffolded', onb.data.recognised === 3 && onb.data.scaffolded === 1,
    `recognised=${onb.data.recognised} scaffolded=${onb.data.scaffolded}`);
  const modules = (onb.data.subjects[0].modules || []);
  check('curated subject ships modules', modules.length >= 5, String(modules.length));
  check('module topics populated', modules[0] && modules[0].topics.length >= 4, String(modules[0] && modules[0].topics.length));
  check('resources attached', (onb.data.subjects[0].resources || []).length === 4, String((onb.data.subjects[0].resources || []).length));
  check('generic fallback used for unknown course',
    onb.data.subjects.some((s) => s.name === 'Underwater Basket Weaving' && !s.recognized));
  check('summary computed', onb.data.summary && typeof onb.data.summary.cgpa === 'number', JSON.stringify(onb.data.summary));

  const os = onb.data.subjects.find((s) => s.name.toLowerCase().includes('operating'));
  check('OS subject found', Boolean(os));

  const patched = await alice(`/api/subjects/${os.id}`, { method: 'PATCH', body: { score: 92, attended: 35, total: 40 } });
  check('patch subject → 200', patched.status === 200, JSON.stringify(patched.data).slice(0, 160));
  check('advice recomputed on server', patched.data.advice && patched.data.advice.skippable === 6,
    JSON.stringify(patched.data.advice));
  check('cgpa recomputed', Number(patched.data.summary.cgpa) > 0, String(patched.data.summary.cgpa));

  const overLog = await alice(`/api/subjects/${os.id}`, { method: 'PATCH', body: { attended: 500, total: 40 } });
  check('attended clamped to total', overLog.data.subject.attended === 40, String(overLog.data.subject.attended));

  const badScore = await alice(`/api/subjects/${os.id}`, { method: 'PATCH', body: { score: 140 } });
  check('score out of range rejected', badScore.status === 400, String(badScore.status));

  const topicId = modules[0].topics[0].id;
  const toggled = await alice(`/api/topics/${topicId}`, { method: 'PATCH', body: { done: true } });
  check('topic toggled', toggled.status === 200 && toggled.data.subject.done_topics >= 1,
    JSON.stringify(toggled.data).slice(0, 160));
  check('syllabus % computed', Number(toggled.data.subject.syllabusPct) > 0, String(toggled.data.subject.syllabusPct));

  const analytics = await alice('/api/analytics?days=30');
  check('analytics → 200', analytics.status === 200, JSON.stringify(analytics.data).slice(0, 160));
  check('snapshots recorded', analytics.data.rows >= 4, String(analytics.data.rows));
  check('overall series built', analytics.data.overall.length >= 1, String(analytics.data.overall.length));
  check('attendance series present', analytics.data.overall.every((o) => typeof o.attendance === 'number'));

  const predict = await alice('/api/predict?target=8.5&weight=0.6');
  check('predict → 200', predict.status === 200, JSON.stringify(predict.data).slice(0, 160));
  check('predictor has per-subject rows', (predict.data.rows || []).length === 4, String((predict.data.rows || []).length));
  check('required marks computed', predict.data.rows.every((r) => typeof r.required === 'number'));

  const badPredict = await alice('/api/predict?target=42');
  check('absurd target rejected', badPredict.status === 400, String(badPredict.status));

  const plan = await alice('/api/planner', { method: 'POST', body: { title: 'OS mid-term', kind: 'exam', due_date: '2026-11-14', subject_id: os.id } });
  check('exam added', plan.status === 201, JSON.stringify(plan.data).slice(0, 140));
  const task = await alice('/api/planner', { method: 'POST', body: { title: 'Revise deadlocks', kind: 'task' } });
  check('task added', task.status === 201, String(task.status));
  const doneTask = await alice(`/api/planner/${task.data.item.id}`, { method: 'PATCH', body: { done: true } });
  check('task completed', doneTask.data.item.done === true, JSON.stringify(doneTask.data.item));
  const delTask = await alice(`/api/planner/${task.data.item.id}`, { method: 'DELETE' });
  check('task deleted', delTask.status === 200, String(delTask.status));

  const newCourse = await alice('/api/subjects', { method: 'POST', body: { name: 'DBMS' } });
  check('adding an alias resolves to the DBMS template', newCourse.data.recognized === true && newCourse.data.subject.name === 'DBMS',
    JSON.stringify({ n: newCourse.data.subject && newCourse.data.subject.name, r: newCourse.data.recognized }));

  /* ── 4. multi-student isolation ── */
  console.log('\n[account isolation]');
  const bobReg = await bob('/api/auth/register', { method: 'POST', body: { email: `bob${stamp}@nhce.edu`, password: 'secret123' } });
  check('second student registered', bobReg.status === 201, String(bobReg.status));
  const bobMe = await bob('/api/me');
  check('bob has no subjects', (bobMe.data.subjects || []).length === 0, String((bobMe.data.subjects || []).length));
  const cross = await bob(`/api/subjects/${os.id}`, { method: 'PATCH', body: { score: 10 } });
  check('bob cannot edit alice\'s subject', cross.status === 404, String(cross.status));
  const crossTopic = await bob(`/api/topics/${topicId}`, { method: 'PATCH', body: { done: false } });
  check('bob cannot toggle alice\'s topic', crossTopic.status === 404, String(crossTopic.status));
  const crossPlan = await bob(`/api/planner/${plan.data.item.id}`, { method: 'DELETE' });
  check('bob cannot delete alice\'s planner item', crossPlan.status === 404, String(crossPlan.status));

  const badLogin = await bob('/api/auth/login', { method: 'POST', body: { email: `alice${stamp}@nhce.edu`, password: 'secret123' } });
  check('alice can sign in as herself', badLogin.status === 200, String(badLogin.status));

  /* ── 5. assistant ── */
  console.log('\n[assistant]');
  const hist = await alice('/api/assistant/history');
  check('history → 200', hist.status === 200, String(hist.status));
  check('configured flag reported', typeof hist.data.configured === 'boolean');

  const chat = await alice('/api/assistant/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'How is my attendance?' }] } });
  const chatText = chat.text;
  if (hist.data.configured) {
    check('assistant streams a reply', chat.status === 200 && chatText.length > 0, chatText.slice(0, 200));
  } else {
    check('assistant reports missing key without 500', chatText.includes('no_key') || chat.status === 503, `${chat.status} ${chatText.slice(0, 200)}`);
  }

  const emptyChat = await alice('/api/assistant/chat', { method: 'POST', body: { messages: [] } });
  check('empty chat rejected', emptyChat.status === 400, String(emptyChat.status));

  /* logout */
  const out = await alice('/api/auth/logout', { method: 'POST' });
  check('logout → 200', out.status === 200, String(out.status));
  const afterOut = await alice('/api/me');
  check('session destroyed', afterOut.status === 401, String(afterOut.status));
}

(async () => {
  console.log(`Testing ${BASE}`);
  try {
    await testAlgorithms();
    await testStatic();
    await testFlow();
  } catch (err) {
    failures.push('unhandled: ' + err.message);
    console.error('\nUNHANDLED ERROR:', err);
  }

  // remove the throwaway accounts this run created so the ledger starts clean
  try {
    const { pool } = require('../server/db');
    await pool.query('DELETE FROM students WHERE email = ANY($1)', [TEST_EMAILS]);
    await pool.end();
  } catch (_) { /* best effort */ }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log('Failures:\n - ' + failures.join('\n - ')); process.exit(1); }
})();
