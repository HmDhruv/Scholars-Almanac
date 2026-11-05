/* ══════════════════════════════════════════════════════════════
   Scholar's Almanac — application layer (vanilla JS, no framework).
   State lives in Postgres; this file renders it and reports edits back.
   ══════════════════════════════════════════════════════════════ */

'use strict';

/* ─────────────────────────── utilities ─────────────────────────── */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  profile: null,
  subjects: [],
  planner: [],
  summary: null,
  analytics: null,
  timetable: null,
  study: null,
  drawerSubjectId: null,
  authMode: 'login',
  onboardingMode: 'new',
  enrolled: [],
  reckoning: null,
  reckonUndo: [],
  assistantOpen: false,
  assistantBusy: false,
  chat: [],
};

const PALETTE = ['#8b2c2c', '#2d4a3e', '#b08a3e', '#3a322a', '#6b1d1d', '#3f6a58', '#7a5c2e', '#4a4a8f'];

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch (_) { /* empty body */ }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

let toastTimer;
function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('err', isError);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

/* ─────────────── mirrored algorithms (report §3.2 & §3.2.3) ─────────────── */

function skipAdvice(attended, total) {
  if (!total) return { text: 'No classes recorded yet', html: 'No classes recorded yet', cls: 'must-attend', level: 'none', pct: 0, skippable: 0, needed: 0 };
  const pct = (attended / total) * 100;
  if (pct >= 75) {
    const k = Math.floor(attended / 0.75 - total);
    if (k <= 0) return { text: 'Attend every remaining class', html: 'Attend every remaining class', cls: 'must-attend', level: 'at-limit', pct, skippable: 0, needed: 0 };
    return { text: `Can skip ${k} ${k === 1 ? 'class' : 'classes'}`, html: `Can skip <strong>${k}</strong> ${k === 1 ? 'class' : 'classes'}`, cls: 'can-skip', level: 'safe', pct, skippable: k, needed: 0 };
  }
  const m = Math.max(1, Math.ceil(3 * total - 4 * attended));
  return { text: `Must attend next ${m} ${m === 1 ? 'class' : 'classes'}`, html: `Must attend next <strong>${m}</strong> ${m === 1 ? 'class' : 'classes'}`, cls: 'must-attend', level: 'danger', pct, skippable: 0, needed: m };
}

const tierFor = (score) => (score >= 85 ? 'strong' : score >= 65 ? 'mid' : 'weak');

function gradeLabel(score) {
  if (score >= 85) return 'Distinction';
  if (score >= 75) return 'Credit';
  if (score >= 65) return 'Pass';
  return 'At Risk';
}

function gradeLetter(score) {
  if (score >= 90) return 'O';
  if (score >= 85) return 'A+';
  if (score >= 75) return 'A';
  if (score >= 65) return 'B';
  if (score >= 60) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

function gpaFromPct(pct) {
  if (pct >= 90) return 10;
  if (pct >= 80) return 9;
  if (pct >= 70) return 8;
  if (pct >= 60) return 7;
  if (pct >= 55) return 6;
  if (pct >= 50) return 5;
  if (pct >= 45) return 4;
  if (pct >= 40) return 3;
  return 0;
}

function remarkFor(subject) {
  const tier = tierFor(subject.score);
  const advice = skipAdvice(subject.attended, subject.total);
  const syll = subject.syllabusPct || 0;
  if (tier === 'weak') {
    return syll < 40
      ? 'Rebuild from foundations — start with module one and book extra classes.'
      : 'Rebuild from foundations — theory is carrying you; practise problems daily.';
  }
  if (tier === 'mid') {
    return advice.level === 'danger'
      ? 'Steady practice, but the attendance margin needs watching first.'
      : 'Steady practice — one focused hour a day keeps this comfortably above the line.';
  }
  return syll > 80
    ? 'Push deeper — this subject is nearly complete; revise and help a peer.'
    : 'Push deeper — you are ahead here, so spend the reclaimed time on the weaker subjects.';
}

/* ─────────────────────────── screen switching ─────────────────────────── */

function show(screen) {
  $('#authScreen').hidden = screen !== 'auth';
  $('#onboarding').hidden = screen !== 'onboarding';
  $('#app').hidden = screen !== 'app';
  $('#facultyScreen').hidden = screen !== 'faculty';
  document.body.dataset.view = screen;
}

/* ─────────────────────────── authentication ─────────────────────────── */

function initAuth() {
  $$('.auth-tab').forEach((tab) => tab.addEventListener('click', () => {
    state.authMode = tab.dataset.mode;
    $$('.auth-tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    $('#authSubmit').textContent = state.authMode === 'login' ? 'Sign in' : 'Create account';
    $('#authError').textContent = '';
    $('#roleField').hidden = state.authMode !== 'register';
    if (state.authMode !== 'register') $('#codeField').hidden = true;
  }));

  $('#auth_role').addEventListener('change', () => {
    $('#codeField').hidden = $('#auth_role').value !== 'faculty';
  });

  $('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#auth_email').value.trim();
    const password = $('#auth_password').value;
    const errEl = $('#authError');
    errEl.textContent = '';
    try {
      const isRegister = state.authMode === 'register';
      const asFaculty = isRegister && $('#auth_role').value === 'faculty';
      const body = { email, password };
      if (isRegister) {
        body.role = asFaculty ? 'faculty' : 'student';
        if (asFaculty) body.code = $('#auth_code').value;
      }
      const result = await api(`/auth/${isRegister ? 'register' : 'login'}`, { method: 'POST', body });
      if (result.role === 'faculty') {
        await openFaculty();
        toast('Signed in to the class roll.');
      } else if (result.onboarded) {
        await loadState();
        show('app');
        renderAll();
        toast('Welcome back.');
      } else {
        resetOnboardingForm();
        show('onboarding');
      }
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  $('#signOut').addEventListener('click', async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch (_) { /* already signed out */ }
    state.profile = null; state.subjects = []; state.planner = [];
    $('#auth_password').value = '';
    show('auth');
  });
}

/* ─────────────────────────── onboarding ─────────────────────────── */

const KNOWN_COURSES = [
  'java', 'python', 'c++', 'c', 'javascript', 'data structures', 'algorithms',
  'operating systems', 'dbms', 'computer networks', 'mathematics', 'physics',
  'chemistry', 'machine learning', 'web development', 'english literature', 'history',
];
const ALIAS_LIST = {
  dsa: 'data structures', ds: 'data structures', os: 'operating systems', cn: 'computer networks',
  ml: 'machine learning', maths: 'mathematics', math: 'mathematics', js: 'javascript',
  py: 'python', cpp: 'c++', algo: 'algorithms', webdev: 'web development',
};
const CHIP_COURSES = ['Java', 'Data Structures', 'Operating Systems', 'DBMS', 'Computer Networks', 'Mathematics', 'Machine Learning', 'Web Development', 'Python', 'Algorithms'];

const isRecognised = (name) => {
  const key = name.trim().toLowerCase();
  return KNOWN_COURSES.includes(key) || Boolean(ALIAS_LIST[key]) ||
    KNOWN_COURSES.some((k) => key.includes(k) || k.includes(key));
};

function resetOnboardingForm() {
  state.onboardingMode = 'new';
  state.enrolled = [];
  ['f_name', 'f_usn', 'f_college', 'f_degree', 'f_programme'].forEach((id) => { $('#' + id).value = ''; });
  $('#f_semester').value = 'IV';
  setStep(1);
  renderChips();
  renderEnrolled();
}

function setStep(n) {
  $$('.onboarding-step').forEach((s) => s.classList.toggle('is-active', Number(s.dataset.step) === n));
  $('#obStepNo').textContent = n === 1 ? 'Step I' : 'Step II';
  $('#obError1').textContent = '';
  $('#obError2').textContent = '';
}

function renderChips() {
  $('#courseChips').innerHTML = CHIP_COURSES
    .map((c) => `<button class="chip" type="button" data-course="${esc(c)}">${esc(c)}</button>`)
    .join('');
}

function renderEnrolled() {
  const box = $('#enrolledCourses');
  if (!state.enrolled.length) {
    box.innerHTML = '<span class="enrolled-empty">No courses yet — add at least one.</span>';
  } else {
    box.innerHTML = state.enrolled.map((c, i) => `
      <span class="course-tag">${esc(c)}${isRecognised(c) ? '<span class="ok">✓ recognised</span>' : ''}
        <button type="button" data-remove="${i}" aria-label="Remove ${esc(c)}">✕</button>
      </span>`).join('');
  }
  $('#finishBtn').disabled = state.enrolled.length === 0;
}

function addEnrolled(name) {
  const clean = String(name || '').trim();
  if (!clean) return;
  if (state.enrolled.some((c) => c.toLowerCase() === clean.toLowerCase())) {
    toast('That course is already enrolled.', true);
    return;
  }
  state.enrolled.push(clean);
  renderEnrolled();
}

function initOnboarding() {
  renderChips();

  $('#obNext').addEventListener('click', () => {
    const required = { f_name: 'Full name', f_usn: 'USN', f_college: 'College', f_degree: 'Degree', f_programme: 'Programme' };
    for (const [id, label] of Object.entries(required)) {
      if (!$('#' + id).value.trim()) {
        $('#obError1').textContent = `${label} is required.`;
        $('#' + id).focus();
        return;
      }
    }
    if (state.onboardingMode === 'edit') { saveProfileOnly(); return; }
    setStep(2);
  });

  $('#obBack').addEventListener('click', () => setStep(1));
  $('#addCourseBtn').addEventListener('click', () => {
    addEnrolled($('#newCourseInput').value);
    $('#newCourseInput').value = '';
    $('#newCourseInput').focus();
  });
  $('#newCourseInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('#addCourseBtn').click(); }
  });
  $('#courseChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-course]');
    if (chip) addEnrolled(chip.dataset.course);
  });
  $('#enrolledCourses').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove]');
    if (!btn) return;
    state.enrolled.splice(Number(btn.dataset.remove), 1);
    renderEnrolled();
  });

  $('#finishBtn').addEventListener('click', async () => {
    $('#obError2').textContent = '';
    const profile = readProfileForm();
    try {
      const result = await api('/onboarding', { method: 'POST', body: { profile, courses: state.enrolled } });
      applyState(result);
      show('app');
      renderAll();
      toast(`Almanac opened — ${result.recognised} recognised, ${result.scaffolded} scaffolded.`);
    } catch (err) {
      $('#obError2').textContent = err.message;
    }
  });

  $('#editProfile').addEventListener('click', () => {
    state.onboardingMode = 'edit';
    fillProfileForm();
    setStep(1);
    $('#obStepNo').textContent = 'Edit particulars';
    $('#obNext').textContent = 'Save';
    $('#onboarding').hidden = false;
  });
}

