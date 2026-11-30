#!/usr/bin/env node
/* ============================================================
 * 游戏大厅服务端 —— Node.js 零依赖实现
 * 启动:  node server.js
 * 环境变量:
 *   PORT=8787                 监听端口
 *   HOST=127.0.0.1            监听地址
 *   GAMELOBBY_NO_OPEN=1       不自动打开浏览器
 * ============================================================ */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { readZip, buildZip } = require('./lib/zip');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const GAMES_DIR = path.join(ROOT, 'games');
const EXTRA_DIR = path.join(ROOT, 'extra-games');
const DATA_DIR = path.join(ROOT, 'data');
const SOURCES_FILE = path.join(DATA_DIR, 'sources.json');
const PORT = parseInt(process.env.PORT || '8787', 10);
const HOST = process.env.HOST || '127.0.0.1';
const MANIFEST_TIMEOUT_MS = 6000;
const DOWNLOAD_TIMEOUT_MS = 20000;
const MANIFEST_CACHE_MS = 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const DEVKIT_DIR = path.join(ROOT, 'devkit');
let catalogVersion = 1;
const sseClients = new Set();

/* ---------------- 通用工具 ---------------- */
function safeJoin(base, ...rest) {
  const target = path.resolve(base, ...rest);
  const b = path.resolve(base);
  if (target !== b && !target.startsWith(b + path.sep)) return null;
  return target;
}
function log(...a) {
  console.log('[' + new Date().toLocaleTimeString('zh-CN', { hour12: false }) + ']', ...a);
}
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function fail(res, code, msg) { json(res, code, { error: msg }); }
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 2 * 1024 * 1024) { reject(new Error('请求体过大')); try { req.destroy(); } catch {} return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('请求体不是合法 JSON')); }
    });
    req.on('error', reject);
  });
}

/* ---------------- 游戏元数据 ---------------- */
function fallbackMeta(id) {
  return {
    id, name: id, category: '休闲', tags: [], desc: '',
    version: '1.0.0', author: '未知', emoji: '🎮', color: ['#6366f1', '#8b5cf6']
  };
}
function readMeta(dir, id) {
  try {
    const raw = fs.readFileSync(path.join(dir, 'game.json'), 'utf8');
    const m = JSON.parse(raw);
    return { ...fallbackMeta(id), ...m, id: m.id || id };
  } catch {
    return fallbackMeta(id);
  }
}
function scanGameDirs(baseDir) {
  const out = [];
  let entries;
  try { entries = fs.readdirSync(baseDir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name.startsWith('_')) continue;
    const dir = path.join(baseDir, e.name);
    if (!fs.existsSync(path.join(dir, 'index.html'))) continue;
    out.push({ ...readMeta(dir, e.name), _dir: dir });
  }
  return out;
}

/* ---------------- 源配置 ---------------- */
function defaultSources() {
  return [
    { id: 'builtin', name: '本地内置源', type: 'builtin' },
    { id: 'local-extra', name: '精选离线源', type: 'local-dir', path: './extra-games' },
    { id: 'marketplace', name: '开发者市集', type: 'local-dir', path: './marketplace' }
  ];
}
function loadSources() {
  let list = null;
  try {
    const d = JSON.parse(fs.readFileSync(SOURCES_FILE, 'utf8'));
    if (d && Array.isArray(d.sources)) list = d.sources;
  } catch {}
  if (!list) list = [];
  // 补齐缺失的默认源（热更新：新增默认源自动出现）
  let changed = false;
  for (const def of defaultSources()) {
    if (!list.some(s => s.id === def.id)) { list.push(def); changed = true; }
  }
  if (changed || !fs.existsSync(SOURCES_FILE)) saveSources(list);
  return list;
}
function saveSources(list) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SOURCES_FILE, JSON.stringify({ sources: list }, null, 2), 'utf8');
}

