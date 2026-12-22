'use strict';
// Embellissement d'un dessin par l'IA (Google Gemini, « Nano Banana »).
// Les réglages se font dans la page « Réglages » de BookIt (le fichier .env sert de valeur par défaut).
const { getSetting } = require('./db');

const API_KEY_DEFAULT = process.env.GEMINI_API_KEY || '';
const MODEL = process.env.BOOKIT_AI_MODEL || 'gemini-nano-banana-2.1';
const BASE = process.env.BOOKIT_GEMINI_BASE || 'https://generativelanguage.googleapis.com';
const cfg = {
  get apiKey() { return getSetting('geminiKey') ?? API_KEY_DEFAULT; },
  get localUrl() { return (getSetting('localAiUrl') ?? (process.env.BOOKIT_LOCAL_AI_URL || '')).replace(/\/+$/, ''); },
  get dailyLimit() { return Number(getSetting('aiDailyLimit') ?? (process.env.BOOKIT_AI_DAILY_LIMIT || 30)); },
};

const STYLES = {
  aquarelle: 'soft watercolor and gouache coloring with gentle textures, warm and cozy palette',
  crayons: 'colored pencil illustration with visible soft pencil strokes, bright and friendly',
  fidele: 'stay very close to the original lines and colors, only cleaning the lines and evening out the coloring',
};

// IA locale (gratuite) : un serveur compatible Stable Diffusion WebUI / Forge (API /sdapi/v1/img2img),
// sur ce serveur ou sur un autre PC de la maison équipé d'une carte graphique.
const LOCAL_STRENGTH = { aquarelle: 0.55, crayons: 0.55, fidele: 0.35 };
const LOCAL_STYLE_WORDS = {
  aquarelle: 'soft watercolor, gouache, warm cozy colors',
  crayons: 'colored pencil drawing, soft pencil strokes, bright friendly colors',
  fidele: 'clean lines, even flat colors',
};

let day = '';
let used = 0;

function providers() {
  const list = [];
  if (cfg.localUrl) list.push('local');
  if (cfg.apiKey) list.push('gemini');
  return list;
}
function enabled() { return providers().length > 0; }
function remaining() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; used = 0; }
  return Math.max(0, cfg.dailyLimit - used);
}

// Trois façons d'utiliser l'IA :
//  - embellish : rendre le dessin plus soigné, sans rien changer d'autre ;
//  - edit      : modifier le dessin selon une consigne écrite (« ajoute-lui un chapeau rouge ») ;
//  - create    : créer une image à partir d'une description seule.
function contextLines({ kind, heroName, heroDesc, age, note }) {
  const lines = [];
  if (age) lines.push(`The book is for children aged ${age.replace('à', 'to').replace('ans', 'years')}.`);
  if (kind === 'hero' && (heroName || heroDesc)) {
    lines.push(`The image shows the hero of the book${heroName ? `, named ${heroName}` : ''}.`);
    if (heroDesc) lines.push(`Description of the hero by the author (in French): "${heroDesc.slice(0, 500)}".`);
  } else if (kind === 'asset' && note) {
    lines.push(`The image shows (in French): "${note.slice(0, 300)}". Draw it alone, on a plain white background.`);
  } else if (note) {
    lines.push(`What happens on this page (in French): "${note.slice(0, 400)}".`);
  }
  return lines;
}
const COMMON = [
  'Clean confident outlines, white or very simple light background around the subject.',
  'Absolutely no text, letters, signature or watermark in the image.',
];

