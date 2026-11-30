'use strict';
/* ============ 游戏大厅前端逻辑 ============ */
const $ = s => document.querySelector(s);

const state = { games: [], sources: [], filter: '全部', q: '', loading: true };
let confirmResolver = null;

/* ---------- 基础工具 ---------- */
async function api(pathname, opts) {
  const resp = await fetch(pathname, opts);
  let data = {};
  try { data = await resp.json(); } catch {}
  if (!resp.ok) throw new Error(data.error || ('HTTP ' + resp.status));
  return data;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, 3000);
}
function askConfirm(text) {
  $('#confirmText').textContent = text;
  $('#confirmModal').hidden = false;
  return new Promise(r => { confirmResolver = r; });
}
function closeConfirm(v) {
  $('#confirmModal').hidden = true;
  const r = confirmResolver; confirmResolver = null;
  if (r) r(v);
}
$('#confirmYes').onclick = () => closeConfirm(true);
$('#confirmNo').onclick = () => closeConfirm(false);

/* ---------- 数据加载 ---------- */
let lastRenderKey = '';
async function refresh(silent) {
  if (!silent) $('#grid').innerHTML = '<div class="loading">加载中…</div>';
  try {
    const [g, s] = await Promise.all([api('/api/games'), api('/api/sources')]);
    state.games = g.games || [];
    state.sources = s.sources || [];
    state.loading = false;
    $('#serverDown').hidden = true;
    // 数据无变化则不重建 DOM，避免定时刷新导致点击丢失/闪烁
    const key = JSON.stringify([state.games, state.sources, state.filter]);
    if (key !== lastRenderKey) { lastRenderKey = key; render(); }
    else renderStats();
  } catch (e) {
    $('#grid').innerHTML = '';
    $('#featured').hidden = true;
    $('#chips').innerHTML = '';
    $('#stats').textContent = '';
    $('#empty').hidden = true;
    $('#serverDown').hidden = false;
    if (!silent) console.warn(e);
  }
}

/* ---------- 渲染 ---------- */
function render() { renderChips(); renderStats(); renderGrid(); renderFeatured(); }

