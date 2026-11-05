/**
 * Multi-student authentication: bcrypt password hashes and opaque session
 * tokens stored in the sessions table, delivered as an httpOnly cookie.
 * The browser never sees a password or a usable token after the response.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { query } = require('./db');

const COOKIE_NAME = 'sa_session';
const SESSION_DAYS = 30;

async function hashPassword(plain) {
  return bcrypt.hash(plain, 10);
}

async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

async function createSession(studentId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await query(
    'INSERT INTO sessions (token, student_id, expires_at) VALUES ($1, $2, $3)',
    [token, studentId, expires.toISOString()]
  );
  return { token, expires };
}

async function destroySession(token) {
  if (token) await query('DELETE FROM sessions WHERE token = $1', [token]);
}

async function getSession(token) {
  if (!token) return null;
  const { rows } = await query(
    `SELECT s.token, s.expires_at, st.*
       FROM sessions s
       JOIN students st ON st.id = s.student_id
      WHERE s.token = $1 AND s.expires_at > now()`,
    [token]
  );
  return rows[0] || null;
}

function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function setSessionCookie(res, token, expires) {
  const parts = [
    `${COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${expires.toUTCString()}`,
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

/** Attaches req.student when a valid session cookie is present. */
async function attachStudent(req, _res, next) {
  try {
    const token = parseCookies(req)[COOKIE_NAME];
    req.student = await getSession(token);
    req.sessionToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req, res, next) {
  if (!req.student) return res.status(401).json({ error: 'Not signed in' });
  next();
}

module.exports = {
  COOKIE_NAME,
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  parseCookies,
  setSessionCookie,
  clearSessionCookie,
  attachStudent,
  requireAuth,
};
