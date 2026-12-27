// ============ Ragnarok Chronicles — сервер ============
// Статика + аккаунты/персонажи (JSON-файлы) + WebSocket-мир (позиции, чат, сохранения)
// Запуск: node server/server.js  (порт 8765)

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const ROOT = path.join(__dirname, '..');
const PORT = process.env.PORT || 8765;
const DATA = path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });

// ---------- Хранилище ----------
const ACCOUNTS_FILE = path.join(DATA, 'accounts.json');
let accounts = {};
try { accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')); } catch { accounts = {}; }
// Миграция: у аккаунтов без роли по умолчанию роль «user»
for (const acc of Object.values(accounts)) {
  if (acc.role !== 'admin' && acc.role !== 'user') acc.role = 'user';
}

let saveTimer = null;
function persistAccounts() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), () => {});
  }, 300);
}

const hashPass = (pass, salt) => crypto.createHash('sha256').update(salt + ':' + pass).digest('hex');

function newToken() { return crypto.randomBytes(24).toString('hex'); }

function findAccount(user) {
  return accounts[String(user || '').trim().toLowerCase()] || null;
}

// ---------- HTTP: статика и API ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, maxBytes = 1e6) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > maxBytes) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
  });
}

// ---------- AI: локальная LLM (настройки в server/data/ai-config.json, в git не попадает) ----------
const AI_CONFIG_PATH = path.join(__dirname, 'data', 'ai-config.json');
function aiConfig() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(AI_CONFIG_PATH, 'utf8')); } catch {}
  return {
    baseUrl: process.env.AI_BASE_URL || cfg.baseUrl || 'http://127.0.0.1:47831/v1',
    apiKey: process.env.AI_API_KEY || cfg.apiKey || '',
    model: process.env.AI_MODEL || cfg.model || 'qwen4-35b-a3b-ud-q4_k_xl',
  };
}