function renderChips() {
  const cats = [];
  for (const c of ['益智', '棋类', '射击', '休闲']) {
    if (state.games.some(g => g.category === c)) cats.push(c);
  }
  for (const g of state.games) {
    if (g.category && !cats.includes(g.category)) cats.push(g.category);
  }
  const counts = { 全部: state.games.length };
  for (const g of state.games) counts[g.category] = (counts[g.category] || 0) + 1;
  const all = ['全部', ...cats];
  $('#chips').innerHTML = all.map(c =>
    `<button class="chip ${state.filter === c ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}${counts[c] ? ' <b>' + counts[c] + '</b>' : ''}</button>`
  ).join('');
  $('#chips').querySelectorAll('.chip').forEach(b => {
    b.onclick = () => { state.filter = b.dataset.cat; renderChips(); renderGrid(); };
  });
}
function renderStats() {
  const inst = state.games.filter(g => g.installed).length;
  $('#stats').innerHTML =
    `共 <b>${state.games.length}</b> 款游戏 · 已安装 <b>${inst}</b> 款 · <b>${state.sources.length}</b> 个源`;
  $('#srvTime').textContent = '更新于 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

function visibleGames() {
  return state.games.filter(g =>
    (state.filter === '全部' || g.category === state.filter) &&
    (!state.q || (g.name + ' ' + (g.desc || '') + ' ' + (g.tags || []).join(' ')).toLowerCase().includes(state.q)));
}

function cardHtml(g) {
  const c0 = (g.color && g.color[0]) || '#6366f1';
  const c1 = (g.color && g.color[1]) || '#8b5cf6';
  const srcs = (g.sources || []).filter(s => s.status === 'ok');
  let actions = '';
  if (g.installed) {
    actions = `<button class="btn play" data-act="play">▶ 开始游戏</button>
      <button class="btn ghost danger" data-act="uninstall">卸载</button>`;
  } else if (srcs.length === 1) {
    actions = `<button class="btn download" data-act="install" data-src="${esc(srcs[0].id)}">⬇ 从「${esc(srcs[0].name)}」安装</button>`;
  } else if (srcs.length > 1) {
    actions = `<div class="inst-row">
      <select data-role="srcsel">${srcs.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select>
      <button class="btn download" data-act="install">⬇ 安装</button></div>`;
  } else {
    actions = `<span class="muted">暂无可用源</span>`;
  }
  const badge = g.installed
    ? '<span class="badge ok">已安装</span>'
    : ((g.sources || []).length ? `<span class="badge">${g.sources.length} 个源可下载</span>` : '');
  const ribbon = g.category === '广告小游戏' ? '<span class="ribbon">广告</span>' : '';
  return `<article class="card" data-id="${esc(g.id)}">
    <div class="cover" style="background:linear-gradient(135deg,${c0},${c1})">
      <span class="emoji">${esc(g.emoji || '🎮')}</span>${badge}${ribbon}
    </div>
    <div class="info">
      <div class="trow"><h3>${esc(g.name)}</h3><span class="cat">${esc(g.category || '其他')}</span></div>
      <p class="desc">${esc(g.desc || '')}</p>
      <div class="actions">${actions}</div>
    </div>
  </article>`;
}
function renderGrid() {
  const list = visibleGames();
  $('#empty').hidden = state.games.length > 0;
  $('#grid').innerHTML = list.map(cardHtml).join('');
  $('#grid').querySelectorAll('.card').forEach(bindCard);
}
function bindCard(card) {
  const id = card.dataset.id;
  card.querySelectorAll('[data-act]').forEach(btn => {
    btn.onclick = async () => {
      const g = state.games.find(x => x.id === id);
      if (!g) return;
      const act = btn.dataset.act;
      if (act === 'play') return openGame(g);
      if (act === 'uninstall') {
        if (!await askConfirm(`卸载「${g.name}」？将删除本机游戏文件（最高分记录保留）。`)) return;
        btn.disabled = true; btn.textContent = '卸载中…';
        try {
          await api(`/api/games/${encodeURIComponent(g.id)}/uninstall`, { method: 'POST' });
          toast(`已卸载「${g.name}」`);
          await refresh(true);
        } catch (e) { toast('卸载失败: ' + e.message, 'err'); await refresh(true); }
      }
      if (act === 'install') {
        const sel = card.querySelector('[data-role="srcsel"]');
        const sourceId = btn.dataset.src || (sel && sel.value) || '';
        btn.disabled = true; btn.textContent = '安装中…';
        try {
          await api(`/api/games/${encodeURIComponent(g.id)}/install`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceId })
          });
          toast(`「${g.name}」安装成功，开始游戏！`);
          await refresh(true);
          const g2 = state.games.find(x => x.id === id) || g;
          openGame(g2);
        } catch (e) {
          toast('安装失败: ' + e.message, 'err');
          await refresh(true);
        }
      }
    };
  });
}