/* ---------------- HTTP 清单源 ---------------- */
const manifestCache = new Map(); // sourceId -> {ts, data, error}
async function fetchManifest(src) {
  const hit = manifestCache.get(src.id);
  if (hit && Date.now() - hit.ts < MANIFEST_CACHE_MS) return hit;
  const rec = { ts: Date.now(), data: null, error: null };
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), MANIFEST_TIMEOUT_MS);
    const resp = await fetch(src.url, { signal: ac.signal, headers: { accept: 'application/json' } });
    clearTimeout(timer);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    if (!data || !Array.isArray(data.games)) throw new Error('清单格式错误：需要 {"games":[...]}');
    rec.data = data;
  } catch (e) {
    rec.error = (e && e.name === 'AbortError') ? '请求超时' : String((e && e.message) || e);
  }
  manifestCache.set(src.id, rec);
  return rec;
}

/* ---------------- 热加载：目录监视 + SSE 推送 ---------------- */
function notifyChange(reason) {
  catalogVersion++;
  clearTimeout(notifyChange._t);
  notifyChange._t = setTimeout(() => {
    const msg = 'data: ' + JSON.stringify({ type: 'catalog', version: catalogVersion, reason }) + '\n\n';
    for (const r of sseClients) { try { r.write(msg); } catch {} }
    log('catalog changed:', reason, '(v' + catalogVersion + ')');
  }, 350);
}
function readDirRecursive(dir, prefix = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const rel = prefix ? prefix + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...readDirRecursive(full, rel));
    else if (e.isFile()) out.push({ name: rel, data: fs.readFileSync(full) });
  }
  return out;
}
function watchDirs() {
  const dirs = [GAMES_DIR, EXTRA_DIR, DATA_DIR, path.join(ROOT, 'marketplace')];
  for (const src of loadSources()) {
    if (src.type === 'local-dir') dirs.push(path.resolve(ROOT, src.path || ''));
  }
  for (const d of [...new Set(dirs)]) {
    if (!fs.existsSync(d)) continue;
    try {
      fs.watch(d, { recursive: true }, (_e, f) => {
        const name = String(f || '');
        if (name.startsWith('.') || name.endsWith('~')) return;
        notifyChange('文件变动: ' + d);
      });
    } catch (e) { log('watch failed:', d, e.message); }
  }
}

/* ---------------- 游戏目录聚合 ---------------- */
async function gatherGames() {
  const sources = loadSources();
  const installedMap = new Map();
  for (const m of scanGameDirs(GAMES_DIR)) installedMap.set(m.id, m);

  const byId = new Map();
  for (const src of sources) {
    let list = [];
    let status = 'ok', statusNote = '';
    if (src.type === 'builtin') {
      list = [...installedMap.values()];
    } else if (src.type === 'local-dir') {
      const base = path.resolve(ROOT, src.path || '');
      if (fs.existsSync(base)) list = scanGameDirs(base);
      else { status = 'error'; statusNote = '目录不存在: ' + src.path; }
    } else if (src.type === 'http') {
      const rec = await fetchManifest(src);
      if (rec.data) {
        list = rec.data.games.filter(g => g && g.id).map(g => ({
          ...fallbackMeta(g.id), ...(g.meta || {}), id: g.id
        }));
      } else { status = 'error'; statusNote = rec.error || '不可用'; }
    }
    for (const g of list) {
      if (!g.id || !ID_RE.test(g.id)) continue;
      let entry = byId.get(g.id);
      if (!entry) {
        const { _dir, ...meta } = g;
        entry = { ...meta, id: g.id, installed: installedMap.has(g.id), sources: [] };
        byId.set(g.id, entry);
      }
      entry.sources.push({ id: src.id, name: src.name, type: src.type, status, statusNote });
    }
  }

  const games = [];
  for (const [id, entry] of byId) {
    if (installedMap.has(id)) {
      const { _dir, ...meta } = installedMap.get(id);
      Object.assign(entry, meta, { installed: true });
    }
    games.push(entry);
  }
  games.sort((a, b) =>
    ((b.installed ? 1 : 0) - (a.installed ? 1 : 0)) ||
    String(a.name || '').localeCompare(String(b.name || ''), 'zh'));
  return { games, installedCount: installedMap.size, catalogVersion, generatedAt: new Date().toISOString() };
}

