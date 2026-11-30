// 抽取游戏 index.html 内联 <script> 做编译级校验（临时脚本）
'use strict';
const fs = require('fs');
const path = require('path');
const gamesDir = path.join(__dirname, '..', 'games');
const results = [];
for (const dir of fs.readdirSync(gamesDir, { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  const file = path.join(gamesDir, dir.name, 'index.html');
  if (!fs.existsSync(file)) { results.push([dir.name, 'MISSING index.html']); continue; }
  const html = fs.readFileSync(file, 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).filter(s => s.trim());
  let status = 'ok', detail = '';
  try {
    for (const s of scripts) new Function(s);
    if (!html.includes('charset="utf-8"')) { status = 'warn'; detail = '缺 charset'; }
    if (/https?:\/\//.test(html.replace(/data:|localhost|127\.0\.0\.1|w3\.org|ns\.adobe/g, ''))) { status = 'FAIL'; detail = '有外链'; }
    if (/alert\(|confirm\(|prompt\(/.test(html)) { status = 'FAIL'; detail = '用了 alert/confirm/prompt'; }
  } catch (e) { status = 'FAIL'; detail = '编译错误: ' + String(e.message).slice(0, 120); }
  results.push([dir.name, status, scripts.length + ' 段脚本', detail]);
}
for (const r of results) console.log(r.join(' | '));
