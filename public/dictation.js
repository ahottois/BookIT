/* 🎤 Dicter : on parle, BookIt écrit dans le champ choisi. */
(function () {
  'use strict';
  const MAX_SECONDS = 300;
  const RATE = 16000;
  const LABELS = {
    maison: '🏠 Gratuite, reste à la maison',
    gemini: '☁️ Payante, voix envoyée à Google',
  };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }

  // Les dictées disponibles sont redemandées de temps en temps (le service peut démarrer après BookIt).
  let info = null, infoAt = 0;
  function getInfo() {
    if (!info || Date.now() - infoAt > 20000) {
      infoAt = Date.now();
      info = fetch('/api/dictation').then((r) => r.json()).catch(() => ({ options: [] }));
    }
    return info;
  }
  const chosen = {
    get(options) { let v = ''; try { v = localStorage.getItem('bookit-dictee'); } catch { /* tant pis */ } return options.includes(v) ? v : options[0]; },
    set(v) { try { localStorage.setItem('bookit-dictee', v); } catch { /* tant pis */ } },
  };

  // Enregistrement du navigateur (webm, ogg…) -> WAV 16 kHz mono, lisible par toutes les dictées.
  async function toWav(blob, actx) {
    const src = await actx.decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(src.duration * RATE)), RATE);
    const node = off.createBufferSource(); node.buffer = src; node.connect(off.destination); node.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
    return new Blob([v], { type: 'audio/wav' });
  }

  // Le texte dicté s'ajoute à l'endroit du curseur, sans jamais remplacer ce qui est écrit.
  function withInsertion(value, at, text) {
    const before = value.slice(0, at), after = value.slice(at);
    const head = before + (before && !/\s$/.test(before) ? ' ' : '') + text;
    return { value: head + (after && !/^\s/.test(after) ? ' ' : '') + after, caret: head.length };
  }

  let isOpen = false;
  async function open(field, opts) {
    if (isOpen) return;
    isOpen = true;
    let stream = null, actx = null, rec = null, raf = 0, closed = false;
    const card = h('div', { class: 'karaoke-card dictation-card' });
    const box = h('div', { class: 'karaoke dictation', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Dicter' }, card);
    const screen = (...kids) => { card.replaceChildren(...kids.flat().filter(Boolean)); (card.querySelector('textarea, .btn-main') || card.querySelector('button'))?.focus(); };
    const row = (...kids) => h('div', { class: 'karaoke-row' }, ...kids);
    const closeBtn = (label) => h('button', { class: 'btn-ghost', type: 'button', onclick: close }, label);

    function stopMic() {
      cancelAnimationFrame(raf);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    function close() {
      if (closed) return;
      closed = true; isOpen = false;
      if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); }
      stopMic();
      if (actx) actx.close();
      window.removeEventListener('hashchange', close);
      box.remove();
      field.focus();
    }
    window.addEventListener('hashchange', close);
    document.body.append(box);

    const { httpsPort } = await getInfo();
    if (closed) return;
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return screen(
        h('h2', {}, '🎤 Le micro a besoin de l\'adresse sécurisée'),
        h('p', {}, 'Pour protéger votre vie privée, le navigateur n\'autorise le micro que sur une adresse qui commence par « https ».'),
        httpsPort
          ? [h('p', {}, h('a', { class: 'btn btn-main', href: `https://${location.hostname}:${httpsPort}/${location.hash}` }, 'Ouvrir BookIt en https')),
            h('p', { class: 'muted' }, 'La première fois, le navigateur affiche un avertissement. Touchez « Avancé » (ou « Paramètres avancés »), puis « Accepter le risque et poursuivre » (ou « Continuer vers le site »). C\'est normal pour un site de la maison.')]
          : h('p', { class: 'muted' }, 'Il faut relancer l\'installation de BookIt sur le serveur pour activer l\'adresse sécurisée.'),
        row(closeBtn('Fermer')));
    }
    if (!window.MediaRecorder) return screen(h('h2', {}, '🎤 Dicter'), h('p', {}, 'Ce navigateur ne sait pas enregistrer le son. Essayez avec Firefox, Chrome ou Edge à jour.'), row(closeBtn('Fermer')));
    return start();

    async function start() {
      screen(h('h2', {}, '🎤 Dicter'), h('p', {}, 'Le navigateur va peut-être vous demander d\'autoriser le micro : acceptez.'), row(closeBtn('Annuler')));
      let s;
      try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) {
        if (closed) return;
        screen(h('h2', {}, '🎤 Le micro n\'est pas disponible'),
          h('p', {}, e.name === 'NotAllowedError' ? 'Le navigateur a refusé le micro. Autorisez-le avec la petite icône à gauche de l\'adresse, puis réessayez.' : 'Vérifiez qu\'un micro est bien branché, puis réessayez.'),
          row(h('button', { class: 'btn-main', type: 'button', onclick: start }, '🔄 Réessayer'), closeBtn('Fermer')));
        return;
      }
      if (closed) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s;
      const micName = (stream.getAudioTracks()[0] || {}).label || 'micro';
      if (!actx) actx = new AudioContext();
      if (actx.state === 'suspended') await actx.resume();
      const an = actx.createAnalyser(); an.fftSize = 512;
      actx.createMediaStreamSource(stream).connect(an);

      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((x) => MediaRecorder.isTypeSupported(x));
      const chunks = []; let peak = 0; const t0 = Date.now();
      rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = async () => {
        stopMic();
        const blob = new Blob(chunks, { type: rec.mimeType });
        if (peak < 4) return nothingHeard(`Le micro « ${micName} » est peut-être coupé, ou ce n'est pas le bon.`);
        let wav;
        try { wav = await toWav(blob, actx); } catch (e) { console.error('[dictée] décodage', e); if (!closed) nothingHeard('L\'enregistrement est illisible.'); return; }
        if (!closed) write(wav);
      };
      const time = h('b', {});
      const meter = h('div', { class: 'karaoke-meter' }, h('div'));
      const done = h('button', { class: 'btn-main karaoke-rec on', type: 'button', onclick: () => { done.disabled = true; rec.stop(); } }, '✅ J\'ai fini de parler');
      screen(h('h2', {}, '🔴 Je vous écoute… '),
        h('p', {}, 'Racontez tranquillement, avec de petites pauses entre les phrases. BookIt mettra les points et les virgules.'),
        meter, h('p', { class: 'muted', style: 'text-align:center' }, time), row(done), row(closeBtn('Annuler')));
      const lvl = new Uint8Array(an.fftSize);
      (function tick() {
        an.getByteTimeDomainData(lvl);
        let m = 0; for (const v of lvl) m = Math.max(m, Math.abs(v - 128));
        peak = Math.max(peak, m);
        meter.firstChild.style.width = `${Math.min(100, m * 1.6)}%`;
        const sec = Math.floor((Date.now() - t0) / 1000), left = MAX_SECONDS - sec;
        time.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}${left <= 30 ? ` (encore ${Math.max(0, left)} secondes, puis on écrit)` : ''}`;
        raf = requestAnimationFrame(tick);
      })();
      rec.start();
      // Minuterie à part : l'animation s'arrête quand la fenêtre est cachée.
      const current = rec;
      setTimeout(() => { if (!closed && current.state !== 'inactive') current.stop(); }, MAX_SECONDS * 1000);
    }

    function nothingHeard(why) {
      screen(h('h2', {}, '🔇 Je n\'ai rien entendu'), h('p', {}, `${why} Parlez un peu plus près du micro, puis réessayez.`),
        row(h('button', { class: 'btn-main', type: 'button', onclick: start }, '🎤 Recommencer'), closeBtn('Fermer')));
    }

    // L'enregistrement reste en mémoire : en cas d'erreur, on réessaie sans avoir à tout redire.
    async function write(wav) {
      screen(h('h2', {}, '⏳ J\'écris ce que vous avez dit…'), h('p', { class: 'muted' }, 'La première dictée de la journée demande quelques secondes de plus.'), row(closeBtn('Annuler')));
      let text;
      try {
        const q = new URLSearchParams({ provider: opts.provider(), hero: opts.heroName || '' });
        const r = await fetch(`/api/dictation?${q}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'BookIt n\'a pas réussi à écrire ce passage.');
        text = data.text;
      } catch (e) {
        if (closed) return;
        screen(h('h2', {}, '😕 Pas encore écrit'),
          h('p', {}, e instanceof TypeError ? 'Le serveur ne répond pas.' : e.message), h('p', {}, 'Votre enregistrement est gardé : pas besoin de tout redire.'),
          row(h('button', { class: 'btn-main', type: 'button', onclick: () => write(wav) }, '🔄 Réessayer'), closeBtn('Abandonner')));
        return;
      }
      if (closed) return;
      if (!text) { nothingHeard('Je n\'ai pas reconnu de mots.'); return; }
      insert(text);
    }

    function insert(text) {
      const before = field.value;
      const next = withInsertion(before, field.selectionEnd ?? before.length, text);
      if (next.value.length > opts.max) { tooLong(text, next.value.length - opts.max); return; }
      const apply = (value, caret) => { field.value = value; field.setSelectionRange(caret, caret); field.dispatchEvent(new Event('input')); };
      apply(next.value, next.caret);
      close();
      opts.onInserted(() => { if (field.value !== next.value) return false; apply(before, before.length); return true; });
    }

    // Rien n'est coupé en cachette : on montre le texte et on laisse le raccourcir.
    function tooLong(text, extra) {
      const area = h('textarea', { rows: 8, 'aria-label': 'Texte dicté' });
      area.value = text;
      screen(h('h2', {}, 'C\'est trop long pour cette case'),
        h('p', {}, `Il y a ${extra} caractères de trop. Raccourcissez le texte ici, ou copiez-en une partie pour une autre page.`),
        area, row(h('button', { class: 'btn-main', type: 'button', onclick: () => area.value.trim() && insert(area.value.trim()) }, 'Ajouter ce texte'), closeBtn('Abandonner')));
    }
  }

  // Barre « 🎤 Dicter » à placer sous un champ de texte. opts : { max, heroName }
  function bar(field, opts) {
    const undo = h('button', { class: 'btn-ghost btn-small', type: 'button', hidden: true }, '↩️ Retirer ce que j\'ai dicté');
    let undoFn = null;
    undo.addEventListener('click', () => { undoFn(); undo.hidden = true; });
    field.addEventListener('input', () => { undo.hidden = true; });
    // La dictée affichée est celle qui sert : jamais de passage à la payante sans le montrer.
    let provider = () => '';
    const btn = h('button', { class: 'btn-small dictation-btn', type: 'button', onclick: () => open(field, {
      ...opts, provider: () => provider(), onInserted: (fn) => { undoFn = fn; undo.hidden = false; },
    }) }, '🎤 Dicter');
    const el = h('div', { class: 'dictation-bar', hidden: true }, btn, undo);
    getInfo().then(({ options }) => {
      if (!options || !options.length) return; // aucune dictée installée : pas de bouton
      el.hidden = false;
      provider = () => chosen.get(options);
      if (options.length < 2) { if (options[0] === 'gemini') el.append(h('span', { class: 'muted' }, LABELS.gemini)); return; }
      const sel = h('select', { 'aria-label': 'Quelle dictée utiliser ?', onchange: () => {
        chosen.set(sel.value);
        document.querySelectorAll('.dictation-bar select').forEach((s) => { s.value = sel.value; });
      } }, options.map((o) => h('option', { value: o }, LABELS[o])));
      sel.value = chosen.get(options);
      el.append(sel);
    });
    return el;
  }

  window.Dictation = { bar };
})();