/* ---------------- 源状态 ---------------- */
async function sourcesWithStatus() {
  const sources = loadSources();
  const out = [];
  for (const src of sources) {
    const o = { ...src };
    if (src.type === 'builtin') {
      o.status = 'ok'; o.note = '内置源（games 目录）';
      o.gameCount = scanGameDirs(GAMES_DIR).length;
    } else if (src.type === 'local-dir') {
      const base = path.resolve(ROOT, src.path || '');
      const ok = fs.existsSync(base);
      o.status = ok ? 'ok' : 'error';
      o.note = ok ? ('目录: ' + src.path) : ('目录不存在: ' + src.path);
      o.gameCount = ok ? scanGameDirs(base).length : 0;
    } else {
      const rec = await fetchManifest(src);
      o.status = rec.data ? 'ok' : 'error';
      o.note = rec.data ? ('清单: ' + (rec.data.name || '未命名')) : (rec.error || '不可用');
      o.gameCount = rec.data ? rec.data.games.length : 0;
    }
    out.push(o);
  }
  return { sources: out };
}

/* ---------------- 安装 / 卸载 ---------------- */
async function installGame(id, sourceId) {
  const destDir = safeJoin(GAMES_DIR, id);
  if (!destDir) throw new Error('非法的游戏 id');
  if (fs.existsSync(path.join(destDir, 'index.html'))) throw new Error('该游戏已安装，如需重装请先卸载');

  const sources = loadSources();
  const src = sources.find(s => s.id === sourceId);
  if (!src) throw new Error('未找到指定的源，请刷新后重试');
  if (src.type === 'builtin') throw new Error('内置源中的游戏默认已安装');

  if (src.type === 'local-dir') {
    const base = path.resolve(ROOT, src.path || '');
    const srcDir = safeJoin(base, id);
    if (!srcDir || !fs.existsSync(path.join(srcDir, 'index.html'))) throw new Error('该源中不存在此游戏');
    fs.cpSync(srcDir, destDir, { recursive: true });
    return { ok: true, method: 'copy', from: src.name };
  }

  // HTTP 清单源：逐文件下载
  const rec = await fetchManifest(src);
  if (!rec.data) throw new Error('源暂不可用: ' + (rec.error || '未知原因'));
  const g = rec.data.games.find(x => x && x.id === id);
  if (!g) throw new Error('该源中不存在此游戏');
  const files = Array.isArray(g.files) ? g.files : [];
  if (!files.length) throw new Error('清单中该游戏缺少可下载的文件列表(files)');
  fs.mkdirSync(destDir, { recursive: true });
  let n = 0;
  for (const f of files) {
    if (!f || !f.path || !f.url) throw new Error('files 条目需要 {path, url}');
    const fp = safeJoin(destDir, f.path);
    if (!fp) throw new Error('非法的文件路径: ' + f.path);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), DOWNLOAD_TIMEOUT_MS);
    let resp;
    try { resp = await fetch(f.url, { signal: ac.signal }); }
    catch (e) { clearTimeout(timer); throw new Error('下载失败 ' + f.path + ': ' + ((e && e.name === 'AbortError') ? '超时' : e.message)); }
    clearTimeout(timer);
    if (!resp.ok) throw new Error('下载失败 ' + f.path + ': HTTP ' + resp.status);
    const buf = Buffer.from(await resp.arrayBuffer());
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, buf);
    n++;
  }
  if (!fs.existsSync(path.join(destDir, 'index.html'))) throw new Error('下载完成但缺少 index.html，安装中止');
  const meta = g.meta && typeof g.meta === 'object' ? g.meta : {};
  fs.writeFileSync(path.join(destDir, 'game.json'),
    JSON.stringify({ ...fallbackMeta(id), ...meta, id }, null, 2), 'utf8');
  return { ok: true, method: 'download', files: n, from: src.name };
}

