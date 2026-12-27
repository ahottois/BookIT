/* BookIt : l'atelier pour écrire et illustrer son premier album jeunesse. */
(function () {
  'use strict';

  const $app = document.getElementById('app');

  // ---------- Petits outils ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  }

  async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401 && path !== '/login') { go('#/connexion'); throw new Error('non connecté'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Erreur');
    return data;
  }

  let toastTimer;
  function toast(msg, ms = 3200) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  const CHEERS = [
    'Bravo, une étape de plus ! 🌟', 'Super, votre livre prend forme ! 📖', 'Très joli travail ! 🎨',
    'Continuez comme ça, c\'est formidable ! 💛', 'Encore un petit pas vers votre livre ! 🚶‍♀️', 'Quelle belle idée ! ✨',
  ];
  const cheer = () => toast(CHEERS[Math.floor(Math.random() * CHEERS.length)]);

  function go(hash) { if (location.hash !== hash) location.hash = hash; else route(); }

  function thumb(page, emptyText) {
    const pageId = page.id;
    const t = encodeURIComponent(page.updatedAt || Date.now());
    if (!page.hasDrawing) return h('div', { class: 'thumb' }, h('div', { class: 'empty' }, emptyText || ''));
    return h('div', { class: 'thumb' },
      h('div', { class: 'empty' }, emptyText || ''),
      h('img', { src: `/api/pages/${pageId}/drawing/colors?t=${t}`, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() }),
      h('img', { src: `/api/pages/${pageId}/drawing/lines?t=${t}`, alt: '', loading: 'lazy', onerror: (e) => e.target.remove(), onload: (e) => { const em = e.target.parentNode.querySelector('.empty'); if (em) em.remove(); } }));
  }

  // ---------- Sauvegarde automatique des champs ----------
  const saver = {
    timers: new Map(), pending: 0, el: null,
    set(key, fn, delay = 700) {
      clearTimeout(this.timers.get(key));
      this.show('Modifié…', false);
      this.timers.set(key, setTimeout(async () => {
        this.timers.delete(key); this.pending++;
        try { await fn(); this.pending--; if (!this.pending && !this.timers.size) this.show('Enregistré', true); }
        catch (e) { this.pending--; this.show('⚠ Pas enregistré', false); toast('Impossible d\'enregistrer. Le serveur est-il allumé ?'); }
      }, delay));
    },
    show(text, ok) { if (this.el) { this.el.textContent = text; this.el.classList.toggle('ok', ok); } },
  };
  window.addEventListener('beforeunload', (e) => { if (saver.timers.size || saver.pending) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- En-tête ----------
  function topbar(extra) {
    saver.el = h('span', { class: 'save-state' });
    return h('div', { class: 'topbar' },
      h('div', { class: 'brand', onclick: () => go('#/ecrire') }, '📖 BookIt'),
      h('div', { class: 'spacer' }), saver.el, extra || null,
      h('button', { class: 'btn-ghost btn-small', onclick: () => go('#/') }, '📚 Lecture'),
      h('button', { class: 'btn-ghost btn-small', onclick: () => go('#/reglages') }, '⚙️ Réglages'));
  }

  // ---------- Écran : connexion ----------
  function viewLogin() {
    const err = h('div', { class: 'error' });
    const pwd = h('input', { type: 'password', placeholder: 'Mot de passe', autocomplete: 'current-password' });
    const form = h('form', { class: 'card login', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      try { await api('/login', { method: 'POST', body: { password: pwd.value } }); go('#/reglages'); }
      catch (ex) { err.textContent = ex.message; pwd.select(); }
    } },
    h('div', { class: 'logo' }, '⚙️'), h('h1', {}, 'Réglages'),
    h('p', { class: 'muted' }, 'Les réglages (clé Gemini, limite d\'essais payants) sont protégés par le mot de passe.'),
    pwd, h('div', { style: 'height:14px' }), h('button', { class: 'btn-main', type: 'submit', style: 'width:100%' }, 'Entrer'), err,
    h('div', { style: 'height:10px' }), h('button', { class: 'btn-ghost', type: 'button', style: 'width:100%', onclick: () => go('#/ecrire') }, '← Retour aux livres'));
    $app.replaceChildren(form);
    pwd.focus();
  }

  // ---------- Écran : lecture (sans mot de passe, pour toute la maison) ----------
  function readingTopbar(editHash) {
    return h('div', { class: 'topbar' },
      h('div', { class: 'brand', onclick: () => go('#/') }, '📖 BookIt'), h('div', { class: 'spacer' }),
      h('button', { class: 'btn-main btn-small', onclick: () => go(editHash) }, '✏️ Écrire et modifier'));
  }
  async function viewReading() {
    const books = (await api('/books')).filter((b) => b.progress && (b.progress.written > 0 || b.coverId));
    const shelf = h('div', { class: 'shelf' }, books.map((b) => h('div', { class: 'book-tile read-tile' },
      h('div', { class: 'cover', role: 'button', tabindex: 0, onclick: () => openReader(b.id) }, b.coverId ? thumbImgs(b.coverId) : '📘'),
      h('div', { class: 'meta' },
        h('div', { class: 'title' }, b.title || 'Livre sans titre'),
        b.author ? h('div', { class: 'muted', style: 'font-size:.9rem' }, `par ${b.author}`) : null,
        h('div', { class: 'read-actions' },
          h('button', { class: 'btn-main btn-small', onclick: () => openReader(b.id) }, '🎞️ Lire le livre animé'),
          h('a', { class: 'btn btn-ghost btn-small', href: `/api/books/${b.id}/pdf`, target: '_blank', rel: 'noopener' }, '📄 Livre à imprimer'),
          h('button', { class: 'btn-ghost btn-small', onclick: () => go(commentsHash(b.id)) }, commentsLabel(b.commentCount)))))));
    $app.replaceChildren(
      readingTopbar('#/ecrire'),
      h('div', { class: 'wrap' },
        h('h1', {}, '📚 Nos livres'),
        h('p', { class: 'muted' }, books.length ? 'Touchez un livre pour le lire, avec les images qui bougent et la voix qui raconte.' : 'Il n\'y a pas encore de livre à lire. Ils apparaîtront ici dès qu\'ils auront du texte.'),
        shelf));
  }
  async function openReader(id) {
    const data = await api(`/books/${id}`);
    window.AnimBook.open({ book: data.book, pages: data.pages, effects: data.book.effects, readOnly: true });
  }

  // ---------- Écran : commentaires sur un livre ----------
  const commentsHash = (id) => `#/lire/${id}/commentaires`;
  const commentsLabel = (n) => (n ? `💬 ${n} commentaire${n > 1 ? 's' : ''}` : '💬 Commenter');
  // Le prénom est retenu sur cet appareil ; sans stockage (navigation privée), on le redemande.
  const readerName = {
    get() { try { return localStorage.getItem('bookit-prenom') || ''; } catch { return ''; } },
    set(v) { try { localStorage.setItem('bookit-prenom', v); } catch { /* tant pis */ } },
  };
  async function viewComments(id) {
    const [{ book, pages }, first] = await Promise.all([api(`/books/${id}`), api(`/books/${id}/comments`)]);
    const cover = pages.find((p) => p.kind === 'cover');
    const title = h('h2', {});
    const list = h('div');
    const draw = (comments) => {
      title.textContent = comments.length ? commentsLabel(comments.length) : '💬 Commentaires';
      list.replaceChildren(...(comments.length ? comments.map((c) => h('div', { class: 'comment' },
        h('div', { class: 'comment-head' },
          h('b', {}, c.author || 'Quelqu\'un de la maison'),
          h('span', { class: 'muted' }, new Date(c.createdAt).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })),
          h('button', { class: 'btn-ghost btn-small', title: 'Supprimer ce commentaire', 'aria-label': 'Supprimer ce commentaire', onclick: async () => {
            if (!confirm('Supprimer ce commentaire ?')) return;
            try { draw(await api(`/books/${id}/comments/${c.id}`, { method: 'DELETE' })); } catch (e) { toast('😕 ' + e.message); }
          } }, '🗑')),
        h('p', {}, c.text))) : [h('p', { class: 'muted' }, 'Pas encore de commentaire. Soyez la première personne à en laisser un !')]));
    };
    draw(first);

    const name = h('input', { type: 'text', id: 'comment-name', maxlength: 60, placeholder: 'Votre prénom', value: readerName.get() });
    const text = h('textarea', { id: 'comment-text', rows: 3, maxlength: 2000, placeholder: 'Ce que vous avez aimé, une idée, un petit mot…' });
    const send = h('button', { class: 'btn-main', type: 'submit' }, 'Publier le commentaire');
    const form = h('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (!text.value.trim()) { toast('Écrivez d\'abord votre commentaire.'); text.focus(); return; }
      send.disabled = true;
      try {
        draw(await api(`/books/${id}/comments`, { method: 'POST', body: { author: name.value, text: text.value } }));
        readerName.set(name.value.trim()); text.value = ''; toast('Merci pour votre commentaire ! 💛');
      } catch (ex) { toast('😕 Commentaire non publié : ' + ex.message); }
      finally { send.disabled = false; }
    } },
    h('label', { for: 'comment-name' }, 'Votre prénom'), name,
    h('label', { for: 'comment-text' }, 'Votre commentaire'), text,
    h('div', { style: 'margin-top:14px' }, send));

    $app.replaceChildren(readingTopbar(resumeHash(book)), h('div', { class: 'wrap', style: 'max-width:860px' },
      h('p', {}, h('button', { class: 'btn-ghost btn-small', onclick: () => go('#/') }, '← Tous les livres')),
      h('div', { class: 'card comment-book' },
        thumb(cover, '📘'),
        h('div', {},
          h('h1', {}, book.title || 'Livre sans titre'),
          book.author ? h('p', { class: 'muted' }, `par ${book.author}`) : null,
          h('button', { class: 'btn-main btn-small', onclick: () => openReader(id) }, '🎞️ Lire le livre animé'))),
      h('div', { class: 'card' }, title, list, form)));
  }

  // ---------- Écran : ma bibliothèque ----------
  async function viewLibrary() {
    const books = await api('/books');
    const shelf = h('div', { class: 'shelf' },
      h('div', { class: 'book-tile new', role: 'button', tabindex: 0, onclick: async () => {
        const b = await api('/books', { method: 'POST' });
        toast('Un nouveau livre commence ! ✨');
        go(`#/livre/${b.id}/etape/1`);
      } }, h('div', { class: 'plus' }, '+'), 'Commencer un nouveau livre'),
      books.map((b) => h('div', { class: 'book-tile', role: 'button', tabindex: 0, onclick: () => go(resumeHash(b)) },
        h('div', { class: 'cover' }, b.coverId ? thumbImgs(b.coverId) : '📘'),
        h('div', { class: 'meta' },
          h('div', { class: 'title' }, b.title || 'Livre sans titre'),
          h('div', { class: 'muted', style: 'font-size:.9rem' }, progressText(b.progress)),
          h('div', { class: 'progress' }, h('div', { style: `width:${b.progress.percent}%` })),
          h('a', { class: 'export-link', href: `/api/books/${b.id}/export`, title: 'Enregistrer tout le livre dans un fichier (pour le garder, l\'envoyer ou le réimporter)', onclick: (e) => e.stopPropagation() }, '💾 Exporter'),
          b.commentCount ? h('a', { class: 'export-link', style: 'margin-left:8px', href: commentsHash(b.id), title: 'Lire les commentaires', onclick: (e) => e.stopPropagation() }, commentsLabel(b.commentCount)) : null))));
    // Réimporter un livre exporté (fichier .bookit) : il arrive comme un nouveau livre.
    const trashBox = h('div', { style: 'margin-top:18px' });
    const fileIn = h('input', { type: 'file', accept: '.bookit,application/json', style: 'display:none', onchange: async () => {
      const f = fileIn.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        const b = await api('/books/import', { method: 'POST', body: data });
        toast(`« ${b.title || 'Livre sans titre'} » est de retour dans la bibliothèque ! 📚`);
        viewLibrary();
      } catch (e) { toast('😕 ' + (e instanceof SyntaxError ? 'Ce fichier n\'est pas un livre BookIt.' : e.message)); }
      fileIn.value = '';
    } });
    $app.replaceChildren(topbar(), h('div', { class: 'wrap' },
      h('h1', {}, 'Ma bibliothèque'),
      h('p', { class: 'muted' }, books.length ? 'Touchez un livre pour continuer là où vous vous étiez arrêtée.' : 'Votre premier livre vous attend. Touchez le grand bouton pour commencer !'),
      shelf,
      h('p', { style: 'margin-top:22px' }, fileIn, h('button', { class: 'btn-ghost', onclick: () => fileIn.click() }, '📥 Importer un livre (fichier .bookit)')),
      trashBox));
    // Corbeille : les livres supprimés peuvent être récupérés.
    api('/trash').then((list) => {
      if (!list.length) return;
      trashBox.replaceChildren(h('details', { class: 'card' },
        h('summary', {}, `🗑️ Livres supprimés (${list.length}) : on peut les récupérer`),
        ...list.map((t) => h('div', { class: 'check-row' },
          h('div', {}, h('b', {}, t.title || 'Livre sans titre'), ' ', h('span', { class: 'muted' }, `supprimé le ${new Date(t.deletedAt).toLocaleDateString('fr-FR')}`)),
          h('button', { class: 'btn-ghost btn-small', onclick: async () => { await api(`/trash/${t.id}/restore`, { method: 'POST' }); toast('Livre récupéré ! 📚'); viewLibrary(); } }, '↩️ Récupérer')))));
    }).catch(() => {});
  }
  function thumbImgs(pageId) {
    return [h('img', { src: `/api/pages/${pageId}/drawing/colors`, alt: '', onerror: (e) => e.target.remove() }),
      h('img', { src: `/api/pages/${pageId}/drawing/lines`, alt: '', style: 'background:transparent', onerror: (e) => e.target.remove() })];
  }
  function progressText(p) {
    if (!p.pages) return `Avancement : ${p.percent} %`;
    return `${p.written}/${p.pages} pages écrites · ${p.drawn}/${p.pages} dessinées`;
  }
  function resumeHash(b) {
    const step = Math.min(6, Math.max(1, b.step || 1));
    return step === 5 ? `#/livre/${b.id}/pages` : `#/livre/${b.id}/etape/${step}`;
  }

  // ---------- Les étapes du livre ----------
  const STEPS = [
    { n: 1, label: 'L\'idée' }, { n: 2, label: 'Le héros' }, { n: 3, label: 'L\'histoire' },
    { n: 4, label: 'Les pages' }, { n: 5, label: 'Écrire et dessiner' }, { n: 6, label: 'Mon livre' },
  ];
  function stepHash(id, n) { return n === 5 ? `#/livre/${id}/pages` : `#/livre/${id}/etape/${n}`; }
  function stepsBar(book, current) {
    return h('nav', { class: 'steps' }, STEPS.map((s) => h('button', {
      class: `step-pill${s.n === current ? ' active' : ''}${s.n < (book.step || 1) && s.n !== current ? ' done' : ''}`,
      onclick: () => go(stepHash(book.id, s.n)),
    }, h('span', { class: 'n' }, s.n < (book.step || 1) && s.n !== current ? '✓' : String(s.n)), s.label)),
    h('button', { class: `step-pill check-pill${current === 'check' ? ' active' : ''}`, onclick: () => go(`#/livre/${book.id}/verifier`) }, '🔍 Vérifier mon livre'));
  }

  // Personnages et décors du livre, pour l'atelier (le héros en premier).
  let CHARS = [];
  async function loadBook(id) {
    const data = await api(`/books/${id}`);
    const hero = data.pages.find((p) => p.kind === 'hero');
    CHARS = [
      ...(hero ? [{ id: hero.id, name: data.book.heroName || 'Mon héros', kind: 'hero', hasDrawing: hero.hasDrawing, t: hero.updatedAt }] : []),
      ...data.pages.filter((p) => p.kind === 'asset').sort((a, b) => a.idx - b.idx)
        .map((p) => ({ id: p.id, name: p.text || ASSET_LABEL[p.part] || 'Sans nom', kind: 'asset', type: p.part, hasDrawing: p.hasDrawing, t: p.updatedAt })),
    ];
    return data;
  }
  const ASSET_LABEL = { personnage: 'Personnage', decor: 'Décor', objet: 'Objet' };

  // Champ relié au livre, enregistré tout seul.
  function bookField(book, key, opts = {}) {
    const el = opts.textarea
      ? h('textarea', { placeholder: opts.placeholder || '', rows: opts.rows || 4 })
      : h('input', { type: 'text', placeholder: opts.placeholder || '' });
    el.value = book[key] || '';
    el.addEventListener('input', () => {
      book[key] = el.value;
      saver.set(`book-${key}`, () => api(`/books/${book.id}`, { method: 'PATCH', body: { [key]: el.value } }));
    });
    return el;
  }
  // Grand champ relié au livre, avec le bouton « 🎤 Dicter » en dessous.
  const dictable = (book, el, max) => [el, window.Dictation.bar(el, { max, heroName: book.heroName })];
  function storyField(book, key, opts) { return dictable(book, bookField(book, key, { textarea: true, ...opts }), 5000); }
  function chipsField(book, key, options) {
    const wrap = h('div', { class: 'chips' });
    const draw = () => wrap.replaceChildren(...options.map((o) => h('button', {
      class: `chip${book[key] === o ? ' on' : ''}`, type: 'button',
      onclick: () => { book[key] = book[key] === o ? '' : o; draw(); saver.set(`book-${key}`, () => api(`/books/${book.id}`, { method: 'PATCH', body: { [key]: book[key] } }), 50); },
    }, o)));
    draw();
    return wrap;
  }
  // Choix tout prêts, plus « Autre chose… » qui ouvre un champ pour répondre avec ses mots.
  function chipsOrTextField(book, key, options, placeholder) {
    const isCustom = () => !!book[key] && !options.includes(book[key]);
    let other = isCustom();
    const chips = h('div', { class: 'chips' });
    const input = h('input', { type: 'text', placeholder, 'aria-label': 'Autre chose : écrivez votre réponse', maxlength: 80 });
    input.value = other ? book[key] : '';
    const set = (value, delay) => {
      book[key] = value;
      saver.set(`book-${key}`, () => api(`/books/${book.id}`, { method: 'PATCH', body: { [key]: book[key] } }), delay);
    };
    const chip = (label, on, onclick) => h('button', { class: `chip${on ? ' on' : ''}`, type: 'button', onclick }, label);
    const draw = () => {
      chips.replaceChildren(
        ...options.map((o) => chip(o, !other && book[key] === o, () => { other = false; set(book[key] === o ? '' : o, 50); draw(); })),
        chip('✏️ Autre chose…', other, () => { other = !other; set(other ? input.value.trim() : '', 50); draw(); if (other) input.focus(); }));
      input.hidden = !other;
    };
    input.addEventListener('input', () => set(input.value.trim()));
    draw();
    return h('div', {}, chips, input);
  }
  function helpBox(title, items) { return h('div', { class: 'helpbox' }, h('h3', {}, '💡 ', title), h('ul', {}, items.map((i) => h('li', {}, i)))); }
  function example(label, text) { return h('div', { class: 'example' }, h('b', {}, label, ' '), text); }

  async function nextStep(book, n) {
    if ((book.step || 1) < n) { book.step = n; await api(`/books/${book.id}`, { method: 'PATCH', body: { step: n } }); }
    cheer();
    go(stepHash(book.id, n));
  }
  function navRow(book, n, nextLabel, beforeNext) {
    return h('div', { class: 'nav-row' },
      n > 1 ? h('button', { class: 'btn-ghost', onclick: () => go(stepHash(book.id, n - 1)) }, '← Étape précédente') : h('span'),
      h('button', { class: 'btn-main', onclick: async () => { if (beforeNext && (await beforeNext()) === false) return; nextStep(book, n + 1); } }, nextLabel || 'Étape suivante →'));
  }
  function stepPage(book, n, emoji, title, intro, ...body) {
    $app.replaceChildren(topbar(), stepsBar(book, n), h('div', { class: 'wrap' },
      h('div', { class: 'card' },
        h('div', { class: 'step-head' }, h('div', { class: 'big' }, emoji),
          h('div', {}, h('div', { class: 'muted' }, `Étape ${n} sur 6`), h('h1', {}, title), h('p', { class: 'muted' }, intro))),
        ...body)));
  }

  // Étape 1 : l'idée
  async function viewStep1(id) {
    const { book } = await loadBook(id);
    const msg = bookField(book, 'message', { textarea: true, placeholder: 'Par exemple : on a le droit d\'avoir peur, et on peut quand même essayer.' });
    const ideas = ['L\'amitié', 'Oser essayer', 'La peur du noir', 'Accepter d\'être différent', 'Partager', 'Le premier jour d\'école', 'Grandir', 'L\'amour de la famille'];
    stepPage(book, 1, '💡', 'L\'idée de votre livre',
      'Tout livre commence par une petite idée. Pas besoin qu\'elle soit parfaite : on pourra toujours la changer.',
      h('label', {}, 'Pour quel âge écrivez-vous ?'),
      chipsField(book, 'age', window.BookAges.AGES.map((a) => a.label)),
      h('p', { class: 'hint' }, 'Pour les petits : des phrases courtes et de grandes images. Plus le lecteur est grand, plus le texte peut être long.'),
      h('label', {}, 'Qu\'aimeriez-vous que le lecteur retienne de votre histoire ?'),
      h('p', { class: 'hint' }, 'Touchez une idée pour l\'ajouter, ou écrivez la vôtre.'),
      h('div', { class: 'chips' }, ideas.map((i) => h('button', { class: 'chip', type: 'button', onclick: () => {
        msg.value = msg.value ? `${msg.value.trim()} ${i.toLowerCase()}` : i; msg.dispatchEvent(new Event('input')); msg.focus();
      } }, i))),
      dictable(book, msg, 5000),
      helpBox('Des questions pour trouver votre idée', [
        'Quelle histoire racontiez-vous à vos enfants ou petits-enfants ?',
        'Quel souvenir d\'enfance vous fait encore sourire ?',
        'Qu\'est-ce qui fait peur, ou qui émerveille, un lecteur de cet âge ?',
      ]),
      navRow(book, 1));
  }

  // Étape 2 : le héros
  async function viewStep2(id) {
    const { book, pages } = await loadBook(id);
    const hero = pages.find((p) => p.kind === 'hero');
    const cfg = await api('/config');
    const aiHint = cfg.ai ? h('p', { class: 'hint', style: 'margin-top:10px' }, '✨ L\'IA peut embellir votre dessin, le modifier avec vos mots (« ajoute-lui une écharpe rouge »), ou créer le héros à partir de sa description.') : null;
    stepPage(book, 2, '🦊', 'Votre héros',
      'Le héros, c\'est celui que le lecteur va suivre et aimer tout au long du livre.',
      h('div', { class: 'two-col' },
        h('div', {},
          h('label', {}, 'Comment s\'appelle-t-il ?'), bookField(book, 'heroName', { placeholder: 'Par exemple : Pico' }),
          h('label', {}, 'Qui est-il ?'), chipsOrTextField(book, 'heroKind',
            ['Un enfant', 'Un parent', 'Un grand-parent', 'Un adolescent', 'Un adulte', 'Un animal', 'Un objet magique', 'Une créature inventée'],
            'Par exemple : une maîtresse, un pirate, un nuage…'),
          h('label', {}, 'Qu\'est-ce qu\'il aime ?'), storyField(book, 'heroLikes', { rows: 2, placeholder: 'Les flaques d\'eau, les crêpes, compter les étoiles…' }),
          h('label', {}, 'De quoi a-t-il peur, ou qu\'est-ce qui lui manque ?'),
          h('p', { class: 'hint' }, 'C\'est souvent ce qui fera démarrer l\'histoire !'),
          storyField(book, 'heroFears', { rows: 2, placeholder: 'Il n\'ose pas sauter dans l\'eau…' })),
        h('div', {},
          h('label', {}, 'À quoi ressemble-t-il ?'),
          storyField(book, 'heroDesc', { rows: 3, placeholder: 'Un petit hérisson tout rond, avec une écharpe rouge trop longue.' }),
          h('label', {}, 'Dessinez votre héros'),
          h('p', { class: 'hint' }, 'Dessinez-le ici, ou importez la photo d\'un dessin fait sur papier. Ce dessin restera à côté de vous pour le redessiner pareil sur chaque page.'),
          thumb(hero, 'Pas encore de dessin'),
          h('div', { style: 'height:10px' }),
          h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' },
            h('button', { class: 'btn-main', onclick: () => openDraw(hero, `Le héros : ${book.heroName || 'mon héros'}`, book.heroDesc, null, () => viewStep2(id), null, { heroDesc: book.heroDesc }) }, hero.hasDrawing ? '🎨 Retoucher mon héros' : '🎨 Dessiner mon héros'),
            h('button', { onclick: () => openDraw(hero, `Le héros : ${book.heroName || 'mon héros'}`, book.heroDesc, null, () => viewStep2(id), 'import') }, '📷 Importer un dessin'),
            cfg.ai ? h('button', { class: 'ai-btn', onclick: () => openDraw(hero, `Le héros : ${book.heroName || 'mon héros'}`, book.heroDesc, null, () => viewStep2(id), hero.hasDrawing ? 'edit' : 'create', { heroDesc: book.heroDesc }) }, hero.hasDrawing ? '✨ Modifier avec l\'IA' : '✨ Créer mon héros avec l\'IA') : null),
          aiHint)),
      example('Exemple :', 'Pico est un petit hérisson qui adore compter les étoiles. Mais il a peur de tout ce qui est nouveau.'),
      assetLibrary(book, pages, cfg, () => viewStep2(id)),
      navRow(book, 2));
  }

  // Bibliothèque : autres personnages, décors et objets, réutilisables dans toutes les pages.
  function assetLibrary(book, pages, cfg, refresh) {
    const assets = pages.filter((p) => p.kind === 'asset').sort((a, b) => a.idx - b.idx);
    const add = async (type) => {
      const name = prompt(type === 'decor' ? 'Comment s\'appelle ce décor ? (par exemple : la forêt, la maison de Pico)' : type === 'objet' ? 'Quel est cet objet ? (par exemple : l\'écharpe rouge)' : 'Comment s\'appelle ce personnage ?');
      if (name === null) return;
      await api(`/books/${book.id}/assets`, { method: 'POST', body: { type, name: name.trim() || ASSET_LABEL[type] } });
      refresh();
    };
    const card = (a) => {
      const name = h('input', { type: 'text', value: a.text, placeholder: 'Nom' });
      name.addEventListener('input', () => saver.set(`asset-name-${a.id}`, () => api(`/pages/${a.id}`, { method: 'PATCH', body: { text: name.value } })));
      const desc = h('input', { type: 'text', value: a.imageDesc, placeholder: 'À quoi ressemble-t-il ?' });
      desc.addEventListener('input', () => saver.set(`asset-desc-${a.id}`, () => api(`/pages/${a.id}`, { method: 'PATCH', body: { imageDesc: desc.value } })));
      const title = () => `${ASSET_LABEL[a.part] || 'Personnage'} : ${name.value || 'sans nom'}`;
      return h('div', { class: 'asset-card' },
        h('div', { class: 'muted', style: 'font-size:.85rem' }, { personnage: '🧸 ', decor: '🏡 ', objet: '🎁 ' }[a.part] || '', ASSET_LABEL[a.part] || 'Personnage'),
        thumb(a, 'Pas encore de dessin'), name, desc,
        h('div', { class: 'row' },
          h('button', { onclick: () => openDraw(a, title(), desc.value, null, refresh) }, '🎨 Dessiner'),
          h('button', { onclick: () => openDraw(a, title(), desc.value, null, refresh, 'import') }, '📷 Importer'),
          cfg.ai ? h('button', { class: 'ai-btn', onclick: () => openDraw(a, title(), desc.value, null, refresh, a.hasDrawing ? 'edit' : 'create', { isHero: true, heroDesc: desc.value || name.value }) }, '✨ IA') : null,
          h('button', { title: 'Supprimer', onclick: async () => { if (!confirm(`Supprimer « ${name.value || 'ce dessin'} » ?`)) return; await api(`/pages/${a.id}`, { method: 'DELETE' }); refresh(); } }, '🗑')));
    };
    return h('div', { style: 'margin-top:26px;border-top:2px dashed var(--line);padding-top:18px' },
      h('h2', {}, 'Mes autres personnages et décors'),
      h('p', { class: 'muted' }, 'Les amis du héros, sa maison, la forêt… Dessinez-les une fois, puis posez-les sur n\'importe quelle page. L\'IA les gardera aussi identiques d\'une image à l\'autre.'),
      h('div', { class: 'chips' },
        h('button', { class: 'chip', onclick: () => add('personnage') }, '＋ 🧸 Un personnage'),
        h('button', { class: 'chip', onclick: () => add('decor') }, '＋ 🏡 Un décor'),
        h('button', { class: 'chip', onclick: () => add('objet') }, '＋ 🎁 Un objet')),
      assets.length ? h('div', { class: 'asset-grid' }, assets.map(card)) : null);
  }

  // Étape 3 : l'histoire en 3 temps
  async function viewStep3(id) {
    const { book } = await loadBook(id);
    const who = book.heroName || 'votre héros';
    stepPage(book, 3, '🗺️', 'L\'histoire en trois temps',
      'Presque toutes les histoires suivent le même chemin : un début, un problème, une fin. Quelques phrases suffisent pour chacun.',
      h('label', { class: 'part-debut', style: 'padding:6px 14px;border-radius:12px' }, '1. Le début : ', who, ' dans son monde'),
      h('p', { class: 'hint' }, 'Où vit-il ? Que fait-il d\'habitude ?'),
      storyField(book, 'storyStart', { rows: 3 }),
      example('Exemple :', 'Pico vit au pied d\'un grand chêne. Chaque soir, il compte les étoiles depuis son terrier.'),
      h('label', { class: 'part-probleme', style: 'padding:6px 14px;border-radius:12px' }, '2. Le problème : ce qui arrive'),
      h('p', { class: 'hint' }, 'Qu\'est-ce qui change ? Quelle difficulté doit-il affronter ? Il peut essayer plusieurs fois avant de réussir.'),
      storyField(book, 'storyProblem', { rows: 4 }),
      example('Exemple :', 'Un soir, une étoile tombe dans la forêt. Pico veut la retrouver, mais la forêt est sombre et il a peur. Il essaie une fois, deux fois…'),
      h('label', { class: 'part-fin', style: 'padding:6px 14px;border-radius:12px' }, '3. La fin : comment il s\'en sort'),
      h('p', { class: 'hint' }, 'Comment s\'en sort-il ? Qu\'a-t-il appris ? Une fin douce et rassurante est parfaite.'),
      storyField(book, 'storyEnd', { rows: 3 }),
      example('Exemple :', 'Avec l\'aide d\'une luciole, Pico retrouve l\'étoile. Il découvre que la nuit, c\'est aussi plein d\'amis.'),
      navRow(book, 3));
  }

  // Étape 4 : le découpage en pages
  async function viewStep4(id) {
    const data = await loadBook(id);
    const { book } = data;
    let pages = data.pages.filter((p) => p.kind === 'page');
    const grid = h('div');
    const PARTS = { debut: 'Début', probleme: 'Problème', fin: 'Fin' };

    function drawGrid() {
      if (!pages.length) {
        grid.replaceChildren(h('p', { class: 'muted' }, 'Choisissez d\'abord un nombre de pages ci-dessus.'));
        return;
      }
      grid.replaceChildren(
        h('div', { class: 'part-legend' }, Object.entries(PARTS).map(([k, v]) => h('span', { class: `part-${k}` }, v, ' : ', pages.filter((p) => p.part === k).length, ' pages'))),
        h('div', { class: 'page-grid' }, pages.map((p, i) => h('div', { class: `page-card part-${p.part}` },
          h('div', { class: 'num' }, `Page ${i + 1}`),
          h('select', { onchange: async (e) => { p.part = e.target.value; await api(`/pages/${p.id}`, { method: 'PATCH', body: { part: p.part } }); drawGrid(); } },
            Object.entries(PARTS).map(([k, v]) => { const o = h('option', { value: k }, v); if (k === p.part) o.selected = true; return o; })),
          h('div', { class: 'muted', style: 'font-size:.85rem;min-height:1.2em' }, p.text ? `« ${p.text.slice(0, 40)}${p.text.length > 40 ? '…' : ''} »` : ''),
          h('div', { class: 'tools' },
            h('button', { title: 'Avancer', disabled: i === 0, onclick: () => movePage(i, -1) }, '◀'),
            h('button', { title: 'Reculer', disabled: i === pages.length - 1, onclick: () => movePage(i, 1) }, '▶'),
            h('button', { title: 'Ajouter une page après', onclick: async () => { pages = (await api(`/books/${id}/pages`, { method: 'POST', body: { afterIdx: p.idx } })).filter((x) => x.kind === 'page'); drawGrid(); } }, '＋'),
            h('button', { title: 'Supprimer', onclick: async () => {
              if ((p.text || p.hasDrawing) && !confirm('Cette page contient déjà du texte ou un dessin. La supprimer quand même ?')) return;
              pages = (await api(`/pages/${p.id}`, { method: 'DELETE' })).filter((x) => x.kind === 'page'); drawGrid();
            } }, '🗑'))))));
    }
    async function movePage(i, d) {
      const ids = pages.map((p) => p.id);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      pages = (await api(`/books/${id}/reorder`, { method: 'POST', body: { ids } })).filter((x) => x.kind === 'page');
      drawGrid();
    }
    const counts = [
      { n: 8, t: 'Tout court' }, { n: 12, t: 'Idéal pour un premier livre' }, { n: 16, t: 'Un vrai petit album' }, { n: 24, t: 'Un grand album' },
    ];
    stepPage(book, 4, '📄', 'Le découpage en pages',
      'Combien de pages pour votre histoire ? Chaque page aura un petit texte et un dessin. BookIt répartit les pages entre le début, le problème et la fin.',
      h('div', { class: 'chips' }, counts.map((c) => h('button', { class: `chip${pages.length === c.n ? ' on' : ''}`, onclick: async () => {
        if (pages.length > c.n && pages.slice(c.n).some((p) => p.text || p.hasDrawing)) toast('Les pages déjà remplies sont gardées.');
        pages = (await api(`/books/${id}/page-count`, { method: 'POST', body: { count: c.n } })).filter((x) => x.kind === 'page');
        book.step = Math.max(book.step || 1, 4);
        viewStep4(id);
      } }, h('b', {}, `${c.n} pages`), ' · ', c.t))),
      h('p', { class: 'hint' }, 'Conseil : pour un premier livre, 12 pages, c\'est déjà une belle aventure. Vous pourrez ajouter ou enlever des pages plus tard.'),
      h('div', { style: 'height:12px' }), grid,
      navRow(book, 4, 'Commencer à écrire et dessiner →', () => { if (!pages.length) { toast('Choisissez d\'abord un nombre de pages.'); return false; } }));
    drawGrid();
  }

  // Étape 5 : l'atelier des pages
  async function viewPages(id, pageId) {
    const data = await loadBook(id);
    const { book } = data;
    const pages = data.pages.filter((p) => p.kind === 'page');
    const hero = data.pages.find((p) => p.kind === 'hero');
    if (!pages.length) { toast('Choisissons d\'abord le nombre de pages.'); go(`#/livre/${id}/etape/4`); return; }
    if ((book.step || 1) < 5) api(`/books/${id}`, { method: 'PATCH', body: { step: 5 } });
    let i = Math.max(0, pages.findIndex((p) => p.id === pageId));
    const page = pages[i];
    const PART_TXT = { debut: ['Début', book.storyStart], probleme: ['Problème', book.storyProblem], fin: ['Fin', book.storyEnd] };

    const rail = h('div', { class: 'rail' }, pages.map((p, k) => h('button', {
      class: `rail-item${k === i ? ' on' : ''}`, onclick: () => go(`#/livre/${id}/pages/${p.id}`),
    }, thumb(p, ''), h('div', { class: 'lbl' }, h('span', {}, `Page ${k + 1}`), h('span', { class: 'ok' }, `${p.text.trim() ? '✍️' : ''}${p.hasDrawing ? '🎨' : ''}`)))));

    const counter = h('div', { class: 'counter' });
    const text = h('textarea', { rows: 4, placeholder: 'Écrivez ici le texte de cette page…', style: 'font-size:1.2rem' });
    text.value = page.text;
    const maxWords = window.BookAges.ageInfo(book.age).words;
    const updCounter = () => {
      const words = text.value.trim() ? text.value.trim().split(/\s+/).length : 0;
      counter.textContent = words > maxWords ? `${words} mots : c'est un peu long pour une page, on peut couper en deux ?` : `${words} mot${words > 1 ? 's' : ''}`;
      counter.classList.toggle('long', words > maxWords);
    };
    updCounter();
    let wasEmpty = !page.text.trim();
    text.addEventListener('input', () => {
      updCounter(); page.text = text.value;
      saver.set(`page-text-${page.id}`, async () => {
        await api(`/pages/${page.id}`, { method: 'PATCH', body: { text: text.value } });
        if (wasEmpty && text.value.trim().length > 20) { wasEmpty = false; cheer(); }
      });
    });
    const desc = h('textarea', { rows: 2, placeholder: 'Par exemple : Pico regarde le ciel, assis sur une pierre.' });
    desc.value = page.imageDesc;
    desc.addEventListener('input', () => { page.imageDesc = desc.value; saver.set(`page-desc-${page.id}`, () => api(`/pages/${page.id}`, { method: 'PATCH', body: { imageDesc: desc.value } })); });

    const effects = { ...(book.effects || {}) };
    const auto = window.AnimBook.autoEffect(`${page.text} ${page.imageDesc}`);
    const effectSelect = h('select', { onchange: (e) => {
      effects[page.id] = e.target.value; book.effects = effects;
      saver.set('effects', () => api(`/books/${id}`, { method: 'PATCH', body: { effects } }), 100);
    } }, Object.entries(window.AnimBook.EFFECTS).map(([k, v]) => {
      const o = h('option', { value: k }, k === 'auto' ? `Automatique (${window.AnimBook.EFFECTS[auto]})` : v);
      if ((effects[page.id] || 'auto') === k) o.selected = true; return o;
    }));
    const [partName, partText] = PART_TXT[page.part] || ['', ''];
    const note = [page.text, page.imageDesc].filter(Boolean).join('\n\n');
    const editor = h('div', { class: 'card' },
      h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap' },
        h('h2', { style: 'margin:0' }, `Page ${i + 1} sur ${pages.length}`),
        h('div', { style: 'display:flex;gap:8px' },
          h('button', { class: 'btn-ghost btn-small', disabled: i === 0, onclick: () => go(`#/livre/${id}/pages/${pages[i - 1].id}`) }, '← Page précédente'),
          h('button', { class: 'btn-ghost btn-small', disabled: i === pages.length - 1, onclick: () => go(`#/livre/${id}/pages/${pages[i + 1].id}`) }, 'Page suivante →'))),
      partName ? h('div', { class: `part-reminder part-${page.part}`, style: 'margin-top:12px' }, h('b', {}, `Cette page fait partie du ${partName.toLowerCase()} : `), partText || h('i', {}, 'à écrire à l\'étape 3')) : null,
      h('div', { class: 'two-col' },
        h('div', {},
          h('label', {}, '✍️ Le texte de la page'),
          h('p', { class: 'hint' }, 'Une à trois phrases suffisent souvent. Lisez-les à voix haute : ça sonne bien ?'),
          text, counter, window.Dictation.bar(text, { max: 2000, heroName: book.heroName }),
          h('label', {}, '🖼️ Ce qu\'on voit sur l\'image'),
          dictable(book, desc, 2000)),
        h('div', {},
          h('label', {}, '🎨 L\'illustration'),
          thumb(page, 'Pas encore de dessin'),
          h('div', { style: 'height:12px' }),
          h('button', { class: 'btn-main', style: 'width:100%', onclick: () => openDraw(page, `Page ${i + 1}`, [page.text, page.imageDesc].filter(Boolean).join('\n\n') || note, hero && hero.hasDrawing ? hero.id : null, () => viewPages(id, page.id)) },
            page.hasDrawing ? '🎨 Continuer le dessin' : '🎨 Dessiner cette page'),
          h('label', {}, '🎞️ Effet dans le livre animé'),
          effectSelect)),
      h('div', { class: 'nav-row' },
        h('button', { class: 'btn-ghost', onclick: () => go(`#/livre/${id}/etape/4`) }, '← Le découpage'),
        i < pages.length - 1
          ? h('button', { class: 'btn-main', onclick: () => go(`#/livre/${id}/pages/${pages[i + 1].id}`) }, 'Page suivante →')
          : h('button', { class: 'btn-main', onclick: () => nextStep(book, 6) }, 'Passer à la couverture →')));

    $app.replaceChildren(topbar(), stepsBar(book, 5), h('div', { class: 'wrap', style: 'max-width:1300px' },
      h('div', { class: 'studio' }, rail, editor)));
    rail.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // Vérifier mon livre : vérifications gratuites, puis relecture du texte par l'IA si on le demande.
  async function viewCheck(id) {
    const { book, pages } = await loadBook(id);
    const inner = pages.filter((p) => p.kind === 'page').sort((a, b) => a.idx - b.idx);
    const { issues, aiAvailable, localAvailable } = await api(`/books/${id}/check`);
    const pageLink = (n) => h('button', { class: 'btn-ghost btn-small', onclick: () => go(`#/livre/${id}/pages/${inner[n - 1].id}`) }, `Aller à la page ${n} →`);
    const warn = issues.filter((x) => x.level === 'warn').length;
    const general = issues.filter((x) => x.page == null);
    const byPage = new Map();
    issues.filter((x) => x.page != null).forEach((x) => { if (!byPage.has(x.page)) byPage.set(x.page, []); byPage.get(x.page).push(x); });
    const icon = (l) => (l === 'warn' ? '⚠️ ' : '💡 ');

    const aiBox = h('div');
    const freeBtn = localAvailable ? h('button', { class: 'btn-main ai-btn', style: 'color:var(--ink)', onclick: () => runAI('local') }, '🏠 Relecture gratuite (IA de la maison)') : null;
    const paidBtn = aiAvailable ? h('button', { class: localAvailable ? 'btn-ghost' : 'btn-main ai-btn', style: localAvailable ? '' : 'color:var(--ink)', onclick: () => runAI('gemini') }, localAvailable ? '☁️ Relecture Gemini (moins d\'un centime)' : '✨ Faire relire le texte par l\'IA') : null;
    const aiBtn = h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' }, freeBtn, paidBtn);
    // Avant / après, mot à mot : ce qui est retiré est barré, ce qui est ajouté est surligné.
    function wordDiff(a, b) {
      const A = a.split(/(\s+)/), B = b.split(/(\s+)/);
      const L = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
      for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
      const before = [], after = []; let i = 0, j = 0;
      while (i < A.length || j < B.length) {
        if (i < A.length && j < B.length && A[i] === B[j]) { before.push(A[i]); after.push(B[j]); i++; j++; }
        else if (j < B.length && (i >= A.length || L[i][j + 1] >= L[i + 1][j])) { after.push(/\S/.test(B[j]) ? h('ins', {}, B[j]) : B[j]); j++; }
        else { before.push(/\S/.test(A[i]) ? h('del', {}, A[i]) : A[i]); i++; }
      }
      return [before, after];
    }
    function reviewCard(p) {
      const card = h('div', { class: 'card', style: 'padding:18px' },
        h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap' }, h('h3', { style: 'margin:0' }, `Page ${p.page}`), pageLink(p.page)),
        p.notes.length ? h('ul', { style: 'margin:8px 0' }, p.notes.map((n) => h('li', {}, n))) : null);
      const proposal = p.suggestion || p.corrected;
      if (!proposal) return card;
      const [before, after] = wordDiff(p.original, proposal);
      const state = h('div', { class: 'hint', style: 'min-height:1.3em' });
      const keep = h('button', { class: 'btn-main btn-small', onclick: async () => {
        await api(`/pages/${p.pageId}`, { method: 'PATCH', body: { text: proposal } });
        keep.style.display = 'none'; refuse.style.display = 'none'; undo.style.display = '';
        state.textContent = '✅ Proposition gardée.'; card.classList.add('kept'); toast('Texte mis à jour ✍️');
      } }, '✅ Garder la proposition');
      const refuse = h('button', { class: 'btn-ghost btn-small', onclick: () => {
        keep.style.display = 'none'; refuse.style.display = 'none'; undo.style.display = 'none';
        state.textContent = 'Votre texte reste tel quel.'; card.classList.add('refused');
      } }, '✖ Garder mon texte');
      const undo = h('button', { class: 'btn-ghost btn-small', style: 'display:none', onclick: async () => {
        await api(`/pages/${p.pageId}`, { method: 'PATCH', body: { text: p.original } });
        undo.style.display = 'none'; keep.style.display = ''; refuse.style.display = '';
        state.textContent = '↩️ Votre texte d\'avant est revenu.'; card.classList.remove('kept');
      } }, '↩️ Revenir à mon texte');
      card.append(
        h('div', { class: 'diff' },
          h('div', {}, h('b', {}, 'Avant (votre texte)'), h('p', {}, ...before)),
          h('div', {}, h('b', {}, p.suggestion ? 'Après (proposition)' : 'Après (fautes corrigées)'), h('p', {}, ...after))),
        h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin-top:10px' }, keep, refuse, undo), state);
      return card;
    }
    async function runAI(provider, force = false) {
      [freeBtn, paidBtn].forEach((b) => b && (b.disabled = true));
      aiBox.replaceChildren(h('p', { class: 'muted' }, provider === 'local' ? '⏳ L\'IA de la maison relit votre livre… (cela peut prendre une minute)' : '⏳ L\'IA relit votre livre… (quelques secondes)'));
      try {
        const r = await api(`/books/${id}/review`, { method: 'POST', body: { provider, force } });
        aiBox.replaceChildren(...[
          r.cached ? h('p', { class: 'hint' }, 'Le texte n\'a pas changé depuis la dernière relecture : voici le même résultat, sans nouveau coût.') : null,
          r.general.length ? h('div', { class: 'helpbox' }, h('h3', {}, '📖 Sur l\'histoire'), h('ul', {}, r.general.map((g) => h('li', {}, g)))) : null,
          !r.pages.length ? h('p', {}, '🎉 Aucune faute trouvée, bravo !') : null,
          ...r.pages.map((p) => reviewCard(p))].filter(Boolean),
          h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn-ghost btn-small', onclick: () => runAI(provider, true) }, provider === 'local' ? '🔄 Nouvelle relecture (gratuite)' : '🔄 Nouvelle relecture (moins d\'un centime)')));
      } catch (e) { aiBox.replaceChildren(h('p', { style: 'color:#a33' }, '😕 ' + e.message)); }
      finally { [freeBtn, paidBtn].forEach((b) => b && (b.disabled = false)); }
    }

    $app.replaceChildren(topbar(), stepsBar(book, 'check'), h('div', { class: 'wrap' },
      h('div', { class: 'card' },
        h('div', { class: 'step-head' }, h('div', { class: 'big' }, '🔍'),
          h('div', {}, h('h1', {}, 'Vérifier mon livre'), h('p', { class: 'muted' }, 'BookIt regarde la mise en page et ce qu\'il reste à faire. L\'IA peut ensuite relire le texte.'))),
        h('h2', {}, warn ? `${warn} point${warn > 1 ? 's' : ''} à regarder` : '✅ La mise en page est bonne'),
        general.length ? h('ul', {}, general.map((x) => h('li', {}, icon(x.level), x.msg))) : null,
        ...[...byPage.entries()].map(([n, list]) => h('div', { class: 'check-row' },
          h('div', {}, h('b', {}, `Page ${n}`), h('ul', { style: 'margin:4px 0' }, list.map((x) => h('li', {}, icon(x.level), x.msg)))), pageLink(n))),
        !issues.length ? h('p', {}, '🎉 Tout est prêt. Votre livre peut être imprimé !') : null),
      h('div', { class: 'card' },
        h('h2', {}, '✨ Relecture du texte par l\'IA'),
        aiAvailable || localAvailable
          ? h('div', {}, h('p', { class: 'muted' }, localAvailable ? 'L\'IA corrige les fautes et donne quelques conseils. Celle de la maison est gratuite ; Gemini est souvent plus fine et coûte moins d\'un centime.' : 'L\'IA corrige les fautes et donne quelques conseils. Elle ne lit que le texte (pas les images) : cela coûte moins d\'un centime, et rien si le texte n\'a pas changé.'), aiBtn, h('div', { style: 'height:14px' }), aiBox)
          : h('p', { class: 'muted' }, 'Pour faire relire le texte par l\'IA, ajoutez une clé Gemini ou l\'adresse d\'Ollama dans ⚙️ Réglages.'))));
  }

  // Étape 6 : la couverture et le PDF
  async function viewStep6(id) {
    const data = await loadBook(id);
    const { book, progress } = data;
    const cover = data.pages.find((p) => p.kind === 'cover');
    const hero = data.pages.find((p) => p.kind === 'hero');
    const frame = h('iframe', { class: 'pdf-frame', title: 'Aperçu du livre' });
    const refreshPreview = () => { frame.src = `/api/books/${id}/pdf?t=${Date.now()}#view=FitH`; };
    const missing = [];
    if (!book.title) missing.push('un titre');
    if (progress.written < progress.pages) missing.push(`le texte de ${progress.pages - progress.written} page(s)`);
    if (progress.drawn < progress.pages) missing.push(`le dessin de ${progress.pages - progress.drawn} page(s)`);
    if (!progress.cover) missing.push('le dessin de couverture');

    stepPage(book, 6, '📚', 'Votre livre',
      'Dernière ligne droite : un titre, une couverture, et votre livre est prêt à imprimer !',
      h('div', { class: 'two-col' },
        h('div', {},
          h('label', {}, 'Le titre du livre'), bookField(book, 'title', { placeholder: 'Par exemple : Pico et l\'étoile perdue' }),
          h('label', {}, 'Votre nom d\'autrice'), bookField(book, 'author', { placeholder: 'Votre prénom et nom' }),
          h('label', {}, 'Une dédicace (facultatif)'),
          storyField(book, 'dedication', { rows: 2, placeholder: 'Pour Léa et Tom, qui m\'ont donné envie d\'écrire.' })),
        h('div', {},
          h('label', {}, 'Le dessin de couverture'),
          thumb(cover, 'Pas encore de couverture'),
          h('div', { style: 'height:12px' }),
          h('button', { class: 'btn-main', style: 'width:100%', onclick: () => openDraw(cover, 'La couverture', `Le titre « ${book.title || '…'} » sera écrit au-dessus du dessin.`, hero && hero.hasDrawing ? hero.id : null, () => viewStep6(id)) }, '🎨 Dessiner la couverture'))),
      h('div', { style: 'height:18px' }),
      missing.length
        ? h('div', { class: 'helpbox' }, h('h3', {}, 'Il reste encore un peu à faire'), h('p', { style: 'margin:0' }, `Il manque ${missing.join(', ')}. Vous pouvez déjà regarder l'aperçu !`))
        : h('div', { class: 'celebrate card' }, h('div', { class: 'big' }, '🎉'), h('h2', {}, 'Bravo ! Votre livre est terminé !'), h('p', {}, 'Téléchargez-le et imprimez-le pour le tenir entre vos mains.')),
      h('div', { style: 'display:flex;gap:12px;flex-wrap:wrap;margin:14px 0' },
        h('button', { class: 'btn-ghost', onclick: async () => { refreshPreview(); } }, '🔄 Mettre à jour l\'aperçu'),
        h('button', { class: 'btn-ghost', onclick: () => go(`#/livre/${id}/verifier`) }, '🔍 Vérifier mon livre'),
        h('button', { class: 'btn-main ai-btn', style: 'color:var(--ink)', onclick: () => window.AnimBook.open({ book, pages: data.pages, effects: book.effects }) }, '🎞️ Voir le livre animé'),
        h('a', { class: 'btn btn-main', href: `/api/books/${id}/pdf?download=1` }, '⬇️ Télécharger le PDF')),
      h('p', { class: 'hint' }, 'Pour imprimer : ouvrez le PDF, choisissez « A4 », orientation « Paysage », et « Taille réelle » (ou 100 %). Un papier un peu épais (120 g ou plus) rend les couleurs plus belles.'),
      frame,
      h('div', { class: 'nav-row' },
        h('button', { class: 'btn-ghost', onclick: () => go(`#/livre/${id}/pages`) }, '← Retour aux pages'),
        h('button', { class: 'btn-ghost btn-danger', onclick: async () => {
          if (!confirm('Supprimer définitivement ce livre et tous ses dessins ?')) return;
          if (!confirm('Vraiment ? (Il restera récupérable dans « Livres supprimés », en bas de la bibliothèque.)')) return;
          await api(`/books/${id}`, { method: 'DELETE' }); go('#/ecrire');
        } }, 'Supprimer ce livre')));
    setTimeout(refreshPreview, 300);
  }

  function openDraw(page, title, note, heroPageId, after, start, extra) {
    window.DrawStudio.open({
      pageId: page.id, title, note, heroPageId, onClose: after,
      startImport: start === 'import', startAI: start && start !== 'import' ? start : null,
      isHero: page.kind === 'hero', characters: CHARS, ...(extra || {}),
    });
  }

  // ---------- Écran : réglages ----------
  async function viewSettings() {
    let st = await api('/settings');
    const result = (el, r) => { el.textContent = (r.ok ? '✅ ' : '⚠️ ') + r.message; el.style.color = r.ok ? '#2f7a4f' : '#a33'; };

    // Google Gemini (payant)
    const keyInput = h('input', { type: 'password', placeholder: st.geminiKeySet ? `Clé enregistrée (${st.geminiKeyHint}). Collez-en une autre pour la changer.` : 'Collez ici votre clé (elle commence souvent par AIza…)', autocomplete: 'off' });
    const keyMsg = h('div', { class: 'hint', style: 'margin-top:8px;min-height:1.4em' });
    const keyState = h('div', { class: 'muted' });
    const drawKeyState = () => keyState.replaceChildren(st.geminiKeySet ? `✅ Une clé est enregistrée (${st.geminiKeyHint}).` : 'Aucune clé enregistrée : l\'IA payante est désactivée.');
    drawKeyState();

    // IA locale (gratuite)
    const urlInput = h('input', { type: 'text', placeholder: 'Par exemple : http://192.168.2.1:11434', value: st.localAiUrl || '' });
    const urlMsg = h('div', { class: 'hint', style: 'margin-top:8px;min-height:1.4em' });

    const limitInput = h('input', { type: 'text', inputmode: 'numeric', value: String(st.aiDailyLimit), style: 'max-width:140px' });
    const limitMsg = h('div', { class: 'hint', style: 'margin-top:8px;min-height:1.4em' });

    async function save(body, msgEl, okText) {
      try { st = await api('/settings', { method: 'PUT', body }); result(msgEl, { ok: true, message: okText }); drawKeyState(); return true; }
      catch (e) { result(msgEl, { ok: false, message: e.message }); return false; }
    }

    $app.replaceChildren(topbar(), h('div', { class: 'wrap', style: 'max-width:860px' },
      h('h1', {}, '⚙️ Réglages'),
      h('p', { class: 'muted' }, 'Ici, on branche les IA qui embellissent les dessins. Rien n\'est obligatoire : sans IA, BookIt marche très bien.'),

      h('div', { class: 'card' },
        h('h2', {}, '☁️ IA payante : Google Gemini'),
        h('p', {}, 'Le meilleur résultat, pour environ 3 à 7 centimes par essai. Le dessin est envoyé à Google pour être traité.'),
        h('ol', { class: 'muted', style: 'padding-left:22px' },
          h('li', {}, 'Ouvrez ', h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener' }, 'aistudio.google.com/apikey'), ' et connectez-vous avec un compte Google.'),
          h('li', {}, 'Cliquez sur « Create API key », puis activez la facturation (les images ne sont pas gratuites).'),
          h('li', {}, 'Copiez la clé et collez-la ci-dessous.')),
        keyState,
        h('label', {}, 'Clé API Gemini'), keyInput,
        h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin-top:12px' },
          h('button', { class: 'btn-main', onclick: async () => {
            if (!keyInput.value.trim()) { result(keyMsg, { ok: false, message: 'Collez d\'abord une clé.' }); return; }
            const t = await api('/settings/test', { method: 'POST', body: { kind: 'gemini', value: keyInput.value } });
            if (!t.ok) { result(keyMsg, t); return; }
            if (await save({ geminiKey: keyInput.value }, keyMsg, 'Clé vérifiée et enregistrée.')) keyInput.value = '';
          } }, 'Vérifier et enregistrer'),
          h('button', { class: 'btn-ghost', onclick: async () => result(keyMsg, await api('/settings/test', { method: 'POST', body: { kind: 'gemini' } })) }, 'Tester la clé enregistrée'),
          h('button', { class: 'btn-ghost btn-danger', onclick: async () => { if (confirm('Retirer la clé Gemini ?')) save({ geminiKey: '' }, keyMsg, 'Clé retirée.'); } }, 'Retirer la clé')),
        keyMsg,
        h('label', {}, 'Nombre maximum d\'essais payants par jour'),
        h('p', { class: 'hint' }, `Pour garder le coût sous contrôle. Essais restants aujourd'hui : ${st.aiRemaining}.`),
        h('div', { style: 'display:flex;gap:10px;align-items:center' }, limitInput,
          h('button', { class: 'btn-ghost', onclick: () => save({ aiDailyLimit: limitInput.value }, limitMsg, 'Limite enregistrée.') }, 'Enregistrer')),
        limitMsg),

      h('div', { class: 'card' },
        h('h2', {}, '🏠 IA gratuite : dans la maison'),
        h('p', {}, 'Rien ne sort de la maison et c\'est gratuit. BookIt sait utiliser Ollama (adresse souvent http://<serveur>:11434) ou Stable Diffusion WebUI Forge (lancé avec --api --listen). Avec Ollama, la relecture du texte devient aussi gratuite.'),
        h('label', {}, 'Adresse de l\'IA de la maison'), urlInput,
        h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin-top:12px' },
          h('button', { class: 'btn-main', onclick: async () => {
            const v = urlInput.value.trim();
            if (v) { const t = await api('/settings/test', { method: 'POST', body: { kind: 'local', value: v } }); if (!t.ok) { result(urlMsg, t); if (!confirm('L\'IA ne répond pas pour l\'instant. Enregistrer l\'adresse quand même ?')) return; } }
            save({ localAiUrl: v }, urlMsg, v ? 'Adresse enregistrée.' : 'IA de la maison retirée.');
          } }, 'Vérifier et enregistrer'),
          h('button', { class: 'btn-ghost', onclick: async () => result(urlMsg, await api('/settings/test', { method: 'POST', body: { kind: 'local', value: urlInput.value } })) }, 'Tester')),
        urlMsg),

      voiceCard(),
      h('button', { class: 'btn-ghost', onclick: () => go('#/ecrire') }, '← Retour à ma bibliothèque')));

    function voiceCard() {
      const msg = h('div', { class: 'hint', style: 'margin-top:8px;min-height:1.4em' });
      const sel = h('select', {}, ...st.voiceOptions.flatMap((o) => (o.voices.length
        ? o.voices.map((v) => h('option', { value: `${o.provider}|${v.id}` }, `${o.label} · ${v.label}`))
        : [h('option', { value: `${o.provider}|` }, o.label)])));
      sel.value = `${st.voice.provider}|${st.voice.voice}`;
      return h('div', { class: 'card' },
        h('h2', {}, '🎙️ Voix du livre animé'),
        h('p', {}, 'La voix qui lit l\'histoire dans le livre animé (et dans la vidéo). Chaque page n\'est enregistrée qu\'une seule fois, puis réutilisée.'),
        h('p', { class: 'muted' }, 'La voix Gemini coûte environ 1 centime par page, une seule fois. Elle apparaît quand une clé Gemini est enregistrée.'),
        h('label', {}, 'Voix par défaut'), sel,
        h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn-main', onclick: async () => {
          const [ttsProvider, ttsVoice] = sel.value.split('|');
          await save({ ttsProvider, ttsVoice }, msg, 'Voix enregistrée.');
        } }, 'Enregistrer')),
        msg);
    }
  }

  // ---------- Navigation ----------
  async function route() {
    const hash = location.hash || '#/';
    const parts = hash.replace(/^#\/?/, '').split('/');
    try {
      if (parts[0] === 'connexion') return viewLogin();
      const me = await fetch('/api/me').then((r) => r.json());
      if (parts[0] === 'lire' && parts[1]) return await viewComments(parts[1]);
      if (parts[0] === 'ecrire') return await viewLibrary();
      if (parts[0] === 'reglages') return me.loggedIn ? await viewSettings() : go('#/connexion');
      if (parts[0] === 'livre' && parts[1]) {
        const id = parts[1];
        if (parts[2] === 'verifier') return await viewCheck(id);
        if (parts[2] === 'pages') return await viewPages(id, parts[3]);
        const n = Number(parts[3]) || 1;
        return await [viewStep1, viewStep2, viewStep3, viewStep4, viewPages, viewStep6][Math.min(6, Math.max(1, n)) - 1](id);
      }
      return await viewReading(); // BookIt s'ouvre en mode lecture
    } catch (e) {
      if (e.message !== 'non connecté') {
        console.error(e);
        $app.replaceChildren(topbar(), h('div', { class: 'wrap' }, h('div', { class: 'card' },
          h('h2', {}, 'Oups, quelque chose ne va pas'), h('p', {}, e.message), h('button', { class: 'btn-main', onclick: () => go('#/ecrire') }, 'Retour à ma bibliothèque'))));
      }
    }
  }
  window.addEventListener('hashchange', () => { window.scrollTo(0, 0); route(); });
  route();
})();