function publicChar(c) {
  return {
    name: c.name, classId: c.classId, level: c.level, zeny: c.zeny,
    map: c.map, savedAt: c.savedAt,
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  // ---- API ----
  if (p.startsWith('/api/')) {
    const body = req.method === 'POST'
      ? await readBody(req, p === '/api/editor/save-sheet' ? 4e6 : 1e6)
      : Object.fromEntries(url.searchParams);

    if (p === '/api/register') {
      const user = String(body.user || '').trim().toLowerCase();
      const pass = String(body.pass || '');
      if (!/^[a-z0-9_]{3,16}$/.test(user)) return sendJSON(res, 400, { ok: false, error: 'Логин: 3-16 символов, латиница/цифры/_' });
      if (pass.length < 4) return sendJSON(res, 400, { ok: false, error: 'Пароль минимум 4 символа' });
      if (accounts[user]) return sendJSON(res, 400, { ok: false, error: 'Такой аккаунт уже существует' });
      const salt = crypto.randomBytes(8).toString('hex');
      accounts[user] = { salt, hash: hashPass(pass, salt), token: newToken(), role: 'user', chars: {} };
      persistAccounts();
      return sendJSON(res, 200, { ok: true, user, token: accounts[user].token, role: 'user' });
    }

    if (p === '/api/login') {
      const acc = findAccount(body.user);
      if (!acc || acc.hash !== hashPass(String(body.pass || ''), acc.salt)) {
        return sendJSON(res, 401, { ok: false, error: 'Неверный логин или пароль' });
      }
      acc.token = newToken();
      persistAccounts();
      return sendJSON(res, 200, { ok: true, user: String(body.user).trim().toLowerCase(), token: acc.token, role: acc.role || 'user' });
    }

    // Список дата-файлов монстров и NPC (data/monsters, data/npcs) и карт (data/maps) — для динамической загрузки.
    // Не требует авторизации.
    if (p === '/api/assets') {
      const listDir = (dir, ext) => {
        try {
          return fs.readdirSync(dir)
            .filter(f => f.endsWith(ext))
            .map(f => '/data/' + path.basename(dir) + '/' + f);
        } catch { return []; }
      };
      return sendJSON(res, 200, {
        ok: true,
        monsters: listDir(path.join(ROOT, 'data', 'monsters'), '.js'),
        npcs: listDir(path.join(ROOT, 'data', 'npcs'), '.js'),
        maps: listDir(path.join(ROOT, 'data', 'maps'), '.json'),
      });
    }

    // остальные API требуют токен
    const user = String(body.user || '').trim().toLowerCase();
    const acc = accounts[user];
    if (!acc || !body.token || body.token !== acc.token) {
      return sendJSON(res, 401, { ok: false, error: 'Нужно войти заново' });
    }

    // Кто вошёл: логин + роль (для обновлений старой сессии в браузере)
    if (p === '/api/me') {
      return sendJSON(res, 200, { ok: true, user, role: acc.role || 'user' });
    }

    // Админка (редактор) — только для админов
    if (p.startsWith('/api/editor/') && acc.role !== 'admin') {
      return sendJSON(res, 403, { ok: false, error: 'Недостаточно прав: нужен администратор' });
    }

    if (p === '/api/chars') {
      return sendJSON(res, 200, { ok: true, chars: Object.values(acc.chars).map(publicChar) });
    }

    if (p === '/api/char') {
      const name = String(body.name || '').trim();
      if (!body.load) {
        // создание
        if (!/^[A-Za-zА-Яа-яЁё0-9_]{3,14}$/.test(name)) return sendJSON(res, 400, { ok: false, error: 'Имя: 3-14 символов' });
        if (Object.keys(acc.chars).length >= 5) return sendJSON(res, 400, { ok: false, error: 'Максимум 5 персонажей' });
        if (acc.chars[name.toLowerCase()]) return sendJSON(res, 400, { ok: false, error: 'Такое имя уже занято' });
        const c = {
          name, classId: 'swordsman', level: 1, exp: 0, zeny: 100,
          map: 'payon', x: 0, y: 0, hp: null, sp: null,
          str: 9, agi: 8, vit: 7, int: 5,
          inventory: [
            { id: 'green_herb', count: 5 },
            { id: 'red_potion', count: 3 },
          ],
          equipment: { weapon: null, armor: null, accessory: null },
          hotbar: [null, null, null, null, null],
          chatHistory: [],
          savedAt: Date.now(),
        };
        acc.chars[name.toLowerCase()] = c;
        persistAccounts();
        return sendJSON(res, 200, { ok: true, char: c });
      }
      const c = acc.chars[String(body.name || '').trim().toLowerCase()];
      if (!c) return sendJSON(res, 404, { ok: false, error: 'Персонаж не найден' });
      return sendJSON(res, 200, { ok: true, char: c });
    }

    if (p === '/api/char/delete') {
      const key = String(body.name || '').trim().toLowerCase();
      if (!acc.chars[key]) return sendJSON(res, 404, { ok: false, error: 'Персонаж не найден' });
      delete acc.chars[key];
      persistAccounts();
      return sendJSON(res, 200, { ok: true });
    }

    // ---------- Редактор карт/NPC (требует вход) ----------
    const MAPS_DIR = path.join(ROOT, 'data', 'maps');
    const NPCS_DIR = path.join(ROOT, 'data', 'npcs');

    if (p === '/api/editor/save-map') {
      const id = String(body.id || '').trim().toLowerCase();
      if (!/^[a-z0-9_]{2,20}$/.test(id)) return sendJSON(res, 400, { ok: false, error: 'id карты: 2-20 символов, латиница/цифры/_' });
      const d = body.data || {};
      const W = 64, H = 64;
      if (!Array.isArray(d.tiles) || d.tiles.length !== W * H) {
        return sendJSON(res, 400, { ok: false, error: `tiles: массив из ${W * H} чисел` });
      }
      const clampTile = (t) => Math.max(0, Math.min(11, Math.round(Number(t) || 0)));
      const tiles = d.tiles.map(clampTile);
      const kind = ['field', 'city', 'desert', 'dungeon'].includes(d.kind) ? d.kind : 'field';
      const portals = (Array.isArray(d.portals) ? d.portals : []).slice(0, 24).map(pp => ({
        tx: Math.max(0, Math.min(W - 1, Math.round(Number(pp.tx) || 0))),
        ty: Math.max(0, Math.min(H - 1, Math.round(Number(pp.ty) || 0))),
        to: String(pp.to || 'payon').slice(0, 20),
        label: String(pp.label || '').slice(0, 24),
        ...(pp.requiresKey ? { requiresKey: String(pp.requiresKey).slice(0, 32) } : {}),
      }));
      const st = d.spawn || {};
      const NODE_TYPES = ['herb', 'rock', 'ore', 'crystal'];
      const nodes = (Array.isArray(d.nodes) ? d.nodes : []).slice(0, 200).map(n => ({
        type: NODE_TYPES.includes(n.type) ? n.type : 'herb',
        tx: Math.max(0, Math.min(W - 1, Math.round(Number(n.tx) || 0))),
        ty: Math.max(0, Math.min(H - 1, Math.round(Number(n.ty) || 0))),
      }));
      const out = {
        id,
        name: String(d.name || id).slice(0, 40),
        kind,
        desc: String(d.desc || '').slice(0, 200),
        spawn: {
          tx: Math.max(0, Math.min(W - 1, Math.round(Number(st.tx) || 0))),
          ty: Math.max(0, Math.min(H - 1, Math.round(Number(st.ty) || 0))),
        },
        tiles,
        portals,
        nodes,
        updatedAt: Date.now(),
      };
      fs.mkdirSync(MAPS_DIR, { recursive: true });
      fs.writeFile(path.join(MAPS_DIR, id + '.json'), JSON.stringify(out), (err) => {
        if (err) return sendJSON(res, 500, { ok: false, error: 'Не удалось записать файл' });
        console.log(`[editor] карта сохранена: ${id}`);
        sendJSON(res, 200, { ok: true });
      });
      return;
    }

    if (p === '/api/editor/save-npc') {
      const id = String(body.id || '').trim().toLowerCase();
      if (!/^[a-z0-9_]{2,20}$/.test(id)) return sendJSON(res, 400, { ok: false, error: 'id NPC: 2-20 символов, латиница/цифры/_' });
      const d = body.data || {};
      const TYPES = ['shop', 'storage', 'quest', 'talk', 'bank', 'auction', 'craft'];
      const npc = {
        id,
        name: String(d.name || 'NPC').slice(0, 40),
        emoji: String(d.emoji || '🙂').slice(0, 8),
        map: String(d.map || '').slice(0, 20),
        x: Math.max(0, Math.min(1, Number(d.x) || 0)),
        y: Math.max(0, Math.min(1, Number(d.y) || 0)),
        type: TYPES.includes(d.type) ? d.type : 'talk',
        dialog: String(d.dialog || '').slice(0, 500),
      };
      if (d.sprite) npc.sprite = String(d.sprite).slice(0, 120);
      const src = `// NPC: ${npc.name} — сохранено из редактора.\nGameData.addNpc(${JSON.stringify(npc, null, 2)});\n`;
      fs.writeFile(path.join(NPCS_DIR, id + '.js'), src, (err) => {
        if (err) return sendJSON(res, 500, { ok: false, error: 'Не удалось записать файл' });
        console.log(`[editor] NPC сохранён: ${id}`);
        sendJSON(res, 200, { ok: true });
      });
      return;
    }

    if (p === '/api/editor/save-monster') {
      const id = String(body.id || '').trim().toLowerCase();
      if (!/^[a-z0-9_]{2,20}$/.test(id)) return sendJSON(res, 400, { ok: false, error: 'id монстра: 2-20 символов, латиница/цифры/_' });
      const d = body.data || {};
      const num = (v, def, lo, hi) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def;
      };
      const monster = {
        id,
        name: String(d.name || 'Монстр').slice(0, 40),
        emoji: String(d.emoji || '👾').slice(0, 8),
        color: /^#[0-9a-fA-F]{3,8}$/.test(d.color || '') ? d.color : '#888888',
        level: Math.round(num(d.level, 1, 1, 99)),
        hp: Math.round(num(d.hp, 50, 1, 100000)),
        exp: Math.round(num(d.exp, 10, 0, 1000000)),
        zeny: [Math.round(num(Array.isArray(d.zeny) ? d.zeny[0] : 5, 5, 0, 100000)),
               Math.round(num(Array.isArray(d.zeny) ? d.zeny[1] : 15, 15, 0, 100000))],
        atk: Math.round(num(d.atk, 5, 0, 10000)),
        def: Math.round(num(d.def, 0, 0, 10000)),
        speed: Math.round(num(d.speed, 60, 0, 1000)),
        aggroRange: Math.round(num(d.aggroRange, 160, 0, 2000)),
        attackRange: Math.round(num(d.attackRange, 42, 0, 500)),
        count: Math.round(num(d.count, 8, 1, 200)),
        dropChance: Math.max(0, Math.min(1, Number(d.dropChance) || 0)),
        maps: (Array.isArray(d.maps) ? d.maps : []).slice(0, 10).map(m => String(m).slice(0, 20)).filter(Boolean),
      };
      if (d.magic) monster.magic = true;
      if (d.mp) monster.mp = Math.round(num(d.mp, 50, 0, 10000));
      if (Array.isArray(d.parts)) {
        monster.parts = d.parts.slice(0, 8)
          .filter(pt => pt && typeof pt.id === 'string')
          .map(pt => ({ id: pt.id.slice(0, 64), chance: Math.max(0, Math.min(1, Number(pt.chance) || 0)) }));
      }
      if (d.sprite) monster.sprite = String(d.sprite).slice(0, 120);
      const src = `// Монстр: ${monster.name} — сохранено из редактора.\nGameData.addMonster(${JSON.stringify(monster, null, 2)});\n`;
      fs.writeFile(path.join(ROOT, 'data', 'monsters', id + '.js'), src, (err) => {
        if (err) return sendJSON(res, 500, { ok: false, error: 'Не удалось записать файл' });
        console.log(`[editor] монстр сохранён: ${id}`);
        sendJSON(res, 200, { ok: true });
      });
      return;
    }

    if (p === '/api/editor/save-sprites') {
      // Манифест спрайтов: id -> { sheet, frameW, frameH, anims }
      const manifest = body.data;
      if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        return sendJSON(res, 400, { ok: false, error: 'data: объект манифеста спрайтов' });
      }
      const clean = {};
      for (const [id, def] of Object.entries(manifest)) {
        if (!/^[a-z0-9_]{2,32}$/.test(id) || !def || typeof def !== 'object') continue;
        const entry = {
          sheet: String(def.sheet || '').slice(0, 200),
          frameW: Math.max(8, Math.min(512, Math.round(Number(def.frameW) || 64))),
          frameH: Math.max(8, Math.min(512, Math.round(Number(def.frameH) || 64))),
          anims: {},
        };
        if (def.anims && typeof def.anims === 'object') {
          for (const [animName, a] of Object.entries(def.anims)) {
            if (!/^[a-z0-9_]{1,20}$/.test(animName) || !a || !Array.isArray(a.frames)) continue;
            entry.anims[animName] = {
              frames: a.frames.slice(0, 64).map(f => Math.max(0, Math.round(Number(f) || 0))),
              fps: Math.max(0.5, Math.min(60, Number(a.fps) || 6)),
              loop: a.loop !== false,
            };
          }
        }
        clean[id] = entry;
      }
      fs.writeFile(path.join(ROOT, 'data', 'sprites.json'), JSON.stringify(clean, null, 2), (err) => {
        if (err) return sendJSON(res, 500, { ok: false, error: 'Не удалось записать файл' });
        console.log(`[editor] манифест спрайтов сохранён (${Object.keys(clean).length} шт.)`);
        sendJSON(res, 200, { ok: true });
      });
      return;
    }

    // ---------- AI-генерация (прокси к локальной LLM) ----------
    if (p === '/api/editor/ai') {
      const prompt = String(body.prompt || '');
      if (!prompt.trim()) return sendJSON(res, 400, { ok: false, error: 'Пустой запрос' });
      if (prompt.length > 6000) return sendJSON(res, 400, { ok: false, error: 'Запрос слишком длинный (макс. 6000 символов)' });
      const cfg = aiConfig();
      const messages = [];
      if (body.system) messages.push({ role: 'system', content: String(body.system).slice(0, 4000) });
      messages.push({ role: 'user', content: prompt });
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 180000);
      try {
        const r = await fetch(cfg.baseUrl.replace(/\/$/, '') + '/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {}) },
          body: JSON.stringify({
            model: cfg.model,
            messages,
            temperature: 0.7,
            max_tokens: Math.max(64, Math.min(8192, Number(body.maxTokens) || 4096)),
          }),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!r.ok) {
          const t = await r.text().catch(() => '');
          return sendJSON(res, 502, { ok: false, error: `LLM вернула ошибку ${r.status}${t ? ': ' + t.slice(0, 200) : ''}` });
        }
        const j = await r.json();
        const text = j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : '';
        return sendJSON(res, 200, { ok: true, text: String(text || '') });
      } catch (e) {
        clearTimeout(timer);
        return sendJSON(res, 502, { ok: false, error: 'LLM недоступна: ' + (e.name === 'AbortError' ? 'таймаут 180 с' : e.message) });
      }
    }

    // ---------- AI-лист спрайтов: PNG + запись в манифест ----------
    if (p === '/api/editor/save-sheet') {
      const id = String(body.id || '').trim().toLowerCase();
      if (!/^[a-z0-9_]{2,32}$/.test(id)) return sendJSON(res, 400, { ok: false, error: 'id спрайта: 2-32 символа, латиница/цифры/_' });
      const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.dataUrl || ''));
      if (!m) return sendJSON(res, 400, { ok: false, error: 'dataUrl: ожидается image/png в base64' });
      const buf = Buffer.from(m[1], 'base64');
      if (buf.length < 8 || buf.length > 3e6) return sendJSON(res, 400, { ok: false, error: 'Размер PNG: от 8 байт до 3 МБ' });
      if (!(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)) return sendJSON(res, 400, { ok: false, error: 'Данные не являются PNG' });
      const frameW = Math.max(8, Math.min(128, Math.round(Number(body.frameW) || 32)));
      const frameH = Math.max(8, Math.min(128, Math.round(Number(body.frameH) || 32)));
      const anims = {};
      const srcAnims = body.anims && typeof body.anims === 'object' ? body.anims : {};
      for (const [name, a] of Object.entries(srcAnims)) {
        if (!/^[a-z0-9_]{1,20}$/.test(name) || !a || !Array.isArray(a.frames)) continue;
        anims[name] = {
          frames: a.frames.slice(0, 64).map(f => Math.max(0, Math.round(Number(f) || 0))),
          fps: Math.max(0.5, Math.min(60, Number(a.fps) || 6)),
          loop: a.loop !== false,
        };
      }
      const dir = path.join(ROOT, 'data', 'sprites');
      const manifestPath = path.join(ROOT, 'data', 'sprites.json');
      let manifest = {};
      try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch {}
      manifest[id] = { sheet: `data/sprites/${id}.png`, frameW, frameH, anims };
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFile(path.join(dir, id + '.png'), buf, (err) => {
        if (err) return sendJSON(res, 500, { ok: false, error: 'Не удалось записать PNG' });
        fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), (err2) => {
          if (err2) return sendJSON(res, 500, { ok: false, error: 'PNG записан, но манифест не обновлён' });
          console.log(`[editor] AI-лист сохранён: ${id} (${frameW}×${frameH}, анимаций: ${Object.keys(anims).length})`);
          sendJSON(res, 200, { ok: true, id });
        });
      });
      return;
    }

    return sendJSON(res, 404, { ok: false, error: 'Неизвестный запрос' });
  }

  // ---- Статика ----
  let file = path.normalize(path.join(ROOT, p === '/' ? 'index.html' : p));
  if (!file.startsWith(ROOT + path.sep) && file !== path.join(ROOT, 'index.html')) { res.writeHead(403); return res.end(); }
  // Запрещаем отдавать приватное: данные сервера (аккаунты/почта/аукцион), бэкапы .rar, node_modules, скрытые файлы
  const rel = path.relative(ROOT, file);
  const parts = rel.split(path.sep);
  if (parts[0] === 'server' || parts[0] === 'node_modules' ||
      parts.some(pt => pt.startsWith('.') || pt.endsWith('.rar'))) {
    res.writeHead(403); return res.end();
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
});

