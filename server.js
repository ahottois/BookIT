'use strict';
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const store = require('./src/db');
const auth = require('./src/auth');
const { buildPdf } = require('./src/pdf');
const { scheduleBackups, runBackup } = require('./src/backup');
const ai = require('./src/ai');
const review = require('./src/review');
const tts = require('./src/tts');
const dictation = require('./src/dictation');

if (!process.env.BOOKIT_PASSWORD) {
  console.error('Erreur : définissez le mot de passe dans BOOKIT_PASSWORD (fichier .env).');
  process.exit(1);
}

const TLS_DIR = path.join(store.DATA_DIR, 'tls');
const TLS = fs.existsSync(path.join(TLS_DIR, 'cert.pem')) && fs.existsSync(path.join(TLS_DIR, 'key.pem'))
  ? { cert: fs.readFileSync(path.join(TLS_DIR, 'cert.pem')), key: fs.readFileSync(path.join(TLS_DIR, 'key.pem')) } : null;
const HTTPS_PORT = Number(process.env.HTTPS_INTERNAL_PORT || 3443);
const HTTPS_PUBLIC_PORT = Number(process.env.BOOKIT_HTTPS_PORT || 8443);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
const BIG_BODY = new Set(['/api/ai/embellish', '/api/books/import']);
app.use((req, res, next) => (BIG_BODY.has(req.path) || req.path.includes('/myvoice/') ? next() : express.json({ limit: '1mb' })(req, res, next)));

// Fichiers de l'interface et police.
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));
app.use('/fonts', express.static(path.join(path.dirname(require.resolve('@fontsource/andika/package.json')), 'files')));

