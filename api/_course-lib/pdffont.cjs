'use strict';
// Minimal TrueType embedding support for the certificate PDF writer.
// Parses cmap (format 4), hmtx advances, and font metrics from an embedded TTF.
const zlib = require('node:zlib');

function parseTtf(buf) {
  const numTables = buf.readUInt16BE(4);
  const tables = {};
  for (let i = 0; i < numTables; i++) {
    const o = 12 + i * 16;
    tables[buf.toString('latin1', o, o + 4)] = { offset: buf.readUInt32BE(o + 8), length: buf.readUInt32BE(o + 12) };
  }
  const head = tables.head.offset;
  const unitsPerEm = buf.readUInt16BE(head + 18);
  const bbox = [buf.readInt16BE(head + 36), buf.readInt16BE(head + 38), buf.readInt16BE(head + 40), buf.readInt16BE(head + 42)];
  const hhea = tables.hhea.offset;
  const ascent = buf.readInt16BE(hhea + 4);
  const descent = buf.readInt16BE(hhea + 6);
  const numHMetrics = buf.readUInt16BE(hhea + 34);
  const maxp = tables.maxp.offset;
  const numGlyphs = buf.readUInt16BE(maxp + 4);
  // cmap format 4 (platform 3 encoding 1, or platform 0)
  const cmap = tables.cmap.offset;
  const n = buf.readUInt16BE(cmap + 2);
  let sub = null;
  for (let i = 0; i < n; i++) {
    const rec = cmap + 4 + i * 8;
    const plat = buf.readUInt16BE(rec);
    const enc = buf.readUInt16BE(rec + 2);
    const off = cmap + buf.readUInt32BE(rec + 4);
    if ((plat === 3 && (enc === 1 || enc === 0)) || plat === 0) {
      if (buf.readUInt16BE(off) === 4) { sub = off; if (plat === 3 && enc === 1) break; }
    }
  }
  const map = new Map();
  if (sub !== null) {
    const segX2 = buf.readUInt16BE(sub + 6);
    const seg = segX2 / 2;
    const endO = sub + 14;
    const startO = endO + segX2 + 2;
    const deltaO = startO + segX2;
    const rangeO = deltaO + segX2;
    for (let s = 0; s < seg; s++) {
      const end = buf.readUInt16BE(endO + s * 2);
      const start = buf.readUInt16BE(startO + s * 2);
      const delta = buf.readInt16BE(deltaO + s * 2);
      const rangeOff = buf.readUInt16BE(rangeO + s * 2);
      for (let c = start; c <= end && c !== 0x10000; c++) {
        let g;
        if (rangeOff === 0) g = (c + delta) & 0xffff;
        else {
          const gi = rangeO + s * 2 + rangeOff + (c - start) * 2;
          g = buf.readUInt16BE(gi);
          if (g !== 0) g = (g + delta) & 0xffff;
        }
        if (g !== 0) map.set(c, g);
      }
    }
  }
  const hmtx = tables.hmtx.offset;
  const adv = [];
  for (let g = 0; g < numGlyphs; g++) {
    adv.push(g < numHMetrics ? buf.readUInt16BE(hmtx + g * 4) : buf.readUInt16BE(hmtx + (numHMetrics - 1) * 4));
  }
  let capHeight = Math.round(ascent * 0.7);
  if (tables['OS/2'] && buf.readUInt16BE(tables['OS/2'].offset) >= 2) capHeight = buf.readInt16BE(tables['OS/2'].offset + 88) || capHeight;
  const italicAngle = tables.post ? buf.readInt32BE(tables.post.offset + 4) / 65536 : 0;
  const scale = 1000 / unitsPerEm;
  return { buf, unitsPerEm, bbox: bbox.map(v => Math.round(v * scale)), ascent: Math.round(ascent * scale), descent: Math.round(descent * scale), capHeight: Math.round(capHeight * scale), italicAngle, map, adv, scale };
}

function loadFont(file, name) {
  const fs = require('node:fs');
  const f = parseTtf(fs.readFileSync(file));
  f.name = name;
  f.compressed = zlib.deflateSync(f.buf, { level: 9 });
  f.glyph = ch => f.map.get(ch.codePointAt(0)) || 0;
  f.width = (text, size) => {
    let w = 0;
    for (const ch of String(text)) w += f.adv[f.glyph(ch)] * f.scale;
    return w * size / 1000;
  };
  return f;
}

module.exports = { loadFont, parseTtf };