// ---------- WebSocket-мир ----------
const wss = new WebSocketServer({ server, path: '/ws' });

// user -> { socket, user, char, map }
const online = new Map();
const chatHistory = []; // глобальная история чата (публичный канал)

// ---------- Авторитарное состояние мира ----------
// монстры: mapId -> Map(mid -> {defId, hp, maxHp, x, y, rx, ry, alive, respawnAt})
const monstersState = new Map();
// узлы сбора: mapId -> Map(i -> respawnAt)
const nodesState = new Map();
const MONSTER_RESPAWN_MS = 14000;

// ---------- Детерминированные определения монстров (data/monsters/*.js) ----------
const MONSTER_DEFS = {};
(function loadMonsterDefs() {
  const dir = path.join(ROOT, 'data', 'monsters');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.js')); } catch { return; }
  for (const f of files) {
    try {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      const stub = { addMonster(def) { if (def && def.id) MONSTER_DEFS[def.id] = def; } };
      new Function('GameData', src)(stub);
    } catch (e) { console.warn('[monster def]', f, e.message); }
  }
  console.log(`[defs] монстров загружено: ${Object.keys(MONSTER_DEFS).length}`);
})();

const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pickRnd = (arr) => arr[Math.floor(Math.random() * arr.length)];

// пул случайного дропа (зеркало CONFIG.DROPS с random !== false)
const DROP_POOL = ['green_herb', 'red_potion', 'banana_baby', 'blue_potion'];

// сид-ГСЧ для серверного ростера
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const TILE = 48, MAP_W = 64, MAP_H = 64; // совпадает с CONFIG.MAP_W/H/TILE_SIZE
const KNOWN_MAPS = ['payon', 'prontera', 'morroc', 'dungeon']; // зеркала CONFIG.MAPS

// Серверный ростер карты: генерируется один раз при первом заходе (детерминирован по id карты).
// Все клиенты видят одних и тех же монстров с одинаковыми hp/позициями.
function ensureRoster(map) {
  const mons = mapMonsters(map);
  if (mons.size > 0) return mons;
  const rnd = mulberry32(hashStr('roster:' + map));
  const cx = (MAP_W / 2) * TILE, cy = (MAP_H / 2) * TILE;
  for (const def of Object.values(MONSTER_DEFS)) {
    if (!Array.isArray(def.maps) || !def.maps.includes(map)) continue;
    const count = def.count || 0;
    for (let k = 0; k < count; k++) {
      let x = cx + 700, y = cy;
      for (let tries = 0; tries < 24; tries++) {
        x = (2 + Math.floor(rnd() * (MAP_W - 4))) * TILE;
        y = (2 + Math.floor(rnd() * (MAP_H - 4))) * TILE;
        if (Math.hypot(x - cx, y - cy) > 560) break;
      }
      mons.set(`${def.id}:${k}`, {
        defId: def.id, maxHp: def.hp || 1, hp: def.hp || 1,
        x, y, rx: x, ry: y, alive: true, respawnAt: 0, atkCd: 0, tgt: null,
        sp: def.mp || 0, maxSp: def.mp || 0, wt: null,
        lx: x, ly: y, lst: '',
      });
    }
  }
  return mons;
}

// кладёт предмет в инвентарь персонажа (со стеком)
function addItemToChar(c, it) {
  if (!it || !it.id) return;
  const inv = c.inventory || (c.inventory = []);
  const plus = it.plus || 0;
  const count = Math.max(1, it.count || 1);
  const stack = !plus ? inv.find(s => s.id === it.id && !s.plus) : null;
  if (stack) stack.count += count;
  else inv.push(plus ? { id: it.id, count, plus } : { id: it.id, count });
}

