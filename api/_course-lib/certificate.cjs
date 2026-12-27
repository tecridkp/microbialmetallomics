'use strict';
// Verifiable ICS Certificate of Completion records. Opaque certificate IDs, no learner email stored in the record.
const { randomBytes } = require('node:crypto');
const { disclosureText } = require('./catalog.cjs');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_RE = /^ICS-MM-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

function newCertificateId(random = randomBytes) {
  const bytes = random(12);
  let s = '';
  for (let i = 0; i < 12; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return 'ICS-MM-' + s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function buildCertificate({ id, learner, tier, nowMs }) {
  const completedOn = new Date(nowMs).toISOString().slice(0, 10);
  return {
    id,
    credentialMode: 'ics_completion',
    credential: 'Institute of Contaminant Standards Certificate of Completion',
    learnerName: learner.name,
    tierId: tier.id,
    tier: tier.tier,
    courseTitle: tier.title,
    contactHours: tier.contactHours,
    postTestScorePercent: learner.postTest.scorePercent,
    completedOn,
    issuedAt: new Date(nowMs).toISOString(),
    status: 'valid',
    disclosure: disclosureText(),
    verifyUrl: 'https://microbialmetallomics.com/courses/verify?id=' + id,
  };
}

let htmlAssets = null;
function loadHtmlAssets() {
  if (htmlAssets) return htmlAssets;
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.join(__dirname, 'assets');
  const b64 = f => fs.readFileSync(path.join(dir, f)).toString('base64');
  htmlAssets = {
    regular: b64('ebg-regular.ttf'), medium: b64('ebg-medium.ttf'), semi: b64('ebg-semibold.ttf'), italic: b64('ebg-italic.ttf'),
    lato: b64('lato-regular.ttf'), latoBold: b64('lato-bold.ttf'), script: b64('pinyon.ttf'), logo: b64('ics-logo.png'),
  };
  return htmlAssets;
}

function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return months[Number(m[2]) - 1] + ' ' + Number(m[3]) + ', ' + m[1];
}

// Stylized HTML certificate matching the PDF: ivory paper, deep turquoise and copper double border,
// official ICS logo, EB Garamond display type, signature and seal row, locked disclosure strip.
function certificateHtml(cert) {
  const A = loadHtmlAssets();
  const paras = String(cert.disclosure || '').split('\n\n');
  const bold = 'This course offers no CME, CEU, or other accredited continuing education credit.';
  const p2 = paras[2] || '';
  const p2html = p2.startsWith(bold) ? '<strong>' + esc(bold) + '</strong> ' + esc(p2.slice(bold.length).trim()) : esc(p2);
  const face = (family, file, style, weight) => '@font-face{font-family:\'' + family + '\';src:url(data:font/ttf;base64,' + file + ') format(\'truetype\');font-style:' + style + ';font-weight:' + weight + ';font-display:block}';
  const css = face('CertSerif', A.regular, 'normal', '400') + face('CertSerif', A.medium, 'normal', '500') + face('CertSerif', A.semi, 'normal', '600') + face('CertSerif', A.italic, 'italic', '400') +
    face('CertSans', A.lato, 'normal', '400') + face('CertSans', A.latoBold, 'normal', '700') + face('CertScript', A.script, 'normal', '400') +
    '@page{size:letter landscape;margin:0}' +
    'html,body{margin:0;padding:0;background:#e9e4da}' +
    '.stage{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}' +
    '.cert{position:relative;width:1056px;height:816px;max-width:100%;background:#FAF8F3;color:#1E2A2B;box-sizing:border-box;box-shadow:0 18px 50px -24px rgba(18,52,55,.45);overflow:hidden;font-family:\'CertSerif\',\'EB Garamond\',Georgia,serif}' +
    '.cert .b1{position:absolute;inset:26px;border:3px solid #123437;pointer-events:none}' +
    '.cert .b2{position:absolute;inset:37px;border:1.2px solid #CB9475;pointer-events:none}' +
    '.cert .b3{position:absolute;inset:42px;border:.7px solid #123437;pointer-events:none}' +
    '.orn{position:absolute;width:18px;height:18px;transform:rotate(45deg);background:#CB9475;border:0}' +
    '.orn:after{content:\'\';position:absolute;inset:5px;background:#FAF8F3}.orn:before{content:\'\';position:absolute;inset:7px;background:#123437;z-index:1}' +
    '.tl{left:28px;top:28px}.tr{right:28px;top:28px}.bl{left:28px;bottom:28px}.br{right:28px;bottom:28px}' +
    '.inner{position:absolute;inset:48px 60px 52px;display:flex;flex-direction:column;align-items:center;text-align:center}' +
    '.logo{height:58px;width:auto;margin-top:10px}' +
    '.rule{display:flex;align-items:center;gap:10px;margin:10px 0 6px}.rule i{display:block;width:150px;height:1px;background:#CB9475}.rule b{width:7px;height:7px;background:#CB9475;transform:rotate(45deg)}' +
    '.mm{font-style:italic;font-size:20px;color:#123437;margin:0}' +
    'h1{font-weight:500;font-size:66px;line-height:1;color:#123437;margin:18px 0 10px;letter-spacing:.005em}' +
    '.eyebrow{font-family:\'CertSans\',Lato,Arial,sans-serif;font-size:14px;letter-spacing:.32em;color:#A9734F;margin:16px 0 10px}' +
    '.name{font-weight:600;font-size:56px;line-height:1.05;color:#123437;margin:0;padding:0 30px 10px;border-bottom:1px solid #CB9475;min-width:360px}' +
    '.sub{font-style:italic;font-size:20px;margin:12px 0 8px}' +
    '.course{font-weight:600;font-size:31px;color:#123437;margin:0 0 12px}' +
    '.meta{font-family:\'CertSans\',Lato,Arial,sans-serif;font-size:13.5px;letter-spacing:.06em;color:#4a5858;display:flex;align-items:center;gap:16px}.meta b{width:6px;height:6px;background:#CB9475;transform:rotate(45deg);display:inline-block}' +
    '.row{position:absolute;left:64px;right:64px;bottom:172px;display:grid;grid-template-columns:1fr 150px 1fr;align-items:end;column-gap:20px}' +
    '.sig .script{font-family:\'CertScript\',\'Pinyon Script\',cursive;font-size:42px;color:#123437;line-height:1;margin-bottom:6px}' +
    '.sig .ln,.ver .ln{border-top:1px solid #123437;margin:0 auto;width:306px}' +
    '.sig .n{font-family:\'CertSans\',Lato,Arial,sans-serif;font-weight:700;font-size:13.5px;margin-top:8px;letter-spacing:.04em}' +
    '.sig .r,.ver .id{font-style:italic;font-size:14px;color:#4a5858;margin-top:3px}' +
    '.seal{width:96px;height:96px;border-radius:50%;background:#CB9475;display:flex;align-items:center;justify-content:center;margin:0 auto 6px}' +
    '.seal .ring{width:86px;height:86px;border-radius:50%;background:#FAF8F3;display:flex;align-items:center;justify-content:center}' +
    '.seal .ring2{width:80px;height:80px;border-radius:50%;border:2px solid #123437;display:flex;align-items:center;justify-content:center;box-sizing:border-box}' +
    '.seal .ring3{width:71px;height:71px;border-radius:50%;border:1px solid #CB9475;display:flex;flex-direction:column;align-items:center;justify-content:center;box-sizing:border-box;color:#123437}' +
    '.seal .d{width:5px;height:5px;background:#CB9475;transform:rotate(45deg)}.seal .t{font-weight:600;font-size:26px;letter-spacing:.06em;line-height:1.1}' +
    '.ver .k{font-family:\'CertSans\',Lato,Arial,sans-serif;font-size:11.5px;letter-spacing:.2em;color:#A9734F;margin-bottom:30px}' +
    '.ver .u{font-weight:500;font-size:17px;color:#123437;margin-top:8px}.ver .u a{color:inherit;text-decoration:none}' +
    '.ver .id{font-style:normal;font-family:\'CertSans\',Lato,Arial,sans-serif;font-size:12px;letter-spacing:.04em}' +
    '.disc{position:absolute;left:74px;right:74px;bottom:58px;background:#F3ECE2;border-left:4px solid #CB9475;padding:10px 18px 11px;text-align:left;box-sizing:border-box}' +
    '.disc .h{font-family:\'CertSans\',Lato,Arial,sans-serif;font-weight:700;font-size:11px;letter-spacing:.12em;color:#123437;margin:0 0 4px}' +
    '.disc p{font-family:\'CertSans\',Lato,Arial,sans-serif;font-size:10.2px;line-height:1.4;margin:0 0 3px;color:#1E2A2B}.disc strong{color:#123437}' +
    '.actions{position:fixed;right:18px;bottom:18px;display:flex;gap:8px}.actions a,.actions button{font-family:\'CertSans\',Lato,Arial,sans-serif;font-size:13px;background:#123437;color:#FAF8F3;border:0;padding:9px 14px;border-radius:4px;text-decoration:none;cursor:pointer}' +
    '@media print{html,body{background:#fff}.stage{padding:0;min-height:0}.cert{box-shadow:none;width:11in;height:8.5in}.actions{display:none}}' +
    '@media (max-width:1100px){.stage{align-items:flex-start;overflow:auto}.cert{transform-origin:top center}}';
  const verifyShort = 'microbialmetallomics.com/courses/verify';
  return '<!DOCTYPE html><html lang="en-US"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">' +
    '<title>' + esc(cert.credential) + '</title><style>' + css + '</style></head><body>' +
    '<div class="actions"><a href="/api/courses/certificate-pdf">Download PDF</a><button type="button" onclick="window.print()">Print</button></div>' +
    '<div class="stage"><div class="cert" role="img" aria-label="' + esc(cert.credential) + ' for ' + esc(cert.learnerName) + '">' +
    '<div class="b1"></div><div class="b2"></div><div class="b3"></div><span class="orn tl"></span><span class="orn tr"></span><span class="orn bl"></span><span class="orn br"></span>' +
    '<div class="inner"><img class="logo" alt="Institute of Contaminant Standards" src="data:image/png;base64,' + A.logo + '">' +
    '<div class="rule"><i></i><b></b><i></i></div><p class="mm">Microbial Metallomics.</p>' +
    '<h1>Certificate of Completion</h1><div class="rule"><i></i><b></b><i></i></div>' +
    '<p class="eyebrow">THIS CERTIFIES THAT</p>' +
    '<p class="name">' + esc(cert.learnerName) + '</p>' +
    '<p class="sub">has successfully completed</p>' +
    '<p class="course">Tier ' + esc(cert.tier) + ': ' + esc(cert.courseTitle) + '</p>' +
    '<div class="meta"><span>' + esc(cert.contactHours) + ' Contact Hours</span><b></b><span>Issued ' + esc(formatDate(cert.completedOn)) + '</span><b></b><span>Certificate ID: ' + esc(cert.id) + '</span></div></div>' +
    '<div class="row"><div class="sig"><div class="script">Karen Pendergrass</div><div class="ln"></div><div class="n">Karen Pendergrass</div><div class="r">President, Institute of Contaminant Standards</div></div>' +
    '<div class="seal"><div class="ring"><div class="ring2"><div class="ring3"><span class="d"></span><span class="t">ICS</span><span class="d"></span></div></div></div></div>' +
    '<div class="ver"><div class="k">VERIFY AUTHENTICITY AT</div><div class="ln"></div><div class="u"><a href="' + esc(cert.verifyUrl) + '">' + verifyShort + '</a></div><div class="id">Certificate ID: ' + esc(cert.id) + '</div></div></div>' +
    '<div class="disc"><p class="h">' + esc(paras[0] || 'ICS Certificate of Completion') + '</p><p>' + esc(paras[1] || '') + '</p><p>' + p2html + '</p></div>' +
    '</div></div></body></html>';
}

// Public verification view: never returns learner email or internal learner id.
function publicVerification(cert) {
  if (!cert) return { found: false, status: 'not_found' };
  return {
    found: true,
    status: cert.status === 'revoked' ? 'revoked' : 'valid',
    id: cert.id,
    learnerName: cert.learnerName,
    courseTitle: 'Tier ' + cert.tier + ': ' + cert.courseTitle,
    contactHours: cert.contactHours,
    completedOn: cert.completedOn,
    credential: cert.credential,
    credentialMode: cert.credentialMode,
    disclosure: cert.disclosure,
  };
}

module.exports = { ID_RE, newCertificateId, buildCertificate, certificateHtml, publicVerification };