function readProfileForm() {
  return {
    name: $('#f_name').value.trim(),
    usn: $('#f_usn').value.trim(),
    college: $('#f_college').value.trim(),
    degree: $('#f_degree').value.trim(),
    programme: $('#f_programme').value.trim(),
    semester: $('#f_semester').value,
  };
}

function fillProfileForm() {
  const p = state.profile || {};
  $('#f_name').value = p.name || '';
  $('#f_usn').value = p.usn || '';
  $('#f_college').value = p.college || '';
  $('#f_degree').value = p.degree || '';
  $('#f_programme').value = p.programme || '';
  $('#f_semester').value = p.semester || 'IV';
}

async function saveProfileOnly() {
  try {
    const { profile } = await api('/profile', { method: 'PATCH', body: readProfileForm() });
    state.profile = profile;
    $('#onboarding').hidden = true;
    $('#obNext').textContent = 'Continue';
    state.onboardingMode = 'new';
    renderAll();
    toast('Particulars updated.');
  } catch (err) {
    $('#obError1').textContent = err.message;
  }
}

/* ─────────────────────────── state & rendering ─────────────────────────── */

function applyState(data) {
  state.profile = data.profile;
  state.subjects = data.subjects || [];
  state.planner = data.planner || [];
  state.summary = data.summary;
}

async function loadState() {
  applyState(await api('/me'));
  const [timetable, study] = await Promise.all([
    api('/timetable').catch(() => null),
    api('/study').catch(() => null),
  ]);
  if (timetable) state.timetable = timetable;
  if (study) state.study = study;
}

function renderAll() {
  renderHero();
  renderProfileCard();
  renderAlerts();
  renderSubjects();
  renderSuggestions();
  renderAttendance();
  renderPlanner();
  renderTimetable();
  renderStudy();
  renderPredictorInitial();
  loadAnalytics();
}

function renderHero() {
  const s = state.summary || {};
  const p = state.profile || {};
  $('#heroSemester').textContent = p.semester ? `Semester ${p.semester}` : 'Semester';
  $('#statCgpa').textContent = s.cgpa != null ? Number(s.cgpa).toFixed(2) : '—';
  $('#statCgpaNote').textContent = s.pct != null ? `${s.pct}% aggregate` : '10-point scale';
  $('#statAttendance').textContent = s.attendance != null ? `${s.attendance}%` : '—';
  $('#statAttendanceNote').textContent = s.total ? `${s.attended}/${s.total} classes` : 'against 75%';
  $('#statStrongest').textContent = s.strongest ? s.strongest.name : '—';
  $('#statStrongestNote').textContent = s.strongest ? `${s.strongest.score} / 100` : 'highest score';
  $('#statWeakest').textContent = s.weakest ? s.weakest.name : '—';
  $('#statWeakestNote').textContent = s.weakest ? `${s.weakest.score} / 100` : 'lowest score';
  $('#footMeta').textContent = state.subjects.length
    ? `${state.subjects.length} courses · ${s.doneTopics}/${s.allTopics} syllabus topics · syllabus ${s.syllabus}% complete`
    : 'No courses enrolled yet';
}

function renderProfileCard() {
  const p = state.profile || {};
  $('#scName').textContent = p.name || '—';
  $('#scUsn').textContent = p.usn || '—';
  $('#scCollege').textContent = p.college || '—';
  $('#scDegree').textContent = p.degree || '—';
  $('#scProgramme').textContent = p.programme || '—';
  $('#scSemester').textContent = p.semester || '—';
  $('#scCourses').textContent = `${state.subjects.length} enrolled`;
  $('#whoName').textContent = (p.name || state.profile.email || '').split(' ')[0] || 'Scholar';
}

function renderAlerts() {
  const rail = $('#alertRail');
  const risks = state.subjects
    .map((s) => ({ s, adv: skipAdvice(s.attended, s.total) }))
    .filter((x) => x.adv.level === 'danger' || (x.adv.level === 'at-limit'));

  if (!state.subjects.length) { rail.innerHTML = ''; return; }

  if (!risks.length) {
    rail.innerHTML = '<div class="alert alert-ok"><span>✓</span><p><strong>All courses sit above the 75% rule.</strong> Keep the margin healthy — it is far easier to maintain than to recover.</p></div>';
    return;
  }

  const parts = risks.map(({ s, adv }) => {
    if (adv.level === 'danger') {
      return `<div class="alert"><span>⚠</span><p><strong>${esc(s.name)} is at ${adv.pct.toFixed(1)}%.</strong> ${esc(adv.text)} to be back above 75%.</p></div>`;
    }
    return `<div class="alert warn"><span>⚠</span><p><strong>${esc(s.name)} is right on the line (${adv.pct.toFixed(1)}%).</strong> You cannot afford to miss any further class of this course.</p></div>`;
  });

  const canNotify = typeof Notification !== 'undefined' && Notification.permission === 'default';
  if (canNotify) {
    parts.push('<div class="alert warn"><span>🔔</span><p>Turn on browser notifications and the almanac will warn you when a subject drifts toward the threshold. <button class="linkish" id="enableNotifications" type="button">Enable</button></p></div>');
  }
  rail.innerHTML = parts.join('');

  const enableBtn = $('#enableNotifications');
  if (enableBtn) {
    enableBtn.addEventListener('click', async () => {
      try {
        await Notification.requestPermission();
        renderAlerts();
        toast('Browser alerts enabled.');
      } catch (_) { toast('This browser blocked notifications.', true); }
    });
  }
  notifyOnce(risks);
}

