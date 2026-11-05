/**
 * Boots the real page in jsdom against the running server and exercises the
 * interface: dashboard rendering, ledger, drawer, topic ticking, charts,
 * predictor, planner and the assistant panel.
 *
 *   node test/dom.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
let passed = 0;
const failures = [];
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failures.push(name); console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 9000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { const v = await fn(); if (v) return v; } catch (_) { /* keep polling */ }
    await sleep(120);
  }
  return null;
}

async function api(path, cookie, { method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { /* non-json */ }
  return { status: res.status, data, text, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}

(async () => {
  console.log(`DOM test against ${BASE}`);
  const stamp = Date.now();
  const email = `dom${stamp}@nhce.edu`;

  // --- prepare an account with real data -------------------------------
  const reg = await api('/api/auth/register', null, { method: 'POST', body: { email, password: 'secret123' } });
  check('fixture account registered', reg.status === 201, JSON.stringify(reg.data));
  const cookie = reg.cookie;

  const onb = await api('/api/onboarding', cookie, {
    method: 'POST',
    body: {
      profile: { name: 'Adhi Anoop', usn: '1NH24CD006', college: 'New Horizon College of Engineering', degree: 'B.E.', programme: 'CSE (Data Science)', semester: 'IV' },
      courses: ['Operating Systems', 'DBMS', 'Machine Learning'],
    },
  });
  check('fixture onboarded', onb.status === 200, JSON.stringify(onb.data).slice(0, 200));

  const plan = await api('/api/planner', cookie, { method: 'POST', body: { title: 'DBMS mid-term', kind: 'exam', due_date: '2026-12-04' } });
  check('fixture exam added', plan.status === 201, String(plan.status));

  // --- boot the page ----------------------------------------------------
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => {
    if (/Could not load|not implemented/i.test(e.message)) return; // external fonts
    errors.push(e.message);
  });
  virtualConsole.on('error', (...args) => errors.push(args.join(' ')));

  const dom = await JSDOM.fromURL(BASE + '/', {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.IntersectionObserver = class {
        constructor(cb) { this.cb = cb; }
        observe() {} unobserve() {} disconnect() {}
      };
      window.fetch = (input, init = {}) => {
        const url = new URL(input, BASE);
        const headers = Object.assign({}, init.headers || {});
        headers.cookie = cookie;
        return fetch(url, { ...init, headers });
      };
      window.addEventListener('error', (e) => errors.push('window.onerror: ' + e.message));
    },
  });

  const { window } = dom;
  const doc = window.document;
  const $ = (sel) => doc.querySelector(sel);
  const $$ = (sel) => [...doc.querySelectorAll(sel)];

  const booted = await waitFor(() => $('#app') && !$('#app').hidden, 12000);
  check('app screen shown after session restore', Boolean(booted));

  await waitFor(() => $$('#subjectGrid .subject-card').length === 3);
  check('three subject cards rendered', $$('#subjectGrid .subject-card').length === 3,
    String($$('#subjectGrid .subject-card').length));
  check('hero CGPA populated', /\d/.test($('#statCgpa').textContent), $('#statCgpa').textContent);
  check('hero attendance populated', /%/.test($('#statAttendance').textContent), $('#statAttendance').textContent);
  check('student card shows the name', $('#scName').textContent === 'Adhi Anoop', $('#scName').textContent);
  check('student card shows the USN', $('#scUsn').textContent === '1NH24CD006', $('#scUsn').textContent);
  check('subject card has a slider', $$('#subjectGrid input[type=range]').length === 3);
  check('grade chip present', $$('#subjectGrid .grade-chip').length === 3);

  await waitFor(() => $$('#suggestionFeed .suggestion').length === 3);
  check('three suggestion cards', $$('#suggestionFeed .suggestion').length === 3, String($$('#suggestionFeed .suggestion').length));
  check('suggestions carry resource links', $$('#suggestionFeed .suggestion-links a').length > 0);

  await waitFor(() => $$('#ledgerBody tr[data-row]').length === 3);
  check('ledger has three rows', $$('#ledgerBody tr[data-row]').length === 3, String($$('#ledgerBody tr[data-row]').length));
  check('ledger shows counsel text', /skip|attend|recorded/i.test($('#ledgerBody').textContent));
  check('dial shows a percentage', /%/.test($('#dialValue').textContent), $('#dialValue').textContent);
  check('attendance advice rendered', $('#dialAdvice').textContent.trim().length > 10);

  await waitFor(() => $('#attendChart').innerHTML.includes('<path') || $('#attendChart').innerHTML.includes('<text'));
  check('attendance chart drawn', $('#attendChart').innerHTML.includes('<path'), $('#attendChart').innerHTML.slice(0, 80));
  check('score chart drawn', $('#scoreChart').innerHTML.includes('<path'));
  check('syllabus chart drawn', $('#syllabusChart').innerHTML.includes('<rect'));
  check('score legend lists subjects', $$('#scoreLegend span').length >= 4, String($$('#scoreLegend span').length));

  check('predictor table filled', $$('#predictBody tr').length === 3, String($$('#predictBody tr').length));
  check('predictor summary shows a target', /target/i.test($('#predictSummary').textContent));

  check('exam countdown rendered', $$('#examCountdowns .countdown').length === 1, String($$('#examCountdowns .countdown').length));
  check('countdown counts days', /days/.test($('#examCountdowns').textContent), $('#examCountdowns').textContent.slice(0, 120));

  check('alerts rail rendered', $('#alertRail').children.length >= 1, String($('#alertRail').children.length));

  // --- drawer interaction ------------------------------------------------
  const firstCard = $('#subjectGrid .subject-card');
  firstCard.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await waitFor(() => $('#courseDrawer').classList.contains('open'));
  check('drawer opens on card click', $('#courseDrawer').classList.contains('open'));
  check('drawer titled with the course', $('#drawerTitle').textContent.length > 2, $('#drawerTitle').textContent);
  check('drawer shows four stats', $$('#drawerStats .drawer-stat').length === 4, String($$('#drawerStats .drawer-stat').length));
  const moduleCount = $$('#modulesList .module').length;
  check('modules accordion rendered', moduleCount >= 5, String(moduleCount));
  check('module topics rendered', $$('#modulesList .topic-row').length >= 20, String($$('#modulesList .topic-row').length));
  check('resources listed in drawer', $$('#drawerResources .resource').length === 4, String($$('#drawerResources .resource').length));

  const checkbox = $('#modulesList input[type=checkbox]');
  checkbox.checked = true;
  checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
  const toggled = await waitFor(() => $('#modulesList .topic-row.done') != null);
  check('ticking a topic marks it done', Boolean(toggled));

  const afterTick = await waitFor(async () => {
    const s = await api('/api/me', cookie);
    return s.data.subjects.some((x) => x.done_topics > 0) ? s.data.subjects : null;
  }, 6000);
  check('topic tick reached the database', Boolean(afterTick),
    JSON.stringify((afterTick || []).map((s) => [s.name, s.done_topics])));

  $('#drawerClose').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await waitFor(() => !$('#courseDrawer').classList.contains('open'));
  check('drawer closes', !$('#courseDrawer').classList.contains('open'));

  // --- score slider ------------------------------------------------------
  const slider = $('#subjectGrid input[type=range]');
  slider.value = '91';
  slider.dispatchEvent(new window.Event('input', { bubbles: true }));
  const sliderWritten = await waitFor(() => $('#subjectGrid [data-score]').textContent === '91');
  check('slider updates the score display immediately', Boolean(sliderWritten), $('#subjectGrid [data-score]').textContent);
  const persisted = await waitFor(async () => {
    const s = await api('/api/me', cookie);
    return s.data.subjects.some((x) => Number(x.score) === 91);
  }, 6000);
  check('slider value persisted to Postgres', Boolean(persisted));

  // --- attendance ledger edit -------------------------------------------
  const attInput = $('#ledgerBody input[data-att]');
  attInput.value = '10';
  attInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  const ledgerWritten = await waitFor(() => /must attend/i.test($('#ledgerBody').textContent), 6000);
  check('lowering attendance flips the counsel', Boolean(ledgerWritten));
  check('alert rail reacts to the new risk', /attention|⚠|must/i.test($('#alertRail').textContent) || $$('#alertRail .alert').length > 0,
    $('#alertRail').textContent.slice(0, 120));

  // --- quick reckoning ----------------------------------------------------
  $('#reckonAttend').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const reckonOut = $('#reckonReadout').textContent;
  check('reckoning reacts to +attended', reckonOut.length > 5, reckonOut);
  check('undo becomes available', !$('#reckonUndo').disabled);
  $('#reckonUndo').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  check('undo reverts', $('#reckonUndo').disabled);

  // --- planner ------------------------------------------------------------
  $('#plannerTitle').value = 'Revise CPU scheduling';
  $('#plannerKind').value = 'task';
  $('#plannerDate').value = '2026-11-20';
  $('#plannerForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  const taskAdded = await waitFor(() => $$('#taskList .task-item').length === 1, 6000);
  check('planner task appears after submit', Boolean(taskAdded), String($$('#taskList .task-item').length));

  // --- enrol another course from the dashboard -----------------------------
  $('#addCourse').value = 'Computer Networks';
  $('#addCourseConfirm').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const enrolled = await waitFor(() => $$('#subjectGrid .subject-card').length === 4, 6000);
  check('a fourth subject card appears after enrolling', Boolean(enrolled), String($$('#subjectGrid .subject-card').length));
  const inDb = await waitFor(async () => {
    const s = await api('/api/me', cookie);
    return s.data.subjects.some((x) => x.name === 'Computer Networks') ? s.data : null;
  }, 6000);
  check('the new course reached the database', Boolean(inDb));

  // --- timetable attendance --------------------------------------------------
  const daySelect = $('#ttDay');
  daySelect.value = String(new Date().getUTCDay());
  $('#ttSubject').value = $('#ttSubject').options[1].value;
  const beforeMark = (await api('/api/me', cookie)).data.subjects.find((s) => s.id === $('#ttSubject').value);
  $('#timetableForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  const slotAdded = await waitFor(() => $$('#timetableGrid .tt-slot').length === 1, 6000);
  check('timetable grid renders seven days', $$('#timetableGrid .tt-day').length === 7, String($$('#timetableGrid .tt-day').length));
  check('the new class lands on the grid', Boolean(slotAdded), String($$('#timetableGrid .tt-slot').length));
  const todayRow = await waitFor(() => $('#todayList [data-mark="present"]') != null, 6000);
  check("today's class listed for ticking", Boolean(todayRow), $('#todayList').textContent.slice(0, 120));

  $('#todayList [data-mark="present"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const marked = await waitFor(() => /✓ attended/.test($('#todayList').textContent), 6000);
  check('marking a class shows as attended', Boolean(marked), $('#todayList').textContent.slice(0, 120));
  const afterMark = await waitFor(async () => {
    const s = await api('/api/me', cookie);
    const cur = s.data.subjects.find((x) => x.id === beforeMark.id);
    return cur && cur.attended === beforeMark.attended + 1 && cur.total === beforeMark.total + 1 ? cur : null;
  }, 6000);
  check('the tick advanced the attendance ledger in Postgres', Boolean(afterMark),
    JSON.stringify({ before: [beforeMark.attended, beforeMark.total], after: afterMark && [afterMark.attended, afterMark.total] }));

  // --- study log -------------------------------------------------------------
  $('#studyMinutes').value = '30';
  $('#studyForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  const logged = await waitFor(() => /30 min/.test($('#studyStats').textContent), 6000);
  check('study minutes appear in the log summary', Boolean(logged), $('#studyStats').textContent.slice(0, 120));
  check('streak pill updates', /streak/i.test($('#streakPill').textContent), $('#streakPill').textContent);
  check('study entry listed', $$('#studyList li').length >= 1, String($$('#studyList li').length));

  // --- printable report -------------------------------------------------------
  let printed = false;
  window.print = () => { printed = true; };
  $('#printReport').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const built = await waitFor(() => $('#reportSheet').textContent.includes('Progress Report'), 8000);
  check('report sheet builds for printing', Boolean(built), $('#reportSheet').textContent.slice(0, 100));
  check('report table lists the courses', $$('#reportSheet tbody tr').length >= 3, String($$('#reportSheet tbody tr').length));
  check('report shows attendance counsel', /75%|counsel|attend/i.test($('#reportSheet').textContent));
  check('print was invoked', printed);
  check('backup link points at the export route', $('#downloadBackup').getAttribute('href') === '/api/backup');
  check('report has a nav entry', $$('#mainNav .nav-link').length === 8, String($$('#mainNav .nav-link').length));

  // --- assistant -----------------------------------------------------------
  $('#assistantOpen').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await waitFor(() => $('#assistantPanel').classList.contains('open'));
  check('assistant panel opens', $('#assistantPanel').classList.contains('open'));
  const greeted = await waitFor(() => {
    const shown = $('#assistantMessages').textContent.trim().length > 5 || !$('#assistantSetup').hidden;
    return shown;
  }, 6000);
  check('assistant shows a greeting placeholder or setup note', Boolean(greeted), $('#assistantMessages').textContent.slice(0, 100));
  check('quick prompt chips present', $$('#assistantChips .chip').length === 4, String($$('#assistantChips .chip').length));
  const hist = await api('/api/assistant/history', cookie);
  if (!hist.data.configured) {
    const setupShown = await waitFor(() => !$('#assistantSetup').hidden, 6000);
    check('assistant setup note visible when no key', Boolean(setupShown));
    check('setup note names the env var', /AI_API_KEY/.test($('#assistantSetup').textContent));
  } else {
    $('#assistantInput').value = 'How is my attendance?';
    $('#assistantForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const replied = await waitFor(() => $$('#assistantMessages .msg.assistant').length > 0, 45000);
    check('assistant replied in the panel', Boolean(replied));
  }

  // --- sign out from the UI ------------------------------------------------
  $('#signOut').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const signedOut = await waitFor(() => !$('#authScreen').hidden, 6000);
  check('sign out returns to the auth screen', Boolean(signedOut));

  check('no uncaught page errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  window.close();

  // --- cleanup -------------------------------------------------------------
  try {
    const { pool } = require('../server/db');
    await pool.query('DELETE FROM students WHERE email = $1', [email]);
    await pool.end();
  } catch (_) { /* best effort */ }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log('Failures:\n - ' + failures.join('\n - ')); process.exit(1); }
  process.exit(0);
})().catch((err) => {
  console.error('UNHANDLED:', err);
  process.exit(1);
});
