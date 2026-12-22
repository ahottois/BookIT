/* Livre animé de BookIt : chaque illustration s'anime doucement (zoom et travelling),
   le texte apparaît mot à mot, la page se tourne, et le navigateur peut lire à voix haute.
   Tout est calculé sur le PC : c'est gratuit. On peut aussi l'enregistrer en vidéo. */
(function () {
  'use strict';

  const W = 1600, H = 900;            // format vidéo 16:9
  const IMG_H = 740;                  // hauteur de la zone image
  const TURN = 0.9;                   // durée du tournage de page (s)

  const EFFECTS = {
    auto: 'Automatique', aucun: 'Aucun', etoiles: '✨ Étoiles', pluie: '🌧️ Pluie', neige: '❄️ Neige',
    feuilles: '🍂 Feuilles', bulles: '🫧 Bulles', coeurs: '💕 Cœurs', paillettes: '🌟 Paillettes', soleil: '☀️ Soleil',
  };
  // Effet choisi automatiquement d'après les mots de la page.
  function autoEffect(text) {
    const t = (text || '').toLowerCase();
    if (/nuit|étoile|etoile|lune|dormir|rêve|reve|ciel noir/.test(t)) return 'etoiles';
    if (/pluie|pleut|orage|flaque|parapluie/.test(t)) return 'pluie';
    if (/neige|hiver|flocon|froid|noël|noel/.test(t)) return 'neige';
    if (/feuille|automne|vent|forêt|foret|arbre/.test(t)) return 'feuilles';
    if (/mer|eau|bain|poisson|rivière|riviere|lac|savon/.test(t)) return 'bulles';
    if (/amour|aime|câlin|calin|bisou|maman|papa|ami/.test(t)) return 'coeurs';
    if (/soleil|été|ete|chaud|plage|matin/.test(t)) return 'soleil';
    return 'paillettes';
  }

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
  const loadImage = (url) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = url; });
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
  // Petit générateur aléatoire stable (mêmes particules à chaque lecture).
  function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

  // Images et voix déjà intégrées (livre animé exporté en page web, lisible sans BookIt).
  let OFFLINE = null;
  async function composite(pageId) {
    if (OFFLINE) { const src = OFFLINE.images[pageId]; return src ? loadImage(src) : null; }
    const c = document.createElement('canvas'); c.width = 1600; c.height = 880;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 1600, 880);
    let any = false;
    for (const layer of ['colors', 'lines']) {
      const img = await loadImage(`/api/pages/${pageId}/drawing/${layer}?t=${Date.now()}`);
      if (img) { x.drawImage(img, 0, 0, 1600, 880); any = true; }
    }
    return any ? c : null;
  }

  // Découpe un texte en lignes qui tiennent dans une largeur.
  function wrap(ctx, text, maxW) {
    const words = text.split(/\s+/).filter(Boolean); const lines = []; let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }

  // ======================================================================
  async function open({ book, pages, effects, offline, readOnly }) {
    OFFLINE = offline || null;
    const inner = pages.filter((p) => p.kind === 'page').sort((a, b) => a.idx - b.idx);
    const cover = pages.find((p) => p.kind === 'cover');
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const status = h('span', { class: 'muted' }, 'Préparation des images…');
    const playBtn = h('button', { class: 'btn-main btn-small', onclick: togglePlay }, '▶️ Lire');
    // Choix de la voix : « maison » (gratuite), « gemini » (payante, enregistrée une fois), navigateur, ou aucune.
    const vinfo = OFFLINE
      ? (OFFLINE.voices.some(Boolean) ? { options: [{ provider: 'inclus', voices: [{ id: '', label: '' }] }], provider: 'inclus', voice: '' } : { options: [], provider: 'aucune', voice: '' })
      : await fetch('/api/voices').then((r) => r.json()).catch(() => ({ options: [], provider: 'navigateur', voice: '' }));
    const voiceSel = h('select', { class: 'voice-sel', onchange: () => { pause(); prepareVoices(); } },
      h('option', { value: 'aucune|' }, '🔇 Sans voix'),
      ...vinfo.options.flatMap((o) => (o.voices.length ? o.voices.map((v) => h('option', { value: `${o.provider}|${v.id}` }, o.provider === 'inclus' ? 'Avec la voix' : o.provider === 'mavoix' ? '🎤 Ma voix' : `${o.provider === 'gemini' ? '☁️ Gemini' : o.provider === 'naturel' ? '🌿 Naturelle' : '🏠 Maison'} · ${v.label}`)) : [h('option', { value: `${o.provider}|` }, o.label)])));
    // « Ma voix » : proposée dès qu'au moins une page a été enregistrée.
    let myVoice = OFFLINE ? {} : await fetch(`/api/books/${book.id}/myvoice`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const myOpt = h('option', { value: 'mavoix|' }, '🎤 Ma voix (enregistrée)');
    if (!OFFLINE && (!readOnly || Object.keys(myVoice).length)) voiceSel.insertBefore(myOpt, voiceSel.options[1] || null);
    voiceSel.value = Object.keys(myVoice).length ? 'mavoix|' : `${vinfo.provider}|${vinfo.voice}`;
    if (voiceSel.selectedIndex < 0) voiceSel.selectedIndex = Math.min(1, voiceSel.options.length - 1);
    const recBtn = h('button', { class: 'btn-small', onclick: record }, '🎬 Enregistrer en vidéo');
    const micBtn = OFFLINE || readOnly ? null : h('button', { class: 'btn-small', onclick: () => karaoke() }, '🎤 Enregistrer ma voix');
    const webBtn = OFFLINE ? null : h('button', { class: 'btn-small', onclick: exportWeb, title: 'Un seul fichier à ouvrir dans n\'importe quel navigateur, même sans BookIt ni Internet' }, '🌐 Exporter en page web');
    const root = h('div', { class: 'anim' },
      h('div', { class: 'draw-top' },
        OFFLINE ? null : h('button', { class: 'btn-ghost btn-small', onclick: close }, '← Fermer'),
        h('div', { class: 'title' }, '🎞️ ', book.title || 'Mon livre animé'),
        h('button', { class: 'btn-small', onclick: () => jump(-1) }, '⏮️'),
        playBtn,
        h('button', { class: 'btn-small', onclick: () => jump(1) }, '⏭️'),
        h('label', { style: 'display:flex;gap:6px;align-items:center;margin:0;font-weight:400' }, '🔊', voiceSel),
        micBtn, recBtn, webBtn, status),
      h('div', { class: 'anim-stage' }, canvas));
    document.body.append(root);
    document.body.style.overflow = 'hidden';
    function fit() {
      const st = root.querySelector('.anim-stage').getBoundingClientRect();
      const s = Math.min((st.width - 20) / W, (st.height - 20) / H);
      canvas.style.width = `${Math.floor(W * s)}px`; canvas.style.height = `${Math.floor(H * s)}px`;
    }
    window.addEventListener('resize', fit); fit();

    // ----- Les « scènes » du livre -----
    const scenes = [];
    scenes.push({ kind: 'cover', pageId: cover && cover.id, img: cover && cover.hasDrawing ? await composite(cover.id) : null, text: book.title || 'Mon livre', author: book.author });
    if (book.dedication && book.dedication.trim()) scenes.push({ kind: 'dedication', text: book.dedication.trim() });
    for (let i = 0; i < inner.length; i++) {
      status.textContent = `Préparation des images… ${i + 1}/${inner.length}`;
      const p = inner[i];
      const chosen = (effects || {})[p.id] || 'auto';
      scenes.push({
        kind: 'page', pageId: p.id, n: i + 1, text: (p.text || '').trim(), img: p.hasDrawing ? await composite(p.id) : null,
        effect: chosen === 'auto' ? autoEffect(`${p.text} ${p.imageDesc}`) : chosen,
        // Mouvement de caméra différent d'une page à l'autre.
        move: [[0, 0, 1.0, 0.04, 0.02, 1.12], [0.05, 0.03, 1.12, -0.02, 0, 1.02], [-0.04, 0.02, 1.05, 0.04, -0.01, 1.14], [0, 0.04, 1.14, 0, -0.02, 1.03]][i % 4],
        seed: i * 977 + 13,
      });
    }
    scenes.push({ kind: 'end', author: book.author });
    scenes.forEach((s) => {
      const words = s.text ? s.text.split(/\s+/).length : 0;
      s.dur = s.kind === 'cover' ? 5 : s.kind === 'end' ? 4 : s.kind === 'dedication' ? 4.5 : Math.max(6, 2 + words * 0.42);
    });
    scenes.forEach((s) => { s.baseDur = s.dur; });

    // ----- Voix enregistrées (créées une seule fois sur le serveur, puis réutilisées) -----
    let audioCtx = null, recDest = null, currentSrc = null, voiceToken = 0;
    const voiceText = (s) => (s.kind === 'cover' ? [s.text, s.author ? `par ${s.author}` : ''].filter(Boolean).join(', ') : s.kind === 'end' ? 'Fin.' : s.text || '');
    async function prepareVoices() {
      const token = ++voiceToken;
      const [provider, voice] = voiceSel.value.split('|');
      scenes.forEach((s) => { s.audio = null; s.audioUrl = null; s.dur = s.baseDur; });
      if (provider === 'aucune' || provider === 'navigateur') { status.textContent = `${inner.length} pages · prêt`; return; }
      if (!audioCtx) { audioCtx = new AudioContext(); recDest = audioCtx.createMediaStreamDestination(); }
      if (provider === 'mavoix') {
        let k = 0, missing = 0;
        for (const s of scenes) {
          k++;
          const url = myVoice[sceneKey(s)];
          if (!url) { if (voiceText(s)) missing++; continue; }
          status.textContent = `🎤 Chargement de votre voix… ${k}/${scenes.length}`;
          try {
            const buf = await fetch(url).then((x) => x.arrayBuffer());
            if (token !== voiceToken) return;
            s.audio = await audioCtx.decodeAudioData(buf); s.audioUrl = url;
            s.dur = Math.max(s.baseDur, (s.kind === 'cover' ? 0.6 : TURN) + s.audio.duration + 0.9);
          } catch (e) { console.error(e); missing++; }
        }
        status.textContent = missing ? `🎤 ${missing} page${missing > 1 ? 's' : ''} pas encore enregistrée${missing > 1 ? 's' : ''} ${readOnly ? '' : '(touchez « Enregistrer ma voix »)'}` : '✅ Votre voix est prête';
        return;
      }
      if (provider === 'inclus') {
        for (let k = 0; k < scenes.length; k++) {
          const src = OFFLINE.voices[k]; if (!src) continue;
          const s = scenes[k];
          s.audio = await audioCtx.decodeAudioData(await fetch(src).then((x) => x.arrayBuffer()));
          s.dur = Math.max(s.baseDur, (s.kind === 'cover' ? 0.6 : TURN) + s.audio.duration + 0.9);
        }
        status.textContent = ''; return;
      }
      let k = 0, paid = 0, locked = 0;
      for (const s of scenes) {
        k++;
        const txt = voiceText(s);
        if (!txt) continue;
        status.textContent = `🎙️ Préparation de la voix… ${k}/${scenes.length}`;
        try {
          const r = await fetch('/api/voice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider, voice, text: txt }) }).then((x) => x.json().then((j) => (x.ok ? j : x.status === 401 ? { url: null, locked: true } : Promise.reject(new Error(j.error || 'Erreur')))));
          if (r.locked) { locked++; continue; }
          if (token !== voiceToken) return;
          if (!r.cached && provider === 'gemini') paid++;
          if (r.url) {
            s.audioUrl = r.url;
            const buf = await fetch(r.url).then((x) => x.arrayBuffer());
            s.audio = await audioCtx.decodeAudioData(buf);
            s.dur = Math.max(s.baseDur, (s.kind === 'cover' ? 0.6 : TURN) + s.audio.duration + 0.9);
          }
        } catch (e) {
          if (token !== voiceToken) return;
          status.textContent = '😕 ' + e.message; return;
        }
      }
      if (locked) { status.textContent = `🔒 ${locked} page${locked > 1 ? 's' : ''} sans cette voix (pas encore enregistrée). Choisissez « 🏠 Maison », gratuite.`; return; }
      status.textContent = paid ? `✅ Voix prête (${paid} passage${paid > 1 ? 's' : ''} enregistré${paid > 1 ? 's' : ''}, réutilisé${paid > 1 ? 's' : ''} gratuitement ensuite)` : '✅ Voix prête';
    }
    function sceneKey(s) { return s.kind === 'cover' || s.kind === 'page' ? s.pageId : s.kind; }
    function stopAudio() { if (currentSrc) { try { currentSrc.stop(); } catch { /* déjà fini */ } currentSrc = null; } if (window.speechSynthesis) window.speechSynthesis.cancel(); }
    await prepareVoices();

    // ----- Lecture -----
    const state = { i: 0, t: 0, playing: false, last: 0, raf: 0, spoken: -1, closed: false, recorder: null };
    function scene() { return scenes[state.i]; }
    function togglePlay() { state.playing ? pause() : play(); }
    function play() {
      if (state.i >= scenes.length - 1 && state.t >= scene().dur) { state.i = 0; state.t = 0; state.spoken = -1; }
      state.playing = true; state.last = performance.now(); playBtn.textContent = '⏸️ Pause';
      if (window.speechSynthesis) window.speechSynthesis.resume();
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
      loop();
    }
    function pause() {
      state.playing = false; playBtn.textContent = '▶️ Lire'; cancelAnimationFrame(state.raf);
      if (window.speechSynthesis) window.speechSynthesis.pause();
      if (audioCtx && audioCtx.state === 'running') audioCtx.suspend();
    }
    function jump(d) {
      state.i = Math.max(0, Math.min(scenes.length - 1, state.i + d)); state.t = 0; state.spoken = -1;
      stopAudio();
      draw();
    }
    function speak(s) {
      const provider = voiceSel.value.split('|')[0];
      stopAudio();
      if (s.audio && audioCtx) {
        const src = audioCtx.createBufferSource(); src.buffer = s.audio;
        src.connect(audioCtx.destination); if (recDest) src.connect(recDest);
        s.speaking = true; src.onended = () => { s.speaking = false; if (currentSrc === src) currentSrc = null; };
        if (audioCtx.state === 'suspended') audioCtx.resume();
        src.start(); currentSrc = src; return;
      }
      if (provider !== 'navigateur' || !window.speechSynthesis || state.recorder) return;
      const txt = voiceText(s);
      if (!txt) return;
      const u = new SpeechSynthesisUtterance(txt);
      u.lang = 'fr-FR'; u.rate = 0.9; u.pitch = 1.05;
      const v = window.speechSynthesis.getVoices().find((x) => /^fr/i.test(x.lang));
      if (v) u.voice = v;
      s.speaking = true; u.onend = () => { s.speaking = false; };
      window.speechSynthesis.speak(u);
    }
    function loop() {
      if (!state.playing || state.closed) return;
      const now = performance.now(); const dt = Math.min(0.1, (now - state.last) / 1000); state.last = now;
      const s = scene();
      if (state.spoken !== state.i && state.t >= (state.i === 0 ? 0.6 : TURN)) { state.spoken = state.i; speak(s); }
      // On attend la fin de la voix avant de tourner la page.
      if (!(s.speaking && state.t >= s.dur - 0.5)) state.t += dt;
      if (state.t >= s.dur) {
        if (state.i < scenes.length - 1) { state.i++; state.t = 0; }
        else { draw(); pause(); if (state.recorder) state.recorder.stop(); return; }
      }
      draw();
      state.raf = requestAnimationFrame(loop);
    }

    // ----- Dessin d'une image du film -----
    function drawScene(s, t, alpha) {
      ctx.save(); ctx.globalAlpha = alpha;
      ctx.fillStyle = '#fbf6ee'; ctx.fillRect(0, 0, W, H);
      if (s.kind === 'cover') {
        if (s.img) drawKen(s.img, [0, 0, 0.94, 0, 0, 1.0], t / s.dur, 40, 150, W - 80, H - 210, true);
        const a = Math.min(1, t / 1.2);
        ctx.globalAlpha = alpha * a;
        ctx.fillStyle = '#2f2a26'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = 'bold 76px Andika, sans-serif';
        ctx.fillText(s.text, W / 2, 95 - (1 - ease(a)) * 30);
        if (s.author) { ctx.font = '40px Andika, sans-serif'; ctx.fillStyle = '#6d645c'; ctx.fillText(s.author, W / 2, H - 38); }
        drawEffect('paillettes', t, 7, alpha);
      } else if (s.kind === 'dedication') {
        ctx.globalAlpha = alpha * Math.min(1, t / 1);
        ctx.fillStyle = '#6d645c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = 'italic 52px Andika, sans-serif';
        const lines = wrap(ctx, s.text, W - 300);
        lines.forEach((l, k) => ctx.fillText(l, W / 2, H / 2 + (k - (lines.length - 1) / 2) * 70));
        drawEffect('coeurs', t, 3, alpha);
      } else if (s.kind === 'page') {
        if (s.img) drawKen(s.img, s.move, t / s.dur, 0, 0, W, IMG_H);
        else { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, IMG_H); }
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, IMG_H); ctx.clip(); drawEffect(s.effect, t, s.seed, alpha); ctx.restore();
        // Bandeau de texte, les mots apparaissent un à un.
        ctx.fillStyle = '#fffdf8'; ctx.fillRect(0, IMG_H, W, H - IMG_H);
        ctx.fillStyle = 'rgba(0,0,0,.06)'; ctx.fillRect(0, IMG_H, W, 4);
        if (s.text) {
          let size = 46; ctx.font = `${size}px Andika, sans-serif`;
          let lines = wrap(ctx, s.text, W - 160);
          while (lines.length * size * 1.3 > H - IMG_H - 30 && size > 24) { size -= 2; ctx.font = `${size}px Andika, sans-serif`; lines = wrap(ctx, s.text, W - 160); }
          const total = s.text.split(/\s+/).length;
          const shown = Math.floor(Math.max(0, t - TURN + 0.2) / Math.max(0.12, (s.dur - TURN - 1.5) / total)) + 1;
          let count = 0;
          ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          const top = IMG_H + (H - IMG_H) / 2 - ((lines.length - 1) * size * 1.3) / 2;
          lines.forEach((l, k) => {
            const ws = l.split(' '); const lw = ctx.measureText(l).width; let x = (W - lw) / 2;
            ws.forEach((w) => {
              count++;
              const vis = count <= shown;
              ctx.fillStyle = vis ? '#2f2a26' : 'rgba(47,42,38,.12)';
              ctx.fillText(w, x, top + k * size * 1.3);
              x += ctx.measureText(w + ' ').width;
            });
          });
        }
        ctx.fillStyle = '#b5aa9c'; ctx.font = '22px Andika, sans-serif'; ctx.textAlign = 'right'; ctx.fillText(String(s.n), W - 24, H - 22);
      } else if (s.kind === 'end') {
        const a = ease(Math.min(1, t / 1.2));
        ctx.globalAlpha = alpha * a; ctx.fillStyle = '#2f2a26'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `bold ${Math.round(120 + 20 * a)}px Andika, sans-serif`; ctx.fillText('Fin', W / 2, H / 2 - 40);
        if (s.author) { ctx.font = '40px Andika, sans-serif'; ctx.fillStyle = '#6d645c'; ctx.fillText(`Écrit et illustré par ${s.author}`, W / 2, H / 2 + 70); }
        drawEffect('etoiles', t, 99, alpha);
      }
      ctx.restore();
    }
    // Zoom et travelling doux (effet « Ken Burns »).
    function drawKen(img, m, p, x, y, w, hh, contain) {
      const e = ease(Math.min(1, Math.max(0, p)));
      const [x0, y0, z0, x1, y1, z1] = m;
      const z = z0 + (z1 - z0) * e, ox = x0 + (x1 - x0) * e, oy = y0 + (y1 - y0) * e;
      // « contain » : toute l'image reste visible (couverture, où le titre est souvent dessiné en haut).
      const base = (contain ? Math.min : Math.max)(w / img.width, hh / img.height);
      const dw = img.width * base * z, dh = img.height * base * z;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, hh); ctx.clip();
      ctx.drawImage(img, x + (w - dw) / 2 + ox * w, y + (hh - dh) / 2 + oy * hh, dw, dh);
      ctx.restore();
    }
    // Petits effets animés par-dessus l'image.
    function drawEffect(kind, t, seed, alpha) {
      if (!kind || kind === 'aucun') return;
      const r = rng(seed + 1); const N = { pluie: 90, neige: 70, feuilles: 18, bulles: 22, coeurs: 14, etoiles: 40, paillettes: 26, soleil: 1 }[kind] || 20;
      ctx.save();
      for (let k = 0; k < N; k++) {
        const bx = r() * W, by = r() * H, sp = 0.5 + r(), ph = r() * Math.PI * 2, sz = r();
        if (kind === 'pluie') {
          const y = (by + t * 900 * sp) % (IMG_H + 60) - 30, x = bx - (y * 0.15);
          ctx.strokeStyle = `rgba(120,160,220,${0.5 * alpha})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 6, y + 28); ctx.stroke();
        } else if (kind === 'neige') {
          const y = (by + t * 70 * sp) % (IMG_H + 20) - 10, x = bx + Math.sin(t * sp + ph) * 30;
          ctx.fillStyle = `rgba(255,255,255,${0.9 * alpha})`; ctx.beginPath(); ctx.arc(x, y, 4 + sz * 6, 0, 7); ctx.fill();
          ctx.strokeStyle = `rgba(160,190,220,${0.5 * alpha})`; ctx.lineWidth = 1; ctx.stroke();
        } else if (kind === 'feuilles') {
          const y = (by + t * 90 * sp) % (IMG_H + 60) - 30, x = (bx + t * 40 + Math.sin(t * 1.5 + ph) * 60) % W;
          ctx.save(); ctx.translate(x, y); ctx.rotate(t * sp * 2 + ph);
          ctx.fillStyle = ['#e07a5f', '#f2a541', '#c96f3b', '#9bb35a'][k % 4]; ctx.globalAlpha = 0.85 * alpha;
          ctx.beginPath(); ctx.ellipse(0, 0, 18 + sz * 10, 9 + sz * 5, 0, 0, 7); ctx.fill(); ctx.restore();
        } else if (kind === 'bulles') {
          const y = IMG_H - ((IMG_H - by % IMG_H) + t * 80 * sp) % (IMG_H + 40) + 20, x = bx + Math.sin(t * 2 * sp + ph) * 20;
          ctx.strokeStyle = `rgba(150,200,240,${0.8 * alpha})`; ctx.fillStyle = `rgba(220,240,255,${0.25 * alpha})`; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(x, y, 10 + sz * 18, 0, 7); ctx.fill(); ctx.stroke();
        } else if (kind === 'coeurs') {
          const y = IMG_H - ((IMG_H - by % IMG_H) + t * 60 * sp) % (IMG_H + 40) + 20, x = bx + Math.sin(t * sp + ph) * 25, s2 = 10 + sz * 14;
          ctx.fillStyle = `rgba(240,110,140,${0.7 * alpha})`; ctx.beginPath();
          ctx.moveTo(x, y + s2 * 0.3); ctx.bezierCurveTo(x, y, x - s2, y, x - s2, y + s2 * 0.35); ctx.bezierCurveTo(x - s2, y + s2 * 0.7, x, y + s2, x, y + s2 * 1.2);
          ctx.bezierCurveTo(x, y + s2, x + s2, y + s2 * 0.7, x + s2, y + s2 * 0.35); ctx.bezierCurveTo(x + s2, y, x, y, x, y + s2 * 0.3); ctx.fill();
        } else if (kind === 'etoiles' || kind === 'paillettes') {
          const tw = (Math.sin(t * 3 * sp + ph) + 1) / 2; const s2 = (kind === 'etoiles' ? 4 : 6) + sz * 8;
          const x = bx, y = kind === 'etoiles' ? by * 0.55 : by;
          ctx.fillStyle = kind === 'etoiles' ? `rgba(255,236,150,${tw * 0.9 * alpha})` : `rgba(255,215,90,${tw * 0.8 * alpha})`;
          ctx.beginPath();
          for (let j = 0; j < 8; j++) { const a = (j * Math.PI) / 4, rr = j % 2 ? s2 * 0.35 : s2; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
          ctx.fill();
        } else if (kind === 'soleil') {
          const g = ctx.createRadialGradient(W * 0.85, 60, 10, W * 0.85, 60, 520);
          const a = (0.35 + 0.1 * Math.sin(t * 1.5)) * alpha;
          g.addColorStop(0, `rgba(255,230,140,${a})`); g.addColorStop(1, 'rgba(255,230,140,0)');
          ctx.fillStyle = g; ctx.fillRect(0, 0, W, IMG_H);
        }
      }
      ctx.restore();
    }
    function draw() {
      const s = scene(); const t = state.t;
      if (state.i > 0 && t < TURN) {
        // Tournage de page : l'ancienne page se replie vers la gauche, la nouvelle apparaît dessous.
        const p = ease(t / TURN);
        drawScene(s, t, 1);
        const prev = scenes[state.i - 1];
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, W * (1 - p), H); ctx.clip();
        ctx.setTransform(1 - p * 0.15, 0, 0, 1, 0, 0);
        drawScene(prev, prev.dur, 1);
        ctx.restore();
        const g = ctx.createLinearGradient(W * (1 - p) - 60, 0, W * (1 - p), 0);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.18)');
        ctx.fillStyle = g; ctx.fillRect(W * (1 - p) - 60, 0, 60, H);
      } else drawScene(s, t, 1);
    }

    // ----- Enregistrement vidéo (dans le navigateur, sans la voix) -----
    function record() {
      if (state.recorder) { state.recorder.stop(); return; }
      if (!canvas.captureStream || !window.MediaRecorder) { alert('Ce navigateur ne sait pas enregistrer de vidéo. Essayez avec Chrome ou Edge.'); return; }
      const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
      const type = types.find((x) => MediaRecorder.isTypeSupported(x)) || '';
      const stream = canvas.captureStream(30);
      const withVoice = recDest && scenes.some((x) => x.audio);
      if (withVoice) recDest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        state.recorder = null; recBtn.textContent = '🎬 Enregistrer en vidéo'; status.textContent = 'Vidéo prête !';
        const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
        const ext = (rec.mimeType || '').includes('mp4') ? 'mp4' : 'webm';
        const a = h('a', { href: URL.createObjectURL(blob), download: `${(book.title || 'mon-livre').replace(/[^\p{L}\p{N}]+/gu, '-')}-anime.${ext}` });
        document.body.append(a); a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 60000);
      };
      state.recorder = rec;
      stopAudio();
      state.i = 0; state.t = 0; state.spoken = -1;
      rec.start(1000);
      recBtn.textContent = '⏹️ Arrêter l\'enregistrement'; status.textContent = withVoice ? '🔴 Enregistrement avec la voix… (le livre se lit en entier)' : '🔴 Enregistrement… (sans voix : choisissez « Ma voix », « Maison » ou « Gemini » pour l\'inclure)';
      play();
    }

    // ----- 🎤 Karaoké : la maman lit l'histoire, page par page, et sa voix est enregistrée -----
    async function karaoke(startAt = 0) {
      pause(); stopAudio();
      const list = scenes.filter((x) => voiceText(x));
      if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        const cfg = await fetch('/api/config').then((r) => r.json()).catch(() => ({}));
        const url = cfg.httpsPort ? `https://${location.hostname}:${cfg.httpsPort}/${location.hash}` : null;
        const box = h('div', { class: 'karaoke' }, h('div', { class: 'karaoke-card' },
          h('h2', {}, '🎤 Le micro a besoin de l\'adresse sécurisée'),
          h('p', {}, 'Pour protéger votre vie privée, le navigateur n\'autorise le micro que sur une adresse qui commence par « https ».'),
          url ? h('p', {}, h('a', { class: 'btn btn-main', href: url }, 'Ouvrir BookIt en https'), h('br'), h('span', { class: 'muted' }, 'La première fois, le navigateur affiche un avertissement : touchez « Paramètres avancés », puis « Continuer vers le site ». C\'est normal pour un site de la maison.'))
            : h('p', { class: 'muted' }, 'Demandez à Lalo de relancer l\'installation de BookIt pour activer l\'adresse sécurisée.'),
          h('button', { class: 'btn-ghost', onclick: () => box.remove() }, 'Fermer')));
        root.append(box); return;
      }
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) {
        alert('Le micro n\'est pas disponible. Vérifiez qu\'un micro est branché et autorisez-le quand le navigateur le demande.'); return;
      }
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((x) => window.MediaRecorder && MediaRecorder.isTypeSupported(x)) || '';
      let i = Math.min(startAt, list.length - 1), rec = null, chunks = [], timer = null, preview = null;
      const pic = h('canvas', { width: 800, height: 440, class: 'karaoke-pic' });
      const words = h('div', { class: 'karaoke-text' });
      const dots = h('div', { class: 'karaoke-dots' });
      const info = h('div', { class: 'muted', style: 'min-height:1.4em' });
      const meter = h('div', { class: 'karaoke-meter' }, h('div'));
      const recB = h('button', { class: 'btn-main karaoke-rec', onclick: () => (rec ? stopRec() : startRec()) }, '⏺️ Enregistrer cette page');
      const playB = h('button', { class: 'btn-small', onclick: listen }, '▶️ Réécouter');
      const delB = h('button', { class: 'btn-small btn-ghost', onclick: remove }, '🗑️ Effacer');
      const prevB = h('button', { class: 'btn-small', onclick: () => go(-1) }, '◀ Page précédente');
      const nextB = h('button', { class: 'btn-small', onclick: () => go(1) }, 'Page suivante ▶');
      const box = h('div', { class: 'karaoke' }, h('div', { class: 'karaoke-card' },
        h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px' },
          h('h2', { style: 'margin:0' }, '🎤 J\'enregistre ma voix'),
          h('button', { class: 'btn-ghost btn-small', onclick: done }, '✓ J\'ai fini')),
        h('p', { class: 'muted', style: 'margin:4px 0 10px' }, 'Lisez le texte quand il s\'allume, mot après mot. Vous pouvez refaire une page autant de fois que vous voulez.'),
        dots, pic, words, meter,
        h('div', { class: 'karaoke-row' }, prevB, recB, nextB),
        h('div', { class: 'karaoke-row' }, playB, delB), info));
      root.append(box);
      // Niveau du micro, pour voir que ça enregistre.
      const actx = new AudioContext(); const an = actx.createAnalyser(); an.fftSize = 512;
      actx.createMediaStreamSource(stream).connect(an);
      const lvl = new Uint8Array(an.fftSize); let raf = 0, peak = 0;
      (function tick() { an.getByteTimeDomainData(lvl); let m = 0; for (const v of lvl) m = Math.max(m, Math.abs(v - 128)); if (rec) peak = Math.max(peak, m); meter.firstChild.style.width = `${Math.min(100, m * 1.6)}%`; raf = requestAnimationFrame(tick); })();
      const micName = (stream.getAudioTracks()[0] || {}).label || 'micro';
      show();
      function show() {
        const s = list[i];
        const c = pic.getContext('2d'); c.fillStyle = '#fbf6ee'; c.fillRect(0, 0, 800, 440);
        if (s.img) { const z = Math.min(800 / s.img.width, 440 / s.img.height); c.drawImage(s.img, (800 - s.img.width * z) / 2, (440 - s.img.height * z) / 2, s.img.width * z, s.img.height * z); }
        else { c.fillStyle = '#6d645c'; c.font = '40px Andika, sans-serif'; c.textAlign = 'center'; c.fillText(s.kind === 'cover' ? '📘 La couverture' : s.kind === 'dedication' ? '💌 La dédicace' : s.kind === 'end' ? '🌙 La fin' : `Page ${s.n}`, 400, 230); }
        words.replaceChildren(...voiceText(s).split(/\s+/).filter(Boolean).flatMap((w) => [h('span', {}, w), ' ']));
        dots.replaceChildren(...list.map((x, k) => h('button', { class: `karaoke-dot${k === i ? ' on' : ''}${myVoice[sceneKey(x)] ? ' ok' : ''}`, title: x.kind === 'page' ? `Page ${x.n}` : x.kind, onclick: () => { if (!rec) { i = k; show(); } } }, myVoice[sceneKey(x)] ? '✓' : x.kind === 'page' ? String(x.n) : x.kind === 'cover' ? '📘' : x.kind === 'end' ? 'Fin' : '💌')));
        const has = !!myVoice[sceneKey(s)];
        playB.disabled = !has; delB.disabled = !has;
        prevB.disabled = i === 0; nextB.disabled = i === list.length - 1;
        info.textContent = has ? '✅ Cette page est enregistrée.' : `Page ${i + 1} sur ${list.length} à enregistrer.`;
      }
      function go(d) { if (rec) return; stopPreview(); i = Math.max(0, Math.min(list.length - 1, i + d)); show(); }
      async function startRec() {
        stopPreview();
        recB.disabled = true; prevB.disabled = nextB.disabled = true;
        for (const n of ['3', '2', '1']) { info.textContent = `Prête ? ${n}…`; await new Promise((r) => setTimeout(r, 700)); }
        chunks = []; peak = 0;
        if (actx.state === 'suspended') await actx.resume();
        rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        rec.onstop = upload;
        rec.start();
        recB.disabled = false; recB.textContent = '⏹️ J\'ai fini de lire cette page'; recB.classList.add('on');
        info.textContent = '🔴 J\'enregistre… lisez le texte';
        // Les mots s'allument à un rythme de conte ; on peut lire à son rythme, ce n'est qu'un repère.
        const spans = [...words.querySelectorAll('span')]; let k = 0;
        spans.forEach((sp) => sp.classList.remove('lit'));
        timer = setInterval(() => { if (k < spans.length) spans[k++].classList.add('lit'); }, 420);
      }
      function stopRec() { clearInterval(timer); recB.disabled = true; rec.stop(); }
      async function upload() {
        const s = list[i]; const type = (rec.mimeType || mime || 'audio/webm').split(';')[0];
        rec = null; recB.classList.remove('on'); recB.textContent = '⏺️ Enregistrer cette page';
        const blob = new Blob(chunks, { type });
        // On vérifie que l'enregistrement contient vraiment du son avant de le garder.
        let dur = 0;
        try { dur = (await actx.decodeAudioData(await blob.arrayBuffer())).duration; } catch (e) { console.error('[ma voix] décodage', e); }
        if (!blob.size || !dur) { recB.disabled = false; show(); info.textContent = '😕 L\'enregistrement est vide ou illisible. Réessayez (navigateur conseillé : Chrome ou Edge).'; return; }
        if (peak < 4) { recB.disabled = false; show(); info.textContent = `🔇 Je n'ai rien entendu : le micro « ${micName} » est peut-être coupé ou ce n'est pas le bon. Vérifiez-le dans les réglages du PC, puis réessayez.`; return; }
        info.textContent = '💾 Enregistrement…';
        try {
          const r = await fetch(`/api/books/${book.id}/myvoice/${sceneKey(s)}`, { method: 'PUT', headers: { 'Content-Type': type }, body: blob });
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Erreur');
          myVoice = await fetch(`/api/books/${book.id}/myvoice`).then((x) => x.json());
          recB.disabled = false; show();
          info.textContent = `✅ Enregistré (${Math.round(dur)} s) ! Touchez « Réécouter », ou passez à la page suivante.`;
        } catch (e) { recB.disabled = false; show(); info.textContent = '😕 ' + e.message; }
      }
      function stopPreview() { if (preview) { try { preview.stop(); } catch { /* fini */ } preview = null; } }
      // Réécouter : on lit le son par la carte son de la page (plus fiable qu'un lecteur audio pour ces fichiers).
      async function listen() {
        stopPreview();
        const u = myVoice[sceneKey(list[i])]; if (!u) return;
        try {
          if (actx.state === 'suspended') await actx.resume();
          const r = await fetch(u); if (!r.ok) throw new Error(`fichier introuvable (${r.status})`);
          const buf = await actx.decodeAudioData(await r.arrayBuffer());
          const src = actx.createBufferSource(); src.buffer = buf; src.connect(actx.destination);
          src.onended = () => { if (preview === src) { preview = null; info.textContent = '✅ Cette page est enregistrée.'; } };
          src.start(); preview = src;
          info.textContent = `🔊 Lecture de votre voix (${Math.round(buf.duration)} s)… Pas de son ? Vérifiez le volume du PC.`;
        } catch (e) { console.error('[ma voix] lecture', e); info.textContent = '😕 Impossible de relire cet enregistrement : ' + e.message; }
      }
      async function remove() {
        await fetch(`/api/books/${book.id}/myvoice/${sceneKey(list[i])}`, { method: 'DELETE' });
        myVoice = await fetch(`/api/books/${book.id}/myvoice`).then((x) => x.json()); show();
      }
      function done() {
        if (rec) return;
        stopPreview(); cancelAnimationFrame(raf); actx.close(); stream.getTracks().forEach((t) => t.stop());
        box.remove();
        voiceSel.value = 'mavoix|'; state.i = 0; state.t = 0; state.spoken = -1; draw();
        prepareVoices();
      }
    }

    // ----- Exporter en page web : un seul fichier .html, avec images, voix, police et lecteur -----
    async function exportWeb() {
      pause();
      webBtn.disabled = true;
      try {
        status.textContent = '🌐 Préparation de la page web… images';
        const images = {};
        for (const s of scenes) {
          if (s.img && s.pageId) {
            const c = document.createElement('canvas'); c.width = s.img.width; c.height = s.img.height;
            c.getContext('2d').drawImage(s.img, 0, 0);
            images[s.pageId] = c.toDataURL('image/jpeg', 0.88);
          }
        }
        const toData = async (url) => { const b = await fetch(url).then((x) => x.blob()); return new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); };
        status.textContent = '🌐 Préparation de la page web… voix';
        const voices = [];
        for (const s of scenes) voices.push(s.audioUrl ? await toData(s.audioUrl) : null);
        status.textContent = '🌐 Préparation de la page web… lecteur';
        let css = await fetch('/app.css').then((x) => x.text());
        for (const m of [...new Set(css.match(/\/fonts\/[\w.-]+\.woff2/g) || [])]) css = css.split(m).join(await toData(m));
        const js = await fetch('/anim.js').then((x) => x.text());
        const data = {
          book: { title: book.title, author: book.author, dedication: book.dedication },
          pages: pages.filter((p) => p.kind === 'page' || p.kind === 'cover').map((p) => ({ id: p.id, kind: p.kind, idx: p.idx, text: p.text, imageDesc: p.imageDesc, hasDrawing: !!images[p.id] })),
          effects, offline: { images, voices },
        };
        const safe = (x) => x.replace(/<\/(script|style)/gi, '<\\/$1');
        const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(book.title || 'Mon livre animé')}</title>
