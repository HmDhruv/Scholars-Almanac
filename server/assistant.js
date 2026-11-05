/**
 * The AI study assistant.
 * The model is called server-side with an OpenAI-compatible API
 * (Z.ai by default, swappable via AI_BASE_URL / AI_MODEL), and is handed a
 * compact, freshly-computed picture of the student's own record so its
 * advice is grounded in real numbers rather than guesses.
 */
const { skipAdvice, gradeLabel, syllabusPct, summarise } = require('./compute');

function buildSystemPrompt(profile, subjects, planner) {
  const summary = summarise(subjects);
  const lines = [];

  lines.push('You are the study assistant inside Scholar\u2019s Almanac, an academic progress tracker used by engineering undergraduates in India.');
  lines.push('You are concise, warm and practical. Give advice a student can act on today: specific subjects, specific numbers, specific next steps. Use short paragraphs or a few bullets. Never invent marks, dates or facts about the student \u2014 if something is not in the data below, ask rather than assume.');
  lines.push('');
  lines.push('THE STUDENT');
  lines.push(`Name: ${profile.name || 'Unknown'} | USN: ${profile.usn || '-'} | ${profile.degree || '-'} ${profile.programme || '-'}, Semester ${profile.semester || '-'}, ${profile.college || '-'}`);
  lines.push(`Current aggregate: ${summary.pct}% which is a ${summary.cgpa} CGPA on a 10-point scale. Overall attendance ${summary.attendance}% against the 75% rule. Syllabus completed ${summary.syllabus}%.`);
  lines.push('');
  lines.push('SUBJECTS (score out of 100, attendance, syllabus)');
  for (const s of subjects) {
    const advice = skipAdvice(s.attended, s.total);
    const syl = syllabusPct(s.done_topics || 0, s.topic_count || 0);
    lines.push(
      `- ${s.name}: score ${Number(s.score)}/100 (${gradeLabel(s.score)}), attendance ${advice.pct ? advice.pct.toFixed(1) : '0'}% (${s.attended}/${s.total}), syllabus ${syl.toFixed(0)}% done. Attendance counsel: ${advice.text}.`
    );
  }

  const exams = (planner || []).filter((p) => p.kind === 'exam' && p.due_date);
  if (exams.length) {
    lines.push('');
    lines.push('UPCOMING EXAMS');
    for (const e of exams.slice(0, 8)) lines.push(`- ${e.title}${e.subject_name ? ` (${e.subject_name})` : ''} on ${e.due_date}`);
  }

  const tasks = (planner || []).filter((p) => p.kind === 'task' && !p.done && p.due_date);
  if (tasks.length) {
    lines.push('');
    lines.push('OPEN STUDY TASKS');
    for (const t of tasks.slice(0, 8)) lines.push(`- ${t.title} due ${t.due_date}`);
  }

  lines.push('');
  lines.push('Ground every answer in this record. The 75% attendance rule: if a student is at or above 75%, k = floor(attended/0.75 - total) classes may be skipped; if below, m = ceil(3*total - 4*attended) consecutive classes must be attended.');

  return lines.join('\n');
}

class AssistantNotConfigured extends Error {
  constructor() {
    super('AI assistant is not configured');
    this.code = 'no_key';
    this.status = 503;
  }
}

/**
 * Streams the model's reply chunk by chunk.
 * Returns an async generator of text deltas.
 */
async function streamChat({ system, messages }) {
  const key = process.env.AI_API_KEY;
  if (!key) throw new AssistantNotConfigured();

  const base = (process.env.AI_BASE_URL || 'https://api.z.ai/api/paas/v4').replace(/\/+$/, '');
  const model = process.env.AI_MODEL || 'glm-4.5';

  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      stream: true,
      temperature: 0.6,
      max_tokens: 900,
      messages: [{ role: 'system', content: system }, ...messages],
    }),
    signal: AbortSignal.timeout(60000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    const err = new Error(`AI provider returned ${response.status}: ${detail.slice(0, 300)}`);
    err.status = 502;
    throw err;
  }

  return (async function* deltas() {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') return;
        try {
          const json = JSON.parse(payload);
          const delta = json.choices && json.choices[0] && json.choices[0].delta;
          if (delta && delta.content) yield delta.content;
        } catch (_) {
          /* ignore keep-alives / partial frames */
        }
      }
    }
  })();
}

module.exports = { buildSystemPrompt, streamChat, AssistantNotConfigured };
