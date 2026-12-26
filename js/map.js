// ============ Карта и тайлы ============
// Три типа карт: field (поле), city (город), desert (пустыня).
// У каждой карты есть порталы и точка появления.
const TILE = {
  GRASS: 0, PATH: 1, FLOWER: 2, WATER: 3, TREE: 4, ROCK: 5,
  SAND: 6, CACTUS: 7, ROAD: 8, WALL: 9, DOOR: 10, FOUNTAIN: 11,
};
const WALKABLE_TILES = [TILE.GRASS, TILE.PATH, TILE.FLOWER, TILE.SAND, TILE.ROAD, TILE.DOOR];

class GameMap {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.kind = def.kind;
    this.w = CONFIG.MAP_W;
    this.h = CONFIG.MAP_H;
    this.rng = Utils.makeRng(def.seed || 1337);
    this.tiles = new Uint8Array(this.w * this.h);
    this.spawn = { x: 0, y: 0 };
    this.portals = []; // {tx, ty, to, label}
    if (Array.isArray(def.tiles) && def.tiles.length === this.w * this.h) {
      // карта, сохранённая редактором: берём готовую сетку тайлов
      this.tiles.set(def.tiles);
      const s = def.spawn || { tx: Math.floor(this.w / 2), ty: Math.floor(this.h / 2) + 3 };
      const w = this.tileToWorld(s.tx, s.ty);
      this.spawn.x = w.x; this.spawn.y = w.y;
    } else {
      this.generate();
    }
    this.placePortals();
  }

  idx(tx, ty) { return ty * this.w + tx; }
  inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h; }

  tileAt(tx, ty) {
    if (!this.inBounds(tx, ty)) return TILE.TREE;
    return this.tiles[this.idx(tx, ty)];
  }

  walkable(tx, ty) { return WALKABLE_TILES.includes(this.tileAt(tx, ty)); }

  portalAt(tx, ty) {
    return this.portals.find(p => p.tx === tx && p.ty === ty) || null;
  }

  tileToWorld(tx, ty) {
    return { x: tx * CONFIG.TILE_SIZE + CONFIG.TILE_SIZE / 2, y: ty * CONFIG.TILE_SIZE + CONFIG.TILE_SIZE / 2 };
  }
  worldToTile(x, y) {
    return {
      tx: Utils.clamp(Math.floor(x / CONFIG.TILE_SIZE), 0, this.w - 1),
      ty: Utils.clamp(Math.floor(y / CONFIG.TILE_SIZE), 0, this.h - 1),
    };
  }

  set(tx, ty, t) { if (this.inBounds(tx, ty)) this.tiles[this.idx(tx, ty)] = t; }

  // ---------- Генерация по типу ----------
  generate() {
    if (this.kind === 'city') this.generateCity();
    else if (this.kind === 'desert') this.generateDesert();
    else if (this.kind === 'dungeon') this.generateDungeon();
    else this.generateField();
  }

  // Value noise на нескольких масштабах
  makeNoise() {
    const { w, h } = this;
    const rng = this.rng;
    const layers = [
      { gw: 8,  gh: 8,  grid: Array.from({ length: 64 }, () => rng()) },
      { gw: 16, gh: 16, grid: Array.from({ length: 256 }, () => rng()) },
      { gw: 32, gh: 32, grid: Array.from({ length: 1024 }, () => rng()) },
    ];
    const noiseAt = (grid, gw, gh, x, y) => {
      const fx = (x / w) * (gw - 1), fy = (y / h) * (gh - 1);
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.min(x0 + 1, gw - 1), y1 = Math.min(y0 + 1, gh - 1);
      const sx = fx - x0, sy = fy - y0;
      const ux = sx * sx * (3 - 2 * sx), uy = sy * sy * (3 - 2 * sy);
      const a = Utils.lerp(grid[y0 * gw + x0], grid[y0 * gw + x1], ux);
      const b = Utils.lerp(grid[y1 * gw + x0], grid[y1 * gw + x1], ux);
      return Utils.lerp(a, b, uy);
    };
    return (x, y) =>
      noiseAt(layers[0].grid, layers[0].gw, layers[0].gh, x, y) * 0.55 +
      noiseAt(layers[1].grid, layers[1].gw, layers[1].gh, x, y) * 0.3 +
      noiseAt(layers[2].grid, layers[2].gw, layers[2].gh, x, y) * 0.15;
  }

  borderTree() {
    for (let x = 0; x < this.w; x++) { this.set(x, 0, TILE.TREE); this.set(x, this.h - 1, TILE.TREE); }
    for (let y = 0; y < this.h; y++) { this.set(0, y, TILE.TREE); this.set(this.w - 1, y, TILE.TREE); }
  }

  // --- Поле (Пайон) ---
  generateField() {
    const noise = this.makeNoise();
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const n = noise(x, y);
        let t = TILE.GRASS;
        if (n < 0.24) t = TILE.WATER;
        else if (n > 0.72) t = TILE.TREE;
        else if (n > 0.66) t = TILE.ROCK;
        else if (n > 0.6) t = TILE.FLOWER;
        this.set(x, y, t);
      }
    }
    this.borderTree();

    // Тропинка через центр
    const cx = Math.floor(this.w / 2), cy = Math.floor(this.h / 2);
    for (let x = 4; x < this.w - 4; x++) {
      const ty = cy + Math.round(Math.sin(x * 0.25) * 3);
      for (let dy = -1; dy <= 1; dy++) this.set(x, ty + dy, TILE.PATH);
    }
    this.clearAround(cx, cy, 4.5);
    const s = this.tileToWorld(cx, cy + 3);
    this.spawn.x = s.x; this.spawn.y = s.y;
  }

  // --- Город (Пронтера) ---
  generateCity() {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) this.set(x, y, TILE.GRASS);
    }
    this.borderTree();

    // Главная площадь
    for (let y = 25; y <= 39; y++)
      for (let x = 22; x <= 42; x++)
        this.set(x, y, TILE.ROAD);

    // Дорога-крест через весь город
    for (let x = 2; x < this.w - 2; x++) { this.set(x, 31, TILE.ROAD); this.set(x, 32, TILE.ROAD); this.set(x, 33, TILE.ROAD); }
    for (let y = 2; y < this.h - 2; y++) { this.set(31, y, TILE.ROAD); this.set(32, y, TILE.ROAD); this.set(33, y, TILE.ROAD); }

    // Фонтан в центре площади
    this.set(32, 32, TILE.FOUNTAIN);

    // Здания: [x, y, w, h, сторона двери]
    const buildings = [
      [8, 12, 7, 5, 'S'],
      [46, 10, 7, 5, 'S'],
      [10, 44, 7, 5, 'N'],
      [45, 45, 8, 5, 'N'],
      [24, 14, 5, 4, 'S'],
      [36, 46, 5, 4, 'N'],
      [14, 26, 5, 4, 'E'],
      [46, 26, 5, 4, 'W'],
    ];
    for (const [bx, by, bw, bh, doorSide] of buildings) {
      for (let y = by; y < by + bh; y++)
        for (let x = bx; x < bx + bw; x++)
          this.set(x, y, TILE.WALL);
      // дверь посередине нужной стороны
      const mx = bx + Math.floor(bw / 2), my = by + Math.floor(bh / 2);
      if (doorSide === 'S') this.set(mx, by + bh - 1, TILE.DOOR);
      else if (doorSide === 'N') this.set(mx, by, TILE.DOOR);
      else if (doorSide === 'E') this.set(bx + bw - 1, my, TILE.DOOR);
      else this.set(bx, my, TILE.DOOR);
    }

    // деревья и цветы у стен города
    for (let i = 0; i < 60; i++) {
      const x = Utils.randInt(2, this.w - 3), y = Utils.randInt(2, this.h - 3);
      if (this.tileAt(x, y) === TILE.GRASS && Utils.rand(0, 1) < 0.5) this.set(x, y, i % 3 === 0 ? TILE.FLOWER : TILE.TREE);
    }

    const s = this.tileToWorld(30, 35);
    this.spawn.x = s.x; this.spawn.y = s.y;
  }

  // --- Пустыня (Моррок) ---
  generateDesert() {
    const noise = this.makeNoise();
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const n = noise(x, y);
        let t = TILE.SAND;
        if (n < 0.16) t = TILE.WATER;          // оазисы
        else if (n > 0.74) t = TILE.CACTUS;    // кактусы
        else if (n > 0.68) t = TILE.ROCK;      // скалы
        this.set(x, y, t);
      }
    }
    // граница — скалы и кактусы
    for (let x = 0; x < this.w; x++) { this.set(x, 0, TILE.ROCK); this.set(x, this.h - 1, TILE.ROCK); }
    for (let y = 0; y < this.h; y++) { this.set(0, y, TILE.ROCK); this.set(this.w - 1, y, TILE.ROCK); }

    // тропа через центр
    const cx = Math.floor(this.w / 2), cy = Math.floor(this.h / 2);
    for (let x = 4; x < this.w - 4; x++) {
      const ty = cy + Math.round(Math.sin(x * 0.2 + 2) * 4);
      for (let dy = -1; dy <= 1; dy++) this.set(x, ty + dy, TILE.PATH);
    }
    this.clearAround(cx, cy, 4.5);
    const s = this.tileToWorld(cx, cy + 3);
    this.spawn.x = s.x; this.spawn.y = s.y;
  }

  // --- Подземелье ( шахта) ---
  generateDungeon() {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) this.set(x, y, TILE.WALL);

    const rng = this.rng;
    const rooms = [];
    for (let i = 0; i < 11; i++) {
      const rw = 6 + Math.floor(rng() * 6);
      const rh = 5 + Math.floor(rng() * 5);
      const rx = 3 + Math.floor(rng() * (this.w - rw - 6));
      const ry = 3 + Math.floor(rng() * (this.h - rh - 6));
      rooms.push([rx, ry, rw, rh]);
      for (let y = ry; y < ry + rh; y++)
        for (let x = rx; x < rx + rw; x++)
          this.set(x, y, TILE.ROAD);
    }
    // коридоры между соседними комнатами
    for (let i = 0; i < rooms.length - 1; i++) {
      const [ax, ay, aw, ah] = rooms[i], [bx, by, bw, bh] = rooms[i + 1];
      const x1 = ax + Math.floor(aw / 2), y1 = ay + Math.floor(ah / 2);
      const x2 = bx + Math.floor(bw / 2), y2 = by + Math.floor(bh / 2);
      for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) this.set(x, y1, TILE.ROAD);
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) this.set(x2, y, TILE.ROAD);
    }
    // колонны-скалы в комнатах
    for (const [rx, ry, rw, rh] of rooms) {
      for (let i = 0; i < 3; i++) {
        const x = rx + 1 + Math.floor(rng() * (rw - 2));
        const y = ry + 1 + Math.floor(rng() * (rh - 2));
        if (rng() < 0.6) this.set(x, y, TILE.ROCK);
      }
    }
    const [sx, sy, sw, sh] = rooms[0];
    const s = this.tileToWorld(sx + Math.floor(sw / 2), sy + Math.floor(sh / 2));
    this.spawn.x = s.x; this.spawn.y = s.y;
  }

  clearAround(cx, cy, r) {
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        const x = cx + dx, y = cy + dy;
        if (this.inBounds(x, y) && Utils.dist(dx, dy, 0, 0) <= r) {
          this.set(x, y, (Math.abs(dx) <= 1 || Math.abs(dy) <= 1) ? TILE.PATH : (this.kind === 'desert' ? TILE.SAND : TILE.GRASS));
        }
      }
    }
  }

  // ---------- Порталы ----------
  placePortals() {
    // Порталы: из определения карты (редактор) либо встроенные для стандартных карт
    const builtin = {
      payon: [
        { tx: 32, ty: 3,  to: 'prontera', label: 'Пронтера' },
        { tx: 61, ty: 32, to: 'morroc',   label: 'Моррок' },
      ],
      morroc: [
        { tx: 2,  ty: 32, to: 'payon',    label: 'Пайон' },
        { tx: 32, ty: 61, to: 'prontera', label: 'Пронтера' },
      ],
      // выход из шахты — рядом со спавном (внутри первой комнаты)
      dungeon: [
        { tx: -1, ty: -1, to: 'prontera', label: 'Наверх' },
      ],
      prontera: [
        { tx: 32, ty: 61, to: 'payon',   label: 'Пайон' },
        { tx: 2,  ty: 32, to: 'morroc',  label: 'Моррок' },
        { tx: 61, ty: 32, to: 'dungeon', label: 'Шахта', requiresKey: 'dungeon_key' },
      ],
    };
    const list = Array.isArray(this.def.portals) ? this.def.portals : (builtin[this.id] || []);
    for (const p of list) {
      if (p.tx === -1) {
        const t = this.worldToTile(this.spawn.x, this.spawn.y);
        p.tx = t.tx; p.ty = t.ty;
      }
      // очищаем пространство вокруг портала
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const base = this.kind === 'desert' ? TILE.SAND : TILE.PATH;
          if (this.tileAt(p.tx + dx, p.ty + dy) !== TILE.WATER) this.set(p.tx + dx, p.ty + dy, base);
        }
      this.portals.push(p);
    }
  }

  // Точка появления рядом с порталом другой карты (при входе)
  entryNearPortal(fromMapId) {
    const p = this.portals.find(pp => pp.to === fromMapId);
    if (!p) return null;
    // сдвигаемся на 2 тайла к центру карты
    const dx = Math.sign(Math.floor(this.w / 2) - p.tx);
    const dy = Math.sign(Math.floor(this.h / 2) - p.ty);
    if (Math.abs(Math.floor(this.w / 2) - p.tx) > Math.abs(Math.floor(this.h / 2) - p.ty)) {
      return this.tileToWorld(p.tx + dx * 2, p.ty);
    }
    return this.tileToWorld(p.tx, p.ty + dy * 2);
  }

  // ---------- Поиск пути (BFS) ----------
  findPath(sx, sy, ex, ey) {
    sx = Utils.clamp(Math.floor(sx), 0, this.w - 1);
    sy = Utils.clamp(Math.floor(sy), 0, this.h - 1);
    ex = Utils.clamp(Math.floor(ex), 0, this.w - 1);
    ey = Utils.clamp(Math.floor(ey), 0, this.h - 1);

    if (!this.walkable(ex, ey)) {
      let best = null, bestD = Infinity;
      for (let r = 1; r <= 3 && !best; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (this.walkable(ex + dx, ey + dy)) {
              const d = Utils.dist(dx, dy, 0, 0);
              if (d < bestD) { bestD = d; best = { tx: ex + dx, ty: ey + dy }; }
            }
          }
        }
      }
      if (!best) return null;
      ex = best.tx; ey = best.ty;
    }

    if (sx === ex && sy === ey) return [];

    const prev = new Int32Array(this.w * this.h).fill(-1);
    const visited = new Uint8Array(this.w * this.h);
    const queue = [sy * this.w + sx];
    visited[sy * this.w + sx] = 1;
    const target = ey * this.w + ex;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      if (cur === target) {
        const path = [];
        let node = cur;
        while (node !== sy * this.w + sx) {
          path.push({ tx: node % this.w, ty: Math.floor(node / this.w) });
          node = prev[node];
        }
        path.reverse();
        return path;
      }
      const cx = cur % this.w, cy = Math.floor(cur / this.w);
      for (const [dx, dy] of dirs) {
        const nx = cx + dx, ny = cy + dy;
        if (!this.inBounds(nx, ny)) continue;
        const ni = ny * this.w + nx;
        if (visited[ni] || !this.walkable(nx, ny)) continue;
        if (dx !== 0 && dy !== 0 && (!this.walkable(cx + dx, cy) || !this.walkable(cx, cy + dy))) continue;
        visited[ni] = 1;
        prev[ni] = cur;
        queue.push(ni);
      }
    }
    return null;
  }

  // Случайная проходимая точка в радиусе от точки (для блуждания монстров)
  randomWalkableNear(x, y, minR, maxR) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const r = Utils.rand(minR, maxR);
      const tx = Math.floor(x / CONFIG.TILE_SIZE) + Math.round(Math.cos(a) * r);
      const ty = Math.floor(y / CONFIG.TILE_SIZE) + Math.round(Math.sin(a) * r);
      if (this.inBounds(tx, ty) && this.walkable(tx, ty)) {
        return this.tileToWorld(tx, ty);
      }
    }
    const c = { x: Math.floor(this.w / 2), y: Math.floor(this.h / 2) };
    return this.tileToWorld(c.x, c.y);
  }
}