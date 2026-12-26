'use strict';
// « Vérifier mon livre » : vérifications gratuites + relecture du texte par l'IA (texte seul, un seul appel, mis en cache).
const crypto = require('node:crypto');
const { getBook, listPages, getSetting, setSetting } = require('./db');
const { measurePageTexts } = require('./pdf');
const ai = require('./ai');
const { ageInfo } = require('../public/ages');

const TEXT_MODEL = process.env.BOOKIT_TEXT_MODEL || 'gemini-3.1-flash-lite';
const BASE = process.env.BOOKIT_GEMINI_BASE || 'https://generativelanguage.googleapis.com';

const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);

// Vérifications gratuites, faites sur le serveur sans aucune IA.
function freeChecks(bookId) {
  const book = getBook(bookId);
  const all = listPages(bookId);
  const pages = all.filter((p) => p.kind === 'page').sort((a, b) => a.idx - b.idx);
  const cover = all.find((p) => p.kind === 'cover');
  const out = [];
  const add = (page, level, msg) => out.push({ page, level, msg });
  if (!book.title) add(null, 'warn', 'Le livre n\'a pas encore de titre (étape 6).');
  if (!book.author) add(null, 'info', 'Votre nom n\'est pas encore indiqué : il apparaîtra sur la couverture.');
  if (!cover || !cover.hasDrawing) add(null, 'warn', 'La couverture n\'a pas encore de dessin.');
  if (!pages.length) { add(null, 'warn', 'Le livre n\'a pas encore de pages (étape 4).'); return out; }
  const limit = ageInfo(book.age).words;
  const forKids = ageInfo(book.age).public === 'enfant';
  const measures = measurePageTexts(pages.map((p) => p.text));
  pages.forEach((p, i) => {
    const n = i + 1;
    const w = words(p.text);
    if (!w) add(n, 'warn', 'Cette page n\'a pas encore de texte.');
    if (!p.hasDrawing) add(n, 'warn', 'Cette page n\'a pas encore d\'illustration.');
    if (w > limit) add(n, 'info', `${w} mots : c'est beaucoup pour ${forKids ? `des enfants de ${book.age || 'cet âge'}` : 'une seule page'} (idéalement moins de ${limit}). On peut couper la page en deux.`);
    const m = measures[i];
    if (m.overflow) add(n, 'warn', 'Le texte est trop long pour tenir sous l\'image : la fin sera coupée à l\'impression.');
    else if (forKids && m.size && m.size < 14) add(n, 'info', `Le texte sera imprimé assez petit (${m.size} points). Un texte plus court sera plus facile à lire pour un enfant.`);
    if (/ {2,}/.test(p.text)) add(n, 'info', 'Il y a des doubles espaces dans le texte.');
    if (p.text.trim() && !/[.!?…»"]$/.test(p.text.trim())) add(n, 'info', 'La dernière phrase n\'a pas de point final.');
  });
  // Pages qui se suivent avec le même début (répétition involontaire ?)
  for (let i = 1; i < pages.length; i++) {
    const a = pages[i - 1].text.trim().split(/\s+/).slice(0, 3).join(' ').toLowerCase();
    const b = pages[i].text.trim().split(/\s+/).slice(0, 3).join(' ').toLowerCase();
    if (a && a === b && a.split(' ').length === 3) add(i + 1, 'info', `Cette page commence comme la précédente (« ${pages[i].text.trim().split(/\s+/).slice(0, 3).join(' ')}… »). C'est voulu ?`);
  }
  if (pages.length % 2 === 1) add(null, 'info', `Le livre a ${pages.length} pages : un nombre pair est plus pratique si vous imprimez en recto-verso.`);
  return out;
}

function buildReviewPrompt(book, pages) {
  return [
    `Tu es un relecteur bienveillant ${{ enfant: 'd\'albums jeunesse', ado: 'de livres illustrés pour adolescents', adulte: 'de livres illustrés pour adultes' }[ageInfo(book.age).public]} en français. L\'autrice est débutante : sois encourageant, précis et bref.`,
    `Âge visé : ${book.age || 'non précisé'}. Héros : ${book.heroName || 'non précisé'}.`,
    'Pour chaque page qui en a besoin :',
    '- "corrected" : le texte avec UNIQUEMENT les fautes d\'orthographe, de grammaire, de conjugaison et de ponctuation corrigées. Garde ses mots, son style et sa longueur. Ne mets "corrected" que s\'il y a au moins une faute.',
    '- "notes" : au plus 2 conseils courts et utiles (phrase trop longue pour l\'âge, mot difficile, répétition, incohérence avec les autres pages). Pas de conseil inutile.',
    '- "suggestion" : si tu donnes un conseil, le texte de la page réécrit en appliquant ce conseil, avec le moins de changements possible. Garde les mots, les idées et le ton de l\'autrice ; n\'invente rien de nouveau. Si le conseil ne change pas le texte, ne mets pas de "suggestion".',
    'N\'inclus pas les pages qui sont déjà bien.',
    '"general" : au plus 3 remarques courtes sur l\'histoire dans son ensemble (cohérence, rythme, fin), dont au moins une chose positive.',
    'Réponds uniquement en JSON : {"pages":[{"page":1,"corrected":"...","suggestion":"...","notes":["..."]}],"general":["..."]}',
    '',
    ...pages.map((p, i) => `Page ${i + 1} : ${p.text.trim() || '(vide)'}`),
  ].join('\n');
}

async function aiReview(bookId, provider, force = false) {
  const key = ai.cfg.apiKey;
  const local = provider === 'local' || (!provider && !key);
  if (!local && !key) throw Object.assign(new Error('La relecture par l\'IA demande une clé Gemini (⚙️ Réglages).'), { status: 400 });
  const book = getBook(bookId);
  const pages = listPages(bookId).filter((p) => p.kind === 'page').sort((a, b) => a.idx - b.idx);
  if (!pages.some((p) => p.text.trim())) throw Object.assign(new Error('Écrivez d\'abord le texte de quelques pages.'), { status: 400 });
  const prompt = buildReviewPrompt(book, pages);
  // Même texte = même réponse : on ne repaie jamais une relecture déjà faite.
  const info = local ? await ai.localInfo() : null;
  const modelId = local ? `ollama:${info.textModel || ''}` : TEXT_MODEL;
  const hash = crypto.createHash('sha256').update(modelId + '\n' + prompt).digest('hex').slice(0, 32);
  const cacheKey = local ? `review-local:${bookId}` : `review:${bookId}`;
  const cached = getSetting(cacheKey);
  if (cached && !force) {
    try { const c = JSON.parse(cached); if (c.hash === hash) return { ...c.result, cached: true }; } catch { /* on refait */ }
  }
  let text;
  if (local) text = (await ai.ollamaText(prompt)).text;
  else text = await geminiText(key, prompt);
  return finishReview(bookId, pages, text, cacheKey, hash);
}
async function geminiText(key, prompt) {
  const res = await fetch(`${BASE}/v1beta/models/${encodeURIComponent(TEXT_MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 4000 },
    }),
    signal: AbortSignal.timeout(60000),
  }).catch(() => null);
  if (!res) throw Object.assign(new Error('Google ne répond pas. Réessayez dans un moment.'), { status: 502 });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[relecture] erreur', res.status, JSON.stringify(data).slice(0, 400));
    throw Object.assign(new Error('La relecture n\'a pas pu se faire. Réessayez dans un moment.'), { status: 502 });
  }
  return ((data.candidates || [])[0]?.content?.parts || []).map((p) => p.text || '').join('');
}
function finishReview(bookId, pages, text, cacheKey, hash) {
  let parsed;
  try { parsed = JSON.parse(text.replace(/^```json\s*|```\s*$/g, '')); } catch {
    console.error('[relecture] réponse illisible', text.slice(0, 300));
    throw Object.assign(new Error('La réponse de l\'IA était illisible. Réessayez.'), { status: 502 });
  }
  const result = {
    pages: (Array.isArray(parsed.pages) ? parsed.pages : []).map((p) => {
      const n = Number(p.page);
      const orig = pages[n - 1];
      if (!orig) return null;
      const corrected = typeof p.corrected === 'string' && p.corrected.trim() && p.corrected.trim() !== orig.text.trim() ? p.corrected.trim().slice(0, 2000) : null;
      const notes = (Array.isArray(p.notes) ? p.notes : []).filter((x) => typeof x === 'string').slice(0, 2).map((x) => x.slice(0, 300));
      const suggestion = typeof p.suggestion === 'string' && p.suggestion.trim() && p.suggestion.trim() !== orig.text.trim() && p.suggestion.trim() !== corrected ? p.suggestion.trim().slice(0, 2000) : null;
      if (!corrected && !suggestion && !notes.length) return null;
      return { page: n, pageId: orig.id, original: orig.text, corrected, suggestion, notes };
    }).filter(Boolean),
    general: (Array.isArray(parsed.general) ? parsed.general : []).filter((x) => typeof x === 'string').slice(0, 3).map((x) => x.slice(0, 400)),
  };
  setSetting(cacheKey, JSON.stringify({ hash, result }));
  return { ...result, cached: false };
}

module.exports = { freeChecks, aiReview, buildReviewPrompt };
