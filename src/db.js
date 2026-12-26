'use strict';
// Base de données SQLite (module intégré à Node.js, aucune dépendance native).
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_DIR = process.env.BOOKIT_DATA_DIR || path.join(__dirname, '..', 'data');
const IMAGE_DIR = path.join(DATA_DIR, 'images');
fs.mkdirSync(IMAGE_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'bookit.db');
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pages (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'page',   -- 'page', 'cover' ou 'hero'
    idx INTEGER NOT NULL DEFAULT 0,
    part TEXT NOT NULL DEFAULT '',       -- 'debut', 'probleme' ou 'fin'
    text TEXT NOT NULL DEFAULT '',
    image_desc TEXT NOT NULL DEFAULT '',
    has_drawing INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS pages_book ON pages(book_id, kind, idx);
  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    author TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS comments_book ON comments(book_id, created_at);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

const now = () => new Date().toISOString();
const newId = () => crypto.randomBytes(9).toString('base64url');

const BOOK_FIELDS = [
  'title', 'author', 'age', 'message', 'heroName', 'heroKind', 'heroLikes',
  'heroFears', 'heroDesc', 'storyStart', 'storyProblem', 'storyEnd',
  'pageCount', 'step', 'dedication', 'effects',
];

function rowToBook(row) {
  if (!row) return null;
  return { id: row.id, ...JSON.parse(row.data), createdAt: row.created_at, updatedAt: row.updated_at };
}

function listBooks() {
  const rows = db.prepare('SELECT * FROM books ORDER BY updated_at DESC').all();
  return rows.map((r) => {
    const b = rowToBook(r);
    b.progress = progress(b.id);
    const cover = db.prepare("SELECT id, has_drawing FROM pages WHERE book_id = ? AND kind = 'cover'").get(b.id);
    b.coverId = cover && cover.has_drawing ? cover.id : null;
    b.commentCount = db.prepare('SELECT COUNT(*) AS n FROM comments WHERE book_id = ?').get(b.id).n;
    return b;
  });
}

function getBook(id) {
  return rowToBook(db.prepare('SELECT * FROM books WHERE id = ?').get(id));
}

function createBook() {
  const id = newId();
  const t = now();
  const data = { title: '', author: '', step: 1, pageCount: 0 };
  db.prepare('INSERT INTO books (id, data, created_at, updated_at) VALUES (?, ?, ?, ?)').run(id, JSON.stringify(data), t, t);
  for (const kind of ['cover', 'hero']) {
    db.prepare('INSERT INTO pages (id, book_id, kind, idx, updated_at) VALUES (?, ?, ?, 0, ?)').run(newId(), id, kind, t);
  }
  return getBook(id);
}

function updateBook(id, patch) {
  const book = getBook(id);
  if (!book) return null;
  const data = {};
  for (const k of BOOK_FIELDS) {
    const v = k in patch ? patch[k] : book[k];
    if (k === 'effects') { if (v && typeof v === 'object' && !Array.isArray(v)) data.effects = Object.fromEntries(Object.entries(v).slice(0, 200).map(([a, b]) => [String(a).slice(0, 40), String(b).slice(0, 20)])); continue; }
    if (v !== undefined) data[k] = typeof v === 'string' ? v.slice(0, 5000) : v;
  }
  db.prepare('UPDATE books SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), id);
  return getBook(id);
}

function deleteBook(id) {
  const pages = db.prepare('SELECT id FROM pages WHERE book_id = ?').all(id);
  db.prepare('DELETE FROM books WHERE id = ?').run(id);
  for (const p of pages) removeDrawingFiles(p.id);
}

function listPages(bookId) {
  return db.prepare('SELECT * FROM pages WHERE book_id = ? ORDER BY kind, idx').all(bookId).map(pageOut);
}

function pageOut(p) {
  return {
    id: p.id, bookId: p.book_id, kind: p.kind, idx: p.idx, part: p.part,
    text: p.text, imageDesc: p.image_desc, hasDrawing: !!p.has_drawing, updatedAt: p.updated_at,
  };
}

function getPage(id) {
  const p = db.prepare('SELECT * FROM pages WHERE id = ?').get(id);
  return p ? pageOut(p) : null;
}

function updatePage(id, patch) {
  const p = getPage(id);
  if (!p) return null;
  const text = typeof patch.text === 'string' ? patch.text.slice(0, 2000) : p.text;
  const desc = typeof patch.imageDesc === 'string' ? patch.imageDesc.slice(0, 2000) : p.imageDesc;
  const part = typeof patch.part === 'string' ? patch.part.slice(0, 20) : p.part;
  db.prepare('UPDATE pages SET text = ?, image_desc = ?, part = ?, updated_at = ? WHERE id = ?').run(text, desc, part, now(), id);
  touchBook(p.bookId);
  return getPage(id);
}

function touchBook(bookId) {
  db.prepare('UPDATE books SET updated_at = ? WHERE id = ?').run(now(), bookId);
}

// Crée ou ajuste le nombre de pages intérieures, réparties en début / problème / fin.
function setPageCount(bookId, count) {
  count = Math.max(4, Math.min(40, Math.round(count)));
  const existing = db.prepare("SELECT * FROM pages WHERE book_id = ? AND kind = 'page' ORDER BY idx").all(bookId);
  const t = now();
  if (existing.length < count) {
    for (let i = existing.length; i < count; i++) {
      db.prepare("INSERT INTO pages (id, book_id, kind, idx, updated_at) VALUES (?, ?, 'page', ?, ?)").run(newId(), bookId, i, t);
    }
  } else if (existing.length > count) {
    // On ne supprime que des pages vides, en partant de la fin.
    for (let i = existing.length - 1; i >= count; i--) {
      const p = existing[i];
      if (p.text.trim() || p.image_desc.trim() || p.has_drawing) break;
      db.prepare('DELETE FROM pages WHERE id = ?').run(p.id);
      removeDrawingFiles(p.id);
    }
  }
  // Répartition : environ 1/4 début, 1/2 problème, 1/4 fin (sauf si déjà choisie).
  const pages = db.prepare("SELECT * FROM pages WHERE book_id = ? AND kind = 'page' ORDER BY idx").all(bookId);
  const n = pages.length;
  const a = Math.max(1, Math.round(n / 4));
  const b = Math.max(a + 1, n - Math.max(1, Math.round(n / 4)));
  pages.forEach((p, i) => {
    if (!p.part) {
      const part = i < a ? 'debut' : i < b ? 'probleme' : 'fin';
      db.prepare('UPDATE pages SET part = ? WHERE id = ?').run(part, p.id);
    }
  });
  const book = getBook(bookId);
  updateBook(bookId, { pageCount: pages.length, step: Math.max(book.step || 1, 4) });
  return listPages(bookId);
}

// Réordonne les pages intérieures selon une liste d'identifiants.
function reorderPages(bookId, ids) {
  const pages = db.prepare("SELECT id FROM pages WHERE book_id = ? AND kind = 'page'").all(bookId).map((p) => p.id);
  if (ids.length !== pages.length || !ids.every((id) => pages.includes(id))) return null;
  ids.forEach((id, i) => db.prepare('UPDATE pages SET idx = ? WHERE id = ?').run(i, id));
  touchBook(bookId);
  return listPages(bookId);
}

function insertPageAfter(bookId, afterIdx) {
  const pages = db.prepare("SELECT * FROM pages WHERE book_id = ? AND kind = 'page' ORDER BY idx").all(bookId);
  const ref = pages.find((p) => p.idx === afterIdx) || pages[pages.length - 1];
  for (const p of pages) if (p.idx > afterIdx) db.prepare('UPDATE pages SET idx = idx + 1 WHERE id = ?').run(p.id);
  db.prepare("INSERT INTO pages (id, book_id, kind, idx, part, updated_at) VALUES (?, ?, 'page', ?, ?, ?)")
    .run(newId(), bookId, afterIdx + 1, ref ? ref.part : 'probleme', now());
  updateBook(bookId, { pageCount: pages.length + 1 });
  return listPages(bookId);
}

function deletePage(pageId) {
  const p = getPage(pageId);
  if (!p || (p.kind !== 'page' && p.kind !== 'asset')) return null;
  if (p.kind === 'asset') { db.prepare('DELETE FROM pages WHERE id = ?').run(pageId); removeDrawingFiles(pageId); touchBook(p.bookId); return listPages(p.bookId); }
  db.prepare('DELETE FROM pages WHERE id = ?').run(pageId);
  removeDrawingFiles(pageId);
  const rest = db.prepare("SELECT id FROM pages WHERE book_id = ? AND kind = 'page' ORDER BY idx").all(p.bookId);
  rest.forEach((r, i) => db.prepare('UPDATE pages SET idx = ? WHERE id = ?').run(i, r.id));
  updateBook(p.bookId, { pageCount: rest.length });
  return listPages(p.bookId);
}

// Bibliothèque du livre : autres personnages, décors et objets réutilisables (kind = 'asset').
// Le nom est rangé dans « text », la description dans « image_desc », le type dans « part ».
const ASSET_TYPES = ['personnage', 'decor', 'objet'];
function createAsset(bookId, type, name) {
  const t = ASSET_TYPES.includes(type) ? type : 'personnage';
  const idx = db.prepare("SELECT COUNT(*) AS n FROM pages WHERE book_id = ? AND kind = 'asset'").get(bookId).n;
  const id = newId();
  db.prepare("INSERT INTO pages (id, book_id, kind, idx, part, text, updated_at) VALUES (?, ?, 'asset', ?, ?, ?, ?)")
    .run(id, bookId, idx, t, String(name || '').slice(0, 80), now());
  touchBook(bookId);
  return getPage(id);
}

// Dessins : deux calques PNG par page (traits et couleurs).
const LAYERS = ['lines', 'colors'];
function drawingPath(pageId, layer) {
  if (!/^[A-Za-z0-9_-]+$/.test(pageId) || !LAYERS.includes(layer)) throw new Error('chemin invalide');
  return path.join(IMAGE_DIR, `${pageId}-${layer}.png`);
}
function saveDrawing(pageId, layers) {
  const p = getPage(pageId);
  if (!p) return null;
  let any = false;
  for (const layer of LAYERS) {
    const buf = layers[layer];
    if (buf && buf.length) {
      fs.writeFileSync(drawingPath(pageId, layer) + '.tmp', buf);
      fs.renameSync(drawingPath(pageId, layer) + '.tmp', drawingPath(pageId, layer));
      any = true;
    }
  }
  if (any) {
    db.prepare('UPDATE pages SET has_drawing = 1, updated_at = ? WHERE id = ?').run(now(), pageId);
    touchBook(p.bookId);
  }
  return getPage(pageId);
}
function removeDrawingFiles(pageId) {
  for (const layer of LAYERS) fs.rmSync(drawingPath(pageId, layer), { force: true });
}

// Commentaires des lecteurs. Ils ne changent pas la date de modification du livre.
const COMMENT_MAX = 2000;
const COMMENT_AUTHOR_MAX = 60;
function listComments(bookId) {
  return db.prepare('SELECT * FROM comments WHERE book_id = ? ORDER BY created_at, rowid').all(bookId)
    .map((c) => ({ id: c.id, author: c.author, text: c.text, createdAt: c.created_at }));
}
function insertComment(bookId, author, text, createdAt) {
  db.prepare('INSERT INTO comments (id, book_id, author, text, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(newId(), bookId, author.trim().slice(0, COMMENT_AUTHOR_MAX), text.trim().slice(0, COMMENT_MAX), createdAt);
}
function addComment(bookId, author, text) {
  insertComment(bookId, author, text, now());
  return listComments(bookId);
}
function deleteComment(bookId, commentId) {
  return db.prepare('DELETE FROM comments WHERE id = ? AND book_id = ?').run(commentId, bookId).changes > 0;
}

// ----- Exporter / réimporter un livre entier (un seul fichier .bookit, en JSON) -----
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function exportBook(id) {
  const book = getBook(id);
  if (!book) return null;
  const data = {};
  for (const k of BOOK_FIELDS) if (book[k] !== undefined) data[k] = book[k];
  const pages = db.prepare('SELECT * FROM pages WHERE book_id = ? ORDER BY kind, idx').all(id).map((p) => {
    const layers = {};
    if (p.has_drawing) for (const l of LAYERS) { const f = drawingPath(p.id, l); if (fs.existsSync(f)) layers[l] = fs.readFileSync(f).toString('base64'); }
    return { id: p.id, kind: p.kind, idx: p.idx, part: p.part, text: p.text, imageDesc: p.image_desc, layers };
  });
  return { format: 'bookit', version: 1, exportedAt: now(), book: data, pages, comments: listComments(id) };
}
function importBook(file) {
  if (!file || file.format !== 'bookit' || !file.book || !Array.isArray(file.pages)) throw new Error('Ce fichier n\'est pas un livre BookIt.');
  const id = newId(); const t = now();
  const idMap = {};
  const written = [];
  try {
    db.exec('BEGIN');
    db.prepare('INSERT INTO books (id, data, created_at, updated_at) VALUES (?, ?, ?, ?)').run(id, '{}', t, t);
    const kinds = { page: 0, cover: 0, hero: 0, asset: 0 };
    for (const p of file.pages.slice(0, 300)) {
      if (!p || !(p.kind in kinds)) continue;
      if ((p.kind === 'cover' || p.kind === 'hero') && kinds[p.kind]) continue; // une seule couverture et un seul héros
      kinds[p.kind]++;
      const pid = newId(); idMap[String(p.id)] = pid;
      const str = (v, n) => String(v == null ? '' : v).slice(0, n);
      let has = 0;
      for (const l of LAYERS) {
        const buf = p.layers && typeof p.layers[l] === 'string' ? Buffer.from(p.layers[l], 'base64') : null;
        if (buf && buf.length > 8 && buf.subarray(0, 8).equals(PNG_SIG)) { fs.writeFileSync(drawingPath(pid, l), buf); written.push(pid); has = 1; }
      }
      db.prepare('INSERT INTO pages (id, book_id, kind, idx, part, text, image_desc, has_drawing, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(pid, id, p.kind, Number.isInteger(p.idx) ? p.idx : 0, str(p.part, 20), str(p.text, 2000), str(p.imageDesc, 2000), has, t);
    }
    for (const kind of ['cover', 'hero']) if (!kinds[kind]) db.prepare('INSERT INTO pages (id, book_id, kind, idx, updated_at) VALUES (?, ?, ?, 0, ?)').run(newId(), id, kind, t);
    for (const c of (Array.isArray(file.comments) ? file.comments : []).slice(0, 2000)) {
      if (!c || typeof c.text !== 'string' || !c.text.trim()) continue;
      const d = new Date(c.createdAt);
      insertComment(id, typeof c.author === 'string' ? c.author : '', c.text, Number.isNaN(d.getTime()) ? t : d.toISOString());
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* rien */ }
    for (const pid of written) removeDrawingFiles(pid);
    throw e;
  }
  const b = { ...file.book };
  if (b.effects && typeof b.effects === 'object') b.effects = Object.fromEntries(Object.entries(b.effects).filter(([k]) => idMap[k]).map(([k, v]) => [idMap[k], v]));
  b.pageCount = db.prepare("SELECT COUNT(*) AS n FROM pages WHERE book_id = ? AND kind = 'page'").get(id).n;
  return updateBook(id, b);
}

// Réglages modifiables depuis la page « Réglages » de l'application.
function getSetting(key) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return r ? r.value : null;
}
function setSetting(key, value) {
  if (value === null || value === undefined) db.prepare('DELETE FROM settings WHERE key = ?').run(key);
  else db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

function progress(bookId) {
  const book = getBook(bookId);
  const pages = db.prepare("SELECT text, has_drawing FROM pages WHERE book_id = ? AND kind = 'page'").all(bookId);
  const cover = db.prepare("SELECT has_drawing FROM pages WHERE book_id = ? AND kind = 'cover'").get(bookId);
  const plan = [
    book.age || book.message,
    book.heroName,
    book.storyStart && book.storyProblem && book.storyEnd,
    pages.length > 0,
  ].filter(Boolean).length;
  const written = pages.filter((p) => p.text.trim()).length;
  const drawn = pages.filter((p) => p.has_drawing).length;
  const coverDone = book.title && cover && cover.has_drawing ? 1 : 0;
  // Pondération : plan 20 %, textes 35 %, dessins 35 %, couverture 10 %.
  const pct = Math.round(
    (plan / 4) * 20 + (pages.length ? (written / pages.length) * 35 + (drawn / pages.length) * 35 : 0) + coverDone * 10,
  );
  return { percent: pct, pages: pages.length, written, drawn, cover: !!coverDone };
}

module.exports = {
  db, DB_PATH, DATA_DIR, IMAGE_DIR, listBooks, getBook, createBook, updateBook, deleteBook,
  listPages, getPage, updatePage, setPageCount, reorderPages, insertPageAfter, deletePage,
  saveDrawing, drawingPath, progress, getSetting, setSetting, createAsset, exportBook, importBook,
  listComments, addComment, deleteComment,
};