function uninstallGame(id) {
  const destDir = safeJoin(GAMES_DIR, id);
  if (!destDir) throw new Error('非法的游戏 id');
  if (!fs.existsSync(destDir)) throw new Error('该游戏未安装');
  fs.rmSync(destDir, { recursive: true, force: true });
}

/* ---------------- 静态文件 ---------------- */
function serveStatic(req, res, pathname) {
  let filePath = null;
  if (pathname === '/' || pathname === '/index.html') {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  } else if (pathname.startsWith('/games/')) {
    const rel = decodeURIComponent(pathname.slice('/games/'.length));
    filePath = safeJoin(GAMES_DIR, rel);
  } else {
    const rel = decodeURIComponent(pathname.replace(/^\/+/, ''));
    filePath = safeJoin(PUBLIC_DIR, rel);
  }
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return fail(res, 404, 'not found: ' + pathname);
  }
  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache'
  };
  if (req.method === 'HEAD') { res.writeHead(200, headers); return res.end(); }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

/* ---------------- 原始请求体（ZIP 上传） ---------------- */
function readRawBody(req, limit = 80 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('文件过大（上限 80MB）')); try { req.destroy(); } catch {} return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/* ---------------- 第三方游戏导入 ---------------- */
function importEntriesToGame(entries, baseId, destRoot, force) {
  const norm = entries.map(e => ({ name: String(e.name).replace(/\\/g, '/'), data: e.data }));
  const hit = norm.find(e => /^([^\/]+)\/index\.html$/.test(e.name));
  const strip = hit ? /^([^\/]+)\/index\.html$/.exec(hit.name)[1] + '/' : '';
  const files = [];
  for (const e of norm) {
    let n = e.name;
    if (strip) {
      if (!n.startsWith(strip)) continue; // 跳过根目录之外的文件
      n = n.slice(strip.length);
    }
    if (!n || n.endsWith('/')) continue;
    if (n.split('/').some(seg => seg === '..')) return { error: 'zip 内包含非法路径: ' + n };
    if (n.split('/').some(seg => seg.startsWith('.'))) continue; // 跳过隐藏文件
    files.push({ path: n, data: e.data });
  }
  if (!files.some(f => f.path === 'index.html')) {
    return { error: '未找到 index.html（请压缩游戏文件夹，内含 index.html 与 game.json）' };
  }
  let id = baseId || '';
  const gj = files.find(f => f.path === 'game.json');
  if (gj) {
    try {
      const m = JSON.parse(gj.data.toString('utf8'));
      if (m && m.id && ID_RE.test(m.id)) id = m.id;
    } catch { return { error: 'game.json 不是合法 JSON' }; }
  }
  if (!id) return { error: '无法确定游戏 id：请提供包含 id 的 game.json，或用游戏名命名 zip/文件夹' };
  const destDir = safeJoin(destRoot, id);
  if (!destDir) return { error: '非法的游戏 id: ' + id };
  if (fs.existsSync(path.join(destDir, 'index.html')) && !force) {
    return { error: '游戏「' + id + '」已存在（可勾选覆盖后重试）', exists: true, id };
  }
  if (force && fs.existsSync(destDir)) fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  for (const f of files) {
    const fp = safeJoin(destRoot, id + '/' + f.path);
    if (!fp) return { error: '非法的文件路径: ' + f.path };
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, f.data);
  }
  return { ok: true, id, files: files.length };
}

