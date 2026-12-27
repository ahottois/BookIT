/* Atelier de dessin de BookIt : au doigt (écran tactile) ou à la souris.
   Deux calques : « traits » (au-dessus) et « couleurs » (en dessous). */
(function () {
  'use strict';

  const W = 1600;
  const H = 880;
  const MAX_HISTORY = 60;

  const PALETTE = [
    '#2f2a26', '#6b4f3a', '#9a9a9a', '#ffffff',
    '#e63946', '#f4a6a6', '#f28c28', '#ffd166',
    '#fff3b0', '#8ac926', '#2a9d8f', '#b7e4c7',
    '#3a86ff', '#a2d2ff', '#7b2cbf', '#cdb4db',
    '#ffafcc', '#d4a373',
  ];

  const TOOLS = {
    crayon: { label: 'Crayon', ico: '✏️', layer: 'lines', width: 5 },
    feutre: { label: 'Feutre', ico: '🖊️', layer: 'lines', width: 12 },
    pinceau: { label: 'Pinceau', ico: '🖌️', layer: 'colors', width: 38 },
    pot: { label: 'Remplir', ico: '🪣', layer: 'colors' },
    formes: { label: 'Formes', ico: '⭐', layer: 'lines' },
    gomme: { label: 'Gomme', ico: '🧽', width: 34 },
  };
  const SIZES = [0.5, 1, 2];

  const SHAPES = {
    rond: '⚪', carre: '⬜', triangle: '🔺', etoile: '⭐', coeur: '❤️', nuage: '☁️',
    soleil: '☀️', maison: '🏠', fleur: '🌼', arbre: '🌳', lune: '🌙', goutte: '💧',
  };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // ----- Formes prêtes à poser (dessinées dans un cadre x, y, w, h) -----
  function shapePath(ctx, kind, x, y, w, hh) {
    const cx = x + w / 2, cy = y + hh / 2;
    ctx.beginPath();
    switch (kind) {
      case 'rond': ctx.ellipse(cx, cy, Math.abs(w / 2), Math.abs(hh / 2), 0, 0, Math.PI * 2); break;
      case 'carre': ctx.roundRect ? ctx.roundRect(x, y, w, hh, Math.min(Math.abs(w), Math.abs(hh)) * 0.08) : ctx.rect(x, y, w, hh); break;
      case 'triangle': ctx.moveTo(cx, y); ctx.lineTo(x + w, y + hh); ctx.lineTo(x, y + hh); ctx.closePath(); break;
      case 'etoile': {
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? 0.42 : 1;
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const px = cx + (Math.cos(a) * r * w) / 2, py = cy + (Math.sin(a) * r * hh) / 2 + hh * 0.05;
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.closePath(); break;
      }
      case 'coeur':
        ctx.moveTo(cx, y + hh * 0.3);
        ctx.bezierCurveTo(cx, y, x, y, x, y + hh * 0.32);
        ctx.bezierCurveTo(x, y + hh * 0.62, cx, y + hh * 0.8, cx, y + hh);
        ctx.bezierCurveTo(cx, y + hh * 0.8, x + w, y + hh * 0.62, x + w, y + hh * 0.32);
        ctx.bezierCurveTo(x + w, y, cx, y, cx, y + hh * 0.3);
        ctx.closePath(); break;
      case 'nuage':
        ctx.moveTo(x + w * 0.2, y + hh * 0.85);
        ctx.bezierCurveTo(x - w * 0.05, y + hh * 0.85, x - w * 0.02, y + hh * 0.45, x + w * 0.2, y + hh * 0.5);
        ctx.bezierCurveTo(x + w * 0.18, y + hh * 0.1, x + w * 0.55, y + hh * 0.05, x + w * 0.6, y + hh * 0.35);
        ctx.bezierCurveTo(x + w * 0.7, y + hh * 0.15, x + w * 1.02, y + hh * 0.25, x + w * 0.88, y + hh * 0.52);
        ctx.bezierCurveTo(x + w * 1.05, y + hh * 0.6, x + w, y + hh * 0.9, x + w * 0.8, y + hh * 0.85);
        ctx.closePath(); break;
      case 'soleil': {
        const r = Math.min(Math.abs(w), Math.abs(hh)) * 0.28;
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        for (let i = 0; i < 12; i++) {
          const a = (i * Math.PI) / 6;
          ctx.moveTo(cx + Math.cos(a) * r * 1.3, cy + Math.sin(a) * r * 1.3);
          ctx.lineTo(cx + Math.cos(a) * r * 1.75, cy + Math.sin(a) * r * 1.75);
        }
        break;
      }
      case 'maison':
        ctx.moveTo(x, y + hh * 0.42); ctx.lineTo(cx, y); ctx.lineTo(x + w, y + hh * 0.42); ctx.closePath();
        ctx.rect(x + w * 0.12, y + hh * 0.42, w * 0.76, hh * 0.58);
        ctx.rect(x + w * 0.42, y + hh * 0.68, w * 0.16, hh * 0.32);
        ctx.rect(x + w * 0.2, y + hh * 0.52, w * 0.14, hh * 0.13);
        ctx.rect(x + w * 0.66, y + hh * 0.52, w * 0.14, hh * 0.13);
        break;
      case 'fleur': {
        const r = Math.min(Math.abs(w), Math.abs(hh)) * 0.16;
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const px = cx + Math.cos(a) * r * 1.6, py = cy + Math.sin(a) * r * 1.6;
          ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, Math.PI * 2);
        }
        ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, Math.PI * 2);
        break;
      }
      case 'arbre':
        ctx.rect(cx - w * 0.08, y + hh * 0.6, w * 0.16, hh * 0.4);
        ctx.moveTo(cx + w * 0.42, y + hh * 0.35);
        ctx.ellipse(cx, y + hh * 0.35, Math.abs(w * 0.42), Math.abs(hh * 0.33), 0, 0, Math.PI * 2);
        break;
      case 'lune':
        ctx.arc(cx, cy, Math.min(Math.abs(w), Math.abs(hh)) / 2, Math.PI * 0.3, Math.PI * 1.7);
        ctx.arc(cx + Math.min(Math.abs(w), Math.abs(hh)) * 0.2, cy, Math.min(Math.abs(w), Math.abs(hh)) * 0.38, Math.PI * 1.55, Math.PI * 0.45, true);
        ctx.closePath(); break;
      case 'goutte':
        ctx.moveTo(cx, y);
        ctx.bezierCurveTo(cx + w * 0.1, y + hh * 0.3, x + w, y + hh * 0.5, x + w, y + hh * 0.68);
        ctx.arc(cx, y + hh * 0.68, Math.abs(w / 2), 0, Math.PI);
        ctx.bezierCurveTo(x, y + hh * 0.5, cx - w * 0.1, y + hh * 0.3, cx, y);
        break;
    }
  }

  // ----- Remplissage : s'arrête sur les traits, puis passe un peu dessous -----
  function floodFill(linesCtx, colorsCtx, sx, sy, hex) {
    sx = Math.floor(sx); sy = Math.floor(sy);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return false;
    const lines = linesCtx.getImageData(0, 0, W, H).data;
    const colorsImg = colorsCtx.getImageData(0, 0, W, H);
    const col = colorsImg.data;
    const start = (sy * W + sx) * 4;
    if (lines[start + 3] > 120) return false; // on a touché un trait
    const sr = col[start], sg = col[start + 1], sb = col[start + 2], sa = col[start + 3];
    const [fr, fg, fb] = hexToRgb(hex);
    if (sa > 250 && Math.abs(sr - fr) + Math.abs(sg - fg) + Math.abs(sb - fb) < 6) return false;
    const TOL = 48;
    const same = (i) => {
      const a = col[i + 3];
      if (sa < 20) return a < 20 || false;
      return Math.abs(col[i] - sr) + Math.abs(col[i + 1] - sg) + Math.abs(col[i + 2] - sb) + Math.abs(a - sa) <= TOL;
    };
    // Les traits sont un peu épaissis pour que la couleur ne fuie pas par un petit trou.
    let wall = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) if (lines[p * 4 + 3] > 120) wall[p] = 1;
    const GAP = 6;
    for (let pass = 0; pass < GAP; pass++) {
      const next = wall.slice();
      for (let p = 0; p < W * H; p++) {
        if (wall[p]) continue;
        const x = p % W;
        if ((x > 0 && wall[p - 1]) || (x < W - 1 && wall[p + 1]) || (p >= W && wall[p - W]) || (p < W * (H - 1) && wall[p + W])) next[p] = 1;
      }
      wall = next;
    }
    if (wall[sy * W + sx]) wall[sy * W + sx] = 0;
    const mask = new Uint8Array(W * H);
    const ok = (p) => !mask[p] && !wall[p] && same(p * 4);
    const stack = [sy * W + sx];
    while (stack.length) {
      const p = stack.pop();
      const x = p % W; const y = (p - x) / W;
      let l = x; while (l > 0 && ok(y * W + l - 1)) l--;
      let r = x; while (r < W - 1 && ok(y * W + r + 1)) r++;
      let upOpen = false, downOpen = false;
      for (let i = l; i <= r; i++) {
        const q = y * W + i;
        if (mask[q]) continue;
        mask[q] = 1;
        if (y > 0) { const u = q - W; if (ok(u)) { if (!upOpen) { stack.push(u); upOpen = true; } } else upOpen = false; }
        if (y < H - 1) { const d = q + W; if (ok(d)) { if (!downOpen) { stack.push(d); downOpen = true; } } else downOpen = false; }
      }
    }
    // Puis la couleur s'étend jusque sous les traits pour éviter un liseré blanc.
    for (let pass = 0; pass < GAP + 3; pass++) {
      const grow = [];
      for (let p = 0; p < W * H; p++) {
        if (mask[p] || !wall[p]) continue;
        const x = p % W;
        if ((x > 0 && mask[p - 1]) || (x < W - 1 && mask[p + 1]) || (p >= W && mask[p - W]) || (p < W * (H - 1) && mask[p + W])) grow.push(p);
      }
      if (!grow.length) break;
      for (const p of grow) mask[p] = 1;
    }
    for (let p = 0; p < W * H; p++) {
      if (!mask[p]) continue;
      const i = p * 4;
      col[i] = fr; col[i + 1] = fg; col[i + 2] = fb; col[i + 3] = 255;
    }
    colorsCtx.putImageData(colorsImg, 0, 0);
    return true;
  }

  function loadImage(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }
  const toBlob = (canvas) => new Promise((r) => canvas.toBlob(r, 'image/png'));

  // ======================================================================
  function open(opts) {
    const { pageId, title, note, heroPageId, onClose, onSaved, startImport, startAI, isHero, heroDesc } = opts;
    // Personnages et décors du livre (le héros en premier), sauf la page en cours.
    const characters = (opts.characters || []).filter((c) => c.id !== pageId && c.hasDrawing);
    const state = {
      tool: 'crayon', color: PALETTE[0], size: 1, layer: 'lines', shape: 'etoile',
      undo: [], redo: [], dirty: new Set(), saving: false, closed: false,
    };

    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    const cv = { colors: mk(), lines: mk(), overlay: mk() };
    const ctx = {
      colors: cv.colors.getContext('2d', { willReadFrequently: true }),
      lines: cv.lines.getContext('2d', { willReadFrequently: true }),
      overlay: cv.overlay.getContext('2d'),
    };
    const box = h('div', { class: 'canvas-box' }, cv.colors, cv.lines, cv.overlay);
    const stage = h('div', { class: 'draw-stage' }, box);
    const status = h('span', { class: 'save-state' }, 'Chargement…');

    const undoBtn = h('button', { class: 'btn-small', onclick: undo, title: 'Annuler' }, '↶ Annuler');
    const redoBtn = h('button', { class: 'btn-small', onclick: redo, title: 'Rétablir' }, '↷ Rétablir');
    const top = h('div', { class: 'draw-top' },
      h('button', { class: 'btn-main btn-small', onclick: close }, '← J\'ai fini'),
      h('div', { class: 'title' }, '🎨 ', title || 'Mon dessin'),
      undoBtn, redoBtn, status);

    // Outils
    const toolBtns = {};
    const tools = h('div', { class: 'draw-tools' }, Object.entries(TOOLS).map(([k, t]) => {
      toolBtns[k] = h('button', { class: 'tool', onclick: () => setTool(k) }, h('span', { class: 'ico' }, t.ico), t.label);
      return toolBtns[k];
    }));

    // Calques, formes, rappel de la page, héros
    const layerBtns = {
      lines: h('button', { class: 'layer-btn', onclick: () => setLayer('lines') }, '✏️ Les traits'),
      colors: h('button', { class: 'layer-btn', onclick: () => setLayer('colors') }, '🎨 Les couleurs'),
    };
    const shapeBtns = {};
    const shapesBox = h('div', {}, h('h4', {}, 'Choisir une forme'), h('div', { class: 'shapes' },
      Object.entries(SHAPES).map(([k, ico]) => {
        shapeBtns[k] = h('button', { class: 'shape-btn', title: k, onclick: () => { state.shape = k; refresh(); } }, ico);
        return shapeBtns[k];
      })),
    h('p', { class: 'muted', style: 'margin:6px 0 0' }, 'Appuyez et faites glisser sur le dessin pour poser la forme.'));
    const side = h('div', { class: 'draw-side' },
      h('div', {}, h('h4', {}, 'Je dessine sur'), layerBtns.lines, h('div', { style: 'height:6px' }), layerBtns.colors,
        h('label', { style: 'font-weight:400;display:flex;gap:8px;align-items:center;margin-top:8px' },
          h('input', { type: 'checkbox', onchange: (e) => cv.colors.classList.toggle('dim', e.target.checked) }), 'Pâlir les couleurs')),
      shapesBox);
    if (note) side.append(h('div', {}, h('h4', {}, 'Sur cette page'), h('div', { class: 'page-note' }, note)));
    if (characters.length) {
      side.append(h('div', {}, h('h4', {}, 'Mes personnages et décors'),
        h('p', { class: 'muted', style: 'margin:0 0 6px' }, 'Touchez-en un pour le poser sur la page.'),
        h('div', { class: 'char-list' }, characters.map((c) => h('button', { class: 'char-btn', onclick: () => startPlacing(c) },
          h('div', { class: 'thumb' },
            h('img', { src: `/api/pages/${c.id}/drawing/colors?t=${c.t || ''}`, alt: '', onerror: (e) => e.target.remove() }),
            h('img', { src: `/api/pages/${c.id}/drawing/lines?t=${c.t || ''}`, alt: '', onerror: (e) => e.target.remove() })),
          h('span', {}, c.name))))));
    }

    // Couleurs et tailles
    const swatchBtns = PALETTE.map((c) => h('button', { class: 'swatch', style: `background:${c}`, title: c, onclick: () => { state.color = c; refresh(); } }));
    const custom = h('input', { type: 'color', class: 'custom-color', title: 'Autre couleur', value: '#e07a5f', oninput: (e) => { state.color = e.target.value; refresh(); } });
    const sizeBtns = SIZES.map((s, i) => h('button', { class: 'size', title: ['Fin', 'Moyen', 'Épais'][i], onclick: () => { state.size = s; refresh(); } },
      h('i', { style: `width:${8 + i * 10}px;height:${8 + i * 10}px` })));
    const bottom = h('div', { class: 'draw-bottom' }, h('div', { class: 'sizes' }, sizeBtns), h('div', { class: 'swatches' }, swatchBtns, custom));

    const root = h('div', { class: 'draw' }, top, h('div', { class: 'draw-main' }, tools, stage, side), bottom);
    document.body.append(root);
    document.body.style.overflow = 'hidden';

    function fit() {
      const r = stage.getBoundingClientRect();
      const s = Math.min((r.width - 28) / W, (r.height - 28) / H);
      box.style.width = `${Math.floor(W * s)}px`;
      box.style.height = `${Math.floor(H * s)}px`;
    }
    window.addEventListener('resize', fit);
    fit();

    function setTool(k) {
      state.tool = k;
      if (TOOLS[k].layer) state.layer = TOOLS[k].layer;
      refresh();
    }
    function setLayer(l) {
      state.layer = l;
      if (TOOLS[state.tool].layer && TOOLS[state.tool].layer !== l) state.tool = l === 'lines' ? 'crayon' : 'pinceau';
      refresh();
    }
    function refresh() {
      for (const [k, b] of Object.entries(toolBtns)) b.classList.toggle('on', k === state.tool);
      for (const [k, b] of Object.entries(layerBtns)) b.classList.toggle('on', k === state.layer);
      for (const [k, b] of Object.entries(shapeBtns)) b.classList.toggle('on', k === state.shape);
      swatchBtns.forEach((b, i) => b.classList.toggle('on', PALETTE[i] === state.color));
      sizeBtns.forEach((b, i) => b.classList.toggle('on', SIZES[i] === state.size));
      shapesBox.style.display = state.tool === 'formes' ? '' : 'none';
      undoBtn.disabled = !state.undo.length;
      redoBtn.disabled = !state.redo.length;
      box.style.cursor = state.tool === 'pot' ? 'cell' : 'crosshair';
    }

    // ----- Historique (Annuler / Rétablir) -----
    async function snapshot(layer) {
      const blob = await toBlob(cv[layer]);
      return { layer, blob };
    }
    async function pushUndo(entryPromise) {
      const entry = await entryPromise;
      state.undo.push(entry);
      if (state.undo.length > MAX_HISTORY) state.undo.shift();
      state.redo = [];
      refresh();
    }
    async function restore(entry) {
      const img = await createImageBitmap(entry.blob);
      ctx[entry.layer].globalCompositeOperation = 'source-over';
      ctx[entry.layer].clearRect(0, 0, W, H);
      ctx[entry.layer].drawImage(img, 0, 0);
      markDirty(entry.layer);
    }
    async function undo() {
      const e = state.undo.pop(); if (!e) return;
      state.redo.push(await snapshot(e.layer));
      await restore(e); refresh();
    }
    async function redo() {
      const e = state.redo.pop(); if (!e) return;
      state.undo.push(await snapshot(e.layer));
      await restore(e); refresh();
    }

    // ----- Sauvegarde automatique -----
    let saveTimer = null;
    function markDirty(layer) {
      state.dirty.add(layer);
      status.textContent = 'Modifié…'; status.classList.remove('ok');
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 1500);
    }
    async function save() {
      clearTimeout(saveTimer);
      if (state.saving) { saveTimer = setTimeout(save, 500); return; }
      if (!state.dirty.size) return;
      state.saving = true;
      const layers = [...state.dirty]; state.dirty.clear();
      status.textContent = 'Enregistrement…';
      try {
        for (const layer of layers) {
          const blob = await toBlob(cv[layer]);
          const res = await fetch(`/api/pages/${pageId}/drawing/${layer}`, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: blob });
          if (!res.ok) throw new Error(res.status);
        }
        status.textContent = 'Enregistré'; status.classList.add('ok');
        if (onSaved) onSaved();
      } catch (e) {
        layers.forEach((l) => state.dirty.add(l));
        status.textContent = '⚠ Pas enregistré, nouvel essai…'; status.classList.remove('ok');
        saveTimer = setTimeout(save, 4000);
      } finally { state.saving = false; }
    }

    // ----- Personnages réutilisables -----
    async function compositeOf(id, maxW) {
      const c = mk(); const x = c.getContext('2d', { willReadFrequently: true });
      x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
      for (const layer of ['colors', 'lines']) {
        const img = await loadImage(`/api/pages/${id}/drawing/${layer}?t=${Date.now()}`);
        if (img) x.drawImage(img, 0, 0, W, H);
      }
      if (!maxW || maxW >= W) return c;
      const r = document.createElement('canvas'); r.width = maxW; r.height = Math.round((H * maxW) / W);
      r.getContext('2d').drawImage(c, 0, 0, r.width, r.height);
      return r;
    }
    // Retire le fond clair autour du personnage (remplissage depuis les bords) puis recadre.
    function cutOut(c) {
      const x = c.getContext('2d', { willReadFrequently: true });
      const img = x.getImageData(0, 0, c.width, c.height); const d = img.data; const w = c.width, hh = c.height;
      const light = (p) => { const i = p * 4; return d[i] > 225 && d[i + 1] > 220 && d[i + 2] > 210 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 40; };
      const seen = new Uint8Array(w * hh); const stack = [];
      for (let xx = 0; xx < w; xx++) { stack.push(xx, (hh - 1) * w + xx); }
      for (let y = 0; y < hh; y++) { stack.push(y * w, y * w + w - 1); }
      while (stack.length) {
        const p = stack.pop();
        if (seen[p] || !light(p)) continue;
        seen[p] = 1; d[p * 4 + 3] = 0;
        const xx = p % w;
        if (xx > 0) stack.push(p - 1); if (xx < w - 1) stack.push(p + 1);
        if (p >= w) stack.push(p - w); if (p < w * (hh - 1)) stack.push(p + w);
      }
      let x0 = w, y0 = hh, x1 = -1, y1 = -1;
      for (let p = 0; p < w * hh; p++) if (d[p * 4 + 3] > 0) { const xx = p % w, y = (p - xx) / w; if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) return null;
      x.putImageData(img, 0, 0);
      const out = document.createElement('canvas'); out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
      out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
      return out;
    }
    let placing = null;
    const placeBar = h('div', { class: 'place-bar', style: 'display:none' },
      h('button', { onclick: () => scalePlace(1 / 1.15) }, '➖ Plus petit'),
      h('button', { onclick: () => scalePlace(1.15) }, '➕ Plus grand'),
      h('button', { onclick: () => { if (placing) { placing.flip = !placing.flip; drawPlacing(); } } }, '↔️ Retourner'),
      h('button', { class: 'btn-main', onclick: commitPlace }, '✔️ Poser ici'),
      h('button', { class: 'btn-ghost', onclick: cancelPlace }, 'Annuler'));
    stage.append(placeBar);
    async function startPlacing(c) {
      flash(`Préparation de ${c.name}…`);
      const cut = cutOut(await compositeOf(c.id));
      if (!cut) { alertBox('Ce dessin est vide.'); return; }
      const s = Math.min((H * 0.6) / cut.height, (W * 0.5) / cut.width);
      placing = { img: cut, x: W / 2, y: H / 2, s, flip: false, drag: null };
      placeBar.style.display = '';
      flash('Faites glisser pour placer, puis « Poser ici ».');
      drawPlacing();
    }
    function drawPlacing() {
      const o = ctx.overlay; o.clearRect(0, 0, W, H);
      if (!placing) return;
      const { img, x, y, s, flip } = placing; const w = img.width * s, hh = img.height * s;
      o.save(); o.translate(x, y); if (flip) o.scale(-1, 1);
      o.drawImage(img, -w / 2, -hh / 2, w, hh); o.restore();
      o.save(); o.setLineDash([12, 10]); o.strokeStyle = '#e07a5f'; o.lineWidth = 3; o.strokeRect(x - w / 2, y - hh / 2, w, hh); o.restore();
    }
    function scalePlace(f) { if (!placing) return; placing.s = Math.max(0.05, Math.min(5, placing.s * f)); drawPlacing(); }
    async function commitPlace() {
      if (!placing) return;
      await pushUndo(snapshot('colors'));
      const { img, x, y, s, flip } = placing; const w = img.width * s, hh = img.height * s;
      const c = ctx.colors; c.save(); c.translate(x, y); if (flip) c.scale(-1, 1); c.drawImage(img, -w / 2, -hh / 2, w, hh); c.restore();
      cancelPlace(); markDirty('colors');
      flash('Posé ! Vous pouvez dessiner autour, ou en poser un autre.');
    }
    function cancelPlace() { placing = null; placeBar.style.display = 'none'; ctx.overlay.clearRect(0, 0, W, H); }

    // ----- Dessin au doigt ou à la souris -----
    const toCanvas = (e) => {
      const r = cv.overlay.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
    };
    let stroke = null;

    function strokePath(c, pts) {
      c.beginPath();
      if (pts.length < 3) {
        c.moveTo(pts[0].x, pts[0].y);
        c.lineTo(pts[pts.length - 1].x + 0.01, pts[pts.length - 1].y);
      } else {
        c.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
          c.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        const last = pts[pts.length - 1];
        c.lineTo(last.x, last.y);
      }
      c.stroke();
    }
    function styleFor(c, tool) {
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = state.color;
      c.lineWidth = (TOOLS[tool].width || 6) * state.size;
    }

    function down(e) {
      if (stroke || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      cv.overlay.setPointerCapture(e.pointerId);
      const p = toCanvas(e);
      if (placing) { placing.drag = { id: e.pointerId, dx: placing.x - p.x, dy: placing.y - p.y }; return; }
      const tool = state.tool;
      const layer = tool === 'gomme' ? state.layer : (TOOLS[tool].layer || state.layer);
      if (tool === 'pot') {
        const before = snapshot('colors');
        if (floodFill(ctx.lines, ctx.colors, p.x, p.y, state.color)) { pushUndo(before); markDirty('colors'); }
        return;
      }
      stroke = { id: e.pointerId, tool, layer, pts: [p], raw: p, start: p, before: snapshot(layer) };
      if (tool === 'gomme') {
        const c = ctx[layer];
        c.save(); c.globalCompositeOperation = 'destination-out';
        c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = TOOLS.gomme.width * state.size;
        c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + 0.01, p.y); c.stroke(); c.restore();
      } else if (tool !== 'formes') {
        drawPreview();
      }
    }
    function move(e) {
      if (placing && placing.drag && placing.drag.id === e.pointerId) {
        const p = toCanvas(e); placing.x = p.x + placing.drag.dx; placing.y = p.y + placing.drag.dy;
        requestAnimationFrame(drawPlacing); return;
      }
      if (!stroke || e.pointerId !== stroke.id) return;
      e.preventDefault();
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of (evs.length ? evs : [e])) {
        const p = toCanvas(ev);
        if (stroke.tool === 'formes') { stroke.raw = p; continue; }
        // Lissage : le pinceau suit le doigt avec un léger retard.
        const last = stroke.pts[stroke.pts.length - 1];
        const k = stroke.tool === 'crayon' ? 0.55 : 0.45;
        const q = { x: last.x + (p.x - last.x) * k, y: last.y + (p.y - last.y) * k };
        if (Math.hypot(q.x - last.x, q.y - last.y) < 1.2) continue;
        if (stroke.tool === 'gomme') {
          const c = ctx[stroke.layer];
          c.save(); c.globalCompositeOperation = 'destination-out';
          c.lineCap = 'round'; c.lineWidth = TOOLS.gomme.width * state.size;
          c.beginPath(); c.moveTo(last.x, last.y); c.lineTo(q.x, q.y); c.stroke(); c.restore();
        }
        stroke.pts.push(q);
        stroke.raw = p;
      }
      requestAnimationFrame(drawPreview);
    }
    function drawPreview() {
      const o = ctx.overlay;
      o.clearRect(0, 0, W, H);
      if (!stroke || stroke.tool === 'gomme') return;
      if (stroke.tool === 'formes') {
        const { start, raw } = stroke;
        o.save(); styleFor(o, 'feutre'); o.lineWidth = 6 * state.size;
        shapePath(o, state.shape, Math.min(start.x, raw.x), Math.min(start.y, raw.y), Math.abs(raw.x - start.x), Math.abs(raw.y - start.y));
        o.stroke(); o.restore();
        return;
      }
      o.save(); styleFor(o, stroke.tool);
      strokePath(o, stroke.pts.concat([stroke.raw]));
      o.restore();
    }
    function up(e) {
      if (placing && placing.drag && placing.drag.id === e.pointerId) { placing.drag = null; return; }
      if (!stroke || e.pointerId !== stroke.id) return;
      const s = stroke; stroke = null;
      ctx.overlay.clearRect(0, 0, W, H);
      const c = ctx[s.layer];
      if (s.tool === 'formes') {
        const w = Math.abs(s.raw.x - s.start.x), hh = Math.abs(s.raw.y - s.start.y);
        if (w < 8 || hh < 8) return; // simple toucher : rien à poser
        c.save(); styleFor(c, 'feutre'); c.lineWidth = 6 * state.size;
        shapePath(c, state.shape, Math.min(s.start.x, s.raw.x), Math.min(s.start.y, s.raw.y), w, hh);
        c.stroke(); c.restore();
      } else if (s.tool !== 'gomme') {
        c.save(); styleFor(c, s.tool); strokePath(c, s.pts.concat([s.raw])); c.restore();
      }
      pushUndo(s.before);
      markDirty(s.layer);
    }
    cv.overlay.addEventListener('pointerdown', down);
    cv.overlay.addEventListener('pointermove', move);
    cv.overlay.addEventListener('pointerup', up);
    cv.overlay.addEventListener('pointercancel', up);
    cv.overlay.addEventListener('contextmenu', (e) => e.preventDefault());

    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    }
    document.addEventListener('keydown', onKey);
    const beforeUnload = (e) => { if (state.dirty.size || state.saving) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', beforeUnload);

    async function close() {
      if (state.closed) return;
      status.textContent = 'Enregistrement…';
      await save();
      while (state.saving || state.dirty.size) { await new Promise((r) => setTimeout(r, 200)); if (!state.saving && state.dirty.size) await save(); }
      state.closed = true;
      window.removeEventListener('resize', fit);
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      root.remove();
      if (onClose) onClose();
    }

    // ----- Fenêtre (modale) simple -----
    function modal(...content) {
      const bg = h('div', { class: 'modal-bg' });
      const card = h('div', { class: 'modal' }, ...content);
      bg.append(card);
      root.append(bg);
      return { close: () => bg.remove(), card };
    }

    // ----- Importer une photo ou un scan d'un dessin -----
    const fileInput = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: onFile });
    root.append(fileInput);

    // Image ajustée à la page, fond blanc, éclairage égalisé (le papier devient bien blanc).
    function prepareImport(bitmap) {
      const s = Math.min(W / bitmap.width, H / bitmap.height);
      const dw = Math.max(1, Math.round(bitmap.width * s)), dh = Math.max(1, Math.round(bitmap.height * s));
      // 1. La photo seule, à sa taille finale.
      const ph = document.createElement('canvas'); ph.width = dw; ph.height = dh;
      const px = ph.getContext('2d', { willReadFrequently: true });
      px.drawImage(bitmap, 0, 0, dw, dh);
      // 2. Couleur du papier estimée sur une image très réduite, en gardant le plus clair du voisinage (on retire l'encre).
      const SW = 48, SH = Math.max(8, Math.round((48 * dh) / dw));
      const small = document.createElement('canvas'); small.width = SW; small.height = SH;
      const sx = small.getContext('2d', { willReadFrequently: true }); sx.imageSmoothingQuality = 'high'; sx.drawImage(ph, 0, 0, SW, SH);
      const sd = sx.getImageData(0, 0, SW, SH); const bright = new Uint8ClampedArray(sd.data);
      for (let y = 0; y < SH; y++) for (let xx = 0; xx < SW; xx++) for (let ch = 0; ch < 3; ch++) {
        let m = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const yy = Math.min(SH - 1, Math.max(0, y + dy)), x2 = Math.min(SW - 1, Math.max(0, xx + dx));
          m = Math.max(m, sd.data[(yy * SW + x2) * 4 + ch]);
        }
        bright[(y * SW + xx) * 4 + ch] = m;
      }
      sd.data.set(bright); sx.putImageData(sd, 0, 0);
      const bgc = document.createElement('canvas'); bgc.width = dw; bgc.height = dh;
      const bx = bgc.getContext('2d', { willReadFrequently: true }); bx.imageSmoothingQuality = 'high'; bx.drawImage(small, 0, 0, dw, dh);
      // 3. Égalisation : le papier devient blanc partout, même avec une ombre.
      const img = px.getImageData(0, 0, dw, dh), bgd = bx.getImageData(0, 0, dw, dh).data, d = img.data;
      for (let i = 0; i < d.length; i += 4) for (let ch = 0; ch < 3; ch++) d[i + ch] = Math.min(255, (d[i + ch] / Math.max(40, bgd[i + ch])) * 255);
      px.putImageData(img, 0, 0);
      // 4. Placée au centre d'une page blanche.
      const c = mk(); const x = c.getContext('2d', { willReadFrequently: true });
      x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
      x.drawImage(ph, Math.round((W - dw) / 2), Math.round((H - dh) / 2));
      return x.getImageData(0, 0, W, H);
    }
    function toLines(img) {
      const out = new ImageData(W, H), d = img.data, o = out.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
        const a = Math.max(0, Math.min(255, ((200 - g) / 110) * 255)); // sombre = trait
        o[i] = 47; o[i + 1] = 42; o[i + 2] = 38; o[i + 3] = a;
      }
      return out;
    }
    function toColors(img) {
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
        // Le papier (presque blanc) devient transparent.
        d[i + 3] = g > 238 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 18 ? 0 : 255;
      }
      return img;
    }
    async function onFile() {
      const file = fileInput.files[0]; fileInput.value = '';
      if (!file) return;
      let bitmap;
      try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
      catch { alertBox('Cette image ne peut pas être ouverte. Essayez une photo en JPG ou PNG.'); return; }
      const prepared = prepareImport(bitmap);
      const prev = (imgData) => { const c = mk(); c.className = 'modal-preview'; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); const t = mk(); t.getContext('2d').putImageData(imgData, 0, 0); x.drawImage(t, 0, 0); return c; };
      const linesData = toLines(prepared);
      const colorsData = toColors(new ImageData(new Uint8ClampedArray(prepared.data), W, H));
      const m = modal(
        h('h2', {}, '📷 Comment garder votre dessin ?'),
        h('div', { class: 'modal-choices' },
          h('button', { class: 'modal-choice', onclick: () => { apply('lines'); m.close(); } },
            prev(linesData), h('b', {}, 'Seulement les traits'), h('span', {}, 'Idéal pour un dessin au crayon : vous pourrez le colorier ici.')),
          h('button', { class: 'modal-choice', onclick: () => { apply('colors'); m.close(); } },
            prev(colorsData), h('b', {}, 'Le dessin en couleurs'), h('span', {}, 'Pour un dessin déjà colorié : il est gardé tel quel, papier blanchi.'))),
        h('button', { class: 'btn-ghost', onclick: () => m.close() }, 'Annuler'));
      async function apply(mode) {
        await pushUndo(snapshot('lines')); await pushUndo(snapshot('colors'));
        const t = mk();
        if (mode === 'lines') {
          t.getContext('2d').putImageData(linesData, 0, 0);
          ctx.lines.clearRect(0, 0, W, H); ctx.lines.drawImage(t, 0, 0);
          setLayer('colors'); setTool('pinceau');
        } else {
          t.getContext('2d').putImageData(colorsData, 0, 0);
          ctx.colors.clearRect(0, 0, W, H); ctx.colors.drawImage(t, 0, 0);
          ctx.lines.clearRect(0, 0, W, H);
        }
        markDirty('lines'); markDirty('colors');
        flash('Dessin importé ! Vous pouvez le retoucher, ou revenir en arrière avec « Annuler ».');
      }
    }
    function alertBox(msg) { const m = modal(h('p', {}, msg), h('button', { class: 'btn-main', onclick: () => m.close() }, 'D\'accord')); }
    function flash(msg) { status.textContent = msg; status.classList.add('ok'); }

    // ----- Embellir avec l'IA -----
    function flatten() {
      const c = mk(); const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
      x.drawImage(cv.colors, 0, 0); x.drawImage(cv.lines, 0, 0);
      return c;
    }
    function isEmpty() {
      for (const l of ['lines', 'colors']) {
        const d = ctx[l].getImageData(0, 0, W, H).data;
        for (let i = 3; i < d.length; i += 64) if (d[i] > 0) return false;
      }
      return true;
    }
    let aiProviders = [], httpsPort = null;
    const STYLE_CHOICES = [
      { id: 'garder', label: '🖼️ Garder mon style', hint: 'Rien ne change dans la façon de dessiner', modes: ['edit'] },
      { id: 'aquarelle', label: '🎨 Aquarelle douce', hint: 'Peinture à l\'eau, tons pâles, sans contours', img: 'styles/aquarelle.webp' },
      { id: 'crayons', label: '🖍️ Crayons de couleur', hint: 'Coups de crayon bien visibles, couleurs vives', img: 'styles/crayons.webp' },
      { id: 'papier', label: '✂️ Papier découpé', hint: 'Grandes formes simples collées, avec leurs ombres', img: 'styles/papier.webp' },
      { id: 'fidele', label: '✏️ Fidèle à mon trait', hint: 'Votre dessin, juste un peu plus net', modes: ['embellish', 'edit'] },
    ];
    const styleFits = (s, mode) => !s.modes || s.modes.includes(mode);
    const MODES = {
      embellish: { label: '✨ Embellir mon dessin', btn: '✨ Embellir', needsImage: true },
      edit: { label: '✍️ Modifier avec mes mots', btn: '✍️ Modifier', needsImage: true, ask: 'Que faut-il changer ?' },
      create: { label: '🪄 Créer une image avec des mots', btn: '🪄 Créer', needsImage: false, ask: 'Décrivez l\'image que vous voulez' },
    };
    const IDEAS = {
      edit: isHero
        ? ['Ajoute-lui une écharpe rouge', 'Fais-le sourire', 'Donne-lui de grands yeux brillants', 'Mets-le dans une forêt', 'Enlève le fond']
        : ['Ajoute un soleil dans le ciel', 'Mets plus de couleurs', 'Fais que ce soit la nuit', 'Ajoute des fleurs dans l\'herbe'],
      create: isHero
        ? ['Un petit hérisson tout rond avec une écharpe rouge', 'Une petite fille aux cheveux bouclés avec un ciré jaune', 'Un ours en peluche qui porte un sac à dos']
        : ['Le héros regarde les étoiles depuis sa fenêtre', 'Une forêt douce au coucher du soleil', 'Le héros et ses amis font un pique-nique'],
    };
    async function embellish(startMode) {
      const empty = isEmpty();
      let mode = startMode || (empty ? 'create' : 'embellish');
      if (empty && MODES[mode].needsImage) mode = 'create';
      let style = 'aquarelle';
      let provider = aiProviders[0];
      const PROVIDERS = { local: ['🏠 Gratuit', 'IA de la maison, plus lente'], gemini: ['☁️ Payant', 'Google Gemini, environ 5 centimes, meilleur résultat'] };
      const provBtns = aiProviders.map((k) => h('button', { class: `chip${k === provider ? ' on' : ''}`, onclick: () => { provider = k; provBtns.forEach((b, i) => b.classList.toggle('on', aiProviders[i] === k)); drawPhoto(); } }, h('b', {}, PROVIDERS[k][0]), ' · ', PROVIDERS[k][1]));
      // Qui doit apparaître ? Le héros est choisi d'office sur les pages du livre.
      const chosen = new Set(isHero ? [] : characters.filter((c) => c.kind === 'hero').map((c) => c.id));
      const refBtns = characters.map((c) => h('button', { class: `chip${chosen.has(c.id) ? ' on' : ''}`, onclick: (e) => {
        if (chosen.has(c.id)) chosen.delete(c.id); else if (chosen.size < 4) chosen.add(c.id);
        e.currentTarget.classList.toggle('on', chosen.has(c.id));
      } }, c.kind === 'hero' ? '⭐ ' : '', c.name));
      const original = flatten();
      original.className = 'modal-preview';
      const originalBox = h('div', {}, h('b', {}, 'Votre dessin'), original);
      const result = h('div', { class: 'modal-preview ai-wait' }, 'La proposition apparaîtra ici');
      const info = h('p', { class: 'muted', style: 'margin:8px 0 0' }, '');
      // Un petit exemple par style, pour choisir avant de payer. Les styles qui gardent le trait montrent le dessin lui-même.
      const ownDrawing = empty ? '' : original.toDataURL('image/png');
      const styleBtns = STYLE_CHOICES.map((s) => h('button', { class: 'style-card', onclick: () => { style = s.id; drawStyles(); } },
        h('img', { src: s.img || ownDrawing, alt: '' }), h('b', {}, s.label), h('span', {}, s.hint)));
      function drawStyles() {
        styleBtns.forEach((b, i) => {
          b.classList.toggle('on', STYLE_CHOICES[i].id === style);
          b.setAttribute('aria-pressed', String(STYLE_CHOICES[i].id === style));
          b.style.display = styleFits(STYLE_CHOICES[i], mode) ? '' : 'none';
        });
      }
      const resultTitle = h('b', {}, 'Proposition de l\'IA');
      const prompt = h('textarea', { rows: 2, placeholder: '', style: 'font-size:1.05rem' });
      if (mode === 'create' && isHero && heroDesc) prompt.value = heroDesc;
      else if (mode === 'create' && !isHero && note) prompt.value = note;
      const ideas = h('div', { class: 'chips' });
      const askLabel = h('b', {});
      const askBox = h('div', {}, askLabel, prompt, ideas);
      // Photo modèle (mode « créer ») : elle ne sert qu'au visage et à la corpulence. Ni posée sur la page, ni enregistrée.
      let photo = null; // { image, face } : ce qui part à l'IA (seulement la personne choisie)
      let photoSource = null; // la photo entière, pour changer de personne sans la reprendre
      const photoInput = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: onPhoto });
      const phoneInput = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none', onchange: onPhoto });
      const photoSlot = h('div', { class: 'photo-model' });
      const photoBox = h('div', {}, h('b', {}, 'Une photo comme modèle ? '),
        h('span', { class: 'muted' }, 'Facultatif. L\'IA en reprend seulement le visage et la corpulence ; la tenue, la pose et le décor viennent de votre description.'),
        photoInput, phoneInput, photoSlot);
      function drawPhoto() {
        const chip = (label, onclick) => h('button', { class: 'chip', onclick }, label);
        const take = chip(photo ? '📸 Reprendre une photo' : '📸 Prendre une photo', takePhoto);
        const pick = chip(photo ? '🖼️ Choisir une autre photo' : '🖼️ Choisir une photo', () => photoInput.click());
        photoSlot.replaceChildren(...(photo
          ? [h('img', { src: photo.image, alt: 'Photo modèle' }), chip('👆 Changer de personne', choosePerson), take, pick, chip('✖️ Retirer', () => { photo = null; photoSource = null; drawPhoto(); })]
          : [take, pick]));
        if (photo) {
          photoSlot.append(h('p', { class: 'muted' }, provider === 'gemini'
            ? '☁️ Cette image sera envoyée à Google (Gemini) pour créer le dessin. BookIt ne l\'enregistre pas.'
            : '🏠 La photo reste dans la maison. BookIt ne l\'enregistre pas.'));
        }
      }
      // Recopie une partie de l'image, réduite : envoi plus rapide, et les infos cachées de la photo (lieu, date) disparaissent.
      function copyPart(src, x, y, w, hh, max) {
        const s = Math.min(1, max / Math.max(w, hh));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(hh * s));
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(src, x, y, w, hh, 0, 0, c.width, c.height);
        return c;
      }
      async function onPhoto(e) {
        const file = e.target.files[0]; e.target.value = '';
        if (!file) return;
        try {
          const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
          photoSource = copyPart(bitmap, 0, 0, bitmap.width, bitmap.height, 2600);
        } catch { info.textContent = '😕 Cette photo ne peut pas être ouverte. Essayez une photo en JPG ou PNG.'; return; }
        info.textContent = '';
        choosePerson();
      }
      // Qui sert de modèle ? On touche le visage ; seul le cadre autour de cette personne est envoyé.
      function choosePerson() {
        const src = photoSource, PW = src.width, PH = src.height;
        let face = null, size = 0.85; // size : hauteur du cadre, en part de la photo
        const view = copyPart(src, 0, 0, PW, PH, 1100);
        const frame = h('div', { class: 'pick-frame', style: 'display:none' }, h('i', {}));
        const zone = h('div', { class: 'pick-zone' }, view, frame);
        const box = () => { // cadre tout en hauteur, visage vers le haut pour garder la silhouette
          const fh = size * PH, fw = fh * 0.6;
          const x0 = Math.max(0, face.x - fw / 2), y0 = Math.max(0, face.y - fh * 0.2);
          return { x: x0, y: y0, w: Math.min(PW, face.x + fw / 2) - x0, h: Math.min(PH, face.y + fh * 0.8) - y0 };
        };
        function drawFrame() {
          frame.style.display = face ? '' : 'none';
          sizeRow.style.visibility = face ? 'visible' : 'hidden';
          okBtn.disabled = !face;
          if (!face) return;
          const b = box();
          Object.assign(frame.style, { left: `${(b.x / PW) * 100}%`, top: `${(b.y / PH) * 100}%`, width: `${(b.w / PW) * 100}%`, height: `${(b.h / PH) * 100}%` });
          Object.assign(frame.firstChild.style, { left: `${((face.x - b.x) / b.w) * 100}%`, top: `${((face.y - b.y) / b.h) * 100}%` });
        }
        const resize = (f) => { size = Math.max(0.15, Math.min(1.25, size * f)); drawFrame(); };
        const sizeRow = h('div', { class: 'chips' },
          h('button', { class: 'chip', onclick: () => resize(1 / 1.2) }, '➖ Cadre plus petit'),
          h('button', { class: 'chip', onclick: () => resize(1.2) }, '➕ Cadre plus grand'));
        const okBtn = h('button', { class: 'btn-main', onclick: () => {
          const b = box();
          done(copyPart(src, b.x, b.y, b.w, b.h, 1280), { x: Math.round(((face.x - b.x) / b.w) * 100), y: Math.round(((face.y - b.y) / b.h) * 100) });
        } }, '👍 C\'est cette personne');
        function done(c, at) { photo = { image: c.toDataURL('image/jpeg', 0.92), face: at }; drawPhoto(); pm.close(); }
        let dragging = false;
        const point = (e) => {
          const r = view.getBoundingClientRect();
          face = { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * PW, y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * PH };
          drawFrame();
        };
        zone.addEventListener('pointerdown', (e) => { e.preventDefault(); dragging = true; zone.setPointerCapture(e.pointerId); point(e); });
        zone.addEventListener('pointermove', (e) => { if (dragging) point(e); });
        for (const ev of ['pointerup', 'pointercancel']) zone.addEventListener(ev, () => { dragging = false; });
        const pm = modal(
          h('h2', {}, '👆 Qui sert de modèle ?'),
          h('p', { class: 'muted' }, 'Touchez son visage. Le cadre doit contenir toute la personne, et le moins possible des autres. Seul le cadre est utilisé.'),
          zone, sizeRow,
          h('div', { class: 'nav-row' },
            h('button', { class: 'btn-ghost', onclick: () => pm.close() }, 'Annuler'),
            h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' },
              h('button', { class: 'btn-ghost', onclick: () => done(copyPart(src, 0, 0, PW, PH, 1280), null) }, '🧍 Il n\'y a qu\'une personne'), okBtn)));
        drawFrame();
      }
      // Prendre la photo avec la caméra du PC ou de la tablette (le navigateur l'exige en https), ou l'appareil photo du téléphone.
      function takePhoto() {
        const canCam = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
        if (!canCam && /Android|iPhone|iPad/i.test(navigator.userAgent)) { phoneInput.click(); return; }
        const body = h('div', {});
        let stream = null, closed = false, cams = [], camIdx = -1;
        const stop = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
        const pm = modal(h('h2', {}, '📸 Prendre une photo'), body);
        const end = () => { closed = true; stop(); window.removeEventListener('hashchange', end); pm.close(); };
        window.addEventListener('hashchange', end);
        const row = (...btns) => h('div', { class: 'nav-row' }, h('button', { class: 'btn-ghost', onclick: end }, 'Annuler'), h('div', { style: 'display:flex;gap:10px' }, btns));
        if (!canCam) {
          body.append(h('p', {}, 'Le navigateur n\'autorise la caméra que sur l\'adresse sécurisée de BookIt, qui commence par « https ».'),
            httpsPort ? h('p', {}, h('a', { class: 'btn btn-main', href: `https://${location.hostname}:${httpsPort}/${location.hash}` }, 'Ouvrir BookIt en https')) : '',
            h('p', { class: 'muted' }, 'Vous pouvez aussi prendre la photo avec un téléphone, la copier sur ce PC, puis toucher « Choisir une photo ».'), row());
          return;
        }
        start();
        async function start() {
          stop();
          body.replaceChildren(h('p', {}, 'Le navigateur va peut-être demander d\'autoriser la caméra : acceptez.'), row());
          let s;
          try {
            s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1920 }, height: { ideal: 1080 }, ...(camIdx >= 0 ? { deviceId: { exact: cams[camIdx].deviceId } } : { facingMode: 'environment' }) } });
          } catch (e) {
            if (!closed) body.replaceChildren(h('p', {}, e.name === 'NotAllowedError' ? 'Le navigateur a refusé la caméra. Autorisez-la avec la petite icône à gauche de l\'adresse, puis réessayez.' : 'La caméra ne répond pas. Vérifiez qu\'elle est branchée et qu\'aucun autre programme ne l\'utilise.'), row(h('button', { class: 'btn-main', onclick: start }, '🔄 Réessayer')));
            return;
          }
          if (closed) { s.getTracks().forEach((t) => t.stop()); return; }
          stream = s;
          const video = h('video', { class: 'cam-view' });
          video.muted = true; video.playsInline = true; video.srcObject = s;
          await video.play().catch(() => {});
          cams = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput');
          if (closed) return;
          const id = (s.getVideoTracks()[0].getSettings() || {}).deviceId;
          body.replaceChildren(h('p', { class: 'muted' }, 'Cadrez la personne de la tête aux pieds si possible, avec le visage bien éclairé.'), video, row(
            cams.length > 1 ? h('button', { class: 'btn-ghost', onclick: () => { camIdx = (Math.max(0, cams.findIndex((c) => c.deviceId === id)) + 1) % cams.length; start(); } }, '🔄 Autre caméra') : null,
            h('button', { class: 'btn-main', onclick: () => {
              if (!video.videoWidth) return;
              photoSource = copyPart(video, 0, 0, video.videoWidth, video.videoHeight, 2600);
              info.textContent = ''; end(); choosePerson();
            } }, '📸 Prendre la photo')));
        }
      }
      const goBtn = h('button', { class: 'btn-main', onclick: run });
      const keepBtn = h('button', { class: 'btn-main', style: 'display:none', onclick: keep }, '👍 Garder cette version');
      const modeBtns = Object.entries(MODES).map(([k, md]) => h('button', {
        class: 'chip', disabled: empty && md.needsImage, title: empty && md.needsImage ? 'Dessinez ou importez d\'abord un dessin' : '',
        onclick: () => { mode = k; drawMode(); },
      }, md.label));
      function drawMode() {
        const md = MODES[mode];
        modeBtns.forEach((b, i) => b.classList.toggle('on', Object.keys(MODES)[i] === mode));
        askBox.style.display = md.ask ? '' : 'none';
        askLabel.textContent = md.ask || '';
        photoBox.style.display = mode === 'create' ? '' : 'none';
        prompt.placeholder = mode === 'edit' ? 'Par exemple : ajoute-lui une écharpe rouge' : 'Par exemple : un petit hérisson tout rond qui regarde les étoiles';
        ideas.replaceChildren(...(IDEAS[mode] || []).map((t) => h('button', { class: 'chip', style: 'min-height:40px;font-size:.9rem', onclick: () => { prompt.value = t; prompt.focus(); } }, t)));
        originalBox.style.display = md.needsImage ? '' : 'none';
        goBtn.textContent = md.btn;
        // « Garder mon style » ne sert qu'à modifier un dessin ; « Fidèle à mon trait » demande un dessin de départ.
        if (mode === 'edit') style = 'garder';
        else if (!styleFits(STYLE_CHOICES.find((s) => s.id === style), mode)) style = 'aquarelle';
        drawStyles();
      }
      const m = modal(
        h('h2', {}, '✨ L\'IA m\'aide'),
        h('p', { class: 'muted' }, 'Votre dessin reste sauvegardé : rien n\'est remplacé sans votre accord.'),
        h('div', { class: 'chips' }, modeBtns),
        askBox, photoBox,
        characters.length ? h('div', {}, h('b', {}, 'Qui doit apparaître ? '), h('span', { class: 'muted' }, 'Ceux que vous cochez seront dans l\'image, dessinés comme vos modèles (un décor devient le fond).'), h('div', { class: 'chips' }, refBtns)) : null,
        aiProviders.length > 1 ? h('div', {}, h('b', {}, 'Quelle IA ?'), h('div', { class: 'chips' }, provBtns)) : null,
        h('b', {}, 'Quel style ?'), h('div', { class: 'style-cards' }, styleBtns),
        h('div', { class: 'modal-choices' }, originalBox, h('div', {}, resultTitle, result)),
        info,
        h('div', { class: 'nav-row' }, h('button', { class: 'btn-ghost', onclick: () => m.close() }, 'Fermer'), h('div', { style: 'display:flex;gap:10px' }, goBtn, keepBtn)));
      drawMode();
      drawPhoto();
      let proposal = null;
      async function run() {
        const usePhoto = mode === 'create' && photo;
        if (MODES[mode].ask && !prompt.value.trim() && !usePhoto) { prompt.focus(); info.textContent = '✍️ ' + MODES[mode].ask + ' : écrivez-le dans la case.'; return; }
        const styleLabel = STYLE_CHOICES.find((s) => s.id === style).label;
        resultTitle.textContent = 'Proposition de l\'IA';
        goBtn.disabled = true; keepBtn.style.display = 'none'; info.textContent = '';
        result.className = 'modal-preview ai-wait'; result.replaceChildren(provider === 'local' ? '⏳ L\'IA de la maison dessine… (cela peut prendre une ou deux minutes)' : '⏳ L\'IA dessine… (environ 20 secondes)');
        try {
          const body = { pageId, style, provider, mode, instruction: prompt.value.trim() };
          if (MODES[mode].needsImage) body.image = original.toDataURL('image/png');
          if (usePhoto) { body.photo = photo.image; body.photoFace = photo.face; }
          body.refs = [];
          for (const id of chosen) body.refs.push({ pageId: id, image: (await compositeOf(id, 800)).toDataURL('image/png') });
          const res = await fetch('/api/ai/embellish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'Erreur');
          proposal = await loadImage(data.image);
          if (!proposal) throw new Error('Image illisible.');
          result.className = 'modal-preview-wrap'; proposal.className = 'modal-preview'; result.replaceChildren(proposal);
          resultTitle.textContent = `Proposition de l'IA · ${styleLabel}`;
          keepBtn.style.display = ''; goBtn.textContent = '🔄 Une autre proposition';
          info.textContent = provider === 'gemini' && data.remaining != null ? `Essais payants restants aujourd'hui : ${data.remaining}` : '';
        } catch (e) {
          result.className = 'modal-preview ai-wait'; result.replaceChildren('😕 ' + e.message);
        } finally { goBtn.disabled = false; }
      }
      async function keep() {
        if (!proposal) return;
        await pushUndo(snapshot('lines')); await pushUndo(snapshot('colors'));
        ctx.lines.clearRect(0, 0, W, H);
        ctx.colors.clearRect(0, 0, W, H);
        const s = Math.min(W / proposal.naturalWidth, H / proposal.naturalHeight);
        const dw = proposal.naturalWidth * s, dh = proposal.naturalHeight * s;
        ctx.colors.fillStyle = '#fff'; ctx.colors.fillRect(0, 0, W, H);
        ctx.colors.drawImage(proposal, (W - dw) / 2, (H - dh) / 2, dw, dh);
        markDirty('lines'); markDirty('colors');
        m.close();
        flash('Nouvelle version gardée ! « Annuler » ramène le dessin d\'avant.');
      }
    }
    fetch('/api/config').then((r) => r.json()).then((c) => {
      aiProviders = c.aiProviders || []; httpsPort = c.httpsPort;
      if (c.ai) top.insertBefore(h('button', { class: 'btn-small ai-btn', onclick: () => embellish() }, '✨ L\'IA m\'aide'), undoBtn);
      if (c.ai && startAI) loaded.then(() => embellish(startAI));
    }).catch(() => {});
    top.insertBefore(h('button', { class: 'btn-small', onclick: () => fileInput.click() }, '📷 Importer un dessin'), undoBtn);
    if (startImport) fileInput.click();

    // Chargement du dessin existant
    const loaded = (async () => {
      for (const layer of ['colors', 'lines']) {
        const img = await loadImage(`/api/pages/${pageId}/drawing/${layer}?t=${Date.now()}`);
        if (img) ctx[layer].drawImage(img, 0, 0, W, H);
      }
      status.textContent = 'Prêt'; status.classList.add('ok');
    })();
    refresh();
    return { close };
  }

  window.DrawStudio = { open, W, H };
})();
