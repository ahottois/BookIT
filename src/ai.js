'use strict';
// Embellissement d'un dessin par l'IA (Google Gemini, « Nano Banana »).
// Les réglages se font dans la page « Réglages » de BookIt (le fichier .env sert de valeur par défaut).
const { getSetting } = require('./db');
const { ageInfo } = require('../public/ages');

const API_KEY_DEFAULT = process.env.GEMINI_API_KEY || '';
const MODEL = process.env.BOOKIT_AI_MODEL || 'gemini-nano-banana-3';
const MODEL_FALLBACK = 'gemini-nano-banana-2.1'; // même prix ; sert si la clé n'a pas encore accès au plus récent
const BASE = process.env.BOOKIT_GEMINI_BASE || 'https://generativelanguage.googleapis.com';
const cfg = {
  get apiKey() { return getSetting('geminiKey') ?? API_KEY_DEFAULT; },
  get localUrl() { return (getSetting('localAiUrl') ?? (process.env.BOOKIT_LOCAL_AI_URL || '')).replace(/\/+$/, ''); },
  get dailyLimit() { return Number(getSetting('aiDailyLimit') ?? (process.env.BOOKIT_AI_DAILY_LIMIT || 30)); },
};

// Chaque style décrit une vraie technique ET ce qu'il ne faut pas faire : sinon l'IA revient toujours
// au même rendu « dessin encré puis colorié », et les styles se ressemblent.
const STYLES = {
  aquarelle: 'loose, wet watercolor painting. Shapes are made of transparent washes of diluted paint that bleed into each other, with soft wet edges, pigment blooms, drips and splashes, and white paper showing through. Pale, luminous, airy colors. NO outlines at all: no ink lines, no black or dark contours, no pencil lines, no hatching, no crisp details',
  crayons: 'drawing made only with wax crayons and colored pencils, like on a sheet of drawing paper. Everything is filled with thick, clearly visible, scribbled diagonal strokes that leave the grain of the paper and small white gaps showing. Rough, wobbly contours in colored pencil. Strong, saturated, cheerful colors. NO paint, no watercolor washes, no smooth gradients, no black ink lines',
  papier: 'handmade paper cut-out collage, photographed from above. Everything is built from a few big, simple, flat shapes cut out of plain colored paper with scissors, stacked in layers, with visible cut edges and small real drop shadows between the layers. Bold, solid, contrasting colors, one flat color per piece, very simplified details. NO drawn lines, no outlines, no brush or pencil strokes, no shading, no gradients',
  fidele: 'stay very close to the original lines and colors, only cleaning the lines and evening out the coloring, with clean confident outlines',
};
// Styles qui imposent une technique (les autres gardent celle du dessin de départ).
const TECHNIQUES = new Set(['aquarelle', 'crayons', 'papier']);
// « Fidèle à mon trait » et « Garder mon style » n'ont pas de sens sans dessin de départ.
const styleFor = (mode, style) => {
  if (TECHNIQUES.has(style)) return style;
  if (mode === 'create') return 'aquarelle';
  return style === 'garder' || style === 'fidele' ? style : 'aquarelle';
};

// IA locale (gratuite) : un serveur compatible Stable Diffusion WebUI / Forge (API /sdapi/v1/img2img),
// sur ce serveur ou sur un autre PC de la maison équipé d'une carte graphique.
const LOCAL_STRENGTH = { aquarelle: 0.6, crayons: 0.6, papier: 0.7, fidele: 0.35 };
const LOCAL_STYLE_WORDS = {
  aquarelle: 'loose wet watercolor painting, transparent washes, soft bleeding edges, paint splashes, pale luminous colors, no outlines',
  crayons: 'wax crayon and colored pencil drawing, thick visible scribbled strokes, paper grain, rough contours, saturated colors',
  papier: 'paper cut-out collage, layered flat colored paper shapes, visible cut edges, drop shadows, bold solid colors, very simple shapes',
  fidele: 'clean outlines, even flat colors',
};
const LOCAL_STYLE_AVOID = {
  aquarelle: 'ink lines, black outlines, hatching, pencil strokes',
  crayons: 'watercolor, paint, ink lines, smooth gradients',
  papier: 'outlines, line art, brush strokes, pencil strokes, gradients',
};

let day = '';
let used = 0;