/* ---------------- API 路由 ---------------- */
async function handleApi(req, res, pathname, query) {
  const parts = pathname.split('/').filter(Boolean); // ['api', ...]
  let body = {};
  if (req.method === 'POST' || req.method === 'PUT') {
    if (pathname === '/api/import') body = null; // 原始二进制，稍后单独读取
    else body = await readJsonBody(req);
  }

  if (pathname === '/api/health') {
    return json(res, 200, { ok: true, name: 'GameLobby Server', time: new Date().toISOString() });
  }
  if (pathname === '/api/games' && req.method === 'GET') {
    return json(res, 200, await gatherGames());
  }
  if (pathname === '/api/sources' && req.method === 'GET') {
    return json(res, 200, await sourcesWithStatus());
  }
  if (pathname === '/api/sources' && req.method === 'POST') {
    const name = String((body && body.name) || '').trim();
    const type = (body && body.type) || '';
    const url = String((body && body.url) || '').trim();
    const srcPath = String((body && body.path) || '').trim();
    if (!name) return fail(res, 400, '缺少源名称');
    if (!['local-dir', 'http'].includes(type)) return fail(res, 400, '类型必须是 local-dir 或 http');
    if (type === 'http' && !/^https?:\/\/.+/i.test(url)) return fail(res, 400, 'HTTP 源需要合法的 http(s) 清单地址');
    if (type === 'local-dir' && !srcPath) return fail(res, 400, '本地目录源需要目录路径');
    const sources = loadSources();
    if (sources.some(s => s.name === name)) return fail(res, 400, '已存在同名源');
    const item = { id: 'src-' + Math.random().toString(36).slice(2, 8), name, type };
    if (type === 'http') item.url = url; else item.path = srcPath;
    sources.push(item);
    saveSources(sources);
    manifestCache.delete(item.id);
    log('source added:', item.name, '(' + type + ')');
    notifyChange('添加源 ' + item.name);
    return json(res, 200, { ok: true, source: item });
  }
  if (parts[1] === 'sources' && parts.length === 3 && req.method === 'DELETE') {
    const id = parts[2];
    const sources = loadSources();
    const idx = sources.findIndex(s => s.id === id);
    if (idx < 0) return fail(res, 404, '源不存在');
    if (sources[idx].type === 'builtin') return fail(res, 400, '内置源不能删除');
    const removed = sources.splice(idx, 1)[0];
    saveSources(sources);
    manifestCache.delete(id);
    log('source removed:', removed.name);
    notifyChange('删除源 ' + removed.name);
    return json(res, 200, { ok: true, removed });
  }
  if (parts[1] === 'games' && parts.length === 4 && req.method === 'POST' &&
      (parts[3] === 'install' || parts[3] === 'uninstall')) {
    const id = parts[2];
    if (!ID_RE.test(id)) return fail(res, 400, '非法的游戏 id');
    if (parts[3] === 'install') {
      try {
        const r = await installGame(id, (body && body.sourceId) || '');
        log('installed:', id, 'from', r.from || '?', '(' + (r.method || '?') + ')');
        notifyChange('安装 ' + id);
        return json(res, 200, r);
      } catch (e) { return fail(res, 400, String((e && e.message) || e)); }
    } else {
      try {
        uninstallGame(id);
        log('uninstalled:', id);
        notifyChange('卸载 ' + id);
        return json(res, 200, { ok: true });
      } catch (e) { return fail(res, 400, String((e && e.message) || e)); }
    }
  }
  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });
    res.write('retry: 3000\n\n');
    res.write('data: ' + JSON.stringify({ type: 'hello', version: catalogVersion }) + '\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }
  if (pathname === '/api/import' && req.method === 'POST') {
    const force = query.get('force') === '1';
    const zipName = query.get('name') || 'game.zip';
    let raw;
    try { raw = await readRawBody(req); }
    catch (e) { return fail(res, 400, String((e && e.message) || e)); }
    if (!raw.length) return fail(res, 400, '没有收到文件内容');
    let entries;
    try { entries = readZip(raw); }
    catch (e) { return fail(res, 400, 'ZIP 解析失败: ' + ((e && e.message) || e)); }
    const zipBase = String(zipName).replace(/\.zip$/i, '').trim().replace(/\s+/g, '-');
    const baseId = zipBase && ID_RE.test(zipBase) ? zipBase : '';
    const r = importEntriesToGame(entries, baseId, GAMES_DIR, force);
    if (r.error) return fail(res, r.exists ? 409 : 400, r.error);
    notifyChange('ZIP 导入 ' + r.id);
    log('imported(zip):', r.id, r.files + ' files');
    return json(res, 200, { ok: true, id: r.id, files: r.files, method: 'zip' });
  }
  if (pathname === '/api/import/path' && req.method === 'POST') {
    const p = String((body && body.path) || '').trim();
    const force = !!(body && body.force);
    if (!p) return fail(res, 400, '请填写游戏文件夹路径');
    const base = path.resolve(p);
    if (!fs.existsSync(base)) return fail(res, 400, '路径不存在: ' + p);
    const imported = [], skipped = [];
    const candidates = [];
    if (fs.existsSync(path.join(base, 'index.html'))) candidates.push({ dir: base, id: path.basename(base) });
    else {
      for (const e of fs.readdirSync(base, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue;
        const dir = path.join(base, e.name);
        if (fs.existsSync(path.join(dir, 'index.html'))) candidates.push({ dir, id: e.name });
      }
    }
    if (!candidates.length) return fail(res, 400, '该路径下没有找到游戏（需要包含 index.html 的文件夹）');
    for (const c of candidates) {
      const files = readDirRecursive(c.dir);
      const r = importEntriesToGame(files, ID_RE.test(c.id) ? c.id : '', GAMES_DIR, force);
      if (r.error) skipped.push({ id: c.id, reason: r.error });
      else { imported.push(r.id); log('imported(path):', r.id); }
    }
    if (imported.length) notifyChange('路径导入 ' + imported.join(','));
    return json(res, 200, { ok: imported.length > 0, imported, skipped });
  }
  if (pathname === '/api/devkit' && req.method === 'GET') {
    const files = readDirRecursive(path.join(DEVKIT_DIR, 'template'), 'template');
    files.push({ name: '开发指南.txt', data: fs.readFileSync(path.join(DEVKIT_DIR, '开发指南.txt')) });
    const zip = buildZip(files);
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="gamelobby-devkit.zip"',
      'Cache-Control': 'no-store'
    });
    return res.end(zip);
  }
  return fail(res, 404, '未知接口: ' + pathname);
}

