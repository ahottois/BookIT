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
    const { pageId, title, note, heroPageId, onClose, onSaved } = opts;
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
    if (heroPageId && heroPageId !== pageId) {
      const heroThumb = h('div', { class: 'thumb' },
        h('img', { src: `/api/pages/${heroPageId}/drawing/colors?t=${Date.now()}`, alt: '', onerror: (e) => e.target.remove() }),
        h('img', { src: `/api/pages/${heroPageId}/drawing/lines?t=${Date.now()}`, alt: '', onerror: (e) => e.target.remove() }));
      side.append(h('div', {}, h('h4', {}, 'Mon héros'), heroThumb));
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

    // Chargement du dessin existant
    (async () => {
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
