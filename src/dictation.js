'use strict';
// Dictée : un enregistrement (WAV 16 kHz mono) -> du texte. Rien n'est gardé sur le disque.
//  - « maison » : service « bookit-dictee » installé sur ce serveur, gratuit, rien ne sort de la maison ;
//  - « gemini » : Google Gemini, payant (moins d'un centime par minute), seulement si on le choisit.
const ai = require('./ai');

const MAISON_URL = (process.env.BOOKIT_DICTEE_URL || 'http://bookit-dictee:8000').replace(/\/+$/, '');
const GEMINI_MODEL = process.env.BOOKIT_TEXT_MODEL || 'gemini-3.1-flash-lite';
const GEMINI_BASE = process.env.BOOKIT_GEMINI_BASE || 'https://generativelanguage.googleapis.com';

const fail = (message, status) => Object.assign(new Error(message), { status });

async function maisonAvailable() {
  try { return (await fetch(`${MAISON_URL}/health`, { signal: AbortSignal.timeout(2000) })).ok; } catch { return false; }
}
async function options() {
  const list = [];
  if (await maisonAvailable()) list.push('maison');
  if (ai.cfg.apiKey) list.push('gemini');
  return list;
}

// Ponctuation à la française : espace insécable avant ? ! ; : et à l'intérieur des guillemets.
function frenchSpacing(text) {
  return text.replace(/\s+/g, ' ').trim()
    .replace(/([\p{L}\p{N}»)]) ?([?!;]+|:(?= |$))/gu, '$1\u00a0$2')
    .replace(/« ?/g, '«\u00a0').replace(/ ?»/g, '\u00a0»');
}

async function withMaison(wav) {
  const res = await fetch(`${MAISON_URL}/transcribe`, {
    method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav, signal: AbortSignal.timeout(240000),
  }).catch(() => null);
  if (!res) throw fail('La dictée de la maison ne répond pas. Réessayez dans un moment.', 502);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[dictée maison]', res.status, data.error);
    throw fail('La dictée de la maison n\'a pas réussi à écrire ce passage.', 502);
  }
  return data.text;
}

async function withGemini(wav, heroName) {
  if (!ai.cfg.apiKey) throw fail('La dictée Gemini demande une clé (⚙️ Réglages).', 400);
  const prompt = [
    'Transcris mot à mot cet enregistrement en français : c\'est une personne qui dicte son livre.',
    'Mets la ponctuation et les majuscules. N\'ajoute rien, ne résume pas, ne réponds pas à ce qui est dit. Enlève seulement les « euh ».',
    heroName ? `Le héros du livre s'appelle « ${heroName.slice(0, 80)} ».` : '',
    'Réponds uniquement en JSON : {"text":"..."}. Si personne ne parle, réponds {"text":""}.',
  ].filter(Boolean).join('\n');
  const res = await fetch(`${GEMINI_BASE}/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ai.cfg.apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'audio/wav', data: wav.toString('base64') } }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 4000 },
    }),
    signal: AbortSignal.timeout(120000),
  }).catch(() => null);
  if (!res) throw fail('Google ne répond pas. Réessayez dans un moment.', 502);
  const data = await res.json().catch(() => ({}));
  const answer = ((data.candidates || [])[0]?.content?.parts || []).map((p) => p.text || '').join('');
  try {
    if (!res.ok) throw new Error('réponse en erreur');
    const { text } = JSON.parse(answer.replace(/^```json\s*|```\s*$/g, ''));
    if (typeof text !== 'string') throw new Error('réponse sans texte');
    return text;
  } catch (e) {
    console.error('[dictée gemini]', e.message, res.status, JSON.stringify(data.error || {}).slice(0, 300));
    throw fail('Gemini n\'a pas réussi à écrire ce passage. Réessayez dans un moment.', 502);
  }
}

async function transcribe(provider, wav, heroName) {
  if (!Buffer.isBuffer(wav) || wav.length < 100 || wav.toString('latin1', 0, 4) !== 'RIFF') throw fail('Enregistrement vide ou illisible.', 400);
  if (provider !== 'maison' && provider !== 'gemini') throw fail('Dictée inconnue.', 400);
  return frenchSpacing(await (provider === 'maison' ? withMaison(wav) : withGemini(wav, heroName)));
}

module.exports = { options, transcribe, frenchSpacing };