let notified = false;
function notifyOnce(risks) {
  if (notified || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted' || !risks.length) return;
  notified = true;
  const worst = risks.reduce((a, b) => (a.adv.pct < b.adv.pct ? a : b));
  try {
    new Notification('Scholar\u2019s Almanac — attendance warning', {
      body: `${worst.s.name} is at ${worst.adv.pct.toFixed(1)}%. ${worst.adv.text}.`,
    });
  } catch (_) { /* notification blocked */ }
}

function renderSubjects() {
  const grid = $('#subjectGrid');
  if (!state.subjects.length) {
    grid.innerHTML = '<p class="empty-note">No courses yet — enrol your semester above.</p>';
    return;
  }
  grid.innerHTML = state.subjects.map((s) => {
    const tier = tierFor(s.score);
    const grade = gradeLabel(s.score);
    const cls = grade === 'Distinction' ? 'distinction' : grade === 'At Risk' ? 'at-risk' : '';
    return `
      <article class="subject-card tier-${tier}" data-id="${s.id}" tabindex="0">
        <div class="subject-top">
          <span class="subject-symbol">${esc(s.symbol)}</span>
          <div>
            <h3>${esc(s.name)}</h3>
            <p class="subject-desc">${esc((s.descr || '').slice(0, 110))}${(s.descr || '').length > 110 ? '…' : ''}</p>
          </div>
        </div>
        <div class="score-row">
          <span class="score-value" data-score>${Math.round(s.score)}</span>
          <span class="score-out">/ 100 · ${gradeLetter(s.score)}</span>
          <span class="grade-chip ${cls}">${grade}</span>
        </div>
        <input type="range" min="0" max="100" value="${Math.round(s.score)}" data-slider="${s.id}" aria-label="${esc(s.name)} score" />
        <p class="subject-remark">${esc(remarkFor(s))}</p>
        <footer class="subject-foot">
          <span class="bar"><i style="width:${s.syllabusPct || 0}%"></i></span>
          <span class="count">${s.done_topics}/${s.topic_count} topics</span>
        </footer>
      </article>`;
  }).join('');
}

function renderSuggestions() {
  const feed = $('#suggestionFeed');
  const ordered = [...state.subjects].sort((a, b) => Number(a.score) - Number(b.score));
  if (!ordered.length) { feed.innerHTML = '<p class="empty-note">Suggestions appear once you enrol courses.</p>'; return; }

  feed.innerHTML = ordered.map((s) => {
    const tier = tierFor(s.score);
    const label = tier === 'strong' ? 'Challenge' : tier === 'mid' ? 'Practice' : 'Foundation';
    const advice = skipAdvice(s.attended, s.total);
    const headline = tier === 'weak'
      ? `Rebuild ${s.name} from the foundations`
      : tier === 'mid'
        ? `Steady practice in ${s.name}`
        : `Push deeper into ${s.name}`;
    const body = tier === 'weak'
      ? `Sitting at ${s.score}/100 with ${s.syllabusPct}% of the syllabus ticked, this is the subject to protect first. ${advice.text}. Work module by module before adding new material.`
      : tier === 'mid'
        ? `A credit-level ${s.score}/100 can be lifted with an hour of focused practice a day. ${advice.text}. Close the two weakest modules and the grade moves on its own.`
        : `Strong at ${s.score}/100 — this is where revision is cheap. ${advice.text}. Use the surplus margin to support a weaker subject.`;
    const links = (s.resources || []).slice(0, 2).map((r) => `
      <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">
        <span class="res-kind">${r.kind === 'youtube' ? 'Video' : 'Read'}</span> ${esc(r.label)}
      </a>`).join('');
    return `
      <article class="suggestion tier-${tier}">
        <div>
          <span class="suggestion-tier">${label} · ${Math.round(s.score)}/100 · ${esc(gradeLabel(s.score))}</span>
          <h3>${esc(headline)}</h3>
          <p>${esc(body)}</p>
        </div>
        <div class="suggestion-links">${links || '<span class="empty-note">No resources recorded.</span>'}</div>
      </article>`;
  }).join('');
}

/* ─────────────────────────── attendance ─────────────────────────── */

function renderAttendance() {
  const s = state.summary || { attendance: 0, attended: 0, total: 0 };
  const pct = Number(s.attendance || 0);
  const circumference = 2 * Math.PI * 96;
  const fill = $('#dialFill');
  fill.style.strokeDasharray = `${circumference}`;
  fill.style.strokeDashoffset = `${circumference * (1 - Math.min(1, pct / 100))}`;
  fill.style.stroke = pct >= 75 ? 'var(--forest)' : pct >= 60 ? 'var(--gold)' : 'var(--oxblood)';
  $('#dialValue').textContent = `${pct.toFixed(1)}%`;

  const risk = state.subjects
    .map((x) => ({ x, adv: skipAdvice(x.attended, x.total) }))
    .filter((r) => r.adv.level === 'danger')
    .sort((a, b) => a.adv.pct - b.adv.pct);
  $('#dialAdvice').innerHTML = !state.subjects.length
    ? 'Enrol a course to begin the ledger.'
    : risk.length
      ? `Across ${state.subjects.length} courses you are at <strong>${pct.toFixed(1)}%</strong>. <strong>${esc(risk[0].x.name)}</strong> needs the most attention: ${risk[0].adv.text.toLowerCase()}.`
      : `Across ${state.subjects.length} courses you are at <strong>${pct.toFixed(1)}%</strong> — every subject clears the 75% rule.`;

  const body = $('#ledgerBody');
  if (!state.subjects.length) {
    body.innerHTML = '<tr><td colspan="5" class="empty-note">No courses enrolled.</td></tr>';
  } else {
    body.innerHTML = state.subjects.map((sub) => {
      const adv = skipAdvice(sub.attended, sub.total);
      const ok = adv.pct >= 75;
      return `
        <tr data-row="${sub.id}">
          <td><span class="course-cell">${esc(sub.symbol)} ${esc(sub.name)}</span></td>
          <td><input type="number" min="0" max="9999" value="${sub.attended}" data-att="${sub.id}" aria-label="${esc(sub.name)} attended" /></td>
          <td><input type="number" min="0" max="9999" value="${sub.total}" data-tot="${sub.id}" aria-label="${esc(sub.name)} total classes" /></td>
          <td class="pct-cell ${ok ? 'pct-safe' : 'pct-risk'}">${adv.pct.toFixed(1)}%</td>
          <td class="counsel ${adv.cls}">${adv.html}</td>
        </tr>`;
    }).join('');
  }
  $('#ledgerCount').textContent = `${state.subjects.length} ${state.subjects.length === 1 ? 'course' : 'courses'}`;

  const select = $('#reckonSubject');
  const current = select.value;
  select.innerHTML = state.subjects.map((sub) => `<option value="${sub.id}">${esc(sub.name)}</option>`).join('')
    || '<option value="">No courses</option>';
  if (current && state.subjects.some((sub) => sub.id === current)) select.value = current;
  resetReckoning();
}

function currentReckonSubject() {
  return state.subjects.find((s) => s.id === $('#reckonSubject').value) || null;
}

function resetReckoning() {
  const sub = currentReckonSubject();
  state.reckoning = sub ? { attended: sub.attended, total: sub.total } : null;
  state.reckonUndo = [];
  updateReckonUI();
}

function updateReckonUI() {
  const out = $('#reckonReadout');
  const undo = $('#reckonUndo');
  undo.disabled = state.reckonUndo.length === 0;
  if (!state.reckoning) { out.innerHTML = '<span class="muted">Enrol a course to model one.</span>'; return; }
  const { attended, total } = state.reckoning;
  const adv = skipAdvice(attended, total);
  const base = currentReckonSubject();
  const delta = (attended - (base ? base.attended : attended)) + (total - (base ? base.total : total));
  out.innerHTML = `${adv.html}
    <span class="muted">${attended}/${total} · ${adv.pct.toFixed(1)}%${delta ? ` · ${delta > 0 ? '+' : ''}${delta} classes from the ledger` : ' · identical to the ledger'}</span>`;
}

function pushReckon() {
  state.reckonUndo.push({ ...state.reckoning });
  if (state.reckonUndo.length > 40) state.reckonUndo.shift();
}

function initAttendance() {
  $('#ledgerBody').addEventListener('change', async (e) => {
    const att = e.target.dataset.att;
    const tot = e.target.dataset.tot;
    const id = att || tot;
    if (!id) return;
    const subject = state.subjects.find((s) => s.id === id);
    if (!subject) return;
    const attended = att != null ? Number(e.target.value) : subject.attended;
    const total = tot != null ? Number(e.target.value) : subject.total;
    await patchSubject(id, { attended, total });
  });

  $('#reckonSubject').addEventListener('change', resetReckoning);
  $('#reckonAttend').addEventListener('click', () => {
    if (!state.reckoning) return;
    pushReckon();
    state.reckoning.attended += 1;
    state.reckoning.total += 1;
    updateReckonUI();
  });
  $('#reckonSkip').addEventListener('click', () => {
    if (!state.reckoning) return;
    pushReckon();
    state.reckoning.total += 1;
    updateReckonUI();
  });
  $('#reckonReset').addEventListener('click', resetReckoning);
  $('#reckonUndo').addEventListener('click', () => {
    const prev = state.reckonUndo.pop();
    if (prev) { state.reckoning = prev; updateReckonUI(); }
  });
}

/* ─────────────────────────── subjects: edits ─────────────────────────── */

async function patchSubject(id, body) {
  try {
    const { subject, summary } = await api(`/subjects/${id}`, { method: 'PATCH', body });
    const idx = state.subjects.findIndex((s) => s.id === id);
    if (idx !== -1) state.subjects[idx] = subject;
    if (summary) state.summary = summary;
    renderHero();
    renderAlerts();
    renderSuggestions();
    renderAttendanceLedgerOnly();
    if (state.drawerSubjectId === id) renderDrawer();
    return subject;
  } catch (err) {
    toast(err.message, true);
    renderSubjects();
    renderAttendance();
    return null;
  }
}

/** Re-renders the ledger and dial without rebuilding the reckoning controls. */
function renderAttendanceLedgerOnly() {
  const s = state.summary || { attendance: 0 };
  const pct = Number(s.attendance || 0);
  const circumference = 2 * Math.PI * 96;
  const fill = $('#dialFill');
  fill.style.strokeDasharray = `${circumference}`;
  fill.style.strokeDashoffset = `${circumference * (1 - Math.min(1, pct / 100))}`;
  fill.style.stroke = pct >= 75 ? 'var(--forest)' : pct >= 60 ? 'var(--gold)' : 'var(--oxblood)';
  $('#dialValue').textContent = `${pct.toFixed(1)}%`;

  const rows = $$('#ledgerBody tr[data-row]');
  if (!rows.length) { renderAttendance(); return; }
  rows.forEach((row) => {
    const sub = state.subjects.find((x) => x.id === row.dataset.row);
    if (!sub) return;
    const adv = skipAdvice(sub.attended, sub.total);
    const ok = adv.pct >= 75;
    const pctCell = row.children[3];
    const counselCell = row.children[4];
    pctCell.className = `pct-cell ${ok ? 'pct-safe' : 'pct-risk'}`;
    pctCell.textContent = `${adv.pct.toFixed(1)}%`;
    counselCell.className = `counsel ${adv.cls}`;
    counselCell.innerHTML = adv.html;
    const attInput = row.querySelector('[data-att]');
    const totInput = row.querySelector('[data-tot]');
    if (attInput && document.activeElement !== attInput) attInput.value = sub.attended;
    if (totInput && document.activeElement !== totInput) totInput.value = sub.total;
  });
  renderAlerts();
}

function initSubjects() {
  const grid = $('#subjectGrid');
  let sliderTimer;

  grid.addEventListener('input', (e) => {
    const slider = e.target.dataset.slider;
    if (!slider) return;
    const card = e.target.closest('.subject-card');
    card.querySelector('[data-score]').textContent = e.target.value;
    clearTimeout(sliderTimer);
    sliderTimer = setTimeout(() => patchSubject(slider, { score: Number(e.target.value) }), 320);
  });

  grid.addEventListener('click', (e) => {
    if (e.target.matches('input[type="range"]')) return;
    const card = e.target.closest('.subject-card');
    if (card) openDrawer(card.dataset.id);
  });
  grid.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const card = e.target.closest('.subject-card');
    if (card && !e.target.matches('input')) openDrawer(card.dataset.id);
  });

  const addCourse = async () => {
    const input = $('#addCourse');
    const name = input.value.trim();
    if (!name) return;
    try {
      const { subject, recognized, summary } = await api('/subjects', { method: 'POST', body: { name } });
      state.subjects.push(subject);
      if (summary) state.summary = summary;
      input.value = '';
      renderAll();
      toast(recognisedMessage(subject.name, recognized));
    } catch (err) { toast(err.message, true); }
  };
  $('#addCourseConfirm').addEventListener('click', addCourse);
  $('#addCourse').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCourse(); } });
}

