// ============ GameData: динамические данные монстров и NPC ============
// Каждый монстр/NPC описывается отдельным файлом в папках data/monsters и data/npcs.
// Файл подключается сервером (/api/assets) и вызывает GameData.addMonster / GameData.addNpc.
// Так новых сущностей можно добавлять, просто положив файл в папку — без правок кода.
// В файле сущности можно указать поле sprite: 'data/monsters/имя.png' — тогда вместо
// стандартного вида (блоб/эмодзи) будет рисоваться картинка.

const GameData = {
  monsters: {},          // id -> def
  npcs: {},              // id -> def
  images: {},            // sprite path -> HTMLImageElement
  _ready: null,          // промис загрузки (чтобы не грузить дважды)

  addMonster(def) {
    if (!def || !def.id) return;
    def.kind = 'monster';
    this.monsters[def.id] = def;
  },

  addNpc(def) {
    if (!def || !def.id) return;
    def.kind = 'npc';
    this.npcs[def.id] = def;
  },

  // Загрузка всех дата-файлов. Безопасно вызывать многократно.
  loadAll() {
    if (this._ready) return this._ready;
    this._ready = (async () => {
      try {
        const res = await fetch('/api/assets', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const list = await res.json();
        const files = [].concat(list.monsters || [], list.npcs || []);
        await Promise.all(files.map(f => this._loadScript(f)));
      } catch (e) {
        console.warn('[GameData] не удалось загрузить дата-файлы:', e);
      }
    })();
    return this._ready;
  },

  // Кастомные карты из data/maps/*.json (сохранённые редактором) —
  // перезаписывают/дополняют CONFIG.MAPS. Безопасно вызывать многократно.
  loadMaps() {
    if (this._mapsReady) return this._mapsReady;
    this._mapsReady = (async () => {
      try {
        const res = await fetch('/api/assets', { cache: 'no-store' });
        if (!res.ok) return;
        const list = await res.json();
        await Promise.all((list.maps || []).map(async f => {
          try {
            const r = await fetch(f, { cache: 'no-store' });
            const def = await r.json();
            if (def && def.id) {
              CONFIG.MAPS[def.id] = Object.assign({}, CONFIG.MAPS[def.id], def);
              console.log('[GameData] карта загружена:', def.id);
            }
          } catch (e) { console.warn('[GameData] карта не загружена:', f, e.message); }
        }));
      } catch { /* сервер без API — останутся встроенные карты */ }
    })();
    return this._mapsReady;
  },

  _loadScript(src) {
    return new Promise(resolve => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { console.warn('[GameData] не загрузился файл:', src); resolve(); };
      document.body.appendChild(s);
    });
  },

  // Картинка спрайта (лениво). Возвращает Image; проверять img.complete/naturalWidth.
  getImage(path) {
    if (!path) return null;
    if (this.images[path]) return this.images[path];
    const img = new Image();
    img.src = path;
    this.images[path] = img;
    return img;
  },

  // Загружено ли изображение спрайта (для отрисовки)
  isImageReady(img) {
    return !!(img && img.complete && img.naturalWidth > 0);
  },
};