/* ---------- 推荐位轮播 ---------- */
function renderFeatured() {
  const inst = state.games.filter(g => g.installed).slice(0, 3);
  const box = $('#featured');
  clearInterval(window.__featTimer);
  if (!inst.length) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = inst.map((g, i) => {
    const c0 = (g.color && g.color[0]) || '#6366f1';
    const c1 = (g.color && g.color[1]) || '#8b5cf6';
    return `<div class="feat ${i === 0 ? 'on' : ''}" data-id="${esc(g.id)}" style="background:linear-gradient(120deg,${c0},${c1})">
      <span class="feat-emoji">${esc(g.emoji || '🎮')}</span>
      <div class="feat-txt">
        <span class="feat-tag">🔥 热门推荐</span>
        <h2>${esc(g.name)}</h2>
        <p>${esc(g.desc || '')}</p>
        <button class="btn play">▶ 立即开玩</button>
      </div>
    </div>`;
  }).join('');
  box.querySelectorAll('.feat').forEach(f => {
    f.onclick = () => {
      const g = state.games.find(x => x.id === f.dataset.id);
      if (g) openGame(g);
    };
  });
  const feats = [...box.querySelectorAll('.feat')];
  if (feats.length > 1) {
    window.__featTimer = setInterval(() => {
      const cur = feats.findIndex(f => f.classList.contains('on'));
      feats[cur].classList.remove('on');
      feats[(cur + 1) % feats.length].classList.add('on');
    }, 5000);
  }
}

/* ---------- 游戏窗口 ---------- */
function openGame(g) {
  state.currentGame = g.id;
  $('#gmTitle').textContent = `${g.name || g.id} · ${g.category || ''}`;
  $('#gmFrame').src = `/games/${encodeURIComponent(g.id)}/index.html?t=${Date.now()}`;
  $('#gameModal').hidden = false;
}
function closeGame() {
  $('#gmFrame').src = 'about:blank';
  $('#gameModal').hidden = true;
}
$('#gmClose').onclick = closeGame;
$('#gmReload').onclick = () => {
  if (!state.currentGame) return;
  $('#gmFrame').src = `/games/${encodeURIComponent(state.currentGame)}/index.html?t=${Date.now()}`;
};
$('#gmFullscreen').onclick = () => {
  const w = document.querySelector('.game-window');
  if (document.fullscreenElement) document.exitFullscreen();
  else if (w.requestFullscreen) w.requestFullscreen();
};

