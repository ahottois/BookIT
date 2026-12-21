'use strict';
// Connexion par mot de passe unique (défini dans BOOKIT_PASSWORD) et cookie signé.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR } = require('./db');

const SECRET_FILE = path.join(DATA_DIR, 'secret.key');
if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SECRET = fs.readFileSync(SECRET_FILE, 'utf8').trim();
const COOKIE = 'bookit_session';
const MAX_AGE_DAYS = 180;

function passwordOk(input) {
  const expected = process.env.BOOKIT_PASSWORD || '';
  if (!expected) return false;
  const a = crypto.createHash('sha256').update(String(input || '')).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function sign(value) {
  return crypto.createHmac('sha256', SECRET).update(value).digest('base64url');
}

function makeToken() {
  const expires = Date.now() + MAX_AGE_DAYS * 86400e3;
  // Le mot de passe fait partie de la signature : le changer déconnecte tout le monde.
  const payload = `${expires}`;
  return `${payload}.${sign(payload + '|' + (process.env.BOOKIT_PASSWORD || ''))}`;
}

function tokenOk(token) {
  if (!token || typeof token !== 'string') return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const good = sign(payload + '|' + (process.env.BOOKIT_PASSWORD || ''));
  if (good.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(sig))) return false;
  return Number(payload) > Date.now();
}

function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

function setSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=${makeToken()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE_DAYS * 86400}`);
}

function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}

function requireAuth(req, res, next) {
  if (tokenOk(readCookie(req))) return next();
  res.status(401).json({ error: 'non connecté' });
}

// Freine les essais de mot de passe répétés.
const attempts = new Map();
function throttle(req) {
  const key = req.ip;
  const t = Date.now();
  const list = (attempts.get(key) || []).filter((x) => t - x < 15 * 60e3);
  list.push(t);
  attempts.set(key, list);
  return list.length > 10;
}

module.exports = { passwordOk, setSession, clearSession, requireAuth, tokenOk, readCookie, throttle };