<style>${safe(css)}</style></head>
<body><script>${safe(js)}</script>
<script>AnimBook.open(${JSON.stringify(data).replace(/</g, '\\u003c')});</script></body></html>`;
        const a = h('a', { href: URL.createObjectURL(new Blob([html], { type: 'text/html' })), download: `${(book.title || 'mon-livre').replace(/[^\p{L}\p{N}]+/gu, '-')}-anime.html` });
        document.body.append(a); a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 60000);
        status.textContent = voices.some(Boolean) ? '✅ Page web prête, avec la voix' : '✅ Page web prête (sans voix : choisissez une voix « Maison » ou « Gemini » pour l\'inclure)';
      } catch (e) {
        console.error(e); status.textContent = '😕 La page web n\'a pas pu être créée.';
      } finally { webBtn.disabled = false; }
    }

    function close() {
      state.closed = true; voiceToken++; pause(); stopAudio(); if (audioCtx) audioCtx.close();
      if (state.recorder) { try { state.recorder.stop(); } catch { /* déjà arrêté */ } }
      window.removeEventListener('resize', fit); document.removeEventListener('keydown', onKey);
      document.body.style.overflow = ''; root.remove();
    }
    function onKey(e) {
      if (e.key === ' ') { e.preventDefault(); togglePlay(); }
      else if (root.querySelector('.karaoke')) return; else if (e.key === 'ArrowRight') jump(1); else if (e.key === 'ArrowLeft') jump(-1); else if (e.key === 'Escape' && !OFFLINE) close();
    }
    document.addEventListener('keydown', onKey);
    await document.fonts.ready;
    draw();
    return { close, _state: state, _draw: draw, _scenes: scenes };
  }

  window.AnimBook = { open, EFFECTS, autoEffect };
})();
