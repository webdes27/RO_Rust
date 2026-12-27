// ============ AI-вкладка редактора: генерация спрайт-листов и сущностей через локальную LLM ============
// Нейросеть не «рисует» пиксели напрямую — она выдаёт пиксель-сетки в JSON,
// а редактор собирает из них PNG спрайт-лист и раскадровку анимаций.
const AiTab = {
  wired: false,
  last: null,        // { id, frameW, frameH, palette, frames, anims, canvas }
  pendingEnt: null,  // { kind, data }
  prevAnim: null,
  _raf: 0,

  open() {
    if (!this.wired) { this.wired = true; this.wire(); }
    this.startLoop();
  },

  wire() {
    document.getElementById('ai-btn-sprite').addEventListener('click', () => this.generateSprite());
    document.getElementById('ai-btn-save').addEventListener('click', () => this.saveSheet());
    document.getElementById('ai-btn-ent').addEventListener('click', () => this.generateEntity());
    document.getElementById('ai-anim-select').addEventListener('change', (e) => { this.prevAnim = e.target.value; });
  },

  // ---------- Запрос к LLM через серверный прокси ----------
  async askAI(prompt, system, maxTokens) {
    if (!Editor.session) throw new Error('Сначала войдите в редакторе (справа вверху)');
    const res = await fetch('/api/editor/ai', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: Editor.session.user, token: Editor.session.token, prompt, system, maxTokens }),
    });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || 'Ошибка AI');
    return String(j.text || '');
  },

  // ---------- Генерация спрайт-листа ----------
  setSpriteStatus(text, kind) {
    const el = document.getElementById('ai-sprite-status');
    el.innerHTML = text ? `<div class="ai-${kind}">${this.esc(text)}</div>` : '';
  },

  async generateSprite() {
    const desc = document.getElementById('ai-sprite-prompt').value.trim();
    if (!desc) return this.setSpriteStatus('Опишите существо в поле выше', 'err');
    const size = Number(document.getElementById('ai-frame-size').value) || 32;
    // Чем крупнее кадр, тем меньше кадров влезет в ответ нейросети
    const frameHint = size <= 16 ? '6–10' : size <= 32 ? '6–8' : '4–6';
    this.setSpriteStatus('Генерирую… нейросеть рисует кадры (обычно 1–3 минуты)', 'busy');
    document.getElementById('ai-btn-save').style.display = 'none';
    document.getElementById('ai-sprite-result').style.display = 'none';
    try {
      const system = 'Ты — пиксель-арт художник для 2D-игры в стиле Ragnarok Online. Отвечаешь СТРОГО валидным JSON без markdown и пояснений.';
      const prompt = `Нарисуй пиксель-арт спрайт-лист: ${desc}

Размер кадра: ${size}×${size}. Всего кадров: ${frameHint} (минимум 4 idle + 2–4 walk; если просят атаку — добавь attack, но не выходи за лимит кадров).

Ответ — СТРОГО JSON без обёртки:
{
  "id": "latin_slug_2_32_simvola",
  "frameW": ${size},
  "frameH": ${size},
  "palette": ["#000000", "#цвет2", "#цвет3", "..."],
  "frames": [
    ["row по ровно ${size} символов", "... ровно ${size} строк ..."],
    "..."
  ],
  "anims": {
    "idle": {"frames": [0,1,2,3], "fps": 4, "loop": true},
    "walk": {"frames": [4,5,6,7], "fps": 8, "loop": true},
    "attack": {"frames": [8,9], "fps": 6, "loop": false}
  }
}

ПРАВИЛА ПИКСЕЛЬНОЙ СЕТКИ (критично):
- Каждый кадр = массив РОВНО ${size} строк, каждая строка РОВНО ${size} символов.
- '.' и '0' — прозрачный фон. '1'-'9','a'-'f' — цвет palette с этим шестнадцатеричным индексом.
- palette[0] всегда "#000000" (заглушка прозрачного), рисуй цветами с индексов 1..f.
- 4–8 цветов: тёмный контур, средний тон, блик. Силуэт должен читаться на ${size}×${size}.
- Существо в профиль, смотрит ВПРАВО, стоит на нижнем краю кадра.
- idle: лёгкое дыхание (сдвиг тела на 1px между кадрами). walk: смена ног. attack: замах/удар.
- Индексы в anims.frames — от 0 до (кол-во кадров − 1).
- НЕ добавляй текст, пояснения или \`\`\`-обёртку — только JSON.`;
      const text = await this.askAI(prompt, system, 8192);
      const spec = this.parseSpec(text, size);
      this.last = spec;
      this.renderSheet(spec);
      document.getElementById('ai-sprite-result').style.display = '';
      document.getElementById('ai-btn-save').style.display = '';
      this.setSpriteStatus(`Готово: ${spec.frames.length} кадров ${spec.frameW}×${spec.frameH}, анимации: ${Object.keys(spec.anims).join(', ') || '—'}`, 'ok');
    } catch (e) {
      this.setSpriteStatus(e.message || 'Ошибка генерации', 'err');
    }
  },

  parseSpec(text, size) {
    // Достаём JSON из ответа (могут быть ```-обёртки или текст вокруг)
    let t = String(text).replace(/```json/gi, '').replace(/```/g, '').trim();
    const s = t.indexOf('{'), e = t.lastIndexOf('}');
    if (s < 0 || e <= s) throw new Error('Не удалось разобрать ответ нейросети (нет JSON)');
    t = t.slice(s, e + 1);
    let spec;
    try { spec = JSON.parse(t); } catch {
      // Частая ошибка: лишние запятые/символы — пробуем почистить
      try { spec = JSON.parse(t.replace(/,\s*([}\]])/g, '$1')); } catch { throw new Error('Некорректный JSON в ответе нейросети — попробуйте ещё раз'); }
    }
    let id = String(spec.id || 'ai_sprite').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 32);
    if (id.length < 2) id = 'ai_sprite';
    const frameW = Math.max(8, Math.min(128, Math.round(Number(spec.frameW) || size)));
    const frameH = Math.max(8, Math.min(128, Math.round(Number(spec.frameH) || size)));
    // Палитра: индекс 0 — всегда прозрачный
    const palette = ['#000000'];
    if (Array.isArray(spec.palette)) {
      for (const c of spec.palette) {
        if (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.trim()) && palette.length < 16) palette.push(c.trim().toLowerCase());
      }
    }
    if (palette.length < 2) throw new Error('Нейросеть не верила рабочую палитру цветов');
    if (!Array.isArray(spec.frames) || !spec.frames.length) throw new Error('В ответе нет кадров');
    // Нормализация каждого кадра: ровно frameH строк по frameW символов
    const frames = spec.frames.slice(0, 24).map(rows => {
      const out = [];
      const arr = Array.isArray(rows) ? rows : [];
      for (let y = 0; y < frameH; y++) {
        let row = String(arr[y] == null ? '' : arr[y]);
        if (row.length < frameW) row = row + '.'.repeat(frameW - row.length);
        else if (row.length > frameW) row = row.slice(0, frameW);
        out.push(row);
      }
      return out;
    });
    // Анимации
    const anims = {};
    const srcA = spec.anims && typeof spec.anims === 'object' ? spec.anims : {};
    for (const [name, a] of Object.entries(srcA)) {
      if (!/^[a-z0-9_]{1,20}$/.test(name) || !a || !Array.isArray(a.frames)) continue;
      const fr = a.frames.map(f => Math.max(0, Math.min(frames.length - 1, Math.round(Number(f) || 0))));
      if (!fr.length) continue;
      anims[name] = { frames: fr, fps: Math.max(0.5, Math.min(60, Number(a.fps) || 6)), loop: a.loop !== false };
    }
    if (!Object.keys(anims).length) {
      // Раскадровка по умолчанию: все кадры как idle + первая половина как walk
      const all = frames.map((_, i) => i);
      anims.idle = { frames: all, fps: 4, loop: true };
      if (frames.length >= 4) anims.walk = { frames: all.slice(0, Math.ceil(frames.length / 2)), fps: 8, loop: true };
    }
    return { id, frameW, frameH, palette, frames, anims, canvas: null };
  },

  charToColor(ch, palette) {
    if (ch === '.' || ch === '0') return null; // прозрачный
    const idx = parseInt(ch, 16);
    if (!Number.isFinite(idx) || idx < 1 || idx >= palette.length) return null;
    const hex = palette[idx];
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255];
  },

  renderSheet(spec) {
    const n = spec.frames.length;
    const cv = document.getElementById('ai-sheet-canvas');
    cv.width = spec.frameW * n;
    cv.height = spec.frameH;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    spec.frames.forEach((rows, fi) => {
      const img = g.createImageData(spec.frameW, spec.frameH);
      for (let y = 0; y < spec.frameH; y++) {
        for (let x = 0; x < spec.frameW; x++) {
          const c = this.charToColor(rows[y][x], spec.palette);
          if (!c) continue;
          const o = (y * spec.frameW + x) * 4;
          img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
        }
      }
      // Рисуем кадр через временный канвас (putImageData не масштабирует)
      const tmp = document.createElement('canvas');
      tmp.width = spec.frameW; tmp.height = spec.frameH;
      tmp.getContext('2d').putImageData(img, 0, 0);
      g.drawImage(tmp, fi * spec.frameW, 0);
    });
    spec.canvas = cv;
    // Масштаб для показа
    const showW = Math.min(cv.width * 3, 940);
    cv.style.width = showW + 'px';
    cv.style.height = (showW * cv.height / cv.width) + 'px';
    // Селектор анимаций
    const sel = document.getElementById('ai-anim-select');
    sel.innerHTML = Object.keys(spec.anims).map(a => `<option>${a}</option>`).join('');
    this.prevAnim = Object.keys(spec.anims)[0] || null;
    sel.value = this.prevAnim || '';
    document.getElementById('ai-anims-info').textContent = Object.entries(spec.anims)
      .map(([name, a]) => `${name}: кадры [${a.frames.join(', ')}] @ ${a.fps}fps ${a.loop ? '⟳' : ''}`).join(' · ');
  },

  async saveSheet() {
    const spec = this.last;
    if (!spec) return;
    if (!Editor.session) return Editor.status('Сначала войдите в редакторе');
    const btn = document.getElementById('ai-btn-save');
    btn.disabled = true;
    try {
      const dataUrl = spec.canvas.toDataURL('image/png');
      const res = await fetch('/api/editor/save-sheet', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user: Editor.session.user, token: Editor.session.token,
          id: spec.id, dataUrl, frameW: spec.frameW, frameH: spec.frameH, anims: spec.anims,
        }),
      });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || 'Ошибка сохранения');
      // Подхватываем в работающий движок спрайтов (с обходом кэша браузера)
      const sheetPath = `data/sprites/${spec.id}.png`;
      const bustUrl = sheetPath + '?t=' + Date.now();
      Assets.defs[spec.id] = { sheet: sheetPath, frameW: spec.frameW, frameH: spec.frameH, anims: spec.anims };
      Assets._loadImage(bustUrl).then(() => {
        const img = Assets.images[bustUrl];
        if (img) Assets.images[sheetPath] = img;
      });
      Editor.status(`Спрайт «${spec.id}» сохранён: лист + манифест обновлены. Теперь его можно выбрать в NPC/Мобы/Спрайты.`);
      this.setSpriteStatus(`Сохранено как data/sprites/${spec.id}.png`, 'ok');
      btn.disabled = false;
    } catch (e) {
      btn.disabled = false;
      this.setSpriteStatus('Сохранение: ' + (e.message || 'ошибка'), 'err');
    }
  },

  // ---------- Генерация NPC/монстра ----------
  setEntStatus(text, kind) {
    const el = document.getElementById('ai-ent-status');
    el.innerHTML = text ? `<div class="ai-${kind}">${this.esc(text)}</div>` : '';
  },

  async generateEntity() {
    const desc = document.getElementById('ai-ent-prompt').value.trim();
    if (!desc) return this.setEntStatus('Опишите сущность в поле выше', 'err');
    this.setEntStatus('Придумываю…', 'busy');
    document.getElementById('ai-ent-result').innerHTML = '';
    try {
      const system = 'Ты — гейм-дизайнер браузерной 2D-RPG в стиле Ragnarok Online. Отвечаешь СТРОГО валидным JSON без markdown.';
      const prompt = `Придумай игровую сущность: ${desc}

Ответ — СТРОГО JSON:
{"kind": "npc" | "monster", "data": { ... }}

Если kind = "npc", data содержит:
{"id":"latin_slug","name":"Русское имя","emoji":"один эмодзи","map":"payon|prontera|morroc|dungeon","x":0.5,"y":0.5,"type":"talk|shop|storage|quest|craft|bank|auction","dialog":"2-4 предложения по-русски в характере сущности"}

Если kind = "monster", data содержит:
{"id":"latin_slug","name":"Русское имя","emoji":"один эмодзи","color":"#rrggbb","level":1,"hp":50,"exp":20,"zeny":[5,15],"atk":5,"def":0,"speed":60,"aggroRange":160,"attackRange":42,"count":8,"dropChance":0.25,"magic":false,"mp":0,"maps":["payon"],"parts":[{"id":"latin_part","chance":0.3}]}

Баланс: уровень 1 — hp 30-80, exp 10-40, atk 3-8; каждый уровень примерно ×1.3 по hp/exp/atk. count 3-30, dropChance 0.05-0.6. Без пояснений — только JSON.`;
      const text = await this.askAI(prompt, system, 2048);
      const j = this.parseJson(text);
      const kind = j.kind === 'monster' ? 'monster' : 'npc';
      const data = j.data && typeof j.data === 'object' ? j.data : null;
      if (!data) throw new Error('Нейросеть не вернула data');
      this.pendingEnt = { kind, data };
      this.renderEntCard(kind, data);
      this.setEntStatus('', null);
    } catch (e) {
      this.setEntStatus(e.message || 'Ошибка генерации', 'err');
    }
  },

  parseJson(text) {
    let t = String(text).replace(/```json/gi, '').replace(/```/g, '').trim();
    const s = t.indexOf('{'), e = t.lastIndexOf('}');
    if (s < 0 || e <= s) throw new Error('Не удалось разобрать ответ нейросети');
    try { return JSON.parse(t.slice(s, e + 1)); } catch {
      try { return JSON.parse(t.slice(s, e + 1).replace(/,\s*([}\]])/g, '$1')); } catch { throw new Error('Некорректный JSON в ответе — попробуйте ещё раз'); }
    }
  },

  renderEntCard(kind, d) {
    const box = document.getElementById('ai-ent-result');
    const rows = kind === 'npc'
      ? `Карта: ${this.esc(d.map || 'payon')} · тип: ${this.esc(d.type || 'talk')}<br>Диалог: ${this.esc(String(d.dialog || '').slice(0, 200))}`
      : `Ур. ${this.esc(d.level || 1)} · HP ${this.esc(d.hp || 50)} · опыт ${this.esc(d.exp || 20)} · атака ${this.esc(d.atk || 5)}${d.magic ? ' · маг' : ''}<br>Карты: ${Array.isArray(d.maps) ? d.maps.map(this.esc).join(', ') || '—' : '—'}${Array.isArray(d.parts) && d.parts.length ? ' · части: ' + d.parts.map(p => this.esc(p.id)).join(', ') : ''}`;
    box.innerHTML = `
      <div class="ai-card">
        <h4>${this.esc(d.emoji || (kind === 'npc' ? '🧑' : '👾'))} ${this.esc(d.name || 'Без имени')} <span style="color:#8a82a8; font-weight:normal;">(${this.esc(d.id || '—')})</span></h4>
        <div class="kv">${rows}</div>
        <div style="margin-top:10px;">
          <button class="btn btn-save2" id="ai-ent-apply">Применить к форме ${kind === 'npc' ? 'NPC' : 'монстра'}</button>
        </div>
      </div>`;
    document.getElementById('ai-ent-apply').addEventListener('click', () => {
      if (typeof Content === 'undefined') return;
      Content.aiApply(kind, d);
    });
  },

  // ---------- Живое превью анимации ----------
  startLoop() {
    cancelAnimationFrame(this._raf);
    const cv = document.getElementById('ai-anim-canvas');
    if (!cv) return;
    const g = cv.getContext('2d');
    const loop = () => {
      this._raf = requestAnimationFrame(loop);
      if (!document.getElementById('ai-view').classList.contains('active')) return;
      g.clearRect(0, 0, cv.width, cv.height);
      const spec = this.last;
      if (!spec || !spec.canvas) return;
      const animName = this.prevAnim && spec.anims[this.prevAnim] ? this.prevAnim : Object.keys(spec.anims)[0];
      const anim = spec.anims[animName];
      if (!anim) return;
      const n = anim.frames.length;
      const tt = performance.now() / 1000 * (anim.fps || 6);
      const idx = anim.loop === false ? Math.min(n - 1, Math.floor(tt)) : ((Math.floor(tt) % n) + n) % n;
      const frame = spec.frames[anim.frames[idx]] || spec.frames[0];
      // Рисуем кадр в канвас превью с масштабированием
      const scale = Math.max(1, Math.floor(Math.min(150 / spec.frameW, 150 / spec.frameH)));
      const tmp = document.createElement('canvas');
      tmp.width = spec.frameW; tmp.height = spec.frameH;
      const tg = tmp.getContext('2d');
      const img = tg.createImageData(spec.frameW, spec.frameH);
      for (let y = 0; y < spec.frameH; y++) {
        for (let x = 0; x < spec.frameW; x++) {
          const c = this.charToColor(frame[y][x], spec.palette);
          if (!c) continue;
          const o = (y * spec.frameW + x) * 4;
          img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
        }
      }
      tg.putImageData(img, 0, 0);
      g.imageSmoothingEnabled = false;
      g.drawImage(tmp, (cv.width - spec.frameW * scale) / 2, (cv.height - spec.frameH * scale) / 2, spec.frameW * scale, spec.frameH * scale);
    };
    loop();
  },

  esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
};