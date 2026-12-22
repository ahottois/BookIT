'use strict';
// Voix du livre animé. Deux voix, chacune enregistrée UNE seule fois par texte, puis réutilisée :
//  - « maison » : Piper, gratuit, installé dans le conteneur BookIt (voix françaises naturelles) ;
//  - « gemini » : voix de conteuse Google Gemini (payante, quelques centimes par livre).
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR, getSetting } = require('./db');
const ai = require('./ai');

const AUDIO_DIR = path.join(DATA_DIR, 'audio');
fs.mkdirSync(AUDIO_DIR, { recursive: true });

const PIPER_BIN = process.env.BOOKIT_PIPER_BIN || '/opt/piper/piper';
const PIPER_VOICES_DIR = process.env.BOOKIT_PIPER_VOICES || '/opt/piper/voices';
const PIPER_VOICES = {
  'siwis-medium': 'Siwis (femme, douce)',
  'tom-medium': 'Tom (homme)',
};
const GEMINI_TTS_MODEL = process.env.BOOKIT_TTS_MODEL || 'gemini-3.1-flash-tts-preview';
const GEMINI_VOICES = {
  Sulafat: 'Sulafat (chaleureuse)', Aoede: 'Aoede (légère)', Leda: 'Leda (jeune)', Kore: 'Kore (posée)',
  Achird: 'Achird (amicale)', Charon: 'Charon (homme, grave)', Puck: 'Puck (homme, joyeux)',
};
const BASE = process.env.BOOKIT_GEMINI_BASE || 'https://generativelanguage.googleapis.com';

function piperAvailable() {
  try { return fs.existsSync(PIPER_BIN) && Object.keys(PIPER_VOICES).some((v) => fs.existsSync(piperModel(v))); } catch { return false; }
}
function piperModel(v) { return path.join(PIPER_VOICES_DIR, `fr_FR-${v}.onnx`); }

// Voix naturelle (service « bookit-voix », facultatif) : on vérifie régulièrement s'il répond.
const NATUREL_URL = (process.env.BOOKIT_VOIX_URL || 'http://bookit-voix:8000').replace(/\/+$/, '');
const NATUREL_LABELS = { estelle: 'Estelle (femme, naturelle)' };
let naturel = { ok: false, voices: [] };
async function checkNaturel() {
  try {
    const r = await fetch(`${NATUREL_URL}/health`, { signal: AbortSignal.timeout(3000) });
    const j = r.ok ? await r.json() : null;
    naturel = j && j.ok ? { ok: true, voices: j.voices || [] } : { ok: false, voices: [] };
  } catch { naturel = { ok: false, voices: [] }; }
}
checkNaturel(); setInterval(checkNaturel, 30000).unref();