/* ---------------- 服务器 ---------------- */
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    const p = u.pathname;
    if (p.startsWith('/api/')) return await handleApi(req, res, p, u.searchParams);
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method not allowed');
    return serveStatic(req, res, p);
  } catch (e) {
    log('ERROR', e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e);
    try { fail(res, 500, String((e && e.message) || e)); } catch {}
  }
});

// 启动前确保目录存在
for (const d of [GAMES_DIR, EXTRA_DIR, DATA_DIR, PUBLIC_DIR, path.join(ROOT, 'marketplace')]) {
  fs.mkdirSync(d, { recursive: true });
}
loadSources();

server.listen(PORT, HOST, () => {
  log('游戏大厅服务端已启动: http://' + HOST + ':' + PORT);
  log('游戏目录: ' + GAMES_DIR);
  watchDirs();
  if (process.env.GAMELOBBY_NO_OPEN !== '1' && process.platform === 'win32') {
    exec('start "" "http://' + HOST + ':' + PORT + '"', { windowsHide: true });
  }
});
server.on('error', e => {
  console.error('[server error]', e.message);
  if (e.code === 'EADDRINUSE') {
    console.error('端口 ' + PORT + ' 被占用，可用其他端口启动:  set PORT=8790 && node server.js');
  }
  process.exitCode = 1;
});