const recognisedMessage = (name, recognized) =>
  recognized ? `${name} recognised — full compendium loaded.` : `${name} scaffolded with the generic five-module framework.`;

/* ─────────────────────────── course drawer ─────────────────────────── */

function openDrawer(id) {
  const subject = state.subjects.find((s) => s.id === id);
  if (!subject) return;
  state.drawerSubjectId = id;
  renderDrawer();
  $('#drawerScrim').hidden = false;
  requestAnimationFrame(() => $('#drawerScrim').classList.add('open'));
  $('#courseDrawer').classList.add('open');
  $('#courseDrawer').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeDrawer() {
  state.drawerSubjectId = null;
  $('#courseDrawer').classList.remove('open');
  $('#courseDrawer').setAttribute('aria-hidden', 'true');
  $('#drawerScrim').classList.remove('open');
  setTimeout(() => { $('#drawerScrim').hidden = true; }, 300);
  document.body.style.overflow = '';
}

function renderDrawer() {
  const s = state.subjects.find((x) => x.id === state.drawerSubjectId);
  if (!s) return;
  $('#drawerSymbol').textContent = s.symbol;
  $('#drawerTitle').textContent = s.name;
  $('#drawerDesc').textContent = s.descr || '';
  $('#drawerNotes').value = s.notes || '';

  const advice = skipAdvice(s.attended, s.total);
  $('#drawerStats').innerHTML = `
    <div class="drawer-stat"><span class="v">${Math.round(s.score)}</span><span class="l">score / 100</span></div>
    <div class="drawer-stat"><span class="v">${gradeLetter(s.score)}</span><span class="l">${gradeLabel(s.score)}</span></div>
    <div class="drawer-stat"><span class="v">${advice.pct.toFixed(1)}%</span><span class="l">attendance</span></div>
    <div class="drawer-stat"><span class="v">${s.done_topics}/${s.topic_count}</span><span class="l">topics done</span></div>`;

  $('#drawerBar').style.width = `${s.syllabusPct || 0}%`;
  $('#drawerBarLabel').textContent = `${(s.syllabusPct || 0).toFixed(0)}% of the syllabus`;

  $('#modulesList').innerHTML = (s.modules || []).map((m, i) => {
    const open = m.topics.some((t) => !t.done);
    return `
      <div class="module ${open ? 'open' : ''}" data-module="${m.id}">
        <div class="module-head">
          <span class="module-number">${i + 1}</span>
          <span class="module-title">${esc(m.title)}</span>
          <span class="module-progress-text">${m.done}/${m.total}</span>
        </div>
        <div class="module-body">
          ${m.topics.map((t) => `
            <div class="topic-row ${t.done ? 'done' : ''}">
              <input type="checkbox" id="t_${t.id}" data-topic="${t.id}" ${t.done ? 'checked' : ''} />
              <label for="t_${t.id}">${esc(t.text)}</label>
            </div>`).join('')}
        </div>
      </div>`;
  }).join('') || '<p class="empty-note">No modules recorded.</p>';

  $('#drawerResources').innerHTML = (s.resources || []).map((r) => `
    <div class="resource">
      <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">
        <span class="res-kind">${r.kind === 'youtube' ? 'Video' : 'Read'}</span> ${esc(r.label)}
      </a>
    </div>`).join('') || '<p class="empty-note">No resources recorded.</p>';

  $('#drawerAttendance').innerHTML = `
    <p class="section-no">Attendance counsel</p>
    <p class="counsel-big counsel ${advice.cls}">${advice.html}</p>
    <p class="empty-note">${s.attended} of ${s.total} classes attended (${advice.pct.toFixed(1)}%).</p>`;
}

function initDrawer() {
  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#drawerScrim').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (state.drawerSubjectId) closeDrawer();
    if (state.assistantOpen) closeAssistant();
  });

  $('#modulesList').addEventListener('click', (e) => {
    const head = e.target.closest('.module-head');
    if (head) head.parentElement.classList.toggle('open');
  });

  $('#modulesList').addEventListener('change', async (e) => {
    const id = e.target.dataset.topic;
    if (!id) return;
    const row = e.target.closest('.topic-row');
    row.classList.toggle('done', e.target.checked);
    try {
      const { subject, summary } = await api(`/topics/${id}`, { method: 'PATCH', body: { done: e.target.checked } });
      const idx = state.subjects.findIndex((s) => s.id === subject.id);
      if (idx !== -1) state.subjects[idx] = subject;
      state.summary = summary;
      renderHero(); renderSubjects(); renderSuggestions(); renderAlerts(); renderAttendanceLedgerOnly(); renderDrawer();
    } catch (err) {
      e.target.checked = !e.target.checked;
      row.classList.toggle('done', e.target.checked);
      toast(err.message, true);
    }
  });

  let noteTimer;
  $('#drawerNotes').addEventListener('input', () => {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(async () => {
      const id = state.drawerSubjectId;
      if (!id) return;
      const saved = await patchSubject(id, { notes: $('#drawerNotes').value });
      if (saved) {
        $('#noteSaved').hidden = false;
        setTimeout(() => { $('#noteSaved').hidden = true; }, 1600);
      }
    }, 700);
  });
}

