'use strict';
// Sauvegarde automatique chaque nuit : copie de la base et des dessins, 14 copies conservées.
const fs = require('node:fs');
const path = require('node:path');
const { db, IMAGE_DIR, DATA_DIR } = require('./db');

const BACKUP_DIR = process.env.BOOKIT_BACKUP_DIR || path.join(__dirname, '..', 'backups');
const KEEP = Number(process.env.BOOKIT_BACKUP_KEEP || 14);
const HOUR = Number(process.env.BOOKIT_BACKUP_HOUR || 3);

function runBackup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const dest = path.join(BACKUP_DIR, `bookit-${stamp}`);
  const tmp = dest + '.en-cours';
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  db.exec(`VACUUM INTO '${path.join(tmp, 'bookit.db').replace(/'/g, "''")}'`);
  fs.cpSync(IMAGE_DIR, path.join(tmp, 'images'), { recursive: true });
  // Les voix enregistrées (dont celles payées à Gemini) sont gardées aussi.
  const audioDir = path.join(DATA_DIR, 'audio');
  if (fs.existsSync(audioDir)) fs.cpSync(audioDir, path.join(tmp, 'audio'), { recursive: true });
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(tmp, dest);
  const all = fs.readdirSync(BACKUP_DIR).filter((d) => /^bookit-\d/.test(d) && !d.endsWith('.en-cours')).sort();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP))) {
    fs.rmSync(path.join(BACKUP_DIR, old), { recursive: true, force: true });
  }
  console.log(`[sauvegarde] ${dest}`);
  return dest;
}

function scheduleBackups() {
  const next = new Date();
  next.setHours(HOUR, 0, 0, 0);
  if (next <= new Date()) next.setDate(next.getDate() + 1);
  setTimeout(() => {
    try { runBackup(); } catch (e) { console.error('[sauvegarde] échec :', e.message); }
    scheduleBackups();
  }, next - new Date());
}

module.exports = { runBackup, scheduleBackups, BACKUP_DIR };
