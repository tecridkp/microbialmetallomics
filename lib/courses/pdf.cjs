'use strict';
// Minimal PDF 1.4 writer for the ICS Certificate of Completion. No external PDF library.
// Standard Helvetica fonts only. Text is WinAnsi-safe ASCII plus common punctuation.

function pdfEscape(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrap(text, width) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (next.length > width && cur) { lines.push(cur); cur = w; }
    else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

function certificatePdf(cert) {
  const pageW = 792;
  const pageH = 612;
  const ops = [];
  const text = (font, size, x, y, s) => {
    ops.push('BT /' + font + ' ' + size + ' Tf ' + x + ' ' + y + ' Td (' + pdfEscape(s) + ') Tj ET');
  };
  ops.push('0.15 0.18 0.16 RG 1.2 w 36 36 ' + (pageW - 72) + ' ' + (pageH - 72) + ' re S');
  ops.push('0.6 w 42 42 ' + (pageW - 84) + ' ' + (pageH - 84) + ' re S');
  text('F2', 11, 72, 540, 'Institute of Contaminant Standards');
  text('F2', 26, 72, 500, 'Certificate of Completion');
  text('F1', 12, 72, 468, 'This certifies that');
  text('F2', 20, 72, 440, cert.learnerName);
  text('F1', 12, 72, 408, 'completed Tier ' + cert.tier + ': ' + cert.courseTitle + ' (' + cert.contactHours + ' contact hours)');
  text('F1', 12, 72, 388, 'on ' + cert.completedOn + '.');
  text('F1', 12, 72, 360, 'Certificate ID: ' + cert.id);
  text('F1', 11, 72, 342, 'Verify at ' + cert.verifyUrl);
  let y = 300;
  const paras = String(cert.disclosure || '').split('\n\n');
  paras.forEach((para, i) => {
    const font = i === 0 || i === 2 ? 'F2' : 'F1';
    for (const line of wrap(para, 108)) {
      text(font, 9, 72, y, line);
      y -= 12;
    }
    y -= 8;
  });
  const stream = ops.join('\n');
  const objects = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + '] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>');
  objects.push('<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>');
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n';
  });
  const xref = Buffer.byteLength(pdf);
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n';
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(pdf, 'latin1');
}

module.exports = { certificatePdf };
