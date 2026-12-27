// ============ Редактор карт Ragnarok Chronicles (MVP) ============
// Визуальный редактор: тайлы, порталы, NPC, точка спавна.
// Сохраняет карты в data/maps/*.json, NPC — в data/npcs/*.js через API сервера.
const TS = 16; // пикселей на тайл в редакторе

const TILE_NAMES = {
  0: 'Трава', 1: 'Тропа', 2: 'Цветы', 3: 'Вода', 4: 'Дерево', 5: 'Камень',
  6: 'Песок', 7: 'Кактус', 8: 'Дорога', 9: 'Стена', 10: 'Дверь', 11: 'Фонтан',
};

const Editor = {
  // --- состояние ---
  session: null,          // {user, token}
  customMaps: {},         // id -> json из data/maps
  mapId: null,
  mapMeta: { id: '', name: '', kind: 'field', desc: '' },
  tiles: null,            // Uint8Array(64*64)
  portals: [],            // [{tx,ty,to,label,requiresKey?}]
  nodes: [],              // [{type,tx,ty}] — ресурсы для сбора
  spawn: { tx: 32, ty: 35 },
  npcs: [],               // NPC текущей карты (defs GameData + новые)
  dirtyNpcs: new Set(),   // id изменённых/новых NPC
  tool: 'brush',
  tile: 0,
  nodeType: 'herb',
  selected: null,         // {kind:'portal'|'npc'|'node', idx}
  painting: false,
  dragging: null,         // {kind, idx, offX, offY}
  newNpcCounter: 1,
  tileCache: new Map(),

  // ---------- Инициализация ----------
  async init() {
    this.buildPalette();
    this.wireTools();
    this.wireCanvas();
    this.wireTopbar();
    this.wireInspectorEvents();

    // сессия из игры (если входили)
    try {
      const s = JSON.parse(localStorage.getItem('ro_session') || 'null');
      if (s && s.user && s.token) {
        this.setSession(s);
        if (!s.role) this.refreshRole(); // старая сессия без роли — уточняем на сервере
      }
    } catch {}

    await GameData.loadAll();
    Assets.load(); // манифест спрайтов — для вкладок NPC/Мобы/Спрайты
    await this.loadCustomMaps();
    this.wireTabs();
    this.refreshMapSelect();
    this.loadMap('payon');
    this.renderInspector();
  },

  // ---------- Вкладки ----------
  wireTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => this.setTab(btn.dataset.tab));
    });
  },

  setTab(name) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    const isMap = name === 'map';
    const isAi = name === 'ai';
    document.getElementById('workspace').style.display = isMap ? 'flex' : 'none';
    document.getElementById('content-view').classList.toggle('active', !isMap && !isAi);
    document.getElementById('ai-view').classList.toggle('active', isAi);
    document.getElementById('map-picker-label').style.display = isMap ? '' : 'none';
    document.getElementById('btn-new').style.display = isMap ? '' : 'none';
    document.getElementById('btn-save').style.display = isMap ? '' : 'none';
    if (isAi && typeof AiTab !== 'undefined') AiTab.open();
    else if (!isMap && !isAi && typeof Content !== 'undefined') Content.open(name);
  },

  setSession(s) {
    this.session = s;
    const el = document.getElementById('login-status');
    const roleTxt = s.role === 'admin' ? 'админ' : s.role === 'user' ? 'игрок' : 'роль уточняется…';
    el.textContent = `✓ ${s.user} (${roleTxt})`;
    el.className = 'ok';
    // После входа скрываем поля логина и показываем кнопку выхода
    const form = document.getElementById('login-form');
    const out = document.getElementById('btn-logout');
    if (form) form.style.display = 'none';
    if (out) out.style.display = '';
    if (s.role && s.role !== 'admin') {
      this.status(`Вы вошли как «${s.user}» — это обычный игрок. Сохранение в редакторе доступно только администраторам.`);
    }
  },

  // Уточнение роли для старой сессии (без поля role)
  async refreshRole() {
    if (!this.session) return;
    try {
      const res = await fetch('/api/me', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: this.session.user, token: this.session.token }),
      });
      const j = await res.json();
      if (j.ok && j.role) {
        this.session.role = j.role;
        localStorage.setItem('ro_session', JSON.stringify(this.session));
        this.setSession(this.session);
      }
    } catch { /* сервер недоступен — роля нет, сохранение будет отклонено */ }
  },

  isAdmin() { return !!(this.session && this.session.role === 'admin'); },

  // Единая проверка перед операциями редактора: вход + права админа
  requireAdmin() {
    if (!this.session) { this.status('Сначала войдите (справа вверху) — сервер требует токен'); return false; }
    if (!this.isAdmin()) { this.status('Недостаточно прав: нужен вход под администратором'); return false; }
    return true;
  },

  logout() {
    localStorage.removeItem('ro_session');
    location.reload();
  },

  async login() {
    const user = document.getElementById('login-user').value.trim();
    const pass = document.getElementById('login-pass').value;
    if (!user || !pass) return this.status('Введите логин и пароль');
    try {
      const res = await fetch('/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user, pass }),
      });
      const data = await res.json();
      if (!data.ok) return this.status('Ошибка входа: ' + (data.error || ''));
      const session = { user: data.user, token: data.token, role: data.role || 'user' };
      localStorage.setItem('ro_session', JSON.stringify(session));
      this.setSession(session);
      this.status(session.role === 'admin' ? 'Вход выполнен — вы администратор, сохранение доступно' : 'Вход выполнен (обычный игрок) — сохранение недоступно');
    } catch { this.status('Сервер недоступен'); }
  },

  async loadCustomMaps() {
    try {
      const res = await fetch('/api/assets', { cache: 'no-store' });
      const list = await res.json();
      await Promise.all((list.maps || []).map(async f => {
        try {
          const r = await fetch(f, { cache: 'no-store' });
          const def = await r.json();
          if (def && def.id) this.customMaps[def.id] = def;
        } catch {}
      }));
    } catch { /* без сервера — только встроенные карты */ }
  },

  // ---------- Выбор карты ----------
  refreshMapSelect() {
    const sel = document.getElementById('map-select');
    sel.innerHTML = '';
    const ids = [...new Set([...Object.keys(CONFIG.MAPS), ...Object.keys(this.customMaps)])];
    for (const id of ids) {
      const def = this.customMaps[id] || CONFIG.MAPS[id];
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = (def ? def.name : id) + (this.customMaps[id] ? ' ✎' : '');
      sel.appendChild(opt);
    }
  },

  loadMap(id) {
    this.mapId = id;
    const custom = this.customMaps[id];
    const builtin = CONFIG.MAPS[id];
    if (custom && Array.isArray(custom.tiles)) {
      this.tiles = new Uint8Array(custom.tiles);
      this.portals = JSON.parse(JSON.stringify(custom.portals || []));
      this.nodes = JSON.parse(JSON.stringify(custom.nodes || []));
      this.spawn = { ...(custom.spawn || { tx: 32, ty: 35 }) };
      this.mapMeta = { id: custom.id, name: custom.name || id, kind: custom.kind || 'field', desc: custom.desc || '' };
    } else if (builtin) {
      // встроенная карта: генерируем через игровой GameMap, чтобы получить те же тайлы/порталы
      const gm = new GameMap(builtin);
      this.tiles = new Uint8Array(gm.tiles);
      this.portals = gm.portals.map(p => ({ tx: p.tx, ty: p.ty, to: p.to, label: p.label, ...(p.requiresKey ? { requiresKey: p.requiresKey } : {}) }));
      this.nodes = []; // у встроенных карт ресурсы процедурные
      const t = gm.worldToTile(gm.spawn.x, gm.spawn.y);
      this.spawn = { tx: t.tx, ty: t.ty };
      this.mapMeta = { id, name: builtin.name, kind: builtin.kind, desc: builtin.desc || '' };
    } else {
      this.status('Карта не найдена'); return;
    }
    this.selected = null;
    this.loadNpcsForMap(id);
    document.getElementById('map-select').value = id;
    this.draw();
    this.renderInspector();
    this.status(`Карта: ${this.mapMeta.name}`);
  },

  loadNpcsForMap(id) {
    this.npcs = Object.values(GameData.npcs)
      .filter(n => n.map === id)
      .map(n => ({ ...n }));
    this.dirtyNpcs = new Set();
  },

  newMap() {
    const id = 'map' + Date.now().toString(36).slice(-5);
    this.mapId = id;
    this.tiles = new Uint8Array(64 * 64); // всё трава
    this.portals = [];
    this.spawn = { tx: 32, ty: 35 };
    this.mapMeta = { id, name: 'Новая карта', kind: 'field', desc: '' };
    this.npcs = [];
    this.nodes = [];
    this.dirtyNpcs = new Set();
    this.selected = null;
    this.refreshMapSelect();
    const sel = document.getElementById('map-select');
    const opt = document.createElement('option');
    opt.value = id; opt.textContent = 'Новая карта ✎';
    sel.appendChild(opt);
    sel.value = id;
    this.draw();
    this.renderInspector();
    this.status('Новая карта. Не забудьте id (2-20 символов, латиница) при сохранении.');
  },

  // ---------- Палитра тайлов ----------
  buildPalette() {
    const pal = document.getElementById('palette');
    for (let key = 0; key <= 11; key++) {
      const wrap = document.createElement('div');
      const c = document.createElement('canvas');
      c.width = 32; c.height = 32;
      c.className = 'pal-tile' + (key === 0 ? ' active' : '');
      c.dataset.tile = key;
      const g = c.getContext('2d');
      g.drawImage(this.tileCanvas(key), 0, 0, 32, 32);
      const name = document.createElement('div');
      name.className = 'pal-name';
      name.textContent = TILE_NAMES[key];
      c.addEventListener('click', () => {
        this.tile = key;
        pal.querySelectorAll('.pal-tile').forEach(el => el.classList.remove('active'));
        c.classList.add('active');
      });
      wrap.appendChild(c);
      wrap.appendChild(name);
      pal.appendChild(wrap);
    }
  },

  tileCanvas(key) {
    let c = this.tileCache.get(key);
    if (!c) {
      c = Sprites.renderBaseTile(key, TS, 12345);
      this.tileCache.set(key, c);
    }
    return c;
  },

  // ---------- Инструменты и верхняя панель ----------
  setTool(name) {
    this.tool = name;
    document.querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === name));
    document.getElementById('node-type-box').style.display = name === 'node' ? '' : 'none';
  },

  wireTools() {
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.addEventListener('click', () => this.setTool(btn.dataset.tool));
    });
    document.getElementById('node-type').addEventListener('change', (e) => { this.nodeType = e.target.value; });
  },

  wireTopbar() {
    document.getElementById('btn-login').addEventListener('click', () => this.login());
    document.getElementById('btn-logout').addEventListener('click', () => this.logout());
    document.getElementById('btn-save').addEventListener('click', () => this.save());
    document.getElementById('btn-new').addEventListener('click', () => this.newMap());
    document.getElementById('map-select').addEventListener('change', (e) => this.loadMap(e.target.value));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' && this.selected) {
        if (this.selected.kind === 'portal') this.portals.splice(this.selected.idx, 1);
        else if (this.selected.kind === 'node') this.nodes.splice(this.selected.idx, 1);
        else if (this.selected.kind === 'npc') {
          const n = this.npcs[this.selected.idx];
          if (n && n.id) this.dirtyNpcs.delete(n.id); // новый — просто убрать
          this.npcs.splice(this.selected.idx, 1);
        }
        this.selected = null;
        this.draw();
        this.renderInspector();
      }
    });
  },

  // ---------- Канвас ----------
  wireCanvas() {
    const cv = document.getElementById('map-canvas');
    const pos = (e) => {
      const r = cv.getBoundingClientRect();
      return {
        tx: Math.floor((e.clientX - r.left) / TS),
        ty: Math.floor((e.clientY - r.top) / TS),
      };
    };
    cv.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const { tx, ty } = pos(e);
      if (tx < 0 || ty < 0 || tx >= 64 || ty >= 64) return;
      this.painting = true;
      this.applyTool(tx, ty);
    });
    cv.addEventListener('mousemove', (e) => {
      const { tx, ty } = pos(e);
      if (this.painting) {
        if (this.tool === 'brush') this.paintTile(tx, ty);
        else if (this.dragging) this.applyDrag(tx, ty);
        return;
      }
      // При инструменте «Выбор» показываем, что под курсором объект (его можно взять/двигать)
      if (this.tool === 'select') {
        cv.style.cursor = (tx >= 0 && ty >= 0 && tx < 64 && ty < 64 && this.objectIndexAt(tx, ty)) ? 'move' : '';
      } else if (cv.style.cursor) cv.style.cursor = '';
    });
    // Двойной клик по объекту — выбрать его любым инструментом
    cv.addEventListener('dblclick', (e) => {
      const { tx, ty } = pos(e);
      if (tx < 0 || ty < 0 || tx >= 64 || ty >= 64) return;
      const hit = this.objectIndexAt(tx, ty);
      if (!hit) return;
      this.setTool('select');
      this.selected = { kind: hit.kind, idx: hit.idx };
      this.draw(); this.renderInspector();
      const names = { portal: 'Портал', npc: 'NPC', node: 'Ресурс' };
      this.status(`Выбрано: ${names[hit.kind] || hit.kind} — исправляйте поля справа, двигайте мышью, Del — удалить`);
    });
    window.addEventListener('mouseup', () => { this.painting = false; this.dragging = null; });
  },

  applyTool(tx, ty) {
    switch (this.tool) {
      case 'brush': this.paintTile(tx, ty); break;
      case 'bucket': this.floodFill(tx, ty); break;
      case 'portal': {
        const near = this.portalIndexAt(tx, ty);
        if (near >= 0) { this.selected = { kind: 'portal', idx: near }; } // клик по существующему — выбрать, не дублировать
        else {
          this.portals.push({ tx, ty, to: 'payon', label: 'Карта' });
          this.selected = { kind: 'portal', idx: this.portals.length - 1 };
        }
        this.draw(); this.renderInspector();
        break;
      }
      case 'npc': {
        const near = this.npcIndexAt(tx, ty);
        if (near >= 0) { this.selected = { kind: 'npc', idx: near }; }
        else {
          const id = 'npc_' + (this.newNpcCounter++) + '_' + Math.floor(Math.random() * 999);
          this.npcs.push({ id, name: 'Новый NPC', emoji: '🙂', map: this.mapId, x: tx / 63, y: ty / 63, type: 'talk', dialog: '', isNew: true });
          this.dirtyNpcs.add(id);
          this.selected = { kind: 'npc', idx: this.npcs.length - 1 };
        }
        this.draw(); this.renderInspector();
        break;
      }
      case 'node': {
        const near = this.nodeIndexAt(tx, ty);
        if (near >= 0) { this.selected = { kind: 'node', idx: near }; }
        else {
          this.nodes.push({ type: this.nodeType, tx, ty });
          this.selected = { kind: 'node', idx: this.nodes.length - 1 };
        }
        this.draw(); this.renderInspector();
        break;
      }
      case 'spawn': this.spawn = { tx, ty }; this.draw(); this.status('Точка спавна перенесена'); break;
      case 'select': {
        const hit = this.objectIndexAt(tx, ty);
        if (hit) { this.selected = { kind: hit.kind, idx: hit.idx }; this.dragging = { kind: hit.kind, idx: hit.idx }; }
        else this.selected = null;
        this.draw(); this.renderInspector();
        break;
      }
    }
  },

  applyDrag(tx, ty) {
    const d = this.dragging;
    if (d.kind === 'portal') {
      const p = this.portals[d.idx];
      if (p) { p.tx = Math.max(0, Math.min(63, tx)); p.ty = Math.max(0, Math.min(63, ty)); }
    } else if (d.kind === 'node') {
      const n = this.nodes[d.idx];
      if (n) { n.tx = Math.max(0, Math.min(63, tx)); n.ty = Math.max(0, Math.min(63, ty)); }
    } else {
      const n = this.npcs[d.idx];
      if (n) { n.x = Math.max(0, Math.min(1, tx / 63)); n.y = Math.max(0, Math.min(1, ty / 63)); this.dirtyNpcs.add(n.id); }
    }
    this.draw();
  },

  paintTile(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= 64 || ty >= 64) return;
    const i = ty * 64 + tx;
    if (this.tiles[i] === this.tile) return;
    this.tiles[i] = this.tile;
    this.drawTileAt(tx, ty);
  },

  floodFill(tx, ty) {
    const target = this.tiles[ty * 64 + tx];
    if (target === this.tile) return;
    const stack = [[tx, ty]];
    const seen = new Set();
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || y < 0 || x >= 64 || y >= 64) continue;
      const i = y * 64 + x;
      if (seen.has(i) || this.tiles[i] !== target) continue;
      seen.add(i);
      this.tiles[i] = this.tile;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    this.draw();
  },

  portalIndexAt(tx, ty) {
    return this.portals.findIndex(p => Math.abs(p.tx - tx) <= 1 && Math.abs(p.ty - ty) <= 1);
  },

  // Любой объект под курсором: портал → NPC → ресурс (порталы важнее: они крупнее)
  objectIndexAt(tx, ty) {
    const pi = this.portalIndexAt(tx, ty);
    if (pi >= 0) return { kind: 'portal', idx: pi };
    const ni = this.npcIndexAt(tx, ty);
    if (ni >= 0) return { kind: 'npc', idx: ni };
    const nd = this.nodeIndexAt(tx, ty);
    if (nd >= 0) return { kind: 'node', idx: nd };
    return null;
  },

  npcIndexAt(tx, ty) {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const nx = Math.round(n.x * 63), ny = Math.round(n.y * 63);
      if (Math.abs(nx - tx) <= 1 && Math.abs(ny - ty) <= 1) return i;
    }
    return -1;
  },

  nodeIndexAt(tx, ty) {
    return this.nodes.findIndex(n => Math.abs(n.tx - tx) <= 1 && Math.abs(n.ty - ty) <= 1);
  },

  // ---------- Отрисовка ----------
  draw() {
    const cv = document.getElementById('map-canvas');
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    // тайлы
    for (let ty = 0; ty < 64; ty++) {
      for (let tx = 0; tx < 64; tx++) {
        const key = this.tiles[ty * 64 + tx];
        const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;
        let c = this.tileCache.get(key);
        if (!c) { c = Sprites.renderBaseTile(key, TS, hash); this.tileCache.set(key, c); }
        g.drawImage(c, tx * TS, ty * TS, TS, TS);
      }
    }
    // сетка (легкая)
    g.strokeStyle = 'rgba(255,255,255,0.04)';
    g.lineWidth = 1;
    for (let i = 0; i <= 64; i += 4) {
      g.beginPath(); g.moveTo(i * TS, 0); g.lineTo(i * TS, 64 * TS); g.stroke();
      g.beginPath(); g.moveTo(0, i * TS); g.lineTo(64 * TS, i * TS); g.stroke();
    }
    // порталы
    for (let i = 0; i < this.portals.length; i++) {
      const p = this.portals[i];
      const x = p.tx * TS + TS / 2, y = p.ty * TS + TS / 2;
      const sel = this.selected && this.selected.kind === 'portal' && this.selected.idx === i;
      g.strokeStyle = sel ? '#ffd27a' : '#8fd4ff';
      g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, TS * 0.7, 0, Math.PI * 2); g.stroke();
      g.fillStyle = 'rgba(143,212,255,0.35)';
      g.beginPath(); g.arc(x, y, TS * 0.45, 0, Math.PI * 2); g.fill();
      g.font = '9px Segoe UI';
      g.textAlign = 'center';
      g.fillStyle = '#fff';
      g.fillText(p.label || p.to, x, y - TS * 0.9);
    }
    // NPC
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const x = n.x * 63 * TS + TS / 2, y = n.y * 63 * TS + TS / 2;
      const sel = this.selected && this.selected.kind === 'npc' && this.selected.idx === i;
      if (sel) {
        g.strokeStyle = '#ffd27a'; g.lineWidth = 2;
        g.strokeRect(x - TS * 0.8, y - TS * 0.8, TS * 1.6, TS * 1.6);
      }
      g.font = `${TS}px Segoe UI Emoji`;
      g.textAlign = 'center';
      g.fillText(n.emoji || '🙂', x, y + TS * 0.35);
    }
    // ресурсы для сбора
    const NODE_ICONS = { herb: '🌿', rock: '🪨', ore: '⛏️', crystal: '💎' };
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const x = n.tx * TS + TS / 2, y = n.ty * TS + TS / 2;
      const sel = this.selected && this.selected.kind === 'node' && this.selected.idx === i;
      if (sel) {
        g.strokeStyle = '#ffd27a'; g.lineWidth = 2;
        g.strokeRect(x - TS * 0.7, y - TS * 0.7, TS * 1.4, TS * 1.4);
      }
      g.font = `${TS * 0.9}px Segoe UI Emoji`;
      g.textAlign = 'center';
      g.fillText(NODE_ICONS[n.type] || '🌿', x, y + TS * 0.3);
    }
    // спавн
    {
      const x = this.spawn.tx * TS + TS / 2, y = this.spawn.ty * TS + TS / 2;
      g.font = `${TS}px Segoe UI Emoji`;
      g.textAlign = 'center';
      g.fillText('⭐', x, y + TS * 0.35);
    }
  },

  drawTileAt(tx, ty) {
    const cv = document.getElementById('map-canvas');
    const g = cv.getContext('2d');
    const key = this.tiles[ty * 64 + tx];
    const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;
    let c = this.tileCache.get(key);
    if (!c) { c = Sprites.renderBaseTile(key, TS, hash); this.tileCache.set(key, c); }
    g.drawImage(c, tx * TS, ty * TS, TS, TS);
  },

  // ---------- Инспектор ----------
  renderInspector() {
    const box = document.getElementById('inspector-body');
    const sel = this.selected;
    if (sel && sel.kind === 'portal') {
      const p = this.portals[sel.idx];
      const mapOpts = [...new Set([...Object.keys(CONFIG.MAPS), ...Object.keys(this.customMaps)])]
        .map(id => `<option value="${id}" ${p.to === id ? 'selected' : ''}>${id}</option>`).join('');
      box.innerHTML = `
        <h3>🌀 Портал</h3>
        <label>Куда ведёт</label><select data-f="to">${mapOpts}</select>
        <label>Подпись</label><input data-f="label" value="${this.esc(p.label)}">
        <label>Нужен ключ (id предмета, пусто = нет)</label><input data-f="requiresKey" value="${this.esc(p.requiresKey || '')}">
        <button class="insp-del" data-del="portal">Удалить портал</button>`;
    } else if (sel && sel.kind === 'npc') {
      const n = this.npcs[sel.idx];
      const types = ['talk', 'shop', 'storage', 'quest', 'craft', 'bank', 'auction'];
      box.innerHTML = `
        <h3>${n.emoji || '🙂'} NPC</h3>
        <label>id (латиница)</label><input data-f="id" value="${this.esc(n.id)}" ${n.isNew ? '' : 'readonly'}>
        <label>Имя</label><input data-f="name" value="${this.esc(n.name)}">
        <label>Эмодзи</label><input data-f="emoji" value="${this.esc(n.emoji || '')}" maxlength="4">
        <label>Тип</label><select data-f="type">${types.map(t => `<option ${n.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <label>Спрайт (id из data/sprites.json или путь)</label><input data-f="sprite" value="${this.esc(n.sprite || '')}">
        <label>Диалог</label><textarea data-f="dialog">${this.esc(n.dialog || '')}</textarea>
        <button class="insp-del" data-del="npc">Удалить NPC</button>`;
    } else if (sel && sel.kind === 'node') {
      const n = this.nodes[sel.idx];
      box.innerHTML = `
        <h3>🌿 Ресурс</h3>
        <label>Тип</label>
        <select data-f="ntype">
          <option value="herb" ${n.type === 'herb' ? 'selected' : ''}>Травы и цветы</option>
          <option value="rock" ${n.type === 'rock' ? 'selected' : ''}>Валуны</option>
          <option value="ore" ${n.type === 'ore' ? 'selected' : ''}>Руда</option>
          <option value="crystal" ${n.type === 'crystal' ? 'selected' : ''}>Кристаллы</option>
        </select>
        <div class="hint">Позиция: (${n.tx}, ${n.ty}). Двигается инструментом «Выбор», Del — удалить.</div>
        <button class="insp-del" data-del="node">Удалить ресурс</button>`;
    } else {
      box.innerHTML = `
        <h3>🗺 Карта</h3>
        <label>id (латиница, 2-20)</label><input data-f="mid" value="${this.esc(this.mapMeta.id)}">
        <label>Название</label><input data-f="mname" value="${this.esc(this.mapMeta.name)}">
        <label>Тип генерации/отображения</label>
        <select data-f="mkind">
          ${['field', 'city', 'desert', 'dungeon'].map(k => `<option ${this.mapMeta.kind === k ? 'selected' : ''}>${k}</option>`).join('')}
        </select>
        <label>Описание</label><textarea data-f="mdesc">${this.esc(this.mapMeta.desc)}</textarea>
        <div class="hint">
          Порталов: ${this.portals.length} · NPC на карте: ${this.npcs.length} · Ресурсов: ${this.nodes.length}<br>
          Спавн: (${this.spawn.tx}, ${this.spawn.ty})<br><br>
          Сохранение пишет data/maps/&lt;id&gt;.json — игра подхватит карту автоматически.
          Встроенные карты (payon и т.д.) при сохранении под своим id будут перезаписаны вашей версией.
        </div>`;
    }
    this.wireInspectorEvents();
  },

  wireInspectorEvents() {
    const box = document.getElementById('inspector-body');
    box.oninput = (e) => {
      const f = e.target.dataset.f;
      if (!f) return;
      const sel = this.selected;
      if (sel && sel.kind === 'portal') {
        const p = this.portals[sel.idx];
        if (f === 'to') p.to = e.target.value;
        else if (f === 'label') p.label = e.target.value;
        else if (f === 'requiresKey') p.requiresKey = e.target.value.trim() || undefined;
        this.draw();
      } else if (sel && sel.kind === 'npc') {
        const n = this.npcs[sel.idx];
        if (f === 'id') { /* id редактируется до сохранения */ }
        n[f] = e.target.value;
        if (f === 'emoji') this.draw();
        if (n.id) this.dirtyNpcs.add(n.id);
      } else if (sel && sel.kind === 'node') {
        const n = this.nodes[sel.idx];
        if (f === 'ntype') { n.type = e.target.value; this.draw(); }
      } else {
        if (f === 'mid') this.mapMeta.id = e.target.value;
        else if (f === 'mname') this.mapMeta.name = e.target.value;
        else if (f === 'mkind') this.mapMeta.kind = e.target.value;
        else if (f === 'mdesc') this.mapMeta.desc = e.target.value;
      }
    };
    box.onclick = (e) => {
      const del = e.target.dataset && e.target.dataset.del;
      if (!del) return;
      if (del === 'portal' && this.selected) this.portals.splice(this.selected.idx, 1);
      if (del === 'node' && this.selected) this.nodes.splice(this.selected.idx, 1);
      if (del === 'npc' && this.selected) {
        const n = this.npcs[this.selected.idx];
        if (n && n.id) this.dirtyNpcs.delete(n.id);
        this.npcs.splice(this.selected.idx, 1);
      }
      this.selected = null;
      this.draw();
      this.renderInspector();
    };
  },

  esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },

  // ---------- Сохранение ----------
  async save() {
    if (!this.requireAdmin()) return;
    const id = String(this.mapMeta.id || this.mapId || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{2,20}$/.test(id)) { this.status('Некорректный id карты: 2-20 символов, латиница/цифры/_'); return; }
    this.mapMeta.id = id;

    const builtin = ['payon', 'prontera', 'morroc', 'dungeon'].includes(id) && !this.customMaps[id];
    if (builtin && !confirm(`id «${id}» — встроенная карта. Сохранение создаст data/maps/${id}.json, который ПЕРЕЗАПИШЕТ её в игре. Продолжить?`)) return;

    let okMap = false;
    try {
      const res = await fetch('/api/editor/save-map', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user: this.session.user, token: this.session.token, id,
          data: {
            name: this.mapMeta.name, kind: this.mapMeta.kind, desc: this.mapMeta.desc,
            spawn: this.spawn, tiles: Array.from(this.tiles), portals: this.portals, nodes: this.nodes,
          },
        }),
      });
      const data = await res.json();
      okMap = !!data.ok;
      if (!okMap) this.status('Ошибка карты: ' + (data.error || ''));
    } catch { this.status('Сервер недоступен'); }

    // NPC текущей карты
    let npcsOk = 0, npcsFail = 0;
    for (const nid of this.dirtyNpcs) {
      const n = this.npcs.find(x => x.id === nid);
      if (!n) continue;
      const npcId = String(n.id).trim().toLowerCase();
      if (!/^[a-z0-9_]{2,20}$/.test(npcId)) { this.status(`Некорректный id NPC: ${npcId}`); npcsFail++; continue; }
      try {
        const res = await fetch('/api/editor/save-npc', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user: this.session.user, token: this.session.token, id: npcId,
            data: { name: n.name, emoji: n.emoji, map: this.mapId, x: n.x, y: n.y, type: n.type, dialog: n.dialog, ...(n.sprite ? { sprite: n.sprite } : {}) },
          }),
        });
        const data = await res.json();
        if (data.ok) { npcsOk++; n.isNew = false; } else { npcsFail++; this.status('NPC ' + npcId + ': ' + (data.error || '')); }
      } catch { npcsFail++; }
    }

    if (okMap) {
      this.customMaps[id] = { id, name: this.mapMeta.name, kind: this.mapMeta.kind, desc: this.mapMeta.desc, tiles: Array.from(this.tiles), portals: this.portals, nodes: this.nodes, spawn: this.spawn };
      this.refreshMapSelect();
      document.getElementById('map-select').value = id;
    }
    this.status(`Сохранено: карта ${id}${npcsOk ? `, NPC: ${npcsOk}` : ''}${npcsFail ? `, ошибок: ${npcsFail}` : ''}`);
  },

  status(msg) { document.getElementById('statusline').textContent = msg; },
};

window.addEventListener('DOMContentLoaded', () => Editor.init());