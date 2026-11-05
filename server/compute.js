/**
 * The deterministic mathematics of Scholar's Almanac.
 * Everything here mirrors the algorithms documented in the project report,
 * plus the GPA / predictor extensions the report listed as future work.
 */

const PASS_THRESHOLD = 75; // the 75% attendance rule

/**
 * Exact integer skip-advice under the 75% rule (report §3.2.2).
 * Above threshold:  k_max = floor(a / 0.75 - t)
 * Below threshold:  m_min = ceil(3t - 4a)
 */
function skipAdvice(attended, total) {
  if (!total) {
    return { level: 'none', text: 'No classes recorded yet', html: 'No classes recorded yet', cls: 'must-attend', skippable: 0, needed: 0 };
  }
  const pct = (attended / total) * 100;
  if (pct >= PASS_THRESHOLD) {
    const k = Math.floor(attended / 0.75 - total);
    if (k <= 0) {
      return {
        level: 'at-limit', skippable: 0, needed: 0, pct,
        text: 'Attend every remaining class',
        html: 'Attend every remaining class', cls: 'must-attend',
      };
    }
    return {
      level: 'safe', skippable: k, needed: 0, pct,
      text: `Can skip ${k} ${k === 1 ? 'class' : 'classes'}`,
      html: `Can skip <strong>${k}</strong> ${k === 1 ? 'class' : 'classes'}`,
      cls: 'can-skip',
    };
  }
  const m = Math.max(1, Math.ceil(3 * total - 4 * attended));
  return {
    level: 'danger', skippable: 0, needed: m, pct,
    text: `Must attend next ${m} ${m === 1 ? 'class' : 'classes'}`,
    html: `Must attend next <strong>${m}</strong> ${m === 1 ? 'class' : 'classes'}`,
    cls: 'must-attend',
  };
}

/** Report §3.2.3 — three-way banding that drives wording and tint. */
function tierFor(score) {
  const s = Number(score);
  if (s >= 85) return 'strong';
  if (s >= 65) return 'mid';
  return 'weak';
}

function gradeLabel(score) {
  const s = Number(score);
  if (s >= 85) return 'Distinction';
  if (s >= 75) return 'Credit';
  if (s >= 65) return 'Pass';
  return 'At Risk';
}

function gradeLetter(score) {
  const s = Number(score);
  if (s >= 90) return 'O';
  if (s >= 85) return 'A+';
  if (s >= 75) return 'A';
  if (s >= 65) return 'B';
  if (s >= 60) return 'C';
  if (s >= 50) return 'D';
  return 'F';
}

/** 10-point GPA scale used across Indian engineering programmes. */
function gpaFromPct(pct) {
  if (pct == null || isNaN(pct)) return 0;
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

const syllabusPct = (doneCount, totalCount) => (totalCount ? (doneCount / totalCount) * 100 : 0);

/**
 * Aggregate report over every subject: CGPA, attendance, syllabus, extremes.
 * mirrors updateHeroStats() from the report, with GPA on a 10-point scale.
 */
function summarise(subjects) {
  if (!subjects.length) {
    return {
      cgpa: 0, pct: 0, attendance: 0, syllabus: 0,
      strongest: null, weakest: null, atRisk: [], advice: [],
      attended: 0, total: 0,
    };
  }

  let sumScore = 0, attended = 0, total = 0, doneTopics = 0, allTopics = 0;
  let strongest = subjects[0], weakest = subjects[0];

  for (const s of subjects) {
    const score = Number(s.score);
    sumScore += score;
    attended += Number(s.attended);
    total += Number(s.total);
    doneTopics += Number(s.done_topics || 0);
    allTopics += Number(s.topic_count || 0);
    if (score > Number(strongest.score)) strongest = s;
    if (score < Number(weakest.score)) weakest = s;
  }

  const pct = sumScore / subjects.length;
  const advice = subjects
    .map((s) => ({ id: s.id, name: s.name, ...skipAdvice(s.attended, s.total) }))
    .filter((a) => a.level === 'danger')
    .sort((a, b) => a.pct - b.pct);

  return {
    cgpa: Math.round((pct / 10) * 100) / 100,
    pct: Math.round(pct * 100) / 100,
    attendance: total ? Math.round((attended / total) * 10000) / 100 : 0,
    syllabus: Math.round(syllabusPct(doneTopics, allTopics) * 100) / 100,
    strongest: strongest ? { id: strongest.id, name: strongest.name, score: Number(strongest.score) } : null,
    weakest: weakest ? { id: weakest.id, name: weakest.name, score: Number(weakest.score) } : null,
    atRisk: advice,
    attended,
    total,
    doneTopics,
    allTopics,
    subjectCount: subjects.length,
  };
}

/**
 * Grade predictor (green-lit feature).
 * final grade = current * (1 - w) + exam * w  →  exam = (target - current*(1-w)) / w
 * Returns the exam percentage each subject needs to reach `targetPct`.
 */
function predict(subjects, targetPct, finalWeight = 0.6) {
  const w = Math.min(0.95, Math.max(0.05, Number(finalWeight)));
  const rows = subjects.map((s) => {
    const current = Number(s.score);
    const required = (targetPct - current * (1 - w)) / w;
    const rounded = Math.round(required * 100) / 100;
    let status = 'reachable';
    if (rounded <= 0) status = 'secured';
    else if (rounded > 100) status = 'out-of-reach';
    return {
      id: s.id,
      name: s.name,
      symbol: s.symbol,
      current,
      currentLetter: gradeLetter(current),
      required: rounded,
      status,
      projectedGpa: gpaFromPct(Math.min(100, Math.max(0, required))),
    };
  });

  const avgCurrent = subjects.length ? subjects.reduce((a, s) => a + Number(s.score), 0) / subjects.length : 0;
  const requiredOverall = (targetPct - avgCurrent * (1 - w)) / w;

  return {
    targetPct,
    targetGpa: Math.round((targetPct / 10) * 100) / 100,
    finalWeight: w,
    currentPct: Math.round(avgCurrent * 100) / 100,
    currentGpa: gpaFromPct(avgCurrent),
    requiredOverall: Math.round(requiredOverall * 100) / 100,
    overallStatus: requiredOverall <= 0 ? 'secured' : requiredOverall > 100 ? 'out-of-reach' : 'reachable',
    rows,
  };
}

module.exports = {
  PASS_THRESHOLD,
  skipAdvice,
  tierFor,
  gradeLabel,
  gradeLetter,
  gpaFromPct,
  syllabusPct,
  summarise,
  predict,
};
