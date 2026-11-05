/**
 * Verifies the AI assistant end-to-end without needing a real key:
 * starts a local OpenAI-compatible mock, boots a second app instance
 * pointed at it, and asserts the reply streams through, is persisted,
 * and that the key never leaves the server.
 */
const http = require('http');
const { spawn } = require('child_process');

const DB_URL = process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/scholars_almanac?sslmode=disable';
const REPLY = 'Your DBMS attendance sits at 82.5%, so you can skip three classes and stay above the 75% rule.';

let passed = 0;
const failures = [];
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failures.push(name); console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startMock() {
  let lastRequest = null;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      lastRequest = { url: req.url, auth: req.headers.authorization, body };
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      const words = REPLY.split(' ');
      let i = 0;
      const tick = setInterval(() => {
        if (i >= words.length) {
          res.write('data: [DONE]\n\n');
          res.end();
          clearInterval(tick);
          return;
        }
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: (i ? ' ' : '') + words[i] } }] })}\n\n`);
        i++;
      }, 8);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, last: () => lastRequest }));
  });
}

function startApp(port) {
  const child = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(port),
      AI_API_KEY: 'mock-key-123',
      AI_BASE_URL: 'http://127.0.0.1:PORT_PLACEHOLDER/v1'.replace('PORT_PLACEHOLDER', process.env.MOCK_PORT),
      AI_MODEL: 'test-model',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', (d) => process.stderr.write('[app2] ' + d));
  return child;
}

async function waitForHealth(port, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return true;
    } catch (_) { /* not up yet */ }
    await sleep(200);
  }
  return false;
}

async function post(port, path, cookie, body) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie');
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { /* sse */ }
  return { status: res.status, text, data, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}

(async () => {
  console.log('[assistant streaming]');
  const mock = await startMock();
  process.env.MOCK_PORT = String(mock.port);

  const APP_PORT = 3107;
  const app = startApp(APP_PORT);
  const up = await waitForHealth(APP_PORT);
  check('second app instance boots against the mock', up);
  if (!up) { app.kill(); mock.server.close(); process.exit(1); }

  try {
    const stamp = Date.now();
    const email = `ai${stamp}@nhce.edu`;
    const reg = await post(APP_PORT, '/api/auth/register', null, { email, password: 'secret123' });
    check('registered on the assistant instance', reg.status === 201, reg.text.slice(0, 160));

    await post(APP_PORT, '/api/onboarding', reg.cookie, {
      profile: { name: 'Dhruv Kumar', usn: '1NH24CD043', college: 'NHCE', degree: 'B.E.', programme: 'CSE (DS)', semester: 'IV' },
      courses: ['DBMS'],
    });

    const chat = await post(APP_PORT, '/api/assistant/chat', reg.cookie, {
      messages: [{ role: 'user', content: 'Can I afford to miss DBMS tomorrow?' }],
    });

    check('chat route streams 200', chat.status === 200, String(chat.status));
    check('response is server-sent events', chat.text.includes('data:'), chat.text.slice(0, 120));
    check('response ends with [DONE]', chat.text.includes('data: [DONE]'));

    const deltas = chat.text
      .split('\n')
      .filter((l) => l.startsWith('data:') && !l.includes('[DONE]'))
      .map((l) => JSON.parse(l.slice(5).trim()).delta)
      .filter(Boolean);
    const assembled = deltas.join('');
    check('deltas reassemble the full reply', assembled === REPLY, JSON.stringify(assembled.slice(0, 120)));

    const received = mock.last();
    check('mock provider was called on /chat/completions', Boolean(received) && received.url.includes('/chat/completions'), received && received.url);
    check('API key sent in the Authorization header only', received && received.auth === 'Bearer mock-key-123');
    check('model requested from env', received && JSON.parse(received.body).model === 'test-model');
    check('streaming requested', received && JSON.parse(received.body).stream === true);
    check('system prompt carries the student context', received && JSON.parse(received.body).messages[0].content.includes('Dhruv Kumar'));
    check('system prompt carries attendance numbers', received && /attendance/i.test(JSON.parse(received.body).messages[0].content));
    check('key absent from the browser response', !chat.text.includes('mock-key-123'));

    const hist = await fetch(`http://127.0.0.1:${APP_PORT}/api/assistant/history`, { headers: { cookie: reg.cookie } }).then((r) => r.json());
    check('conversation persisted (2 messages)', hist.messages.length === 2, String(hist.messages.length));
    check('persisted assistant message matches the reply', hist.messages[1].content === REPLY, hist.messages[1] && hist.messages[1].content.slice(0, 80));
    check('history reports configured=true', hist.configured === true);

    const { pool } = require('../server/db');
    await pool.query('DELETE FROM students WHERE email = $1', [email]);
    await pool.end();
  } catch (err) {
    failures.push('unhandled: ' + err.message);
    console.error('UNHANDLED:', err);
  } finally {
    app.kill();
    mock.server.close();
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log('Failures:\n - ' + failures.join('\n - ')); process.exit(1); }
  process.exit(0);
})();