/* ---------- 源管理 ---------- */
async function openSources() {
  $('#srcModal').hidden = false;
  await refresh(true);
  renderSources();
}
$('#btnSources').onclick = openSources;
$('#srcClose').onclick = () => { $('#srcModal').hidden = true; };
function renderSources() {
  const list = $('#srcList');
  if (!state.sources.length) { list.innerHTML = '<p class="muted">还没有任何源</p>'; return; }
  list.innerHTML = state.sources.map(s => {
    const typeLabel = s.type === 'builtin' ? '内置' : (s.type === 'local-dir' ? '本地目录' : 'HTTP 清单');
    const loc = esc(s.url || s.path || '—');
    const status = s.status === 'ok' ? '<span class="st ok">● 可用</span>' : '<span class="st err">● 不可用</span>';
    const del = s.type === 'builtin' ? '' : `<button class="btn ghost danger" data-del="${esc(s.id)}">删除</button>`;
    return `<div class="src-item">
      <div class="src-main">
        <b>${esc(s.name)}</b><span class="src-type">${typeLabel}</span>
        <div class="src-loc">${loc}</div>
      </div>
      <div class="src-side">${status}<span class="muted">${s.gameCount ?? 0} 款</span>${del}</div>
    </div>`;
  }).join('');
  list.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = async () => {
      if (!await askConfirm('删除该源？（已安装的游戏不受影响）')) return;
      try {
        await api('/api/sources/' + b.dataset.del, { method: 'DELETE' });
        toast('源已删除');
        await refresh(true);
        renderSources();
      } catch (e) { toast(e.message, 'err'); }
    };
  });
}
$('#srcType').onchange = () => {
  $('#srcValue').placeholder = $('#srcType').value === 'http'
    ? 'HTTP 清单地址（https://…/manifest.json）'
    : '本地目录路径（如 D:\\mygames 或 ./mygames）';
};
$('#srcAdd').onclick = async () => {
  const type = $('#srcType').value;
  const name = $('#srcName').value.trim();
  const value = $('#srcValue').value.trim();
  if (!name || !value) return toast('请填写源名称和地址', 'err');
  const payload = type === 'http' ? { name, type, url: value } : { name, type, path: value };
  $('#srcAdd').disabled = true;
  try {
    await api('/api/sources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    toast('源已添加');
    $('#srcName').value = ''; $('#srcValue').value = '';
    await refresh(true);
    renderSources();
  } catch (e) { toast(e.message, 'err'); }
  $('#srcAdd').disabled = false;
};

/* ---------- 其他交互 ---------- */
$('#search').oninput = e => { state.q = e.target.value.trim().toLowerCase(); renderGrid(); };
$('#btnRefresh').onclick = () => refresh();

/* ---------- 开发者中心 ---------- */
$('#btnDevkit').onclick = () => { $('#devkitModal').hidden = false; };
$('#devkitClose').onclick = () => { $('#devkitModal').hidden = true; };
async function uploadZip(file, force) {
  const btn = $('#pathImport');
  try {
    const resp = await fetch('/api/import?name=' + encodeURIComponent(file.name) + (force ? '&force=1' : ''), {
      method: 'POST',
      body: file
    });
    const d = await resp.json().catch(() => ({}));
    if (resp.ok) {
      toast(`「${d.id}」导入成功（${d.files} 个文件），已在列表展示`);
      await refresh(true);
    } else if (resp.status === 409 && !force) {
      if (await askConfirm((d.error || '游戏已存在') + '，是否覆盖？')) await uploadZip(file, true);
    } else {
      toast('导入失败: ' + (d.error || ('HTTP ' + resp.status)), 'err');
    }
  } catch (e) { toast('导入失败: ' + e.message, 'err'); }
}
$('#zipFile').onchange = () => {
  const f = $('#zipFile').files[0];
  if (!f) return;
  $('#zipFile').disabled = true;
  uploadZip(f, $('#zipForce').checked).finally(() => { $('#zipFile').disabled = false; $('#zipFile').value = ''; });
};
$('#pathImport').onclick = async () => {
  const p = $('#pathValue').value.trim();
  if (!p) return toast('请填写游戏文件夹路径', 'err');
  const btn = $('#pathImport');
  btn.disabled = true;
  try {
    const d = await api('/api/import/path', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: p, force: $('#pathForce').checked })
    });
    (d.skipped || []).forEach(s => toast(s.id + ': ' + s.reason, 'err'));
    if (d.imported && d.imported.length) {
      toast('导入成功: ' + d.imported.join(', '));
      $('#pathValue').value = '';
      await refresh(true);
    } else if (!(d.skipped || []).length) {
      toast('没有导入任何游戏', 'err');
    }
  } catch (e) { toast('导入失败: ' + e.message, 'err'); }
  btn.disabled = false;
};

/* ---------- 热加载：SSE 订阅目录变动 ---------- */
let catalogVersion = 0;
function listenCatalogEvents() {
  try {
    const es = new EventSource('/api/events');
    es.onmessage = e => {
      try {
        const d = JSON.parse(e.data);
        if (d.type === 'hello') catalogVersion = d.version;
        if (d.type === 'catalog' && d.version !== catalogVersion) {
          catalogVersion = d.version;
          refresh(true); // 数据无变化时渲染守卫会自动跳过
        }
      } catch {}
    };
  } catch {} // EventSource 自动重连，不支持时退回 30s 轮询
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#confirmModal').hidden) closeConfirm(false);
    else if (!$('#srcModal').hidden) $('#srcModal').hidden = true;
    else if (!$('#gameModal').hidden) closeGame();
  }
});
for (const [sel, closer] of [
  ['#gameModal', closeGame],
  ['#srcModal', () => { $('#srcModal').hidden = true; }],
  ['#confirmModal', () => closeConfirm(false)]
]) {
  $(sel).addEventListener('mousedown', e => { if (e.target === $(sel)) closer(); });
}

refresh();
listenCatalogEvents();
setInterval(() => refresh(true), 30000);