/* ─────────────────────────── planner ─────────────────────────── */

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr + 'T00:00:00');
  return Math.round((target - today) / 86400000);
}

function renderPlanner() {
  const exams = state.planner.filter((p) => p.kind === 'exam' && p.due_date && !p.done);
  const tasks = state.planner.filter((p) => p.kind === 'task');

  $('#examCountdowns').innerHTML = exams.length
    ? exams.map((e) => {
        const days = daysUntil(e.due_date);
        const urgent = days != null && days <= 7;
        const when = days == null ? 'no date' : days < 0 ? 'concluded' : days === 0 ? 'today' : `${days} days`;
        return `
          <div class="countdown ${urgent ? 'urgent' : ''}">
            <button class="kill" data-kill="${e.id}" title="Remove">✕</button>
            <span class="countdown-days">${days == null ? '—' : Math.max(0, days)}<small>${days != null && days < 0 ? 'days ago' : 'days remaining'}</small></span>
            <span class="countdown-title">${esc(e.title)}</span>
            <span class="countdown-meta">${esc(e.subject_name || 'Course')} · ${e.due_date} · ${when}</span>
          </div>`;
      }).join('')
    : '<p class="empty-note">No exams dated yet — add one above and the countdown begins.</p>';

  $('#taskList').innerHTML = tasks.length
    ? tasks.map((t) => {
        const days = daysUntil(t.due_date);
        const overdue = !t.done && days != null && days < 0;
        return `
          <li class="task-item ${t.done ? 'done' : ''} ${overdue ? 'overdue' : ''}">
            <input type="checkbox" data-task="${t.id}" ${t.done ? 'checked' : ''} aria-label="Mark done" />
            <span class="task-title">${esc(t.title)}</span>
            <span class="task-meta">${esc(t.subject_name || 'General')}${t.due_date ? ` · ${t.due_date}` : ''}${overdue ? ' · overdue' : ''}</span>
            <button class="task-kill" data-kill="${t.id}" aria-label="Delete">✕</button>
          </li>`;
      }).join('')
    : '<li class="empty-note">Nothing scheduled. Add a study task to fill the gaps between classes.</li>';

  const select = $('#plannerSubject');
  select.innerHTML = '<option value="">No course</option>' +
    state.subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
}

function initPlanner() {
  $('#plannerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#plannerTitle').value.trim();
    if (!title) return;
    try {
      await api('/planner', {
        method: 'POST',
        body: {
          title,
          kind: $('#plannerKind').value,
          subject_id: $('#plannerSubject').value || null,
          due_date: $('#plannerDate').value || null,
        },
      });
      $('#plannerTitle').value = '';
      $('#plannerDate').value = '';
      state.planner = (await api('/me')).planner;
      renderPlanner();
      toast('Added to the planner.');
    } catch (err) { toast(err.message, true); }
  });

  $('#taskList').addEventListener('change', async (e) => {
    const id = e.target.dataset.task;
    if (!id) return;
    try {
      await api(`/planner/${id}`, { method: 'PATCH', body: { done: e.target.checked } });
      state.planner = (await api('/me')).planner;
      renderPlanner();
    } catch (err) { toast(err.message, true); }
  });

  document.addEventListener('click', async (e) => {
    const kill = e.target.closest('[data-kill]');
    if (!kill) return;
    try {
      await api(`/planner/${kill.dataset.kill}`, { method: 'DELETE' });
      state.planner = (await api('/me')).planner;
      renderPlanner();
      toast('Removed.');
    } catch (err) { toast(err.message, true); }
  });
}

/* ─────────────────────────── analytics ─────────────────────────── */

function niceTicks(min, max, count = 4) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || mag * 10;
  const start = Math.floor(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step; v += step) if (v >= min - step / 2) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function lineChart({ series, min = 0, max = 100, threshold = null, xLabels = [] }) {
  const W = 720, H = 280, pad = { l: 48, r: 18, t: 18, b: 40 };
  const all = series.flatMap((s) => s.points);
  if (!all.length) return '<text x="360" y="140" text-anchor="middle" fill="#6b5d4f" font-family="JetBrains Mono, monospace" font-size="13">No snapshots recorded yet</text>';

  const n = Math.max(...series.map((s) => s.points.length));
  const yTicks = niceTicks(min, max);
  const x = (i) => pad.l + (n === 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (n - 1));
  const y = (v) => H - pad.b - ((v - yTicks[0]) / (yTicks[yTicks.length - 1] - yTicks[0] || 1)) * (H - pad.t - pad.b);

  let out = '';
  for (const t of yTicks) {
    out += `<line x1="${pad.l}" y1="${y(t)}" x2="${W - pad.r}" y2="${y(t)}" stroke="rgba(26,22,18,0.10)" stroke-width="1" />`;
    out += `<text x="${pad.l - 8}" y="${y(t) + 4}" text-anchor="end" fill="#6b5d4f" font-family="JetBrains Mono, monospace" font-size="11">${t}</text>`;
  }
  if (threshold != null) {
    out += `<line x1="${pad.l}" y1="${y(threshold)}" x2="${W - pad.r}" y2="${y(threshold)}" stroke="#1a1612" stroke-width="1.5" stroke-dasharray="6 6" />`;
    out += `<text x="${W - pad.r}" y="${y(threshold) - 7}" text-anchor="end" fill="#1a1612" font-family="JetBrains Mono, monospace" font-size="11">75% rule</text>`;
  }
  xLabels.forEach((label, i) => {
    if (!label) return;
    out += `<text x="${x(i)}" y="${H - 14}" text-anchor="middle" fill="#6b5d4f" font-family="JetBrains Mono, monospace" font-size="10">${label}</text>`;
  });

  for (const s of series) {
    const d = s.points.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(v)}`).join(' ');
    out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2.4}" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? 'stroke-dasharray="7 6"' : ''} />`;
    if (s.points.length === 1) out += `<circle cx="${x(0)}" cy="${y(s.points[0])}" r="4" fill="${s.color}" />`;
  }
  return out;
}

function barChart({ points, min = 0, max = 100, xLabels = [] }) {
  const W = 720, H = 280, pad = { l: 48, r: 18, t: 18, b: 40 };
  if (!points.length) return '<text x="360" y="140" text-anchor="middle" fill="#6b5d4f" font-family="JetBrains Mono, monospace" font-size="13">No snapshots recorded yet</text>';
  const yTicks = niceTicks(min, max);
  const innerW = W - pad.l - pad.r;
  const band = innerW / points.length;
  const bw = Math.max(4, Math.min(46, band * 0.62));
  const y = (v) => H - pad.b - ((v - yTicks[0]) / (yTicks[yTicks.length - 1] - yTicks[0] || 1)) * (H - pad.t - pad.b);

  let out = '';
  for (const t of yTicks) {
    out += `<line x1="${pad.l}" y1="${y(t)}" x2="${W - pad.r}" y2="${y(t)}" stroke="rgba(26,22,18,0.10)" />`;
    out += `<text x="${pad.l - 8}" y="${y(t) + 4}" text-anchor="end" fill="#6b5d4f" font-family="JetBrains Mono, monospace" font-size="11">${t}</text>`;
  }
  points.forEach((p, i) => {
    const cx = pad.l + band * i + band / 2;
    const top = y(p);
    out += `<rect x="${cx - bw / 2}" y="${top}" width="${bw}" height="${Math.max(1, H - pad.b - top)}" fill="${i === points.length - 1 ? '#8b2c2c' : '#b08a3e'}" opacity="${i === points.length - 1 ? 0.95 : 0.7}" rx="2" />`;
    if (xLabels[i]) out += `<text x="${cx}" y="${H - 14}" text-anchor="middle" fill="#6b5d4f" font-family="JetBrains Mono, monospace" font-size="10">${xLabels[i]}</text>`;
  });
  return out;
}

