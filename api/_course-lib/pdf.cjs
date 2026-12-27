'use strict';
// Stylized ICS Certificate of Completion, landscape US Letter (792 x 612 pt).
// Embeds subset EB Garamond, Lato, and Pinyon Script fonts plus the official ICS logo.
// Palette: deep turquoise #123437, ivory #FAF8F3, warm copper #CB9475, charcoal #1E2A2B.

const fs = require('node:fs');
const path = require('node:path');
const { loadFont } = require('./pdffont.cjs');

const ASSETS = path.join(__dirname, 'assets');
let cache = null;
function assets() {
  if (cache) return cache;
  cache = {
    serif: loadFont(path.join(ASSETS, 'ebg-regular.ttf'), 'EBGRegular'),
    serifMed: loadFont(path.join(ASSETS, 'ebg-medium.ttf'), 'EBGMedium'),
    serifSemi: loadFont(path.join(ASSETS, 'ebg-semibold.ttf'), 'EBGSemiBold'),
    italic: loadFont(path.join(ASSETS, 'ebg-italic.ttf'), 'EBGItalic'),
    sans: loadFont(path.join(ASSETS, 'lato-regular.ttf'), 'LatoRegular'),
    sansBold: loadFont(path.join(ASSETS, 'lato-bold.ttf'), 'LatoBold'),
    script: loadFont(path.join(ASSETS, 'pinyon.ttf'), 'PinyonScript'),
    logoRgb: fs.readFileSync(path.join(ASSETS, 'ics-logo.rgb.z')),
    logoA: fs.readFileSync(path.join(ASSETS, 'ics-logo.a.z')),
    logoDim: fs.readFileSync(path.join(ASSETS, 'ics-logo.dim'), 'utf8').trim().split(/\s+/).map(Number),
  };
  return cache;
}

const W = 792;
const H = 612;
const TURQ = [0x12 / 255, 0x34 / 255, 0x37 / 255];
const IVORY = [0xfa / 255, 0xf8 / 255, 0xf3 / 255];
const COPPER = [0xcb / 255, 0x94 / 255, 0x75 / 255];
const COPPER_DEEP = [0xa9 / 255, 0x73 / 255, 0x4f / 255];
const CHAR = [0x1e / 255, 0x2a / 255, 0x2b / 255];
const SOFT = [0x4a / 255, 0x58 / 255, 0x58 / 255];
const PANEL = [0xf3 / 255, 0xec / 255, 0xe2 / 255];

const f3 = n => (Math.round(n * 1000) / 1000).toString();
const rgb = c => c.map(f3).join(' ');