// Connexion.
app.post('/api/login', (req, res) => {
  if (auth.throttle(req)) return res.status(429).json({ error: 'Trop d\'essais. Réessayez dans quelques minutes.' });
  if (!auth.passwordOk(req.body && req.body.password)) return res.status(401).json({ error: 'Mot de passe incorrect.' });
  auth.setSession(res);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => { auth.clearSession(res); res.json({ ok: true }); });
app.get('/api/me', (req, res) => res.json({ loggedIn: auth.tokenOk(auth.readCookie(req)) }));

const api = express.Router();
// Édition libre pour toute la maison (choix de Lalo) : seuls les Réglages (clé Gemini, limites) demandent le mot de passe.
const PROTECTED = [/^\/settings(\/|$)/, /^\/backup$/];
api.use((req, res, next) => {
  req.loggedIn = true;
  if (PROTECTED.some((r) => r.test(req.path))) return auth.requireAuth(req, res, next);
  next();
});

const bookOr404 = (req, res) => {
  const book = store.getBook(req.params.id);
  if (!book) res.status(404).json({ error: 'Livre introuvable.' });
  return book;
};
const pageOr404 = (req, res) => {
  const page = store.getPage(req.params.pageId);
  if (!page) res.status(404).json({ error: 'Page introuvable.' });
  return page;
};

api.get('/config', async (req, res) => {
  const aiProviders = await ai.imageProviders();
  res.json({ ai: aiProviders.length > 0, aiProviders, aiRemaining: ai.remaining(), httpsPort: TLS ? HTTPS_PUBLIC_PORT : null });
});

// Dictée : l'enregistrement est transformé en texte, puis oublié.
api.get('/dictation', async (req, res) => {
  res.json({ options: await dictation.options(), httpsPort: TLS ? HTTPS_PUBLIC_PORT : null });
});
api.post('/dictation', express.raw({ type: 'audio/wav', limit: '12mb' }), async (req, res) => {
  try {
    res.json({ text: await dictation.transcribe(String(req.query.provider || ''), req.body, String(req.query.hero || '')) });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// Embellir un dessin avec l'IA : reçoit le dessin aplati, renvoie une proposition (rien n'est remplacé ici).
api.post('/ai/embellish', express.json({ limit: '25mb' }), async (req, res) => {
  const { pageId, image, style, provider } = req.body || {};
  const mode = ['embellish', 'edit', 'create'].includes(req.body.mode) ? req.body.mode : 'embellish';
  const instruction = typeof req.body.instruction === 'string' ? req.body.instruction.trim().slice(0, 600) : '';
  // Photo modèle (facultative, seulement pour créer une image) : elle sert à cette demande et n'est pas enregistrée.
  let photo = null;
  if (mode === 'create' && req.body.photo) {
    const pm = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(req.body.photo);
    if (!pm) return res.status(400).json({ error: 'Cette photo ne peut pas être utilisée. Essayez-en une autre, en JPG ou PNG.' });
    photo = { mime: pm[1], data: pm[2] };
    // Où se trouve le visage choisi, en % de la photo (quand il y a plusieurs personnes).
    const f = req.body.photoFace;
    if (f && [f.x, f.y].every((n) => Number.isInteger(n) && n >= 0 && n <= 100)) photo.face = { x: f.x, y: f.y };
  }
  if ((mode === 'edit' || (mode === 'create' && !photo)) && !instruction) return res.status(400).json({ error: 'Écrivez d\'abord ce que vous voulez.' });
  const page = store.getPage(pageId);
  if (!page) return res.status(404).json({ error: 'Page introuvable.' });
  const m = mode === 'create' ? [null, null] : /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(image || '');
  if (!m) return res.status(400).json({ error: 'Image invalide.' });
  const book = store.getBook(page.bookId);
  // Modèles (héros, personnages) : 4 au maximum, du même livre.
  const LABELS = { hero: 'the hero of the book', personnage: 'a character of the book', decor: 'a setting (place) of the book', objet: 'an object of the book' };
  const refs = [];
  for (const r of (Array.isArray(req.body.refs) ? req.body.refs : []).slice(0, 4)) {
    const rp = r && store.getPage(r.pageId);
    const rm = rp && rp.bookId === page.bookId && rp.id !== page.id && /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(r.image || '');
    if (!rm) continue;
    const isHero = rp.kind === 'hero';
    refs.push({
      data: rm[1], label: LABELS[isHero ? 'hero' : rp.part] || LABELS.personnage,
      name: isHero ? book.heroName : rp.text, desc: isHero ? book.heroDesc : rp.imageDesc,
    });
  }
  try {
    const out = await ai.embellish({
      refs, photo,
      pngBase64: m[1], mode, instruction, style, provider, kind: page.kind, heroName: book.heroName, heroDesc: book.heroDesc, age: book.age,
      note: [page.text, page.imageDesc].filter(Boolean).join(' '),
    });
    res.json({ image: `data:${out.mime};base64,${out.data}`, remaining: out.remaining === undefined ? null : out.remaining });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// Page « Réglages » : clés et adresses des IA. La clé n'est jamais renvoyée en entier.
function settingsOut() {
  const key = ai.cfg.apiKey;
  return {
    geminiKeySet: !!key, geminiKeyHint: key ? `••••${key.slice(-4)}` : '',
    localAiUrl: ai.cfg.localUrl, aiDailyLimit: ai.cfg.dailyLimit, aiRemaining: ai.remaining(),
    voiceOptions: tts.options(), voice: tts.defaults(),
  };
}
api.get('/settings', (req, res) => res.json(settingsOut()));
api.put('/settings', (req, res) => {
  const b = req.body || {};
  if (typeof b.geminiKey === 'string') {
    const k = b.geminiKey.trim();
    if (k && !/^[A-Za-z0-9_\-.]{20,200}$/.test(k)) return res.status(400).json({ error: 'Cette clé ne ressemble pas à une clé Google (elle commence souvent par « AIza »).' });
    store.setSetting('geminiKey', k);
  }
  if (typeof b.localAiUrl === 'string') {
    const u = b.localAiUrl.trim().replace(/\/+$/, '');
    if (u && !/^https?:\/\/[^\s/]+(:\d+)?(\/[^\s]*)?$/.test(u)) return res.status(400).json({ error: 'L\'adresse doit ressembler à http://192.168.2.50:7860' });
    store.setSetting('localAiUrl', u);
  }
  if (typeof b.ttsProvider === 'string' && ['naturel', 'maison', 'gemini', 'navigateur'].includes(b.ttsProvider)) {
    store.setSetting('ttsProvider', b.ttsProvider);
    store.setSetting('ttsVoice', typeof b.ttsVoice === 'string' ? b.ttsVoice.slice(0, 40) : '');
  }
  if (b.aiDailyLimit !== undefined) {
    const n = Math.round(Number(b.aiDailyLimit));
    if (!(n >= 0 && n <= 500)) return res.status(400).json({ error: 'La limite doit être un nombre entre 0 et 500.' });
    store.setSetting('aiDailyLimit', n);
  }
  res.json(settingsOut());
});
api.post('/settings/test', async (req, res) => {
  const { kind, value } = req.body || {};
  if (kind === 'gemini') {
    const key = (typeof value === 'string' && value.trim()) || ai.cfg.apiKey;
    if (!key) return res.json({ ok: false, message: 'Aucune clé enregistrée.' });
    return res.json(await ai.testGemini(key));
  }
  if (kind === 'local') {
    const url = (typeof value === 'string' && value.trim()) || ai.cfg.localUrl;
    if (!url) return res.json({ ok: false, message: 'Aucune adresse enregistrée.' });
    if (!/^https?:\/\//.test(url)) return res.json({ ok: false, message: 'L\'adresse doit commencer par http://' });
    return res.json(await ai.testLocal(url));
  }
  res.status(400).json({ error: 'Test inconnu.' });
});

api.get('/books', (req, res) => res.json(store.listBooks()));
api.post('/books', (req, res) => res.json(store.createBook()));
// Exporter un livre complet dans un fichier, et le réimporter (comme un nouveau livre).
api.get('/books/:id/export', (req, res) => {
  const book = bookOr404(req, res);
  if (!book) return;
  const name = (book.title || 'mon-livre').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'mon-livre';
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.bookit"`);
  res.send(JSON.stringify(store.exportBook(book.id)));
});
api.post('/books/import', express.json({ limit: '200mb' }), (req, res) => {
  try { res.json(store.importBook(req.body)); } catch (e) {
    console.error('[import]', e.message);
    res.status(400).json({ error: /BookIt/.test(e.message) ? e.message : 'Ce fichier n\'a pas pu être importé.' });
  }
});
api.get('/books/:id', (req, res) => {
  const book = bookOr404(req, res);
  if (book) res.json({ book, pages: store.listPages(book.id), progress: store.progress(book.id) });
});
api.patch('/books/:id', (req, res) => {
  if (!bookOr404(req, res)) return;
  const book = store.updateBook(req.params.id, req.body || {});
  res.json({ book, progress: store.progress(book.id) });
});
api.delete('/books/:id', (req, res) => {
  if (!bookOr404(req, res)) return;
  // Corbeille : une copie complète est gardée, pour pouvoir récupérer un livre supprimé par erreur.
  try {
    const ex = store.exportBook(req.params.id);
    fs.mkdirSync(TRASH_DIR, { recursive: true });
    fs.writeFileSync(path.join(TRASH_DIR, `${Date.now()}-${req.params.id}.bookit`), JSON.stringify(ex));
  } catch (e) { console.error('[corbeille]', e.message); return res.status(500).json({ error: 'Le livre n\'a pas pu être mis à la corbeille.' }); }
  store.deleteBook(req.params.id);
  for (const f of Object.values(myVoiceFiles(req.params.id))) fs.rmSync(f.file, { force: true });
  res.json({ ok: true });
});
const TRASH_DIR = path.join(store.DATA_DIR, 'corbeille');
function trashList() {
  if (!fs.existsSync(TRASH_DIR)) return [];
  return fs.readdirSync(TRASH_DIR).filter((f) => /^\d+-[\w-]+\.bookit$/.test(f)).sort().reverse().map((f) => {
    let title = '';
    try { title = JSON.parse(fs.readFileSync(path.join(TRASH_DIR, f), 'utf8')).book.title || ''; } catch { /* illisible */ }
    return { id: f.replace(/\.bookit$/, ''), title, deletedAt: new Date(Number(f.split('-')[0])).toISOString() };
  });
}
api.get('/trash', (req, res) => res.json(trashList()));
api.post('/trash/:id/restore', (req, res) => {
  if (!/^\d+-[\w-]+$/.test(req.params.id)) return res.status(400).end();
  const f = path.join(TRASH_DIR, `${req.params.id}.bookit`);
  if (!fs.existsSync(f)) return res.status(404).json({ error: 'Introuvable.' });
  try {
    const b = store.importBook(JSON.parse(fs.readFileSync(f, 'utf8')));
    fs.rmSync(f, { force: true });
    res.json(b);
  } catch (e) { res.status(400).json({ error: 'Ce livre n\'a pas pu être récupéré.' }); }
});
// Commentaires sur un livre : ouverts à toute la maison, comme la lecture.
api.get('/books/:id/comments', (req, res) => {
  if (bookOr404(req, res)) res.json(store.listComments(req.params.id));
});
api.post('/books/:id/comments', (req, res) => {
  if (!bookOr404(req, res)) return;
  const { author, text } = req.body || {};
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'Écrivez d\'abord votre commentaire.' });
  res.json(store.addComment(req.params.id, typeof author === 'string' ? author : '', text));
});
api.delete('/books/:id/comments/:commentId', (req, res) => {
  if (!bookOr404(req, res)) return;
  store.deleteComment(req.params.id, req.params.commentId); // déjà supprimé ailleurs : rien à signaler
  res.json(store.listComments(req.params.id));
});
api.post('/books/:id/page-count', (req, res) => {
  if (!bookOr404(req, res)) return;
  res.json(store.setPageCount(req.params.id, Number(req.body.count) || 12));
});
api.post('/books/:id/reorder', (req, res) => {
  if (!bookOr404(req, res)) return;
  const pages = store.reorderPages(req.params.id, Array.isArray(req.body.ids) ? req.body.ids : []);
  if (!pages) return res.status(400).json({ error: 'Ordre invalide.' });
  res.json(pages);
});
api.post('/books/:id/assets', (req, res) => {
  if (!bookOr404(req, res)) return;
  res.json(store.createAsset(req.params.id, req.body.type, req.body.name));
});
api.post('/books/:id/pages', (req, res) => {
  if (!bookOr404(req, res)) return;
  res.json(store.insertPageAfter(req.params.id, Number(req.body.afterIdx)));
});
api.patch('/pages/:pageId', (req, res) => {
  if (!pageOr404(req, res)) return;
  res.json(store.updatePage(req.params.pageId, req.body || {}));
});
api.delete('/pages/:pageId', (req, res) => {
  if (!pageOr404(req, res)) return;
  const pages = store.deletePage(req.params.pageId);
  if (!pages) return res.status(400).json({ error: 'Cette page ne peut pas être supprimée.' });
  res.json(pages);
});

// Dessins : envoyés en PNG (un fichier par calque).
api.put('/pages/:pageId/drawing/:layer', express.raw({ type: 'image/png', limit: '15mb' }), (req, res) => {
  if (!pageOr404(req, res)) return;
  if (!['lines', 'colors'].includes(req.params.layer)) return res.status(400).json({ error: 'Calque inconnu.' });
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) {
    return res.status(400).json({ error: 'Image invalide.' });
  }
  res.json(store.saveDrawing(req.params.pageId, { [req.params.layer]: buf }));
});
api.get('/pages/:pageId/drawing/:layer', (req, res) => {
  if (!pageOr404(req, res)) return;
  let file;
  try { file = store.drawingPath(req.params.pageId, req.params.layer); } catch { return res.status(400).end(); }
  if (!fs.existsSync(file)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(file);
});

// Voix du livre animé : texte -> fichier audio (créé une seule fois, puis réutilisé).
api.get('/voices', (req, res) => res.json({ options: tts.options(), ...tts.defaults() }));
api.post('/voice', async (req, res) => {
  const { provider, voice, text } = req.body || {};
  if (!req.loggedIn && provider !== 'maison' && provider !== 'naturel' && !tts.isCached(String(provider || ''), String(voice || ''), String(text || ''))) {
    return res.status(401).json({ error: 'Cette voix n\'est pas encore enregistrée. Il faut le mot de passe pour la créer.' });
  }
  try {
    const r = await tts.voiceFile(String(provider || ''), String(voice || ''), String(text || ''));
    if (!r) return res.json({ url: null });
    res.json({ url: `/api/voice/${r.key}.wav`, cached: r.cached });
  } catch (e) { console.error('[voix]', e.message); res.status(e.status || 500).json({ error: e.message }); }
});
// ----- « Ma voix » : la maman enregistre elle-même l'histoire, page par page -----
const MYVOICE_DIR = path.join(store.DATA_DIR, 'audio', 'mavoix');
const MYVOICE_TYPES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };
function myVoiceKeyOk(book, key) {
  if (key === 'dedication' || key === 'end') return true;
  const p = /^[A-Za-z0-9_-]{1,40}$/.test(key) && store.getPage(key);
  return !!(p && p.bookId === book.id && (p.kind === 'page' || p.kind === 'cover'));
}
function myVoiceFiles(bookId) {
  if (!fs.existsSync(MYVOICE_DIR)) return {};
  const out = {};
  for (const f of fs.readdirSync(MYVOICE_DIR)) {
    const m = /^([A-Za-z0-9_-]+)__([A-Za-z0-9_-]+)\.(\w+)$/.exec(f);
    if (m && m[1] === bookId) out[m[2]] = { file: path.join(MYVOICE_DIR, f), mtime: fs.statSync(path.join(MYVOICE_DIR, f)).mtimeMs };
  }
  return out;
}
api.get('/books/:id/myvoice', (req, res) => {
  const book = bookOr404(req, res);
  if (!book) return;
  const files = myVoiceFiles(book.id);
  res.json(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, `/api/books/${book.id}/myvoice/${k}?v=${Math.round(v.mtime)}`])));
});
api.get('/books/:id/myvoice/:key', (req, res) => {
  const book = bookOr404(req, res);
  if (!book) return;
  const f = myVoiceFiles(book.id)[req.params.key];
  if (!f) return res.status(404).end();
  res.sendFile(f.file);
});
api.put('/books/:id/myvoice/:key', express.raw({ type: () => true, limit: '20mb' }), (req, res) => {
  const book = bookOr404(req, res);
  if (!book) return;
  if (!myVoiceKeyOk(book, req.params.key)) return res.status(400).json({ error: 'Page inconnue.' });
  const ext = MYVOICE_TYPES[String(req.headers['content-type'] || '').split(';')[0].trim()];
  if (!ext || !Buffer.isBuffer(req.body) || req.body.length < 100) return res.status(400).json({ error: 'Enregistrement vide ou illisible.' });
  fs.mkdirSync(MYVOICE_DIR, { recursive: true });
  const old = myVoiceFiles(book.id)[req.params.key];
  const target = path.join(MYVOICE_DIR, `${book.id}__${req.params.key}.${ext}`);
  fs.writeFileSync(`${target}.tmp`, req.body); fs.renameSync(`${target}.tmp`, target);
  if (old && old.file !== target) fs.rmSync(old.file, { force: true });
  res.json({ ok: true });
});
api.delete('/books/:id/myvoice/:key', (req, res) => {
  const book = bookOr404(req, res);
  if (!book) return;
  const f = myVoiceFiles(book.id)[req.params.key];
  if (f) fs.rmSync(f.file, { force: true });
  res.json({ ok: true });
});

api.get('/voice/:key.wav', (req, res) => {
  if (!/^[a-f0-9]{32}$/.test(req.params.key)) return res.status(400).end();
  const f = tts.fileOf(req.params.key);
  if (!fs.existsSync(f)) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.sendFile(f);
});

api.get('/books/:id/check', async (req, res) => {
  if (!bookOr404(req, res)) return;
  const info = await ai.localInfo().catch(() => ({}));
  res.json({ issues: review.freeChecks(req.params.id), aiAvailable: !!ai.cfg.apiKey, localAvailable: info.kind === 'ollama' && !!info.textModel });
});
api.post('/books/:id/review', async (req, res) => {
  if (!bookOr404(req, res)) return;
  try { res.json(await review.aiReview(req.params.id, (req.body || {}).provider === 'local' ? 'local' : (req.body || {}).provider === 'gemini' ? 'gemini' : undefined, (req.body || {}).force === true)); } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

api.get('/books/:id/pdf', (req, res) => {
  const book = bookOr404(req, res);
  if (!book) return;
  const name = (book.title || 'mon-livre').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mon-livre';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${name}.pdf"`);
  try { buildPdf(book.id, res); } catch (e) { console.error(e); if (!res.headersSent) res.status(500).end(); }
});

api.post('/backup', (req, res) => {
  try { res.json({ ok: true, path: runBackup() }); } catch (e) { res.status(500).json({ error: e.message }); }
});

app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'Introuvable.' }));
app.get('/{*splat}', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => {
  console.log(`BookIt est prêt sur le port ${PORT}`);
  scheduleBackups();
});
// HTTPS (certificat créé par l'installateur) : les navigateurs n'autorisent le micro qu'en HTTPS.
if (TLS) {
  require('node:https').createServer(TLS, app).listen(HTTPS_PORT, () => console.log(`BookIt (HTTPS) est prêt sur le port ${HTTPS_PORT}`));
}