function mapMonsters(map) {
  if (!monstersState.has(map)) monstersState.set(map, new Map());
  return monstersState.get(map);
}
function mapNodes(map) {
  if (!nodesState.has(map)) nodesState.set(map, new Map());
  return nodesState.get(map);
}
function gameHours() { return Math.floor(Date.now() / 60000) % 24; } // 1 реальная минута = 1 игровой час

function monsterSnapshot(map) {
  const out = [];
  for (const [mid, m] of mapMonsters(map)) {
    if (!m.alive) continue;
    out.push({ mid, defId: m.defId, hp: m.hp, maxHp: m.maxHp, x: m.x, y: m.y, rx: m.rx, ry: m.ry });
  }
  return out;
}
function nodeSnapshot(map) {
  const taken = {};
  const now = Date.now();
  for (const [i, at] of mapNodes(map)) if (at > now) taken[i] = at;
  return taken;
}
function worldStateFor(ws, map) {
  const mons = monsterSnapshot(map);
  send(ws, {
    type: 'mapdata', map,
    monsters: mons,
    hasRoster: mons.length > 0,
    nodesTaken: nodeSnapshot(map),
    gm: gameHours(),
  });
}

// респавн мёртвых монстров и восстановление узлов
setInterval(() => {
  const now = Date.now();
  for (const [map, mons] of monstersState) {
    for (const [mid, m] of mons) {
      if (m.alive || now < m.respawnAt) continue;
      m.alive = true;
      m.hp = m.maxHp;
      m.x = m.rx; m.y = m.ry;
      broadcastMap({ type: 'mspawn', map, mid, x: m.x, y: m.y, hp: m.maxHp }, null, map);
    }
  }
  for (const [map, nodes] of nodesState) {
    for (const [i, at] of nodes) {
      if (now >= at) {
        nodes.delete(i);
        broadcastMap({ type: 'node', map, i, taken: false }, null, map);
      }
    }
  }
}, 3000);

// время суток: 1 реальная минута = 1 игровому часу; рассылка каждые 20с
setInterval(() => broadcast({ type: 'time', gm: gameHours() }), 20000);

// ---------- Награды за убийство монстра (серверные) ----------
//EXP — полностью всем членам группы; зеньи — убийце; предметы/части — по приоритету дропа.
function dropRecipient(pid, killerKey) {
  if (pid == null) return killerKey;
  const set = partyMembers.get(pid);
  const meta = partyMeta.get(pid);
  if (!set || set.size <= 1) return killerKey;
  const members = [...set.keys()];
  switch (meta ? meta.dropPriority : 'random') {
    case 'killer': return killerKey;
    case 'leader': return (meta && members.includes(meta.leader)) ? meta.leader : killerKey;
    case 'round': { const r = members[meta.roundIdx % members.length]; meta.roundIdx++; return r; }
    default: return pickRnd(members);
  }
}

function grantKillRewards(killerKey, def) {
  const pid = parties.get(killerKey);
  const members = (pid != null && partyMembers.get(pid)) ? [...partyMembers.get(pid).keys()] : [killerKey];
  // опыт — всем членам группы (полностью)
  for (const mk of members) {
    const mc = online.get(mk);
    if (!mc) continue;
    mc.char.exp = (mc.char.exp || 0) + (def.exp || 0);
    send(mc.socket, { type: 'exp_gain', amount: def.exp || 0, from: def.name || '', mine: mk === killerKey });
  }
  // зеньи — убийце
  const kc = online.get(killerKey);
  const zeny = Array.isArray(def.zeny) ? randInt(def.zeny[0], def.zeny[1]) : 0;
  const lootTo = { zeny, items: [] };
  if (kc && zeny > 0) { kc.char.zeny = (kc.char.zeny || 0) + zeny; lootTo.zeny = zeny; }
  // предметы дропа и части моба — получателю по приоритету
  const drops = [];
  if (def.dropChance && Math.random() < def.dropChance) drops.push({ id: pickRnd(DROP_POOL), count: 1 });
  for (const part of def.parts || []) if (Math.random() < (part.chance || 0)) drops.push({ id: part.id, count: 1 });
  if (drops.length) {
    const rcKey = dropRecipient(pid, killerKey);
    const rc = online.get(rcKey);
    if (rc) {
      for (const d of drops) addItemToChar(rc.char, d);
      if (rcKey === killerKey) lootTo.items = drops;
      else send(rc.socket, { type: 'loot_gain', zeny: 0, items: drops, from: (online.get(killerKey) || { char: { name: '?' } }).char.name });
    }
  }
  if (kc && (lootTo.zeny > 0 || lootTo.items.length)) send(kc.socket, { type: 'loot_gain', zeny: lootTo.zeny, items: lootTo.items });
  persistAccounts();
}

// ---------- Серверный ИИ монстров (тик 250 мс) ----------
const AI_TICK = 250;
setInterval(() => {
  const now = Date.now();
  // игроки по картам
  const byMap = new Map();
  for (const [key, oc] of online) {
    if (oc.socket.readyState !== 1 || !oc.char) continue;
    if (!byMap.has(oc.map)) byMap.set(oc.map, []);
    byMap.get(oc.map).push({ key, x: oc.char.x || 0, y: oc.char.y || 0, dead: !!oc.dead });
  }
  for (const [map, mons] of monstersState) {
    const players = byMap.get(map) || [];
    if (!players.length) continue;
    const moves = [];
    for (const [mid, m] of mons) {
      if (!m.alive) continue;
      const def = MONSTER_DEFS[m.defId];
      if (!def) continue;
      if (m.maxSp > 0 && m.sp < m.maxSp) m.sp = Math.min(m.maxSp, m.sp + 0.75);
      let st = 'idle';
      // ближайший живой игрок
      let best = null, bd = Infinity;
      for (const pl of players) {
        if (pl.dead) continue;
        const d = Math.hypot(pl.x - m.x, pl.y - m.y);
        if (d < bd) { bd = d; best = pl; }
      }
      const dHome = Math.hypot(m.x - m.rx, m.y - m.ry);
      if (best && bd <= def.aggroRange && dHome < 570) {
        m.tgt = best.key;
        if (bd <= def.attackRange) {
          st = 'attack';
          if (now >= m.atkCd) {
            m.atkCd = now + 1400;
            let magic = false;
            if (def.magic) {
              if (m.sp >= 15 && Math.random() < 0.35) { m.sp -= 15; magic = true; }
            }
            const raw = Math.max(1, Math.round(def.atk * (magic ? 1.5 : 1) * (0.85 + Math.random() * 0.4)));
            broadcastMap({ type: 'mattack', map, mid, target: m.tgt, dmg: raw, magic: magic ? 1 : 0 }, null, map);
          }
        } else {
          st = 'chase';
          const sp = (def.speed || 60) * AI_TICK / 1000;
          const dx = best.x - m.x, dy = best.y - m.y, L = Math.hypot(dx, dy) || 1;
          m.x += dx / L * sp; m.y += dy / L * sp;
        }
      } else {
        m.tgt = null;
        if (dHome > 260) {
          st = 'chase'; // возвращаемся домой
          const sp = (def.speed || 60) * AI_TICK / 1000;
          const dx = m.rx - m.x, dy = m.ry - m.y, L = Math.hypot(dx, dy) || 1;
          m.x += dx / L * sp; m.y += dy / L * sp;
        } else {
          // блуждание вокруг точки спавна
          if (!m.wt || now > m.wt.until || Math.hypot(m.x - m.wt.x, m.y - m.wt.y) < 8) {
            m.wt = { x: m.rx + (Math.random() * 2 - 1) * 110, y: m.ry + (Math.random() * 2 - 1) * 110, until: now + 3000 + Math.random() * 5000 };
          }
          st = 'wander';
          const sp = (def.speed || 60) * AI_TICK / 1000 * 0.45;
          const dx = m.wt.x - m.x, dy = m.wt.y - m.y, L = Math.hypot(dx, dy) || 1;
          m.x += dx / L * sp; m.y += dy / L * sp;
        }
      }
      if (Math.abs(m.x - m.lx) > 2 || Math.abs(m.y - m.ly) > 2 || st !== m.lst) {
        m.lx = m.x; m.ly = m.y; m.lst = st;
        moves.push({ mid, x: Math.round(m.x), y: Math.round(m.y), st });
      }
    }
    if (moves.length) broadcastMap({ type: 'mmove', map, list: moves }, null, map);
  }
}, AI_TICK);

