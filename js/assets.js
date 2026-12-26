// ============ Assets: спрайтовый движок (слой 2.0 поверх процедурной графики) ============
// Манифест data/sprites.json описывает спрайт-листы и их анимации:
// {
//   "poring": {
//     "sheet": "data/sprites/poring.png",   // путь к листу кадров
//     "frameW": 64, "frameH": 64,           // размер кадра
//     "anims": {
//       "idle":   { "frames": [0,1,2,3], "fps": 4, "loop": true },
//       "walk":   { "frames": [4,5,6,7], "fps": 8, "loop": true },
//       "attack": { "frames": [8,9],     "fps": 6, "loop": false }
//     }
//   }, ...
// }
// Если ассета нет — рендер падает обратно на процедурную графику (sprites.js).
const Assets = {
  defs: {},        // id -> описание из манифеста
  images: {},      // path -> HTMLImageElement
  _ready: null,

  // Загрузка манифеста + всех листов. Безопасно вызывать многократно.
  load() {
    if (this._ready) return this._ready;
    this._ready = (async () => {
      try {
        const res = await fetch('data/sprites.json', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        this.defs = await res.json();
        const paths = [...new Set(Object.values(this.defs).map(d => d.sheet))];
        await Promise.all(paths.map(p => this._loadImage(p)));
        console.log(`[Assets] загружено спрайтов: ${Object.keys(this.defs).length}`);
      } catch (e) {
        console.warn('[Assets] манифест не найден — работает процедурная графика:', e.message);
        this.defs = {};
      }
    })();
    return this._ready;
  },

  _loadImage(path) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve();
      img.onerror = () => { console.warn('[Assets] не загрузился лист:', path); resolve(); };
      img.src = path;
      this.images[path] = img;
    });
  },

  has(id) { return !!(id && this.defs[id]); },

  getImage(id) {
    const def = this.defs[id];
    return def ? this.images[def.sheet] : null;
  },

  isReady(id) {
    const img = this.getImage(id);
    return !!(img && img.complete && img.naturalWidth > 0);
  },

  // Индекс кадра анимации в момент time (мс). Для loop — циклично, иначе — замирает на последнем.
  frameIndex(anim, time) {
    const n = anim.frames.length;
    if (n <= 1) return 0;
    const t = time / 1000 * (anim.fps || 6);
    if (anim.loop === false) return Math.min(n - 1, Math.floor(t));
    return ((Math.floor(t) % n) + n) % n;
  },

  // Рисуем кадр анимации. (x, y) — низ по центру ("ноги"), w — ширина отрисовки.
  // flip — направление (1/-1). Возвращает true, если нарисовано.
  drawAnim(ctx, id, animName, time, x, y, w, flip) {
    const def = this.defs[id];
    if (!def) return false;
    const anim = def.anims && def.anims[animName];
    if (!anim) return false;
    const img = this.images[def.sheet];
    if (!img || !img.complete || !img.naturalWidth) return false;

    const fw = def.frameW || img.naturalWidth;
    const fh = def.frameH || img.naturalHeight;
    const frame = anim.frames[this.frameIndex(anim, time)] || 0;
    const sx = (frame % this._cols(def, img)) * fw;
    const sy = Math.floor(frame / this._cols(def, img)) * fh;
    const h = w * (fh / fw); // сохраняем пропорции кадра

    ctx.save();
    if (flip === -1) {
      ctx.translate(x, y);
      ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, fw, fh, -w / 2, -h, w, h);
    } else {
      ctx.drawImage(img, sx, sy, fw, fh, x - w / 2, y - h, w, h);
    }
    ctx.restore();
    return true;
  },

  // Кадров в строке листа: считаем по ширине (кадры лежат слева-направо, затем сверху вниз)
  _cols(def, img) {
    const fw = def.frameW || img.naturalWidth;
    return Math.max(1, Math.floor(img.naturalWidth / fw));
  },

  // Выбор имени анимации по состоянию существа:
  // attack > die > walk > idle. Возвращает первую существующую в ассете.
  pickAnim(id, state) {
    const def = this.defs[id];
    if (!def || !def.anims) return null;
    const order = {
      attack: ['attack', 'idle'],
      die: ['die', 'attack', 'idle'],
      walk: ['walk', 'idle'],
      idle: ['idle', 'walk'],
    }[state] || ['idle'];
    for (const a of order) if (def.anims[a]) return a;
    return null;
  },
};