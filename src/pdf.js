'use strict';
// Fabrique le PDF du livre, au format A4 paysage, prêt à imprimer à la maison.
const PDFDocument = require('pdfkit');
const fs = require('node:fs');
const path = require('node:path');
const { getBook, listPages, drawingPath } = require('./db');

const FONT_DIR = path.join(path.dirname(require.resolve('@fontsource/andika/package.json')), 'files');
const FONT = path.join(FONT_DIR, 'andika-latin-400-normal.woff');
const FONT_BOLD = path.join(FONT_DIR, 'andika-latin-700-normal.woff');
const FONT_ITALIC = path.join(FONT_DIR, 'andika-latin-400-italic.woff');

const W = 841.89; // A4 paysage, en points
const H = 595.28;
const M = 34; // marge de sécurité (12 mm) pour les imprimantes de bureau
const CANVAS_RATIO = 1600 / 880; // même proportion que la zone de dessin

function drawImage(doc, pageId, x, y, w, h) {
  let drawn = false;
  for (const layer of ['colors', 'lines']) {
    const file = drawingPath(pageId, layer);
    if (fs.existsSync(file)) {
      doc.image(file, x, y, { width: w, height: h });
      drawn = true;
    }
  }
  return drawn;
}

function fitText(doc, text, font, maxSize, minSize, w, h) {
  let size = maxSize;
  doc.font(font);
  while (size > minSize) {
    doc.fontSize(size);
    if (doc.heightOfString(text, { width: w, align: 'center', lineGap: size * 0.25 }) <= h) break;
    size -= 1;
  }
  return size;
}

function buildPdf(bookId, out) {
  const book = getBook(bookId);
  if (!book) throw new Error('livre introuvable');
  const pages = listPages(bookId);
  const cover = pages.find((p) => p.kind === 'cover');
  const inner = pages.filter((p) => p.kind === 'page').sort((a, b) => a.idx - b.idx);
  const title = book.title || 'Mon livre';
  const author = book.author || '';

  const doc = new PDFDocument({
    size: 'A4', layout: 'landscape', margin: 0, autoFirstPage: false,
    info: { Title: title, Author: author, Creator: 'BookIt' },
  });
  doc.registerFont('texte', FONT);
  doc.registerFont('gras', FONT_BOLD);
  doc.registerFont('italique', FONT_ITALIC);
  doc.pipe(out);

  // 1. Couverture : titre, dessin, nom de l'autrice.
  doc.addPage();
  const titleH = 80;
  const tSize = fitText(doc, title, 'gras', 44, 22, W - 2 * M, titleH);
  doc.font('gras').fontSize(tSize).fillColor('#2b2b2b')
    .text(title, M, M, { width: W - 2 * M, height: titleH, align: 'center' });
  const imgTop = M + titleH + 6;
  const imgBottom = H - M - 40;
  let ih = imgBottom - imgTop;
  let iw = ih * CANVAS_RATIO;
  if (iw > W - 2 * M) { iw = W - 2 * M; ih = iw / CANVAS_RATIO; }
  if (cover) drawImage(doc, cover.id, (W - iw) / 2, imgTop, iw, ih);
  if (author) {
    doc.font('texte').fontSize(20).fillColor('#444').text(author, M, H - M - 30, { width: W - 2 * M, align: 'center' });
  }

  // 2. Dédicace (facultative).
  if (book.dedication && book.dedication.trim()) {
    doc.addPage();
    const size = fitText(doc, book.dedication, 'italique', 24, 12, W - 4 * M, H - 4 * M);
    doc.font('italique').fontSize(size).fillColor('#444');
    const h = doc.heightOfString(book.dedication, { width: W - 4 * M, align: 'center' });
    doc.text(book.dedication, 2 * M, (H - h) / 2, { width: W - 4 * M, align: 'center' });
  }

  // 3. Pages intérieures : illustration en haut, texte en bas.
  const pw = W - 2 * M;
  const ph = pw / CANVAS_RATIO;
  const textTop = M + ph + 14;
  const textH = H - M - 14 - textTop;
  inner.forEach((p, i) => {
    doc.addPage();
    drawImage(doc, p.id, M, M, pw, ph);
    const text = (p.text || '').trim();
    if (text) {
      const size = fitText(doc, text, 'texte', 22, 10, pw - 40, textH);
      doc.font('texte').fontSize(size).fillColor('#222');
      const h = doc.heightOfString(text, { width: pw - 40, align: 'center', lineGap: size * 0.25 });
      doc.text(text, M + 20, textTop + Math.max(0, (textH - h) / 2), { width: pw - 40, align: 'center', lineGap: size * 0.25 });
    }
    doc.font('texte').fontSize(9).fillColor('#999').text(String(i + 1), W - M - 30, H - M + 8, { width: 30, align: 'right', lineBreak: false });
  });

  // 4. Dernière page.
  doc.addPage();
  doc.font('gras').fontSize(54).fillColor('#2b2b2b').text('Fin', 0, H / 2 - 70, { width: W, align: 'center' });
  if (author) {
    doc.font('texte').fontSize(18).fillColor('#555').text(`Écrit et illustré par ${author}`, 0, H / 2 + 10, { width: W, align: 'center' });
  }
  doc.end();
}

// Taille de police à laquelle chaque texte de page sera imprimé (pour la vérification de mise en page).
function measurePageTexts(texts) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, autoFirstPage: false });
  doc.registerFont('texte', FONT);
  doc.addPage();
  const pw = W - 2 * M;
  const ph = pw / CANVAS_RATIO;
  const textTop = M + ph + 14;
  const textH = H - M - 14 - textTop;
  const sizes = texts.map((t) => (t && t.trim() ? fitText(doc, t.trim(), 'texte', 22, 10, pw - 40, textH) : null));
  const overflow = texts.map((t, i) => {
    if (!sizes[i]) return false;
    doc.font('texte').fontSize(sizes[i]);
    return doc.heightOfString(t.trim(), { width: pw - 40, align: 'center', lineGap: sizes[i] * 0.25 }) > textH + 1;
  });
  doc.end();
  return texts.map((_, i) => ({ size: sizes[i], overflow: overflow[i] }));
}

module.exports = { buildPdf, measurePageTexts };