// ---------- Группы ----------
const parties = new Map();        // key -> partyId
const partyMembers = new Map();   // partyId -> Map(key -> name)
const partyMeta = new Map();      // partyId -> { leader, dropPriority, roundIdx }
const PARTY_MAX = 7;
const DROP_PRIORITIES = ['random', 'killer', 'leader', 'round'];
let nextPartyId = 1;

function joinParty(key, name) {
  let pid = parties.get(key);
  if (pid == null) {
    pid = nextPartyId++;
    partyMembers.set(pid, new Map());
    partyMeta.set(pid, { leader: key, dropPriority: 'random', roundIdx: 0 });
  }
  partyMembers.get(pid).set(key, name);
  parties.set(key, pid);
  return pid;
}
function partyInfoMsg(pid) {
  const members = [];
  const meta = partyMeta.get(pid) || { leader: null, dropPriority: 'random' };
  for (const [key, name] of partyMembers.get(pid) || []) members.push({ key, name });
  return { type: 'party_info', id: pid, members, leader: meta.leader, dropPriority: meta.dropPriority, max: PARTY_MAX };
}
function broadcastParty(pid, msg, exceptKey) {
  const set = partyMembers.get(pid);
  if (!set) return;
  for (const key of set.keys()) {
    if (key === exceptKey) continue;
    const c = online.get(key);
    if (c && c.socket.readyState === 1) send(c.socket, msg);
  }
}
function removeFromParty(key) {
  const pid = parties.get(key);
  if (pid == null) return;
  parties.delete(key);
  const set = partyMembers.get(pid);
  if (!set) return;
  set.delete(key);
  if (set.size === 0) { partyMembers.delete(pid); partyMeta.delete(pid); return; }
  const meta = partyMeta.get(pid);
  if (meta && meta.leader === key) {
    const first = set.keys().next().value;
    meta.leader = first;
    broadcastParty(pid, { type: 'party_notify', text: `Лидером группы стал ${set.get(first)}!` });
  }
  broadcastParty(pid, partyInfoMsg(pid));
}
function socketByKey(key) {
  const c = online.get(key);
  return c && c.socket.readyState === 1 ? c.socket : null;
}

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcast(obj, exceptWs) {
  const s = JSON.stringify(obj);
  for (const [, c] of online) {
    if (c.socket !== exceptWs && c.socket.readyState === 1) c.socket.send(s);
  }
}

// рассылка только игрокам на той же карте
function broadcastMap(obj, exceptWs, map) {
  const s = JSON.stringify(obj);
  for (const [, c] of online) {
    if (c.map !== map) continue;
    if (c.socket !== exceptWs && c.socket.readyState === 1) c.socket.send(s);
  }
}

// снимок живых игроков на карте (без exceptWs и без закрытых сокетов)
function worldSnapshot(exceptWs, map) {
  const others = [];
  for (const [, oc] of online) {
    if (oc === exceptWs) continue;
    if (oc.map !== map) continue;
    if (oc.socket.readyState !== 1) continue;
    others.push({
      key: oc.user + ':' + oc.char.name, name: oc.char.name, map: oc.map,
      x: oc.char.x, y: oc.char.y, level: oc.char.level, classId: oc.char.classId,
      facing: oc.char.facing || 1, hp: oc.hp, sp: oc.sp, mh: oc.maxHp, ms: oc.maxSp,
    });
  }
  return others;
}

// ---------- Почта между игроками ----------
const MAIL_FILE = path.join(DATA, 'mail.json');
let mailStore = []; // [{id, to, from, text, items:[{id,count,plus}], zeny, fee, t, read, taken}]
try { mailStore = JSON.parse(fs.readFileSync(MAIL_FILE, 'utf8')); } catch { mailStore = []; }
let mailId = 1;
for (const m of mailStore) if (m.id >= mailId) mailId = m.id + 1;
let saveMailTimer = null;
function persistMail() {
  clearTimeout(saveMailTimer);
  saveMailTimer = setTimeout(() => fs.writeFile(MAIL_FILE, JSON.stringify(mailStore), () => {}), 300);
}
const MAIL_MAX_ITEMS = 10;
const MAIL_TEXT_LIMIT = 300;
// комиссия: бесплатно только чистый текст; иначе 25z + 15z/предмет-стек + 2% от суммы
function mailFee(itemCount, zeny) {
  if (!itemCount && !zeny) return 0;
  return 25 + 15 * itemCount + Math.ceil(zeny * 0.02);
}
function unreadMailFor(charName) {
  return mailStore.filter(m => m.to === charName && !m.read).length;
}
function mailToSend(charName) {
  return mailStore.filter(m => m.to === charName).sort((a, b) => b.t - a.t);
}
function sendMailUpdate(ws, charName) {
  send(ws, { type: 'mail_badge', n: unreadMailFor(charName) });
}
function pushMailNotification(charName) {
  for (const [, oc] of online) {
    if (oc.char.name === charName && oc.socket.readyState === 1) {
      send(oc.socket, { type: 'mail_badge', n: unreadMailFor(charName), notify: 1 });
    }
  }
}

// ---------- Аукцион ----------
const AUCTION_FILE = path.join(DATA, 'auction.json');
let auctionLots = []; // [{id, seller, sellerName, item:{id,count,plus}, price, days, t, endsAt, soldTo}]
try { auctionLots = JSON.parse(fs.readFileSync(AUCTION_FILE, 'utf8')); } catch { auctionLots = []; }
let auctionId = 1;
for (const l of auctionLots) if (l.id >= auctionId) auctionId = l.id + 1;
let saveAucTimer = null;
function persistAuction() {
  clearTimeout(saveAucTimer);
  saveAucTimer = setTimeout(() => fs.writeFile(AUCTION_FILE, JSON.stringify(auctionLots), () => {}), 300);
}
const AUCTION_DAYS = [1, 3, 7];
const AUCTION_COMMISSION = 0.1; // 10%
// регистрация лота дороже при большом сроке: 1д=50z, 3д=120z, 7д=250z
function auctionListFee(days) { return days === 7 ? 250 : days === 3 ? 120 : 50; }
function liveLots() {
  const now = Date.now();
  return auctionLots.filter(l => !l.soldTo && l.endsAt > now)
    .sort((a, b) => a.price - b.price);
}
function auctionDataMsg() { return { type: 'auction_data', lots: liveLots(), days: AUCTION_DAYS, fee: null }; }
function broadcastAuction() { broadcast(auctionDataMsg()); }

// истёкшие лоты: неразобранное — обратно продавцу почтой
setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const l of auctionLots) {
    if (l.soldTo || l.endsAt > now) continue;
    l.soldTo = '__expired__';
    changed = true;
    // отправляем товар продавцу почтой
    const mail = {
      id: mailId++, to: l.sellerName, from: 'Аукцион',
      text: `Лот «${l.item.name || l.item.id}» не продался и возвращён вам.`,
      items: [{ id: l.item.id, count: l.item.count || 1, plus: l.item.plus || 0 }],
      zeny: 0, fee: 0, t: Date.now(), read: false, sys: 1,
    };
    mailStore.push(mail);
    pushMailNotification(l.sellerName);
  }
  if (changed) {
    // чистим старьё (проданные/истёкшие храним 7 дней для истории)
    auctionLots = auctionLots.filter(l => (!l.soldTo && l.endsAt > now) || (l.soldTo && now - l.endsAt < 7 * 86400000));
    persistMail(); persistAuction();
    broadcastAuction();
  }
}, 30000);