function providers() {
  const list = [];
  if (cfg.localUrl) list.push('local');
  if (cfg.apiKey) list.push('gemini');
  return list;
}
// Fournisseurs qui savent vraiment dessiner (Ollama sans modèle d'images ne compte pas).
async function imageProviders() {
  const list = [];
  if (cfg.localUrl) {
    const info = await localInfo().catch(() => ({}));
    if (info.kind === 'sd' || (info.kind === 'ollama' && info.imageModel) || info.kind === 'offline') list.push('local');
  }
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
// Le type de livre et le ton demandés à l'IA dépendent de l'âge des lecteurs.
const AUDIENCE = {
  enfant: { book: 'children\'s picture book', readers: 'children', tone: 'Friendly, gentle and reassuring, suitable for young children.' },
  ado: { book: 'illustrated book for teenagers', readers: 'teenagers', tone: 'Expressive and engaging, not childish, suitable for teenagers.' },
  adulte: { book: 'illustrated book for adults', readers: 'adults', tone: 'Refined and expressive, not childish, tasteful and suitable for a general audience.' },
};
const article = (s) => `${/^[aeiou]/.test(s) ? 'an' : 'a'} ${s}`;
const audience = (age) => AUDIENCE[ageInfo(age).public];

function contextLines({ kind, heroName, heroDesc, age, note }) {
  const lines = [];
  if (age) lines.push(`The book is for ${audience(age).readers} aged ${age.replace('à', 'to').replace('ans', 'years')}.`);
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
const BACKGROUND = 'White or very simple light background around the subject.';
const COMMON = [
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

// Photo importée comme modèle (mode « créer ») : elle ne sert QU'AU visage et à la corpulence du personnage.
// Tout le reste (tenue, pose, décor) est créé à neuf, et le résultat est un vrai dessin, jamais une photo retouchée.
function photoLines(photo, refs) {
  if (!photo) return [];
  const n = (refs || []).length + 1;
  return [
    `Reference image ${n} is a real photo given by the author. It is ONLY a casting reference for the main character described below.`,
    photo.face
      ? `The model is the person whose face is at about ${photo.face.x}% from the left and ${photo.face.y}% from the top of that photo. Completely ignore anyone else visible in it.`
      : 'If several people are visible in it, the model is the most prominent one. Completely ignore the others.',
    'Take only two things from the photo. 1) The FACE: face shape, eyes, nose, mouth, eyebrows, hairstyle and hair color, skin tone, apparent age, wrinkles or freckles, glasses and beard if any. 2) The BUILD: body shape, corpulence and height, neither slimmer nor heavier than in the photo. Someone who knows this person must recognize them in the drawing.',
    'Take NOTHING else from the photo: not the clothes, pose, gesture, facial expression, framing, background, objects, lighting or text. Invent all of these anew to fit the author\'s description and the story.',
    'If the model is an animal, keep its breed, coat, markings and build in the same way.',
    'Draw a brand new picture from scratch, the way an illustrator works from a model. Do not edit, trace, filter or repaint the photo. Stylize the face as a drawn book character while keeping its likeness: no realistic skin texture, no photographic light or detail.',
    'If the author\'s description contradicts the photo, follow the description.',
  ];
}

function buildPrompt({ mode = 'embellish', style, instruction, refs, photo, ...ctx }) {
  const { book, tone } = audience(ctx.age);
  style = styleFor(mode, style);
  const technique = TECHNIQUES.has(style);
  const hasSetting = (refs || []).some((r) => r.label.startsWith('a setting'));
  let lines;
  if (mode === 'create') {
    lines = [
      `Create a polished, professional illustration for ${article(book)}.`,
      instruction ? `What to draw, as described by the author (in French): "${instruction}".` : 'Draw the character modelled on the photo, full body, in simple clothes and a natural pose that suit the book.',
      tone,
    ];
  } else if (mode === 'edit') {
    lines = [
      `This is an illustration for ${article(book)}, made by its author.`,
      `Change it as the author asks (in French): "${instruction}".`,
      technique
        ? 'Change only what is asked, and redo the whole image in the technique described below. Keep the same characters, composition and main colors,'
        : 'Change only what is asked. Keep everything else the same: characters, composition, colors and drawing style,',
      'so the author still recognizes her own drawing.',
    ];
  } else {
    lines = [
      `This is a hand-drawn illustration made by a beginner for her own ${book}.`,
      ageInfo(ctx.age).public === 'enfant' ? 'Redraw it as a polished, professional children\'s book illustration.' : `Redraw it as a polished, professional illustration for ${article(book)}.`,
      'Keep exactly the same characters, composition, poses, proportions, colors and charm,',
      'so the artist clearly recognizes her own drawing.',
      refs && refs.length ? 'Apart from the characters and places the author chose above, do not add anything new.' : 'Do not add new characters or objects.',
    ];
    if (instruction) lines.push(`Extra wish from the author (in French): "${instruction}".`);
  }
  // La technique vient en dernier : c'est ce que l'IA doit retenir, y compris face aux images modèles.
  const styleLines = [];
  if (technique) {
    styleLines.push(`ART TECHNIQUE, very important: ${STYLES[style]}. The whole image, characters and background, must be made this way, and the technique must be obvious at first glance.`);
    if (refs && refs.length) styleLines.push('Use the reference images only for what the characters, objects and places look like (face, shape, colors, clothes), NOT for their drawing technique.');
  } else if (style === 'fidele') styleLines.push(`Style: ${STYLES.fidele}.`);
  if (photo) styleLines.push('FINAL CHECK: the result must be unmistakably an illustration made by hand by an artist. If any part of it, especially the face, looks like a photograph or a photo with an artistic filter, redraw that part.');
  let out = [...refLines(refs, mode), ...photoLines(photo, refs), ...lines, hasSetting ? '' : BACKGROUND, ...COMMON, ...contextLines(ctx), ...styleLines].filter(Boolean).join(' ');
  // Un décor coché devient le fond : la consigne de fond blanc est alors omise, et on autorise à recomposer un peu.
  if (hasSetting) {
    out = out.replace('Keep exactly the same characters, composition, poses,', 'Keep exactly the same characters, poses,')
      + ' The chosen place fills the whole background behind the characters.';
  }
  return out;
}

// ----- L'IA de la maison peut être Stable Diffusion (Forge/A1111) ou Ollama -----
const IMAGE_MODEL_RE = /(z-image|flux|image|sdxl|stable-diffusion|diffusion)/i;
let infoCache = { url: '', at: 0, info: null };
async function localInfo(url = cfg.localUrl, fresh = false) {
  url = String(url || '').replace(/\/+$/, '');
  if (!url) return { kind: 'none' };
  if (!fresh && infoCache.url === url && Date.now() - infoCache.at < 60000) return infoCache.info;
  let info = { kind: 'offline' };
  const tags = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (tags && tags.ok) {
    const j = await tags.json().catch(() => null);
    if (j && Array.isArray(j.models)) {
      const names = j.models.map((m) => m.name || m.model).filter(Boolean);
      const imageModels = names.filter((n) => IMAGE_MODEL_RE.test(n));
      const textModels = names.filter((n) => !IMAGE_MODEL_RE.test(n) && !/embed|vision|llava|whisper/i.test(n));
      const pref = textModels.find((n) => /(mistral|qwen|llama|gemma)/i.test(n)) || textModels[0] || '';
      info = { kind: 'ollama', models: names, imageModel: imageModels[0] || '', textModel: pref };
    }
  }
  if (info.kind === 'offline') {
    const sd = await fetch(`${url}/sdapi/v1/sd-models`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    const m = sd && sd.ok ? await sd.json().catch(() => null) : null;
    if (Array.isArray(m)) info = { kind: 'sd', models: m.map((x) => x.title) };
    else if (sd || tags) info = { kind: 'other', status: (sd || tags).status };
  }
  infoCache = { url, at: Date.now(), info };
  return info;
}

// Images jointes à la demande, dans l'ordre annoncé par la consigne : modèles, photo, puis dessin en cours.
function inputImages({ refs, photo, pngBase64, mode }) {
  return [
    ...(refs || []).map((r) => ({ mime: 'image/png', data: r.data })),
    ...(photo ? [photo] : []),
    ...(pngBase64 && mode !== 'create' ? [{ mime: 'image/png', data: pngBase64 }] : []),
  ];
}

async function embellishOllama(info, { pngBase64, mode = 'embellish', ...ctx }) {
  if (!info.imageModel) throw Object.assign(new Error('L\'IA de la maison (Ollama) sait relire les textes, mais pas dessiner : Ollama ne fait plus d\'images sur Linux depuis août 2026. Pour les dessins, choisissez « Payant » (Gemini).'), { status: 400 });
  const images = inputImages({ ...ctx, pngBase64, mode }).map((i) => i.data);
  const body = {
    model: info.imageModel, prompt: buildPrompt({ mode, ...ctx }), stream: false, width: 1024, height: 576,
    ...(images.length ? { images } : {}),
  };
  let res;
  try {
    res = await fetch(`${cfg.localUrl}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(900000) });
  } catch (e) {
    console.error('[ollama] injoignable', e.message);
    throw Object.assign(new Error('L\'IA de la maison (Ollama) ne répond pas.'), { status: 502 });
  }
  const data = await res.json().catch(() => ({}));
  const img = data.image || (Array.isArray(data.images) && data.images[0]);
  if (!res.ok || !img) {
    console.error('[ollama] erreur', res.status, JSON.stringify(data).slice(0, 300));
    throw Object.assign(new Error(data.error ? `Ollama : ${String(data.error).slice(0, 200)}` : 'Ollama n\'a pas renvoyé d\'image.'), { status: 502 });
  }
  return { mime: 'image/png', data: String(img).replace(/^data:image\/\w+;base64,/, '') };
}

// Texte avec Ollama (relecture gratuite). Renvoie le texte de la réponse.
async function ollamaText(prompt) {
  const info = await localInfo();
  if (info.kind !== 'ollama' || !info.textModel) throw Object.assign(new Error('Aucune IA de texte gratuite n\'est branchée (Ollama, ⚙️ Réglages).'), { status: 400 });
  const res = await fetch(`${cfg.localUrl}/api/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: info.textModel, prompt, format: 'json', stream: false, options: { temperature: 0.2 } }),
    signal: AbortSignal.timeout(600000),
  }).catch(() => null);
  if (!res) throw Object.assign(new Error('L\'IA de la maison (Ollama) ne répond pas.'), { status: 502 });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { console.error('[ollama texte]', res.status, JSON.stringify(data).slice(0, 300)); throw Object.assign(new Error('L\'IA de la maison n\'a pas pu relire le texte.'), { status: 502 }); }
  return { text: data.response || '', model: info.textModel };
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

async function embellishLocal(args) {
  const info = await localInfo();
  if (info.kind === 'ollama') return embellishOllama(info, args);
  if (info.kind === 'offline') throw Object.assign(new Error('L\'IA de la maison ne répond pas à son adresse (⚙️ Réglages).'), { status: 502 });
  if (info.kind === 'other') throw Object.assign(new Error('L\'adresse de l\'IA de la maison n\'est ni Stable Diffusion ni Ollama (⚙️ Réglages).'), { status: 400 });
  return embellishSD(args);
}
async function embellishSD({ pngBase64, mode = 'embellish', style, instruction, kind, heroDesc, refs, photo, age }) {
  style = styleFor(mode, style);
  const prompt = [
    instruction || '',
    ...(refs || []).map((r) => [r.name, r.desc].filter(Boolean).join(': ')),
    `${audience(age).book} illustration, professional, polished, white background`,
    style === 'garder' ? '' : LOCAL_STYLE_WORDS[style],
    kind === 'hero' && heroDesc ? `character: ${heroDesc}` : '',
  ].filter(Boolean).join(', ');
  const common = {
    prompt, negative_prompt: ['text, letters, watermark, signature, photo, realistic, dark, scary, extra limbs, blurry', LOCAL_STYLE_AVOID[style]].filter(Boolean).join(', '),
    steps: 28, cfg_scale: 6, width: 1024, height: 576, sampler_name: 'DPM++ 2M', batch_size: 1,
  };
  // Avec une photo modèle, on part d'elle (sans la déformer) mais on redessine presque tout : sinon on obtient une photo filtrée.
  if (mode === 'create' && photo) return callLocal('/sdapi/v1/img2img', { ...common, init_images: [photo.data], resize_mode: 2, denoising_strength: 0.8 });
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
  const body = {
    contents: [{ parts: [{ text: buildPrompt(ctx) }, ...inputImages({ ...ctx, pngBase64 }).map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } }))] }],
    generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '16:9' } },
  };
  const ask = (model) => fetch(`${BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  let res = await ask(MODEL);
  if (res.status === 404 && MODEL !== MODEL_FALLBACK) {
    console.error('[ia] modèle indisponible', MODEL, '→', MODEL_FALLBACK);
    res = await ask(MODEL_FALLBACK);
  }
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
  const info = await localInfo(url, true);
  if (info.kind === 'ollama') {
    const parts = [`Ollama répond (${info.models.length} modèle${info.models.length > 1 ? 's' : ''}).`];
    parts.push(info.imageModel ? `Dessins : ${info.imageModel} (expérimental).` : 'Dessins : non (Ollama ne crée plus d\'images sur Linux pour l\'instant).');
    parts.push(info.textModel ? `Relecture du texte : ${info.textModel} (gratuite).` : 'Aucun modèle de texte pour la relecture.');
    return { ok: true, message: parts.join(' ') };
  }
  if (info.kind === 'sd') return { ok: true, message: `Stable Diffusion répond${info.models.length ? ` (${info.models.length} modèle${info.models.length > 1 ? 's' : ''})` : ''}.` };
  if (info.kind === 'other') return { ok: false, message: `L'adresse répond (${info.status}), mais ce n'est ni Ollama ni Stable Diffusion. Si c'est Open WebUI (page de connexion), mettez plutôt l'adresse d'Ollama, souvent http://<serveur>:11434.` };
  return { ok: false, message: 'Aucune réponse à cette adresse depuis BookIt. Vérifiez l\'adresse et le port. Si l\'IA tourne sur ce même serveur, elle doit écouter sur le réseau de la maison et pas seulement sur 127.0.0.1 (pour Ollama : OLLAMA_HOST=0.0.0.0).' };
}

module.exports = { imageProviders, localInfo, ollamaText, testGemini, testLocal, cfg, enabled, providers, remaining, embellish, buildPrompt, STYLES };