// Modèles fournis à l'IA : le héros et les personnages choisis, pour qu'ils restent identiques d'une image à l'autre.
function refLines(refs, mode) {
  if (!refs || !refs.length) return [];
  const lines = refs.map((r, i) => `Reference image ${i + 1} shows ${r.label}${r.name ? ` named "${r.name}"` : ''}${r.desc ? ` (author's description in French: "${r.desc.slice(0, 200)}")` : ''}.`);
  lines.push('Whenever one of these appears in the result, draw it EXACTLY as in its reference image: same species or kind, same face, body shape, colors, clothes and accessories. Do not replace it with another animal or character.');
  const heroIdx = refs.findIndex((r) => r.label === 'the hero of the book');
  if (heroIdx >= 0) lines.push(`In the author's text, "il", "elle" or the hero's name refers to the hero shown in reference image ${heroIdx + 1}.`);
  // Ce que l'auteur a coché doit VRAIMENT être dans l'image (y compris en mode « embellir »).
  const must = refs.map((r, i) => (r.label.startsWith('a setting')
    ? `the place from reference image ${i + 1}${r.name ? ` ("${r.name}")` : ''} as the background of the scene, clearly recognizable`
    : `${r.label.replace(/^(a|an) /, 'the ')}${r.name ? ` "${r.name}"` : ''} from reference image ${i + 1}, clearly visible`));
  lines.push(`The author explicitly chose what must appear in the final image. It MUST contain all of these: ${must.join('; ')}. If one of them is not in the current drawing yet, add it to the scene in a natural way.`);
  if (mode !== 'create') lines.push(`The last image (number ${refs.length + 1}) is the current drawing to work on.`);
  return lines;
}

function buildPrompt({ mode = 'embellish', style, instruction, refs, ...ctx }) {
  const styleLine = style === 'garder' ? '' : `Style: ${STYLES[style] || STYLES.aquarelle}.`;
  let lines;
  if (mode === 'create') {
    lines = [
      'Create a polished, professional illustration for a children\'s picture book.',
      `What to draw, as described by the author (in French): "${instruction}".`,
      'Friendly, gentle and reassuring, suitable for young children.', styleLine,
    ];
  } else if (mode === 'edit') {
    lines = [
      'This is an illustration for a children\'s picture book, made by its author.',
      `Change it as the author asks (in French): "${instruction}".`,
      'Change only what is asked. Keep everything else the same: characters, composition, colors and drawing style,',
      'so the author still recognizes her own drawing.',
    ];
    if (style !== 'garder') lines.push(styleLine);
  } else {
    lines = [
      'This is a hand-drawn illustration made by a beginner for her own children\'s picture book.',
      'Redraw it as a polished, professional children\'s book illustration.',
      'Keep exactly the same characters, composition, poses, proportions, colors and charm,',
      'so the artist clearly recognizes her own drawing.',
      refs && refs.length ? 'Apart from the characters and places the author chose above, do not add anything new.' : 'Do not add new characters or objects.', styleLine,
    ];
    if (instruction) lines.push(`Extra wish from the author (in French): "${instruction}".`);
  }
  let out = [...refLines(refs, mode), ...lines, ...COMMON, ...contextLines(ctx)].filter(Boolean).join(' ');
  // Un décor coché devient le fond : on enlève alors la consigne de fond blanc, et on autorise à recomposer un peu.
  if ((refs || []).some((r) => r.label.startsWith('a setting'))) {
    out = out.replace(/,? ?white or very simple light background around the subject/gi, '')
      .replace('Keep exactly the same characters, composition, poses,', 'Keep exactly the same characters, poses,')
      + ' The chosen place fills the whole background behind the characters.';
  }
  return out;
}

async function callLocal(path, body) {
  let res;
  try {
    res = await fetch(`${cfg.localUrl}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(600000),
    });
  } catch (e) {
    console.error('[ia locale] injoignable', e.message);
    throw Object.assign(new Error('L\'IA de la maison ne répond pas. Le PC qui la fait tourner est-il allumé ?'), { status: 502 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.images || !data.images[0]) {
    console.error('[ia locale] erreur', res.status, JSON.stringify(data).slice(0, 300));
    throw Object.assign(new Error('L\'IA de la maison n\'a pas pu faire l\'image.'), { status: 502 });
  }
  return { mime: 'image/png', data: data.images[0].replace(/^data:image\/\w+;base64,/, '') };
}

async function embellishLocal({ pngBase64, mode = 'embellish', style, instruction, kind, heroDesc, refs }) {
  const prompt = [
    instruction || '',
    ...(refs || []).map((r) => [r.name, r.desc].filter(Boolean).join(': ')),
    'children\'s picture book illustration, professional, polished, clean outlines, white background',
    style === 'garder' ? '' : (LOCAL_STYLE_WORDS[style] || LOCAL_STYLE_WORDS.aquarelle),
    kind === 'hero' && heroDesc ? `character: ${heroDesc}` : '',
  ].filter(Boolean).join(', ');
  const common = {
    prompt, negative_prompt: 'text, letters, watermark, signature, photo, realistic, dark, scary, extra limbs, blurry',
    steps: 28, cfg_scale: 6, width: 1024, height: 576, sampler_name: 'DPM++ 2M', batch_size: 1,
  };
  if (mode === 'create' || !pngBase64) return callLocal('/sdapi/v1/txt2img', common);
  const strength = mode === 'edit' ? 0.62 : (LOCAL_STRENGTH[style] || 0.5);
  return callLocal('/sdapi/v1/img2img', { ...common, init_images: [pngBase64], denoising_strength: strength });
}

async function embellish({ pngBase64, provider, ...ctx }) {
  if (provider === 'local' || (!provider && cfg.localUrl && !cfg.apiKey)) {
    if (!cfg.localUrl) throw Object.assign(new Error('L\'IA de la maison n\'est pas installée.'), { status: 400 });
    return embellishLocal({ pngBase64, ...ctx });
  }
  if (!cfg.apiKey) throw Object.assign(new Error('L\'IA n\'est pas activée sur ce serveur.'), { status: 400 });
  if (remaining() <= 0) throw Object.assign(new Error('La limite d\'essais pour aujourd\'hui est atteinte. On réessaie demain !'), { status: 429 });
  used++;
  const url = `${BASE}/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`;
  const body = {
    contents: [{ parts: [{ text: buildPrompt(ctx) }, ...(ctx.refs || []).map((r) => ({ inline_data: { mime_type: 'image/png', data: r.data } })), ...(pngBase64 && ctx.mode !== 'create' ? [{ inline_data: { mime_type: 'image/png', data: pngBase64 } }] : [])] }],
    generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '16:9' } },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[ia] erreur', res.status, JSON.stringify(data).slice(0, 500));
    throw Object.assign(new Error('L\'IA n\'a pas pu traiter le dessin. Réessayez dans un moment.'), { status: 502 });
  }
  const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  const img = parts.map((p) => p.inlineData || p.inline_data).find((d) => d && d.data);
  if (!img) {
    console.error('[ia] pas d\'image dans la réponse', JSON.stringify(data).slice(0, 500));
    throw Object.assign(new Error('L\'IA n\'a pas renvoyé d\'image. Essayez une autre consigne ou réessayez.'), { status: 502 });
  }
  return { mime: img.mimeType || img.mime_type || 'image/png', data: img.data, remaining: remaining() };
}

// Vérifications gratuites depuis la page « Réglages ».
async function testGemini(key) {
  const res = await fetch(`${BASE}/v1beta/models?pageSize=1`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!res) return { ok: false, message: 'Google ne répond pas. Le serveur a-t-il accès à Internet ?' };
  if (res.ok) return { ok: true, message: 'La clé fonctionne.' };
  return { ok: false, message: res.status === 400 || res.status === 403 ? 'Cette clé est refusée par Google. Vérifiez-la.' : `Google a répondu une erreur (${res.status}).` };
}
async function testLocal(url) {
  const res = await fetch(`${url.replace(/\/+$/, '')}/sdapi/v1/sd-models`, { signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!res) return { ok: false, message: 'Aucune réponse à cette adresse. Le PC est-il allumé, et l\'IA lancée avec --api --listen ?' };
  if (!res.ok) return { ok: false, message: `L'adresse répond, mais pas comme une IA Stable Diffusion (${res.status}).` };
  const models = await res.json().catch(() => []);
  return { ok: true, message: `L'IA de la maison répond${models.length ? ` (${models.length} modèle${models.length > 1 ? 's' : ''})` : ''}.` };
}

module.exports = { testGemini, testLocal, cfg, enabled, providers, remaining, embellish, buildPrompt, STYLES };