wss.on('connection', (ws) => {
  let conn = null; // { user, char, map }

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    // --- авторизация ---
    if (msg.type === 'auth') {
      const acc = findAccount(msg.user);
      if (!acc || msg.token !== acc.token) return send(ws, { type: 'error', error: 'Ошибка авторизации' });
      conn = { user: msg.user, acc, char: null, map: null };
      return send(ws, { type: 'auth_ok' });
    }
    if (!conn) return;

    const acc = conn.acc;

    // --- вход в мир ---
    if (msg.type === 'enter') {
      const key = String(msg.char || '').trim().toLowerCase();
      const c = acc.chars[key];
      if (!c) return send(ws, { type: 'error', error: 'Персонаж не найден' });

      // предыдущая сессия того же персонажа — выкидываем и чистим немедленно
      for (const [u, oc] of online) {
        if (oc.user === conn.user && oc.char && oc.char.name === c.name) {
          send(oc.socket, { type: 'kicked' });
          online.delete(u);
          try { oc.socket.close(); } catch {}
          broadcastMap({ type: 'leave', key: u, map: oc.map }, null, oc.map);
        }
      }

      conn.char = c;
      const reqMap = String(msg.map || c.map || 'payon');
      conn.map = KNOWN_MAPS.includes(reqMap) ? reqMap : 'payon';
      ensureRoster(conn.map); // серверный ростер карты (создаётся при первом заходе)
      const ok = conn.user + ':' + conn.char.name;
      online.set(ok, { socket: ws, user: conn.user, char: c, map: conn.map, hp: c.hp, sp: c.sp, maxHp: c.maxHp, maxSp: c.maxSp, dead: false });

      send(ws, {
        type: 'world', others: worldSnapshot(null, conn.map), chat: chatHistory.slice(-30),
        monsters: monsterSnapshot(conn.map),
        hasRoster: monsterSnapshot(conn.map).length > 0,
        nodesTaken: nodeSnapshot(conn.map),
        gm: gameHours(),
      });
      sendMailUpdate(ws, c.name);
      send(ws, auctionDataMsg());
      broadcastMap({ type: 'join', key: ok, name: c.name, map: conn.map, x: c.x, y: c.y, level: c.level, classId: c.classId, hp: c.hp, sp: c.sp, mh: c.maxHp, ms: c.maxSp }, ws, conn.map);
      console.log(`[+] ${c.name} (${conn.user}) вошёл на карту ${conn.map}`);
      return;
    }

    if (!conn.char) return;

    // --- позиции и состояние (троттлинг на клиенте) ---
    if (msg.type === 'pos') {
      const c = conn.char;
      // валидация: координаты — конечные числа в пределах карты
      const px = Number(msg.x), py = Number(msg.y);
      if (!Number.isFinite(px) || !Number.isFinite(py)) return;
      const boundX = MAP_W * TILE, boundY = MAP_H * TILE;
      c.x = Math.max(0, Math.min(boundX, px));
      c.y = Math.max(0, Math.min(boundY, py));
      const key = conn.user + ':' + c.name;
      const entry = online.get(key);
      if (entry) {
        if (msg.hp !== undefined) entry.hp = msg.hp;
        if (msg.sp !== undefined) entry.sp = msg.sp;
        if (msg.mh !== undefined) entry.maxHp = msg.mh;
        if (msg.ms !== undefined) entry.maxSp = msg.ms;
        entry.dead = !!msg.dead;
      }
      if (msg.map && msg.map !== conn.map) {
        if (!KNOWN_MAPS.includes(String(msg.map))) return; // карта должна быть из списка
        const oldMap = conn.map;
        console.log(`[mapchange] ${conn.user}:${c.name} ${oldMap} -> ${msg.map}`);
        conn.map = msg.map; c.map = msg.map;
        ensureRoster(conn.map);
        // ВАЖНО: обновляем и запись в online — worldSnapshot/broadcastMap фильтруют по entry.map
        if (entry) entry.map = msg.map;
        broadcastMap({ type: 'leave', key, map: oldMap }, null, oldMap);
        send(ws, { type: 'world', others: worldSnapshot(null, conn.map), chat: [] });
        broadcastMap({ type: 'join', key, name: c.name, map: conn.map, x: c.x, y: c.y, level: c.level, classId: c.classId, hp: entry ? entry.hp : c.hp, sp: entry ? entry.sp : c.sp, mh: entry ? entry.maxHp : c.maxHp, ms: entry ? entry.maxSp : c.maxSp }, ws, conn.map);
        // состояние нового мира (монстры/узлы/время)
        worldStateFor(ws, conn.map);
      } else {
        c.facing = msg.facing;
        broadcastMap({ type: 'pos', key, x: c.x, y: c.y, map: conn.map, facing: msg.facing, attack: msg.attack || 0, hp: entry ? entry.hp : undefined, sp: entry ? entry.sp : undefined, mh: entry ? entry.maxHp : undefined, ms: entry ? entry.maxSp : undefined }, ws, conn.map);
      }
      return;
    }

    // --- чат ---
    if (msg.type === 'chat') {
      const text = String(msg.text || '').slice(0, 200).trim();
      if (!text) return;
      const entry = { from: conn.char.name, text, t: Date.now() };
      chatHistory.push(entry);
      if (chatHistory.length > 60) chatHistory.shift();
      broadcast({ type: 'chat', from: entry.from, text: entry.text, map: conn.map }, ws);
      return;
    }

    // --- синхронизация монстров ---
    if (msg.type === 'mroster') {
      const map = String(msg.map || conn.map);
      const mons = mapMonsters(map);
      // сервер хранит первый (детерминированный по id) ростер карты
      if (mons.size === 0 && Array.isArray(msg.list)) {
        for (const e of msg.list) {
          const mid = String(e.mid);
          mons.set(mid, {
            defId: String(e.defId), maxHp: e.maxHp || e.hp || 1, hp: e.hp || 1,
            x: e.x, y: e.y, rx: e.x, ry: e.y, alive: true, respawnAt: 0,
          });
        }
      }
      return;
    }
    if (msg.type === 'mdmg') {
      const m = mapMonsters(conn.map).get(String(msg.mid));
      if (!m || !m.alive) return;
      // валидация: урон — конечное число в диапазоне 0..maxHp монстра (за один удар нельзя снять больше, чем у него есть)
      const dmg = Number(msg.dmg);
      if (!Number.isFinite(dmg) || dmg < 0) return;
      const applied = Math.min(dmg, m.hp);
      m.hp = Math.max(0, m.hp - applied);
      broadcastMap({ type: 'mdmg', map: conn.map, mid: String(msg.mid), hp: m.hp }, null, conn.map);
      if (m.hp <= 0) {
        m.alive = false;
        m.respawnAt = Date.now() + MONSTER_RESPAWN_MS;
        const key = conn.user + ':' + conn.char.name;
        const def = MONSTER_DEFS[m.defId];
        broadcastMap({ type: 'mdie', map: conn.map, mid: String(msg.mid), killer: key, exp: def ? def.exp || 0 : 0, name: def ? def.name : '' }, null, conn.map);
        if (def) grantKillRewards(key, def);
      }
      return;
    }
    if (msg.type === 'mresp') {
      const m = mapMonsters(conn.map).get(String(msg.mid));
      if (m) { m.rx = Number(msg.x) || m.x; m.ry = Number(msg.y) || m.y; }
      return;
    }

    // --- синхронизация узлов сбора ---
    if (msg.type === 'node') {
      const map = String(msg.map || conn.map);
      const i = Number(msg.i);
      const nodes = mapNodes(map);
      if (msg.taken) {
        const at = Number(msg.respawnAt) || (Date.now() + 60000);
        nodes.set(i, at);
        broadcastMap({ type: 'node', map, i, taken: true, respawnAt: at }, ws, map);
      } else {
        nodes.delete(i);
        broadcastMap({ type: 'node', map, i, taken: false }, ws, map);
      }
      return;
    }

    // --- группы ---
    if (msg.type === 'party_invite') {
      const to = socketByKey(String(msg.to));
      if (!to) return send(ws, { type: 'error', error: 'Игрок не найден' });
      const myKey = conn.user + ':' + conn.char.name;
      send(to, { type: 'party_invite', from: myKey, fromName: conn.char.name, level: conn.char.level });
      return;
    }
    if (msg.type === 'party_reply') {
      const myKey = conn.user + ':' + conn.char.name;
      const inviterKey = String(msg.inviter || '');
      if (!online.has(inviterKey) || !msg.accept) return;
      const invPid = parties.get(inviterKey);
      if (invPid != null && partyMembers.get(invPid).size >= PARTY_MAX) {
        return send(ws, { type: 'error', error: `В группе уже максимум ${PARTY_MAX} игроков` });
      }
      let pid = joinParty(myKey, conn.char.name);
      if (partyMembers.get(pid).size > PARTY_MAX) {
        // не допускаем превышения лимита при слиянии
        parties.delete(myKey);
        partyMembers.get(pid).delete(myKey);
        return send(ws, { type: 'error', error: `В группе уже максимум ${PARTY_MAX} игроков` });
      }
      if (invPid != null && invPid !== pid) {
        // слияние: моя мини-группа вливается в группу пригласившего
        const from = partyMembers.get(pid);
        const to = partyMembers.get(invPid);
        if (from && to && to.size + from.size <= PARTY_MAX) {
          for (const [k, name] of from) { to.set(k, name); parties.set(k, invPid); }
          partyMembers.delete(pid);
          pid = invPid;
        }
      }
      // если пригласивший сам без группы — он входит в мою и становится лидером
      if (parties.get(inviterKey) == null) {
        joinParty(inviterKey, online.get(inviterKey).char.name);
        const meta = partyMeta.get(pid);
        if (meta) meta.leader = inviterKey;
      }
      send(ws, partyInfoMsg(pid));
      broadcastParty(pid, partyInfoMsg(pid), myKey);
      return;
    }
    if (msg.type === 'party_settings') {
      const myKey = conn.user + ':' + conn.char.name;
      const pid = parties.get(myKey);
      if (pid == null) return;
      const meta = partyMeta.get(pid);
      if (!meta || meta.leader !== myKey) return send(ws, { type: 'error', error: 'Настройки группы доступны только лидеру' });
      const v = DROP_PRIORITIES.includes(msg.dropPriority) ? msg.dropPriority : meta.dropPriority;
      meta.dropPriority = v;
      broadcastParty(pid, partyInfoMsg(pid));
      return;
    }
    if (msg.type === 'party_transfer') {
      const myKey = conn.user + ':' + conn.char.name;
      const pid = parties.get(myKey);
      if (pid == null) return;
      const meta = partyMeta.get(pid);
      if (!meta || meta.leader !== myKey) return;
      const toKey = String(msg.to || '');
      const set = partyMembers.get(pid);
      if (!set || !set.has(toKey) || toKey === myKey) return;
      meta.leader = toKey;
      broadcastParty(pid, { type: 'party_notify', text: `Новый лидер группы — ${set.get(toKey)}!` });
      broadcastParty(pid, partyInfoMsg(pid));
      return;
    }
    if (msg.type === 'party_leave') {
      removeFromParty(conn.user + ':' + conn.char.name);
      return;
    }
    if (msg.type === 'party_bump') {
      const myKey = conn.user + ':' + conn.char.name;
      const pid = parties.get(myKey);
      if (pid == null || !msg.bump) return;
      broadcastParty(pid, { type: 'party_bump', from: conn.char.name, bump: msg.bump }, myKey);
      return;
    }

    // --- торговля (релей между двумя игроками) ---
    if (msg.type === 'trade_open' || msg.type === 'trade_offer' || msg.type === 'trade_accept' || msg.type === 'trade_cancel') {
      const to = socketByKey(String(msg.to || ''));
      if (!to) return;
      const relay = Object.assign({}, msg, { from: conn.user + ':' + conn.char.name, fromName: conn.char.name });
      delete relay.to;
      send(to, relay);
      return;
    }

    // --- умений игроков (видно всем на карте) ---
    if (msg.type === 'pskill') {
      broadcastMap({
        type: 'pskill', key: conn.user + ':' + conn.char.name, name: conn.char.name,
        skill: String(msg.skill || ''), x: Number(msg.x) || 0, y: Number(msg.y) || 0,
      }, ws, conn.map);
      return;
    }

    // --- склад NPC (плата за вклад, снятие бесплатно) ---
    const STORAGE_FEE = 10; // zеньи за предмет
    if (msg.type === 'storage_open') {
      send(ws, { type: 'storage_data', items: conn.char.storage || [], fee: STORAGE_FEE });
      return;
    }
    if (msg.type === 'storage_deposit') {
      const c = conn.char;
      const inv = c.inventory || [];
      const it = inv[Number(msg.index)];
      if (!it) return send(ws, { type: 'storage_ack', ok: false, error: 'Предмет не найден' });
      const count = it.count || 1;
      const fee = STORAGE_FEE * count;
      if ((c.storage || (c.storage = [])).length >= 200) return send(ws, { type: 'storage_ack', ok: false, error: 'Склад заполнен (макс. 200 стеков)' });
      if ((c.zeny || 0) < fee) return send(ws, { type: 'storage_ack', ok: false, error: `Нужно ${fee} zеньи за вклад` });
      c.zeny -= fee;
      inv.splice(Number(msg.index), 1);
      c.storage.push(it.plus ? { id: it.id, count, plus: it.plus } : { id: it.id, count });
      persistAccounts();
      send(ws, { type: 'storage_ack', ok: true, zeny: c.zeny, items: c.storage, fee });
      return;
    }
    if (msg.type === 'storage_take') {
      const c = conn.char;
      const items = c.storage || [];
      const it = items[Number(msg.index)];
      if (!it) return send(ws, { type: 'storage_ack', ok: false, error: 'Предмет не найден' });
      items.splice(Number(msg.index), 1);
      addItemToChar(c, it);
      persistAccounts();
      send(ws, { type: 'storage_ack', ok: true, zeny: c.zeny, items: c.storage });
      return;
    }

    // --- почта ---
    if (msg.type === 'mail_list') {
      const mails = mailToSend(conn.char.name);
      for (const m of mails) m.read = true;
      persistMail();
      send(ws, { type: 'mail_data', mails, unread: 0 });
      return;
    }
    if (msg.type === 'mail_send') {
      const c = conn.char;
      const toName = String(msg.to || '').trim();
      const targetKey = toName.toLowerCase();
      let targetAcc = null, targetChar = null;
      for (const u in accounts) {
        const tc = accounts[u].chars[targetKey];
        if (tc) { targetAcc = accounts[u]; targetChar = tc; break; }
      }
      if (!targetChar) return send(ws, { type: 'mail_ack', ok: false, error: 'Персонаж не найден' });
      if (targetChar.name === c.name) return send(ws, { type: 'mail_ack', ok: false, error: 'Нельзя писать самому себе' });
      const text = String(msg.text || '').slice(0, MAIL_TEXT_LIMIT).trim();
      const picks = Array.isArray(msg.items) ? msg.items.slice(0, MAIL_MAX_ITEMS) : [];
      const zeny = Math.max(0, Math.floor(Number(msg.zeny) || 0));
      // валидируем и изымаем предметы у отправителя
      const inv = c.inventory || [];
      const removed = [];
      for (const pick of picks) {
        const idx = inv.findIndex(s => s.id === pick.id && (s.plus || 0) === (pick.plus || 0));
        if (idx < 0) return send(ws, { type: 'mail_ack', ok: false, error: 'Одного из предметов уже нет в сумке' });
        const src = inv[idx];
        const take = Math.min(Math.max(1, Number(pick.count) || src.count || 1), src.count || 1);
        src.count -= take;
        removed.push(src.plus ? { id: src.id, count: take, plus: src.plus } : { id: src.id, count: take });
        if (src.count <= 0) inv.splice(idx, 1);
      }
      const fee = mailFee(removed.length, zeny);
      if ((c.zeny || 0) < fee + zeny) {
        for (const rec of removed) addItemToChar(c, rec); // возвращаем
        return send(ws, { type: 'mail_ack', ok: false, error: `Не хватает зеньи (нужно ${fee + zeny}, комиссия ${fee})` });
      }
      c.zeny -= fee + zeny;
      mailStore.push({
        id: mailId++, to: targetChar.name, from: c.name, text,
        items: removed, zeny, fee, t: Date.now(), read: false,
      });
      if (mailStore.length > 500) mailStore = mailStore.slice(-500);
      persistAccounts(); persistMail();
      send(ws, { type: 'mail_ack', ok: true, zeny: c.zeny, fee });
      pushMailNotification(targetChar.name);
      return;
    }
    if (msg.type === 'mail_claim') {
      const c = conn.char;
      const m = mailStore.find(x => x.id === Number(msg.id) && x.to === c.name);
      if (!m || m.taken) return send(ws, { type: 'mail_ack', ok: false, error: 'Письмо уже получено' });
      m.taken = true; m.read = true;
      for (const it of m.items || []) addItemToChar(c, it);
      c.zeny = (c.zeny || 0) + (m.zeny || 0);
      persistAccounts(); persistMail();
      send(ws, { type: 'mail_claimed', id: m.id, zeny: c.zeny, items: m.items || [], mailZeny: m.zeny || 0 });
      return;
    }

    // --- аукцион ---
    if (msg.type === 'auction_list') {
      const c = conn.char;
      const inv = c.inventory || [];
      const idx = Number(msg.index);
      const src = inv[idx];
      if (!src) return send(ws, { type: 'auction_ack', ok: false, error: 'Предмет не найден' });
      const days = AUCTION_DAYS.includes(Number(msg.days)) ? Number(msg.days) : 1;
      const price = Math.floor(Number(msg.price) || 0);
      if (price < 1) return send(ws, { type: 'auction_ack', ok: false, error: 'Укажите цену лота' });
      const count = Math.max(1, Math.min(Number(msg.count) || src.count || 1, src.count || 1));
      const fee = auctionListFee(days);
      if ((c.zeny || 0) < fee) return send(ws, { type: 'auction_ack', ok: false, error: `Регистрация на ${days} дн. стоит ${fee} z` });
      c.zeny -= fee;
      src.count -= count;
      const item = { id: src.id, count, name: String(msg.itemName || '') };
      if (src.plus) item.plus = src.plus;
      if (src.count <= 0) inv.splice(idx, 1);
      auctionLots.push({
        id: auctionId++, seller: conn.user + ':' + c.name, sellerName: c.name,
        item, price, days, t: Date.now(), endsAt: Date.now() + days * 86400000, soldTo: null,
      });
      persistAccounts(); persistAuction();
      broadcastAuction();
      send(ws, { type: 'auction_ack', ok: true, zeny: c.zeny, fee });
      return;
    }
    if (msg.type === 'auction_buy') {
      const c = conn.char;
      const lot = auctionLots.find(l => l.id === Number(msg.id));
      if (!lot || lot.soldTo) return send(ws, { type: 'auction_ack', ok: false, error: 'Лот уже продан' });
      if (lot.endsAt <= Date.now()) return send(ws, { type: 'auction_ack', ok: false, error: 'Лот истёк' });
      const myKey = conn.user + ':' + c.name;
      if (lot.seller === myKey) return send(ws, { type: 'auction_ack', ok: false, error: 'Нельзя купить свой лот' });
      if ((c.zeny || 0) < lot.price) return send(ws, { type: 'auction_ack', ok: false, error: 'Не хватает зеньи' });
      c.zeny -= lot.price;
      lot.soldTo = myKey;
      // продавцу — цена за вычетом комиссии 10% (даже офлайн)
      const payout = lot.price - Math.floor(lot.price * AUCTION_COMMISSION);
      const [sUser, sName] = lot.seller.split(':');
      const sChar = accounts[sUser] && accounts[sUser].chars[String(sName).toLowerCase()];
      if (sChar) sChar.zeny = (sChar.zeny || 0) + payout;
      // покупателю товар — почтой
      mailStore.push({
        id: mailId++, to: c.name, from: 'Аукцион',
        text: `Куплено: ${lot.item.name || lot.item.id}${lot.item.count > 1 ? ' x' + lot.item.count : ''} за ${lot.price} z`,
        items: [{ id: lot.item.id, count: lot.item.count || 1, plus: lot.item.plus || 0 }],
        zeny: 0, fee: 0, t: Date.now(), read: false, sys: 1,
      });
      persistAccounts(); persistMail(); persistAuction();
      broadcastAuction();
      send(ws, { type: 'auction_ack', ok: true, zeny: c.zeny });
      sendMailUpdate(ws, c.name);
      for (const [, oc] of online) {
        if (oc.user === sUser && String(oc.char.name).toLowerCase() === String(sName).toLowerCase() && oc.socket.readyState === 1) {
          send(oc.socket, { type: 'zeny_gain', amount: payout, reason: `продано: ${lot.item.name || lot.item.id} (аукцион)` });
        }
      }
      return;
    }
    if (msg.type === 'auction_cancel') {
      const c = conn.char;
      const lot = auctionLots.find(l => l.id === Number(msg.id));
      if (!lot || lot.soldTo) return;
      if (lot.seller !== conn.user + ':' + c.name) return;
      lot.soldTo = '__canceled__';
      mailStore.push({
        id: mailId++, to: c.name, from: 'Аукцион',
        text: `Лот снят с аукциона: ${lot.item.name || lot.item.id}`,
        items: [{ id: lot.item.id, count: lot.item.count || 1, plus: lot.item.plus || 0 }],
        zeny: 0, fee: 0, t: Date.now(), read: false, sys: 1,
      });
      persistMail(); persistAuction();
      broadcastAuction();
      sendMailUpdate(ws, c.name);
      return;
    }

    // --- сохранение персонажа ---
    if (msg.type === 'save') {
      const c = conn.char;
      const d = msg.data || {};
      // Минимальная валидация: только конечные числа и разумные пределы.
      // (Полноценный анти-чит потребовал бы серверного расчёта статов/экономики — это отдельная задача.)
      const num = (v) => Number.isFinite(Number(v)) ? Number(v) : null;
      const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
      const fields = ['level', 'exp', 'zeny', 'str', 'agi', 'vit', 'int', 'maxHp', 'maxSp', 'hp', 'sp'];
      for (const f of fields) {
        if (d[f] === undefined) continue;
        const v = num(d[f]);
        if (v == null) continue;
        c[f] = clampInt(v, 0, 1e9);
      }
      if (d.level !== undefined) c.level = clampInt(num(d.level) ?? c.level ?? 1, 1, 99);
      if (d.classId && typeof d.classId === 'string') c.classId = d.classId.slice(0, 32);
      if (d.map && KNOWN_MAPS.includes(String(d.map))) c.map = String(d.map);
      const sx = num(d.x), sy = num(d.y);
      if (sx != null) c.x = Math.max(0, Math.min(MAP_W * TILE, sx));
      if (sy != null) c.y = Math.max(0, Math.min(MAP_H * TILE, sy));
      // инвентарь: массив стеков с целыми counts
      if (Array.isArray(d.inventory)) {
        c.inventory = d.inventory.slice(0, 100).filter(it => it && typeof it.id === 'string' && it.id.length <= 64).map(it => ({
          id: it.id.slice(0, 64),
          count: clampInt(Number(it.count) || 1, 1, 9999),
          ...(Number(it.plus) > 0 ? { plus: clampInt(Number(it.plus), 1, 25) } : {}),
        }));
      }
      if (Array.isArray(d.hotbar)) c.hotbar = d.hotbar.slice(0, 5);
      if (d.equipment && typeof d.equipment === 'object') c.equipment = d.equipment;
      if (d.quests && typeof d.quests === 'object') c.quests = d.quests;
      if (d.buffs && typeof d.buffs === 'object') c.buffs = d.buffs;
      c.savedAt = Date.now();
      persistAccounts();
      send(ws, { type: 'saved' });
      return;
    }
  });

  ws.on('close', () => {
    if (conn && conn.char) {
      const key = conn.user + ':' + conn.char.name;
      removeFromParty(key);
      const cur = online.get(key);
      // удаляем только если ключ всё ещё за этим сокетом (не за новой сессией)
      if (cur && cur.socket === ws) {
        online.delete(key);
        broadcastMap({ type: 'leave', key, map: conn.map }, null, conn.map);
        console.log(`[-] ${conn.char.name} вышел`);
      }
    }
    for (const [k, v] of online) {
      if (v.socket === ws) online.delete(k);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Ragnarok Chronicles сервер: http://localhost:${PORT}`);
});