/** First, middle and last date labels, positioned on the x axis. */
function labelWindow(labels) {
  const mapped = ['', '', ''];
  if (!labels.length) return mapped;
  const n = labels.length;
  const positions = n === 1 ? [0] : [0, Math.floor((n - 1) / 2), n - 1];
  positions.forEach((pos, i) => { mapped[i] = labels[pos].slice(5); });
  return mapped;
}

async function loadAnalytics() {
  try {
    const data = await api('/analytics?days=60');
    state.analytics = data;
    const labels = data.overall.map((o) => o.date);
    const x3 = labelWindow(labels);

    $('#attendChart').innerHTML = lineChart({
      series: [{ color: '#8b2c2c', points: data.overall.map((o) => o.attendance) }],
      min: Math.min(50, ...data.overall.map((o) => o.attendance)) - 5,
      max: 100,
      threshold: 75,
      xLabels: x3,
    });
    $('#attendRange').textContent = labels.length ? `${labels[0]} → ${labels[labels.length - 1]}` : 'no data';

    const subjectSeries = data.subjects.map((s, i) => ({
      color: PALETTE[i % PALETTE.length],
      points: labels.map((d) => {
        const hit = s.points.find((p) => p.date === d);
        return hit ? hit.score : null;
      }).map((v, i2, arr) => {
        if (v != null) return v;
        const prev = arr.slice(0, i2).reverse().find((x) => x != null);
        const next = arr.slice(i2 + 1).find((x) => x != null);
        return prev != null ? prev : (next != null ? next : 0);
      }),
      width: 2,
    }));
    const overallSeries = labels.length
      ? [{ color: '#1a1612', width: 3.2, points: data.overall.map((o) => o.score) }]
      : [];
    $('#scoreChart').innerHTML = lineChart({ series: [...subjectSeries, ...overallSeries], min: 0, max: 100, xLabels: x3 });
    $('#scoreRange').textContent = data.overall.length
      ? `CGPA now ${data.overall[data.overall.length - 1].cgpa}`
      : 'no data';
    $('#scoreLegend').innerHTML = [
      ...data.subjects.map((s, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(s.name)}</span>`),
      '<span><i style="background:#1a1612;height:4px"></i>Aggregate score</span>',
    ].join('');

    $('#syllabusChart').innerHTML = barChart({ points: data.overall.map((o) => o.syllabus), min: 0, max: 100, xLabels: x3 });
    $('#syllabusPill').textContent = data.overall.length
      ? `${data.overall[data.overall.length - 1].syllabus}% complete`
      : 'no data';
  } catch (err) {
    toast(`Analytics unavailable: ${err.message}`, true);
  }
}

/* ─────────────────────────── predictor ─────────────────────────── */

async function runPredictor() {
  const target = Number($('#targetGpa').value);
  const weight = Number($('#finalWeight').value) / 100;
  $('#finalWeightReadout').textContent = `${Math.round(weight * 100)}%`;
  try {
    const data = await api(`/predict?target=${target}&weight=${weight}`);
    $('#predictSummary').innerHTML = `
      <div class="predict-stat"><span class="v">${data.currentGpa.toFixed(2)}</span><span class="l">CGPA today</span></div>
      <div class="predict-stat"><span class="v">${data.targetGpa.toFixed(2)}</span><span class="l">target</span></div>
      <div class="predict-stat"><span class="v">${data.requiredOverall > 0 ? data.requiredOverall.toFixed(1) + '%' : 'secured'}</span><span class="l">needed in finals overall</span></div>
      <div class="predict-stat"><span class="v">${Math.round(data.finalWeight * 100)}%</span><span class="l">exam weightage assumed</span></div>`;

    $('#predictBody').innerHTML = data.rows.map((r) => {
      const status = r.status === 'secured' ? 'Already secured'
        : r.status === 'out-of-reach' ? 'Needs >100%'
        : `${r.required.toFixed(1)}%`;
      const badge = r.status === 'secured' ? 'secured' : r.status === 'out-of-reach' ? 'out-of-reach' : 'reachable';
      const label = r.status === 'secured' ? 'Secured' : r.status === 'out-of-reach' ? 'Out of reach' : 'Reachable';
      return `
        <tr>
          <td><span class="course-cell">${esc(r.name)}</span></td>
          <td>${r.current.toFixed(1)}</td>
          <td>${r.currentLetter}</td>
          <td class="pct-cell ${r.status === 'out-of-reach' ? 'pct-risk' : r.status === 'secured' ? 'pct-safe' : ''}">${status}</td>
          <td><span class="status-badge status-${badge}">${label}</span></td>
        </tr>`;
    }).join('');
  } catch (err) {
    $('#predictSummary').innerHTML = `<p class="empty-note">${esc(err.message)}</p>`;
    $('#predictBody').innerHTML = '';
  }
}

function renderPredictorInitial() {
  if (state.subjects.length) runPredictor();
  else {
    $('#predictSummary').innerHTML = '<p class="empty-note">Enrol a course to predict grades.</p>';
    $('#predictBody').innerHTML = '';
  }
}

function initPredictor() {
  $('#predictRun').addEventListener('click', runPredictor);
  $('#targetGpa').addEventListener('change', runPredictor);
  $('#finalWeight').addEventListener('input', () => {
    $('#finalWeightReadout').textContent = `${$('#finalWeight').value}%`;
  });
}

/* ─────────────────────────── assistant ─────────────────────────── */

function openAssistant() {
  state.assistantOpen = true;
  $('#assistantPanel').classList.add('open');
  $('#assistantPanel').setAttribute('aria-hidden', 'false');
  $('#assistantInput').focus();
  if (!state.chat.length) loadChatHistory();
}

function closeAssistant() {
  state.assistantOpen = false;
  $('#assistantPanel').classList.remove('open');
  $('#assistantPanel').setAttribute('aria-hidden', 'true');
}

async function loadChatHistory() {
  try {
    const data = await api('/assistant/history');
    $('#assistantSetup').hidden = data.configured;
    if (!data.configured) {
      $('#assistantMessages').innerHTML = '<p class="assistant-placeholder">The assistant is waiting for its API key — see the note above.</p>';
      return;
    }
    state.chat = data.messages.map((m) => ({ role: m.role, content: m.content }));
    paintChat();
  } catch (err) {
    $('#assistantMessages').innerHTML = `<p class="assistant-placeholder">${esc(err.message)}</p>`;
  }
}

function paintChat() {
  const box = $('#assistantMessages');
  if (!state.chat.length) {
    box.innerHTML = '<p class="assistant-placeholder">Ask about your attendance margin, the syllabus you owe, marks you need, or how to split the week.</p>';
    return;
  }
  box.innerHTML = state.chat.map((m) => `<div class="msg ${m.role}">${esc(m.content)}</div>`).join('');
  box.scrollTop = box.scrollHeight;
}

async function sendChat(text) {
  if (!text || state.assistantBusy) return;
  state.assistantBusy = true;
  $('#assistantSend').disabled = true;

  state.chat.push({ role: 'user', content: text });
  paintChat();

  const bubble = document.createElement('div');
  bubble.className = 'msg assistant streaming';
  bubble.textContent = '';
  $('#assistantMessages').appendChild(bubble);
  $('#assistantMessages').scrollTop = $('#assistantMessages').scrollHeight;

  try {
    const res = await fetch('/api/assistant/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: state.chat.slice(0, -1).concat({ role: 'user', content: text }) }),
    });

    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Assistant unavailable (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    let failure = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n');
      buffer = frames.pop();
      for (const frame of frames) {
        const line = frame.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        let parsed;
        try { parsed = JSON.parse(payload); } catch (_) { continue; }
        if (parsed.error) { failure = parsed.message; continue; }
        if (parsed.delta) {
          full += parsed.delta;
          bubble.textContent = full;
          $('#assistantMessages').scrollTop = $('#assistantMessages').scrollHeight;
        }
      }
    }

    if (failure) {
      bubble.className = 'msg error';
      bubble.textContent = failure;
      $('#assistantSetup').hidden = false;
    } else if (full) {
      bubble.classList.remove('streaming');
      state.chat.push({ role: 'assistant', content: full });
    } else {
      bubble.className = 'msg error';
      bubble.textContent = 'The assistant returned nothing — please try again.';
    }
  } catch (err) {
    bubble.className = 'msg error';
    bubble.textContent = err.message;
  } finally {
    state.assistantBusy = false;
    $('#assistantSend').disabled = false;
    paintChat();
  }
}

function initAssistant() {
  $('#assistantFab').addEventListener('click', openAssistant);
  $('#assistantOpen').addEventListener('click', openAssistant);
  $('#assistantClose').addEventListener('click', closeAssistant);

  $('#assistantForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#assistantInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    sendChat(text);
  });

  $('#assistantInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('#assistantForm').requestSubmit();
    }
  });

  $('#assistantChips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) sendChat(chip.textContent.trim());
  });

  $('#assistantClear').addEventListener('click', async () => {
    try {
      await api('/assistant/history', { method: 'DELETE' });
      state.chat = [];
      paintChat();
      toast('Conversation cleared.');
    } catch (err) { toast(err.message, true); }
  });
}

/* ─────────────────────────── timetable ─────────────────────────── */

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function fillCourseSelect(select, placeholder) {
  const keep = select.value;
  select.innerHTML = `<option value="">${esc(placeholder)}</option>` + state.subjects
    .map((s) => `<option value="${esc(s.id)}">${esc(s.symbol)} ${esc(s.name)}</option>`).join('');
  if ([...select.options].some((o) => o.value === keep)) select.value = keep;
}

function renderTimetable() {
  fillCourseSelect($('#ttSubject'), state.subjects.length ? 'Choose a course…' : 'No courses yet');
  const tt = state.timetable;
  const grid = $('#timetableGrid');
  const list = $('#todayList');
  if (!tt) { grid.innerHTML = ''; list.innerHTML = ''; return; }

  const todayIso = tt.today;
  const todayDay = new Date(`${todayIso}T00:00:00Z`).getUTCDay();

  grid.innerHTML = DAY_ORDER.map((day) => {
    const slots = tt.slots.filter((s) => Number(s.day_of_week) === day);
    const body = slots.length ? slots.map((s) => `
      <div class="tt-slot${day === todayDay ? ' is-today' : ''}" data-slot="${esc(s.id)}">
        <b>${esc(s.subject_symbol)} ${esc(s.subject_name)}</b>
        <span>${esc(s.start_time)}–${esc(s.end_time)}${s.label ? ` · ${esc(s.label)}` : ''}${s.room ? ` · ${esc(s.room)}` : ''}</span>
        <button type="button" data-remove-tt="${esc(s.id)}">remove</button>
      </div>`).join('') : '<p class="tt-empty">free</p>';
    return `<div class="tt-day${day === todayDay ? ' is-today' : ''}"><h4>${DAY_SHORT[day]}</h4>${body}</div>`;
  }).join('');

  const todaySlots = tt.slots.filter((s) => Number(s.day_of_week) === todayDay);
  $('#todayHead').textContent = `${DAY_LONG[todayDay]} · ${todaySlots.length} ${todaySlots.length === 1 ? 'class' : 'classes'} scheduled`;
  $('#ttTodayPill').textContent = todaySlots.length ? `${todaySlots.length} today` : 'no classes today';

  if (!todaySlots.length) {
    list.innerHTML = '<li><span class="tl-name">Nothing scheduled today — add your week above.</span></li>';
    return;
  }
  list.innerHTML = todaySlots.map((s) => {
    const status = s.today_status;
    return `<li data-slot="${esc(s.id)}">
      <span class="tl-time">${esc(s.start_time)}–${esc(s.end_time)}</span>
      <span class="tl-name">${esc(s.subject_symbol)} ${esc(s.subject_name)}${s.label ? ` · ${esc(s.label)}` : ''}</span>
      <span class="tl-status">${status === 'present' ? '✓ attended' : status === 'absent' ? '✕ missed' : 'not marked'}</span>
      <span class="tl-actions">
        <button type="button" data-mark="present" class="${status === 'present' ? 'is-on-present' : ''}">attended</button>
        <button type="button" data-mark="absent" class="${status === 'absent' ? 'is-on-absent' : ''}">missed</button>
        <button type="button" data-mark="">undo</button>
      </span>
    </li>`;
  }).join('');
}

/** One tick moves the subject counters, so the hero, ledger and charts follow. */
async function markSession(slotId, status) {
  try {
    const result = await api('/timetable/log', {
      method: 'POST',
      body: { slot_id: slotId, date: state.timetable.today, status: status || null },
    });
    if (result.subjects) {
      state.subjects = result.subjects;
      state.summary = result.summary;
      renderHero(); renderAlerts(); renderSubjects(); renderAttendance();
    }
    state.timetable = await api('/timetable');
    renderTimetable();
    toast(status === 'present' ? 'Marked present.' : status === 'absent' ? 'Marked absent.' : 'Entry cleared.');
  } catch (err) { toast(err.message, true); }
}

function initTimetable() {
  $('#timetableForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/timetable', {
        method: 'POST',
        body: {
          subject_id: $('#ttSubject').value,
          day_of_week: Number($('#ttDay').value),
          start_time: $('#ttStart').value,
          end_time: $('#ttEnd').value,
          label: $('#ttLabel').value,
        },
      });
      $('#ttLabel').value = '';
      state.timetable = await api('/timetable');
      renderTimetable();
      toast('Added to your week.');
    } catch (err) { toast(err.message, true); }
  });

  $('#todayList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mark]');
    if (!btn) return;
    markSession(btn.closest('[data-slot]').dataset.slot, btn.dataset.mark);
  });

  $('#timetableGrid').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-remove-tt]');
    if (!btn) return;
    try {
      await api(`/timetable/${btn.dataset.removeTt}`, { method: 'DELETE' });
      state.timetable = await api('/timetable');
      renderTimetable();
      toast('Class removed.');
    } catch (err) { toast(err.message, true); }
  });
}

/* ─────────────────────────── study log ─────────────────────────── */

function renderStudy() {
  fillCourseSelect($('#studySubject'), 'Whole semester');
  const st = state.study;
  if (!st) { $('#studyStats').innerHTML = ''; $('#studyList').innerHTML = ''; return; }

  $('#streakPill').textContent = st.streak > 0 ? `🔥 ${st.streak}-day streak` : 'no streak yet';
  $('#studyStats').innerHTML = `
    <span>Today <strong>${st.today} min</strong></span>
    <span>Last 7 days <strong>${st.last7Minutes} min</strong></span>
    <span>Active days <strong>${st.activeDays7}/7</strong></span>
    <span>Current streak <strong>${st.streak} ${st.streak === 1 ? 'day' : 'days'}</strong></span>`;

  $('#studyList').innerHTML = st.logs.length ? st.logs.map((l) => `
    <li data-study="${esc(l.id)}">
      <span class="sl-date">${esc(l.studied_on)}</span>
      <span class="sl-min">${esc(l.minutes)} min</span>
      <span>${l.subject_symbol ? `${esc(l.subject_symbol)} ${esc(l.subject_name)}` : 'Whole semester'}</span>
      <span class="sl-note">${esc(l.note || '')}</span>
      <button type="button" data-del-study="${esc(l.id)}">remove</button>
    </li>`).join('') : '<li><span class="sl-note">Nothing logged yet — your streak starts with the first entry.</span></li>';
}

function initStudy() {
  $('#studyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      state.study = await api('/study', {
        method: 'POST',
        body: {
          minutes: Number($('#studyMinutes').value),
          subject_id: $('#studySubject').value || null,
          note: $('#studyNote').value,
        },
      });
      $('#studyMinutes').value = '';
      $('#studyNote').value = '';
      renderStudy();
      toast('Study time recorded.');
    } catch (err) { toast(err.message, true); }
  });

  $('#studyList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-study]');
    if (!btn) return;
    try {
      await api(`/study/${btn.dataset.delStudy}`, { method: 'DELETE' });
      state.study = await api('/study');
      renderStudy();
    } catch (err) { toast(err.message, true); }
  });
}

/* ──────────────────────── report & backup ──────────────────────── */

function buildReport(r) {
  const p = r.profile || {};
  const s = r.summary || {};
  const rows = (r.subjects || []).map((sub) => {
    const advice = skipAdvice(sub.attended, sub.total);
    const pct = sub.total ? Math.round((sub.attended / sub.total) * 10000) / 100 : 0;
    return `<tr>
      <td>${esc(sub.symbol)} ${esc(sub.name)}</td>
      <td>${Number(sub.score).toFixed(1)}</td>
      <td>${gradeLetter(Number(sub.score))} · ${gradeLabel(Number(sub.score))}</td>
      <td>${sub.attended}/${sub.total}</td>
      <td>${pct}%</td>
      <td>${advice.skippable ? `may skip ${advice.skippable}` : advice.needed ? `attend next ${advice.needed}` : 'attend all'}</td>
      <td>${sub.syllabusPct}%</td>
    </tr>`;
  }).join('');

  const exams = (r.planner || []).filter((x) => x.kind === 'exam' && x.due_date);
  const generated = new Date(r.generated_at).toLocaleString();

  return `
    <div class="report-head">
      <div>
        <h3>${esc(p.name || 'Unnamed scholar')} — Semester ${esc(p.semester || '—')} Progress Report</h3>
        <p class="report-meta">${esc(p.usn || '')} · ${esc(p.programme || '')} · ${esc(p.college || '')}</p>
      </div>
      <p class="report-meta">Generated ${esc(generated)}</p>
    </div>
    <div class="report-grid">
      <div><dt>CGPA</dt><dd>${s.cgpa != null ? Number(s.cgpa).toFixed(2) : '—'}</dd></div>
      <div><dt>Aggregate</dt><dd>${s.pct != null ? `${s.pct}%` : '—'}</dd></div>
      <div><dt>Attendance</dt><dd>${s.attendance != null ? `${s.attendance}%` : '—'}</dd></div>
      <div><dt>Syllabus</dt><dd>${s.syllabus != null ? `${s.syllabus}%` : '—'}</dd></div>
      <div><dt>Courses</dt><dd>${(r.subjects || []).length}</dd></div>
      <div><dt>Study streak</dt><dd>${r.study ? `${r.study.streak} d` : '—'}</dd></div>
    </div>
    <h4>Course ledger</h4>
    <table>
      <thead><tr><th>Course</th><th>Score</th><th>Grade</th><th>Attended/Held</th><th>%</th><th>Attendance counsel</th><th>Syllabus</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7">No courses enrolled yet.</td></tr>'}</tbody>
    </table>
    <h4>Attendance standing</h4>
    <p>${s.total
      ? `Across ${s.total} classes held, ${s.attended} were attended (${s.attendance}%). ${s.attendance >= 75
          ? `The aggregate sits above the seventy-five percent rule; margin available: ${Math.floor(s.attended / 0.75 - s.total)} classes.`
          : `The aggregate is below the rule; ${Math.max(1, Math.ceil(3 * s.total - 4 * s.attended))} consecutive classes are needed to recover.`}`
      : 'No classes recorded yet.'}</p>
    <h4>Upcoming examinations</h4>
    <p>${exams.length ? exams.map((x) => `${esc(x.title)} — ${esc(x.due_date)} (${daysUntil(x.due_date)} days)`).join('<br />') : 'No examinations scheduled.'}</p>
    <h4>Weekly timetable</h4>
    <p>${r.timetable && r.timetable.length
      ? DAY_ORDER.map((d) => {
          const items = r.timetable.filter((t) => Number(t.day_of_week) === d);
          return items.length ? `<strong>${DAY_LONG[d]}:</strong> ${items.map((t) => `${esc(t.start_time)}–${esc(t.end_time)} ${esc(t.subject_name)}`).join(', ')}` : '';
        }).filter(Boolean).join('<br />')
      : 'No timetable set.'}</p>
    <h4>Study record</h4>
    <p>${r.study && r.study.last7Minutes
      ? `${r.study.last7Minutes} minutes across ${r.study.activeDays7} of the last seven days; current streak ${r.study.streak} days.`
      : 'No study time logged yet.'}</p>`;
}

async function printReport() {
  try {
    const report = await api('/report');
    $('#reportSheet').innerHTML = buildReport(report);
    window.print();
  } catch (err) { toast(err.message, true); }
}

function initReport() {
  $('#printReport').addEventListener('click', printReport);

  $('#restoreFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const result = await api('/restore', { method: 'POST', body: data });
      applyState(result);
      state.timetable = await api('/timetable');
      state.study = await api('/study');
      renderAll();
      toast('Backup restored.');
    } catch (err) {
      toast(err instanceof SyntaxError ? 'That file is not valid JSON.' : err.message, true);
    }
    e.target.value = '';
  });
}

/* ─────────────────────────── faculty roll ─────────────────────────── */

async function openFaculty() {
  show('faculty');
  const session = await api('/auth/session').catch(() => null);
  $('#facultyName').textContent = session ? (session.email || 'Faculty') : 'Faculty';
  await renderClassRoll();
}

async function renderClassRoll() {
  try {
    const data = await api('/class');
    $('#clsTotal').textContent = data.counts.total;
    $('#clsShort').textContent = data.counts.short;
    $('#clsClear').textContent = data.counts.clear;
    $('#clsAvg').textContent = `${data.counts.avgAttendance}%`;
    $('#classBody').innerHTML = data.students.length ? data.students.map((s) => `
      <tr>
        <td><span class="row-name">${esc(s.name)}</span><span class="row-sub">${esc(s.email)}</span></td>
        <td>${esc(s.usn || '—')}</td>
        <td>${esc(s.programme || '—')}</td>
        <td>${s.courses}</td>
        <td>${s.attended}</td>
        <td>${s.total}</td>
        <td>${s.attendancePct}%</td>
        <td>${s.cgpa ? s.cgpa.toFixed(2) : '—'}</td>
        <td>${s.syllabusPct}%</td>
        <td><span class="badge ${s.status === 'short' ? 'short' : s.status === 'clear' ? 'clear' : 'none'}">${s.status === 'short' ? 'below 75%' : s.status === 'clear' ? 'clear' : 'no records'}</span></td>
      </tr>`).join('') : '<tr><td colspan="10">No student accounts yet.</td></tr>';
  } catch (err) {
    $('#classBody').innerHTML = `<tr><td colspan="10">${esc(err.message)}</td></tr>`;
  }
}

function initFaculty() {
  $('#facultyRefresh').addEventListener('click', renderClassRoll);
  $('#facultySignOut').addEventListener('click', async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch (_) { /* already signed out */ }
    show('auth');
  });
}

/* ─────────────────────────── navigation ─────────────────────────── */

function initNav() {
  $('#navToggle').addEventListener('click', () => $('#mainNav').classList.toggle('open'));
  $$('#mainNav .nav-link').forEach((link) => link.addEventListener('click', () => {
    $('#mainNav').classList.remove('open');
  }));

  const sections = ['dashboard', 'progress', 'suggestions', 'attendance', 'planner', 'analytics', 'predictor', 'report']
    .map((id) => document.getElementById(id))
    .filter(Boolean);

  const spy = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      $$('#mainNav .nav-link').forEach((l) => l.classList.toggle('is-active', l.getAttribute('href') === `#${entry.target.id}`));
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  sections.forEach((s) => spy.observe(s));
}

/* ─────────────────────────── boot ─────────────────────────── */

async function boot() {
  initAuth();
  initOnboarding();
  initSubjects();
  initAttendance();
  initDrawer();
  initPlanner();
  initTimetable();
  initStudy();
  initReport();
  initFaculty();
  initPredictor();
  initAssistant();
  initNav();

  try {
    const session = await api('/auth/session');
    if (session.role === 'faculty') {
      await openFaculty();
    } else if (session.onboarded) {
      await loadState();
      show('app');
      renderAll();
    } else {
      show('onboarding');
      resetOnboardingForm();
      $('#obNext').textContent = 'Continue';
    }
  } catch (_) {
    show('auth');
  }
}

document.addEventListener('DOMContentLoaded', boot);