function winAnsi(s) {
  return String(s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u00a0/g, ' ');
}
function pdfEscape(s) {
  return winAnsi(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrap(font, text, size, width) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (font.width(next, size) > width && cur) { lines.push(cur); cur = w; }
    else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return months[Number(m[2]) - 1] + ' ' + Number(m[3]) + ', ' + m[1];
}

function certificatePdf(cert) {
  const A = assets();
  const fonts = { F1: A.serif, F2: A.serifMed, F3: A.serifSemi, F4: A.italic, F5: A.sans, F6: A.sansBold, F7: A.script };
  const ops = [];
  const fill = c => ops.push(rgb(c) + ' rg');
  const stroke = c => ops.push(rgb(c) + ' RG');
  const rect = (x, y, w, h, mode) => ops.push(f3(x) + ' ' + f3(y) + ' ' + f3(w) + ' ' + f3(h) + ' re ' + mode);
  const line = (x1, y1, x2, y2, w, c) => { stroke(c); ops.push(f3(w) + ' w ' + f3(x1) + ' ' + f3(y1) + ' m ' + f3(x2) + ' ' + f3(y2) + ' l S'); };
  const diamond = (cx, cy, r, c) => { fill(c); ops.push(f3(cx) + ' ' + f3(cy + r) + ' m ' + f3(cx + r) + ' ' + f3(cy) + ' l ' + f3(cx) + ' ' + f3(cy - r) + ' l ' + f3(cx - r) + ' ' + f3(cy) + ' l h f'); };
  const circle = (cx, cy, r, c, mode) => {
    const k = 0.5523 * r;
    if (mode === 'f') fill(c); else stroke(c);
    ops.push(f3(cx + r) + ' ' + f3(cy) + ' m ' +
      f3(cx + r) + ' ' + f3(cy + k) + ' ' + f3(cx + k) + ' ' + f3(cy + r) + ' ' + f3(cx) + ' ' + f3(cy + r) + ' c ' +
      f3(cx - k) + ' ' + f3(cy + r) + ' ' + f3(cx - r) + ' ' + f3(cy + k) + ' ' + f3(cx - r) + ' ' + f3(cy) + ' c ' +
      f3(cx - r) + ' ' + f3(cy - k) + ' ' + f3(cx - k) + ' ' + f3(cy - r) + ' ' + f3(cx) + ' ' + f3(cy - r) + ' c ' +
      f3(cx + k) + ' ' + f3(cy - r) + ' ' + f3(cx + r) + ' ' + f3(cy - k) + ' ' + f3(cx + r) + ' ' + f3(cy) + ' c ' + mode);
  };
  // text: align 'c' centered on x, 'l' left at x, 'r' right edge at x
  const text = (fk, size, x, y, s, color, { align = 'l', track = 0 } = {}) => {
    const font = fonts[fk];
    s = winAnsi(s);
    const w = font.width(s, size) + track * Math.max(0, [...s].length - 1);
    const tx = align === 'c' ? x - w / 2 : align === 'r' ? x - w : x;
    fill(color);
    ops.push('BT /' + fk + ' ' + f3(size) + ' Tf ' + f3(track) + ' Tc ' + f3(tx) + ' ' + f3(y) + ' Td (' + pdfEscape(s) + ') Tj ET');
    ops.push('BT 0 Tc ET');
    return w;
  };

  // Background
  fill(IVORY); rect(0, 0, W, H, 'f');

  // Double-ruled border: deep turquoise outer, copper inner
  stroke(TURQ); ops.push('2.4 w'); rect(20, 20, W - 40, H - 40, 'S');
  stroke(COPPER); ops.push('0.9 w'); rect(28, 28, W - 56, H - 56, 'S');
  stroke(TURQ); ops.push('0.5 w'); rect(32, 32, W - 64, H - 64, 'S');

  // Classical corner ornaments: copper diamond with turquoise dots and short rules
  const corners = [[28, 28, 1, 1], [W - 28, 28, -1, 1], [28, H - 28, 1, -1], [W - 28, H - 28, -1, -1]];
  for (const [cx, cy, sx, sy] of corners) {
    diamond(cx, cy, 6.5, COPPER);
    diamond(cx, cy, 3, IVORY);
    diamond(cx, cy, 1.6, TURQ);
    for (const d of [14, 19]) {
      circle(cx + sx * d, cy, 1.3, TURQ, 'f');
      circle(cx, cy + sy * d, 1.3, TURQ, 'f');
    }
    line(cx + sx * 25, cy, cx + sx * 46, cy, 0.7, COPPER);
    line(cx, cy + sy * 25, cx, cy + sy * 46, 0.7, COPPER);
  }

  const cx = W / 2;

  // Header: official ICS logo, copper divider, Microbial Metallomics editorial accent
  const [lw, lh] = A.logoDim;
  const logoH = 44;
  const logoW = logoH * lw / lh;
  const logoY = 512;
  ops.push('q ' + f3(logoW) + ' 0 0 ' + f3(logoH) + ' ' + f3(cx - logoW / 2) + ' ' + f3(logoY) + ' cm /Im1 Do Q');
  line(cx - 120, 502, cx - 8, 502, 0.6, COPPER);
  line(cx + 8, 502, cx + 120, 502, 0.6, COPPER);
  diamond(cx, 502, 2.6, COPPER);
  text('F4', 15, cx, 482, 'Microbial Metallomics.', TURQ, { align: 'c' });

  // Title
  text('F2', 50, cx, 424, 'Certificate of Completion', TURQ, { align: 'c' });
  line(cx - 150, 408, cx - 10, 408, 0.8, COPPER);
  line(cx + 10, 408, cx + 150, 408, 0.8, COPPER);
  diamond(cx, 408, 3.4, COPPER);

  text('F5', 10.5, cx, 384, 'THIS CERTIFIES THAT', COPPER_DEEP, { align: 'c', track: 3.2 });

  // Learner name, scaled down if long
  const name = String(cert.learnerName || '').trim();
  let nameSize = 42;
  while (nameSize > 22 && A.serifSemi.width(name, nameSize) > 600) nameSize -= 1;
  text('F3', nameSize, cx, 340, name, TURQ, { align: 'c' });
  const nameW = Math.min(620, Math.max(260, A.serifSemi.width(name, nameSize) + 80));
  line(cx - nameW / 2, 330, cx + nameW / 2, 330, 0.5, COPPER);

  text('F4', 15, cx, 308, 'has successfully completed', CHAR, { align: 'c' });
  const course = 'Tier ' + cert.tier + ': ' + cert.courseTitle;
  let courseSize = 23;
  while (courseSize > 14 && A.serifSemi.width(course, courseSize) > 640) courseSize -= 1;
  text('F3', courseSize, cx, 278, course, TURQ, { align: 'c' });

  // Metadata line with copper separators
  const meta = [cert.contactHours + ' Contact Hours', 'Issued ' + formatDate(cert.completedOn), 'Certificate ID: ' + cert.id];
  const metaSize = 10;
  const gap = 14;
  const widths = meta.map(m => A.sans.width(m, metaSize));
  const total = widths.reduce((a, b) => a + b, 0) + (meta.length - 1) * (gap * 2 + 3);
  let mx = cx - total / 2;
  meta.forEach((m, i) => {
    text('F5', metaSize, mx, 252, m, SOFT, { track: 0.6 });
    mx += widths[i];
    if (i < meta.length - 1) { diamond(mx + gap + 1.5, 255.5, 2.2, COPPER); mx += gap * 2 + 3; }
  });

  // Signature and verification row
  const leftX = 92;
  const leftW = 230;
  const sigBase = 184;
  text('F7', 30, leftX + leftW / 2, sigBase + 6, 'Karen Pendergrass', TURQ, { align: 'c' });
  line(leftX, sigBase, leftX + leftW, sigBase, 0.7, TURQ);
  text('F6', 10, leftX + leftW / 2, sigBase - 15, 'Karen Pendergrass', CHAR, { align: 'c', track: 0.4 });
  text('F4', 10.5, leftX + leftW / 2, sigBase - 29, 'President, Institute of Contaminant Standards', SOFT, { align: 'c' });

  // Seal: concentric rings with ICS monogram and copper diamonds
  const sx = cx;
  const sy = 186;
  circle(sx, sy, 36, COPPER, 'f');
  circle(sx, sy, 33.2, IVORY, 'f');
  stroke(TURQ); ops.push('1.5 w'); circle(sx, sy, 30.5, TURQ, 'S');
  stroke(COPPER); ops.push('0.6 w'); circle(sx, sy, 27, COPPER, 'S');
  text('F3', 22, sx, sy - 3, 'ICS', TURQ, { align: 'c', track: 1.2 });
  diamond(sx, sy + 16, 2.2, COPPER);
  diamond(sx, sy - 18, 2.2, COPPER);
  // small copper beads around the outer ring at the diagonals
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) circle(sx + dx * 24.7, sy + dy * 24.7, 1.1, COPPER, 'f');

  const rightR = W - 92;
  const rightW = 230;
  const rightC = rightR - rightW / 2;
  text('F5', 8.5, rightC, sigBase + 24, 'VERIFY AUTHENTICITY AT', COPPER_DEEP, { align: 'c', track: 1.8 });
  line(rightR - rightW, sigBase, rightR, sigBase, 0.7, TURQ);
  text('F2', 12.5, rightC, sigBase - 15, 'microbialmetallomics.com/courses/verify', TURQ, { align: 'c' });
  text('F5', 9, rightC, sigBase - 29, 'Certificate ID: ' + cert.id, SOFT, { align: 'c', track: 0.4 });

  // Disclosure strip
  const paras = String(cert.disclosure || '').split('\n\n');
  const boxX = 56;
  const boxW = W - 112;
  const boxY = 44;
  const boxH = 76;
  fill(PANEL); rect(boxX, boxY, boxW, boxH, 'f');
  fill(COPPER); rect(boxX, boxY, 3, boxH, 'f');
  let y = boxY + boxH - 15;
  text('F6', 8.2, boxX + 16, y, paras[0] || 'ICS Certificate of Completion', TURQ, { track: 1.2 });
  y -= 12;
  for (const l of wrap(A.sans, paras[1] || '', 7.6, boxW - 32)) { text('F5', 7.6, boxX + 16, y, l, CHAR); y -= 9.6; }
  y -= 1.5;
  const bold = 'This course offers no CME, CEU, or other accredited continuing education credit.';
  const p2 = paras[2] || '';
  const rest = p2.startsWith(bold) ? p2.slice(bold.length).trim() : p2;
  const boldW = A.sansBold.width(bold, 7.6) + A.sans.width(' ', 7.6);
  if (p2.startsWith(bold)) {
    text('F6', 7.6, boxX + 16, y, bold, TURQ);
    const firstRest = wrap(A.sans, rest, 7.6, boxW - 32 - boldW);
    if (firstRest.length) {
      text('F5', 7.6, boxX + 16 + boldW, y, firstRest[0], CHAR);
      const consumed = firstRest[0].length;
      const remaining = rest.slice(consumed).trim();
      y -= 9.6;
      for (const l of wrap(A.sans, remaining, 7.6, boxW - 32)) { text('F5', 7.6, boxX + 16, y, l, CHAR); y -= 9.6; }
    }
  } else {
    for (const l of wrap(A.sans, p2, 7.6, boxW - 32)) { text('F5', 7.6, boxX + 16, y, l, CHAR); y -= 9.6; }
  }

  const stream = Buffer.from(ops.join('\n'), 'latin1');
  const objs = [];
  const add = body => { objs.push(body); return objs.length; };
  add(null); // catalog placeholder
  add(null); // pages placeholder
  const pageId = add(null);
  const contentId = add({ dict: '<< /Length ' + stream.length + ' >>', stream });
  const fontIds = {};
  for (const [fk, font] of Object.entries(fonts)) {
    const fileId = add({ dict: '<< /Length ' + font.compressed.length + ' /Length1 ' + font.buf.length + ' /Filter /FlateDecode >>', stream: font.compressed });
    const flags = 32 | (font.italicAngle ? 64 : 0);
    const descId = add('<< /Type /FontDescriptor /FontName /' + font.name + ' /Flags ' + flags + ' /FontBBox [' + font.bbox.join(' ') + '] /ItalicAngle ' + f3(font.italicAngle) + ' /Ascent ' + font.ascent + ' /Descent ' + font.descent + ' /CapHeight ' + font.capHeight + ' /StemV 80 /FontFile2 ' + fileId + ' 0 R >>');
    const widths = [];
    for (let c = 32; c <= 126; c++) {
      const g = font.map.get(c) || 0;
      widths.push(Math.round(font.adv[g] * font.scale));
    }
    fontIds[fk] = add('<< /Type /Font /Subtype /TrueType /BaseFont /' + font.name + ' /FirstChar 32 /LastChar 126 /Widths [' + widths.join(' ') + '] /FontDescriptor ' + descId + ' 0 R /Encoding /WinAnsiEncoding >>');
  }
  const smaskId = add({ dict: '<< /Type /XObject /Subtype /Image /Width ' + lw + ' /Height ' + lh + ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ' + A.logoA.length + ' >>', stream: A.logoA });
  const imgId = add({ dict: '<< /Type /XObject /Subtype /Image /Width ' + lw + ' /Height ' + lh + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask ' + smaskId + ' 0 R /Length ' + A.logoRgb.length + ' >>', stream: A.logoRgb });

  objs[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[1] = '<< /Type /Pages /Kids [' + pageId + ' 0 R] /Count 1 >>';
  objs[pageId - 1] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Contents ' + contentId + ' 0 R /Resources << /Font << ' + Object.entries(fontIds).map(([k, v]) => '/' + k + ' ' + v + ' 0 R').join(' ') + ' >> /XObject << /Im1 ' + imgId + ' 0 R >> >> >>';

  const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets = [0];
  let pos = parts[0].length;
  objs.forEach((o, i) => {
    offsets.push(pos);
    const head = Buffer.from((i + 1) + ' 0 obj\n', 'latin1');
    let body;
    if (typeof o === 'string') body = Buffer.from(o + '\n', 'latin1');
    else body = Buffer.concat([Buffer.from(o.dict + '\nstream\n', 'latin1'), o.stream, Buffer.from('\nendstream\n', 'latin1')]);
    const end = Buffer.from('endobj\n', 'latin1');
    parts.push(head, body, end);
    pos += head.length + body.length + end.length;
  });
  let xref = 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i <= objs.length; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  xref += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + pos + '\n%%EOF\n';
  parts.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(parts);
}

module.exports = { certificatePdf, formatDate };