async function synthNaturel(voice, text, out) {
  let res;
  try {
    res = await fetch(`${NATUREL_URL}/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice }), signal: AbortSignal.timeout(600000) });
  } catch (e) { throw Object.assign(new Error('La voix naturelle ne répond pas. Est-elle installée ?'), { status: 502 }); }
  if (!res.ok) { console.error('[voix naturelle]', res.status, (await res.text()).slice(0, 300)); throw Object.assign(new Error('La voix naturelle n\'a pas réussi à lire ce texte.'), { status: 502 }); }
  fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
}

function options() {
  const list = [];
  if (naturel.ok) list.push({ provider: 'naturel', label: '🌿 Voix naturelle (gratuite)', voices: naturel.voices.map((id) => ({ id, label: NATUREL_LABELS[id] || id })) });
  if (piperAvailable()) {
    list.push({ provider: 'maison', label: '🏠 Voix de la maison (gratuite)', voices: Object.entries(PIPER_VOICES).filter(([v]) => fs.existsSync(piperModel(v))).map(([id, label]) => ({ id, label })) });
  }
  if (ai.cfg.apiKey) list.push({ provider: 'gemini', label: '☁️ Voix Gemini (payante, enregistrée une seule fois)', voices: Object.entries(GEMINI_VOICES).map(([id, label]) => ({ id, label })) });
  list.push({ provider: 'navigateur', label: '💻 Voix du navigateur (gratuite, robotique)', voices: [] });
  return list;
}
function defaults() {
  const opts = options();
  const provider = getSetting('ttsProvider') || (opts[0] && opts[0].provider) || 'navigateur';
  const o = opts.find((x) => x.provider === provider) || opts[0];
  const voice = getSetting('ttsVoice') || (o && o.voices[0] && o.voices[0].id) || '';
  return { provider: o ? o.provider : 'navigateur', voice };
}

const keyOf = (provider, voice, text) => crypto.createHash('sha256').update(`${provider}|${voice}|${text}`).digest('hex').slice(0, 32);
const fileOf = (key) => path.join(AUDIO_DIR, `${key}.wav`);

function wav(pcm, rate, channels = 1, bits = 16) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE((rate * channels * bits) / 8, 28); h.writeUInt16LE((channels * bits) / 8, 32);
  h.writeUInt16LE(bits, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function synthPiper(voice, text, out) {
  return new Promise((resolve, reject) => {
    const model = piperModel(PIPER_VOICES[voice] ? voice : 'siwis-medium');
    // Un peu plus lent et avec des pauses entre les phrases : un ton de conte.
    const p = spawn(PIPER_BIN, ['--model', model, '--output_file', out, '--length_scale', '1.12', '--sentence_silence', '0.45'], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 && fs.existsSync(out) ? resolve() : reject(new Error(`piper: ${code} ${err.slice(-300)}`))));
    p.stdin.end(text.replace(/\s+/g, ' ').trim() + '\n');
  });
}

async function synthGemini(voice, text, out) {
  const key = ai.cfg.apiKey;
  if (!key) throw Object.assign(new Error('La voix Gemini demande une clé (⚙️ Réglages).'), { status: 400 });
  const prompt = `Lis ce passage d'un livre pour enfants, en français, d'une voix douce, chaleureuse et expressive de conteuse, plutôt lentement :\n${text}`;
  const res = await fetch(`${BASE}/v1beta/models/${encodeURIComponent(GEMINI_TTS_MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: GEMINI_VOICES[voice] ? voice : 'Sulafat' } } } },
    }),
    signal: AbortSignal.timeout(90000),
  }).catch(() => null);
  if (!res) throw Object.assign(new Error('Google ne répond pas.'), { status: 502 });
  const data = await res.json().catch(() => ({}));
  const part = ((data.candidates || [])[0]?.content?.parts || []).map((p) => p.inlineData || p.inline_data).find((d) => d && d.data);
  if (!res.ok || !part) {
    console.error('[voix] erreur', res.status, JSON.stringify(data).slice(0, 300));
    throw Object.assign(new Error('La voix Gemini n\'a pas pu être créée.'), { status: 502 });
  }
  const mime = part.mimeType || part.mime_type || '';
  const buf = Buffer.from(part.data, 'base64');
  if (/wav/.test(mime) || buf.slice(0, 4).toString() === 'RIFF') { fs.writeFileSync(out, buf); return; }
  const rate = Number((/rate=(\d+)/.exec(mime) || [])[1] || 24000);
  fs.writeFileSync(out, wav(buf, rate));
}

// Renvoie le fichier audio de ce texte, en le créant seulement s'il n'existe pas encore.
const pending = new Map();
async function voiceFile(provider, voice, text) {
  const t = String(text || '').trim().slice(0, 2000);
  if (!t) return null;
  const key = keyOf(provider, voice, t);
  const out = fileOf(key);
  if (fs.existsSync(out)) return { key, file: out, cached: true };
  if (pending.has(key)) return pending.get(key);
  const job = (async () => {
    const tmp = `${out}.${process.pid}.tmp.wav`;
    try {
      if (provider === 'maison') {
        if (!piperAvailable()) throw Object.assign(new Error('La voix de la maison n\'est pas installée.'), { status: 400 });
        try { await synthPiper(voice, t, tmp); } catch (e) {
          console.error('[voix maison]', e.message);
          if (voice === 'siwis-medium') throw Object.assign(new Error('La voix de la maison n\'a pas réussi à lire ce texte. Essayez une autre voix.'), { status: 502 });
          await synthPiper('siwis-medium', t, tmp); // autre voix de secours
        }
      } else if (provider === 'naturel') {
        await synthNaturel(voice, t, tmp);
      } else if (provider === 'gemini') {
        try { await synthGemini(voice, t, tmp); } catch (e) {
          console.error('[voix gemini]', e.message);
          throw e.status === 400 ? e : Object.assign(new Error('La voix Gemini n\'a pas répondu. Réessayez dans un moment, ou choisissez une voix gratuite.'), { status: 502 });
        }
      }
      else throw Object.assign(new Error('Voix inconnue.'), { status: 400 });
      fs.renameSync(tmp, out);
      return { key, file: out, cached: false };
    } finally { fs.rmSync(tmp, { force: true }); pending.delete(key); }
  })();
  pending.set(key, job);
  return job;
}

function isCached(provider, voice, text) {
  const t = String(text || '').trim().slice(0, 2000);
  return !!t && fs.existsSync(fileOf(keyOf(provider, voice, t)));
}

module.exports = { isCached, options, defaults, voiceFile, fileOf, piperAvailable, PIPER_VOICES, GEMINI_VOICES };
