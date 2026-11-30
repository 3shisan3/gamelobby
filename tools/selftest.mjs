/* 游戏大厅 API 自测：需服务端已启动。用法: node tools/selftest.mjs */
'use strict';
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const results = [];

function check(name, ok, extra = '') {
  results.push({ name, ok, extra });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
}
async function j(p, opts) {
  const r = await fetch(BASE + p, opts);
  const t = await r.text();
  let d;
  try { d = JSON.parse(t); } catch { d = t.slice(0, 200); }
  return { status: r.status, data: d };
}
const post = (p, body) => j(p, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body || {})
});

(async () => {
  let r = await j('/api/health');
  check('health', r.status === 200 && r.data.ok === true);

  r = await j('/api/games');
  check('games list', r.status === 200 && Array.isArray(r.data.games),
    `${(r.data.games || []).length} 款 / 已安装 ${r.data.installedCount ?? '?'}`);

  r = await j('/api/sources');
  check('sources list', r.status === 200 && Array.isArray(r.data.sources),
    `${(r.data.sources || []).length} 个源`);

  // 添加 / 删除源
  r = await post('/api/sources', { name: 'selftest源', type: 'local-dir', path: './no-such-dir' });
  const sid = r.data.source && r.data.source.id;
  check('add source', r.status === 200 && !!sid);
  r = await j('/api/sources/' + sid, { method: 'DELETE' });
  check('delete source', r.status === 200 && r.data.ok);

  // 安装 / 卸载闭环（breakout 来自精选离线源；先清理上次残留状态）
  await post('/api/games/breakout/uninstall'); // 未安装时返回 400，忽略
  r = await post('/api/games/breakout/install', { sourceId: 'local-extra' });
  check('install breakout', r.status === 200 && r.data.ok, JSON.stringify(r.data).slice(0, 120));
  r = await j('/games/breakout/index.html');
  check('playable after install', r.status === 200);
  r = await j('/api/games');
  const bo = (r.data.games || []).find(g => g.id === 'breakout');
  check('breakout marked installed', !!bo && bo.installed === true);
  r = await post('/api/games/breakout/uninstall');
  check('uninstall breakout', r.status === 200 && r.data.ok);
  r = await j('/games/breakout/index.html');
  check('gone after uninstall', r.status === 404);
  r = await post('/api/games/breakout/uninstall');
  check('uninstall twice -> 400', r.status === 400, String(r.data.error || ''));

  // 大厅页面
  r = await j('/');
  check('lobby page', r.status === 200 && String(r.data).includes('游戏大厅'));

  // ---- 热加载 / 开发者中心 ----
  try {
    const resp = await fetch(BASE + '/api/events');
    const ct = resp.headers.get('content-type') || '';
    check('sse events', resp.status === 200 && ct.includes('text/event-stream'), ct);
    try { await resp.body.cancel(); } catch {}
  } catch (e) { check('sse events', false, e.message); }

  try {
    const resp = await fetch(BASE + '/api/devkit');
    const ab = await resp.arrayBuffer();
    const head = Buffer.from(ab.slice(0, 4)).toString('latin1');
    check('devkit zip', resp.status === 200 && head.startsWith('PK'), ab.byteLength + 'B');
  } catch (e) { check('devkit zip', false, e.message); }

  // ZIP 导入 → 重复 409 → force 覆盖 → 列表可见 → 卸载清理
  const os = await import('os');
  const pathMod = await import('path');
  const fsMod = await import('fs');
  const { buildZip } = await import('../lib/zip.js');
  const tmp = fsMod.mkdtempSync(pathMod.join(os.tmpdir(), 'gl-test-'));
  const gDir = pathMod.join(tmp, 'zippy-test');
  fsMod.mkdirSync(gDir, { recursive: true });
  fsMod.writeFileSync(pathMod.join(gDir, 'index.html'),
    '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>压缩包测试</title></head><body><h1>测试</h1></body></html>');
  fsMod.writeFileSync(pathMod.join(gDir, 'game.json'),
    JSON.stringify({ id: 'zippy-test', name: '压缩包测试', category: '休闲', emoji: '🧪', color: ['#111827', '#334155'], desc: '自测导入' }));
  const zipBuf = buildZip([
    { name: 'zippy-test/index.html', data: fsMod.readFileSync(pathMod.join(gDir, 'index.html')) },
    { name: 'zippy-test/game.json', data: fsMod.readFileSync(pathMod.join(gDir, 'game.json')) }
  ]);
  r = await j('/api/import?name=zippy-test.zip', { method: 'POST', body: zipBuf });
  check('zip import', r.status === 200 && r.data.ok && r.data.id === 'zippy-test', JSON.stringify(r.data).slice(0, 80));
  r = await j('/api/import?name=zippy-test.zip', { method: 'POST', body: zipBuf });
  check('zip import duplicate -> 409', r.status === 409);
  r = await j('/api/import?name=zippy-test.zip&force=1', { method: 'POST', body: zipBuf });
  check('zip import force', r.status === 200 && r.data.ok);
  r = await j('/api/games');
  check('zippy-test listed', (r.data.games || []).some(g => g.id === 'zippy-test'));
  r = await j('/games/zippy-test/index.html');
  check('zippy-test playable', r.status === 200);
  r = await post('/api/games/zippy-test/uninstall');
  check('cleanup zippy-test', r.status === 200);

  // 路径导入 → 卸载清理
  const srcDir = fsMod.mkdtempSync(pathMod.join(os.tmpdir(), 'gl-src-'));
  const pg = pathMod.join(srcDir, 'path-test');
  fsMod.mkdirSync(pg, { recursive: true });
  fsMod.writeFileSync(pathMod.join(pg, 'index.html'),
    '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>路径导入测试</title></head><body>ok</body></html>');
  fsMod.writeFileSync(pathMod.join(pg, 'game.json'),
    JSON.stringify({ id: 'path-test', name: '路径导入测试', category: '休闲', emoji: '📁', color: ['#1f2937', '#4b5563'], desc: '自测' }));
  r = await post('/api/import/path', { path: srcDir });
  check('path import', r.status === 200 && r.data.ok && (r.data.imported || []).includes('path-test'),
    JSON.stringify(r.data).slice(0, 100));
  r = await post('/api/games/path-test/uninstall');
  check('cleanup path-test', r.status === 200);
  fsMod.rmSync(tmp, { recursive: true, force: true });
  fsMod.rmSync(srcDir, { recursive: true, force: true });

  const fails = results.filter(x => !x.ok).length;
  console.log(`\n共 ${results.length} 项，失败 ${fails} 项`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('SELFTEST ERROR', e); process.exit(2); });
