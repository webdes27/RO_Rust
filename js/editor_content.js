// ============ Вкладки контента редактора: NPC / Мобы / Спрайты ============
// Зависит от Editor (сессия, статус, списки карт) и Assets (манифест спрайтов).
const Content = {
  tab: null,            // 'npc' | 'monster' | 'sprite'
  items: [],            // текущий список (копии defs)
  current: -1,          // индекс выбранного
  isNew: false,
  sheetImgs: {},        // path -> HTMLImageElement (для превью кастомных листов)
  previewAnim: null,    // имя анимации для превью (вкладка спрайтов)
  _raf: 0,
  _newCounter: 1,

  // ---------- Открытие вкладки ----------
  open(tab) {
    this.tab = tab;
    this.items = this.getList();
    this.current = this.items.length ? 0 : -1;
    this.isNew = false;
    document.getElementById('btn-new-ent').textContent =
      tab === 'npc' ? '＋ Создать NPC' : tab === 'monster' ? '＋ Создать монстра' : '＋ Создать спрайт';
    this.renderList();
    this.renderForm();
    this.startPreviewLoop();
  },

  getList() {
    if (this.tab === 'npc') return Object.values(GameData.npcs).map(n => ({ ...n }));
    if (this.tab === 'monster') return Object.values(GameData.monsters).map(m => ({ ...m, maps: [...(m.maps || [])], parts: (m.parts || []).map(p => ({ ...p })) }));
    if (this.tab === 'sprite') return Object.entries(Assets.defs).map(([id, d]) => ({
      id, sheet: d.sheet, frameW: d.frameW, frameH: d.frameH,
      anims: JSON.parse(JSON.stringify(d.anims || {})),
    }));
    return [];
  },

  cur() { return this.current >= 0 && this.current < this.items.length ? this.items[this.current] : null; },

  mapIds() { return [...new Set([...Object.keys(CONFIG.MAPS), ...Object.keys(Editor.customMaps)])]; },

  spriteIds() { return Object.keys(Assets.defs); },

  // ---------- Список ----------
  renderList() {
    const box = document.getElementById('ent-list-items');
    box.innerHTML = '';
    const h = document.createElement('h3');
    h.textContent = this.tab === 'npc' ? `NPC (${this.items.length})`
      : this.tab === 'monster' ? `Монстры (${this.items.length})`
      : `Спрайты (${this.items.length})`;
    box.appendChild(h);
    this.items.forEach((it, i) => {
      const b = document.createElement('button');
      b.className = 'ent-item' + (i === this.current ? ' active' : '');
      if (this.tab === 'sprite') {
        b.innerHTML = `🎨 ${it.id}<small>${it.sheet}</small>`;
      } else {
        b.innerHTML = `${it.emoji || '❔'} ${it.name}<small>${it.id}${it.level ? ' · ур. ' + it.level : ''}${it.type ? ' · ' + it.type : ''}</small>`;
      }
      b.addEventListener('click', () => { this.current = i; this.isNew = false; this.renderList(); this.renderForm(); });
      box.appendChild(b);
    });
    document.getElementById('btn-new-ent').onclick = () => this.create();
  },

  create() {
    const n = this._newCounter++;
    if (this.tab === 'npc') {
      this.items.unshift({ id: 'npc_new' + n, name: 'Новый NPC', emoji: '🙂', map: Editor.mapId || 'payon', x: 0.5, y: 0.5, type: 'talk', dialog: '', isNew: true });
    } else if (this.tab === 'monster') {
      this.items.unshift({ id: 'mob_new' + n, name: 'Новый монстр', emoji: '👾', color: '#888888', level: 1, hp: 50, exp: 10, zeny: [5, 15], atk: 5, def: 0, speed: 60, aggroRange: 160, attackRange: 42, count: 8, dropChance: 0.2, maps: [], parts: [], isNew: true });
    } else {
      this.items.unshift({ id: 'sprite_new' + n, sheet: 'data/sprites/', frameW: 64, frameH: 64, anims: { idle: { frames: [0], fps: 4, loop: true } }, isNew: true });
    }
    this.current = 0;
    this.isNew = true;
    this.renderList();
    this.renderForm();
  },

  // Применение сущности, придуманной AI (вкладка «AI-генерация»):
  // переключаемся на нужную вкладку и создаём новую сущность с заполненными полями.
  aiApply(kind, data) {
    const tab = kind === 'monster' ? 'monster' : 'npc';
    if (Editor.setTab) Editor.setTab(tab); // перестроит список через Content.open
    const d = data && typeof data === 'object' ? data : {};
    let id = String(d.id || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 20);
    if (id.length < 2) id = (tab === 'npc' ? 'npc_ai' : 'mob_ai') + this._newCounter++;
    const item = tab === 'npc'
      ? {
          id, name: String(d.name || 'AI NPC').slice(0, 40), emoji: String(d.emoji || '🙂').slice(0, 8),
          map: String(d.map || Editor.mapId || 'payon'), x: Math.max(0, Math.min(1, Number(d.x) || 0.5)),
          y: Math.max(0, Math.min(1, Number(d.y) || 0.5)),
          type: ['talk', 'shop', 'storage', 'quest', 'craft', 'bank', 'auction'].includes(d.type) ? d.type : 'talk',
          dialog: String(d.dialog || '').slice(0, 500), isNew: true,
        }
      : {
          id, name: String(d.name || 'AI Монстр').slice(0, 40), emoji: String(d.emoji || '👾').slice(0, 8),
          color: /^#[0-9a-fA-F]{3,8}$/.test(d.color || '') ? d.color : '#888888',
          level: Math.max(1, Math.min(99, Math.round(Number(d.level) || 1))),
          hp: Math.max(1, Math.round(Number(d.hp) || 50)),
          exp: Math.max(0, Math.round(Number(d.exp) || 10)),
          zeny: [Math.max(0, Math.round(Number(Array.isArray(d.zeny) ? d.zeny[0] : 5) || 5)),
                 Math.max(0, Math.round(Number(Array.isArray(d.zeny) ? d.zeny[1] : 15) || 15))],
          atk: Math.max(0, Math.round(Number(d.atk) || 5)),
          def: Math.max(0, Math.round(Number(d.def) || 0)),
          speed: Math.max(0, Math.round(Number(d.speed) || 60)),
          aggroRange: Math.max(0, Math.round(Number(d.aggroRange) || 160)),
          attackRange: Math.max(0, Math.round(Number(d.attackRange) || 42)),
          count: Math.max(1, Math.min(200, Math.round(Number(d.count) || 8))),
          dropChance: Math.max(0, Math.min(1, Number(d.dropChance) || 0)),
          magic: !!d.magic, mp: Math.max(0, Math.round(Number(d.mp) || 0)),
          maps: (Array.isArray(d.maps) ? d.maps : []).map(m => String(m).slice(0, 20)).filter(Boolean).slice(0, 10),
          parts: (Array.isArray(d.parts) ? d.parts : []).slice(0, 8)
            .filter(p => p && typeof p.id === 'string')
            .map(p => ({ id: p.id.slice(0, 64), chance: Math.max(0, Math.min(1, Number(p.chance) || 0)) })),
          isNew: true,
        };
    this.items.unshift(item);
    this.current = 0;
    this.isNew = true;
    this.renderList();
    this.renderForm();
    Editor.status(`AI-сущность «${item.name}» открыта в форме — проверьте поля и сохраните.`);
  },

  // ---------- Форма ----------
  renderForm() {
    const box = document.getElementById('ent-form-body');
    const c = this.cur();
    if (!c) { box.innerHTML = '<div style="color:#8a82a8;">Выберите сущность слева или создайте новую.</div>'; return; }

    if (this.tab === 'npc') this.renderNpcForm(box, c);
    else if (this.tab === 'monster') this.renderMonsterForm(box, c);
    else this.renderSpriteForm(box, c);
  },

  renderNpcForm(box, c) {
    const maps = this.mapIds().map(id => `<option value="${id}" ${c.map === id ? 'selected' : ''}>${id}</option>`).join('');
    const sprites = this.spriteIds().map(id => `<option value="${id}">`).join('');
    const types = ['talk', 'shop', 'storage', 'quest', 'craft', 'bank', 'auction'];
    box.innerHTML = `
      <h2>${c.emoji || '🙂'} ${this.isNew ? 'Новый NPC' : 'NPC: ' + c.name}</h2>
      <div class="row">
        <div class="field" style="flex:1;"><label>id (латиница)</label><input data-k="id" value="${this.esc(c.id)}" ${c.isNew ? '' : 'readonly'}></div>
        <div class="field" style="flex:2;"><label>Имя</label><input data-k="name" value="${this.esc(c.name)}"></div>
      </div>
      <div class="row">
        <div class="field" style="flex:1;"><label>Эмодзи</label><input data-k="emoji" value="${this.esc(c.emoji || '')}" maxlength="4"></div>
        <div class="field" style="flex:1;"><label>Тип</label><select data-k="type">${types.map(t => `<option ${c.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field" style="flex:1;"><label>Карта</label><select data-k="map">${maps}</select></div>
      </div>
      <div class="row">
        <div class="field" style="flex:1;"><label>X (0..1)</label><input data-k="x" type="number" step="0.01" min="0" max="1" value="${c.x}"></div>
        <div class="field" style="flex:1;"><label>Y (0..1)</label><input data-k="y" type="number" step="0.01" min="0" max="1" value="${c.y}"></div>
        <div class="field" style="flex:2;"><label>Спрайт (анимация из «Спрайты»)</label><input data-k="sprite" list="sprite-ids" value="${this.esc(c.sprite || '')}"><datalist id="sprite-ids">${sprites}</datalist></div>
      </div>
      <div class="field"><label>Диалог</label><textarea data-k="dialog">${this.esc(c.dialog || '')}</textarea></div>
      <div class="row">
        <button class="btn btn-save2" data-act="save">💾 Сохранить NPC</button>
        ${c.isNew ? '' : '<button class="btn btn-del" data-act="delete">Удалить файл NPC</button>'}
      </div>
      <div style="font-size:11px; color:#6f6790; margin-top:8px; line-height:1.5;">
        Позицию удобно ставить мышкой на вкладке «Карта» (инструмент NPC).<br>
        Спрайт — id из манифеста data/sprites.json: NPC будет анимированным.
      </div>`;
    this.wireForm(box, c);
  },

  renderMonsterForm(box, c) {
    const sprites = this.spriteIds().map(id => `<option value="${id}">`).join('');
    const chips = this.mapIds().map(id => `<span class="map-chip ${(c.maps || []).includes(id) ? 'on' : ''}" data-map="${id}">${id}</span>`).join('');
    const parts = (c.parts || []).map((p, i) => `
      <div class="part-row">
        <input data-part="id" data-i="${i}" value="${this.esc(p.id)}" placeholder="id предмета" style="flex:2;">
        <input data-part="chance" data-i="${i}" type="number" step="0.05" min="0" max="1" value="${p.chance}" style="flex:1;">
        <button class="btn btn-del" data-partdel="${i}">✕</button>
      </div>`).join('');
    box.innerHTML = `
      <h2>${c.emoji || '👾'} ${this.isNew ? 'Новый монстр' : 'Монстр: ' + c.name}</h2>
      <div class="row">
        <div class="field" style="flex:1;"><label>id (латиница)</label><input data-k="id" value="${this.esc(c.id)}" ${c.isNew ? '' : 'readonly'}></div>
        <div class="field" style="flex:2;"><label>Имя</label><input data-k="name" value="${this.esc(c.name)}"></div>
        <div class="field" style="flex:1;"><label>Эмодзи</label><input data-k="emoji" value="${this.esc(c.emoji || '')}" maxlength="4"></div>
        <div class="field" style="flex:1;"><label>Цвет (fallback)</label><input data-k="color" value="${this.esc(c.color || '#888888')}"></div>
      </div>
      <div class="row">
        <div class="field"><label>Уровень</label><input data-k="level" type="number" min="1" max="99" value="${c.level || 1}"></div>
        <div class="field"><label>HP</label><input data-k="hp" type="number" min="1" value="${c.hp || 50}"></div>
        <div class="field"><label>Опыт</label><input data-k="exp" type="number" min="0" value="${c.exp || 10}"></div>
        <div class="field"><label>Зеньи мин</label><input data-k="zeny0" type="number" min="0" value="${(c.zeny || [5, 15])[0]}"></div>
        <div class="field"><label>Зеньи макс</label><input data-k="zeny1" type="number" min="0" value="${(c.zeny || [5, 15])[1]}"></div>
      </div>
      <div class="row">
        <div class="field"><label>Атака</label><input data-k="atk" type="number" min="0" value="${c.atk || 5}"></div>
        <div class="field"><label>Защита</label><input data-k="def" type="number" min="0" value="${c.def || 0}"></div>
        <div class="field"><label>Скорость</label><input data-k="speed" type="number" min="0" value="${c.speed || 60}"></div>
        <div class="field"><label>Аггро (px)</label><input data-k="aggroRange" type="number" min="0" value="${c.aggroRange || 160}"></div>
        <div class="field"><label>Дист. атаки</label><input data-k="attackRange" type="number" min="0" value="${c.attackRange || 42}"></div>
      </div>
      <div class="row">
        <div class="field"><label>Кол-во на карте</label><input data-k="count" type="number" min="1" max="200" value="${c.count || 8}"></div>
        <div class="field"><label>Шанс дропа (0..1)</label><input data-k="dropChance" type="number" step="0.05" min="0" max="1" value="${c.dropChance ?? 0.2}"></div>
        <div class="field" style="display:flex; align-items:flex-end; gap:12px;">
          <label class="chk"><input type="checkbox" data-k="magic" ${c.magic ? 'checked' : ''}> маг</label>
          <label class="chk">мана <input data-k="mp" type="number" min="0" value="${c.mp || 0}" style="width:70px;"></label>
        </div>
        <div class="field" style="flex:2;"><label>Спрайт (анимация)</label><input data-k="sprite" list="sprite-ids2" value="${this.esc(c.sprite || '')}"><datalist id="sprite-ids2">${sprites}</datalist></div>
      </div>
      <div class="field"><label>Карты обитания</label><div class="map-chips" id="map-chips">${chips}</div></div>
      <div class="field"><label>Части ( дроп с шансом )</label><div id="parts-box">${parts || '<div style="color:#6f6790; font-size:12px;">нет</div>'}</div>
        <button class="btn" data-act="addpart">＋ часть</button></div>
      <div class="row">
        <button class="btn btn-save2" data-act="savemonster">💾 Сохранить монстра</button>
        ${c.isNew ? '' : '<button class="btn btn-del" data-act="deletemonster">Удалить файл монстра</button>'}
      </div>`;
    this.wireForm(box, c);
    // чипы карт
    box.querySelectorAll('.map-chip').forEach(ch => {
      ch.addEventListener('click', () => {
        const id = ch.dataset.map;
        c.maps = c.maps || [];
        const i = c.maps.indexOf(id);
        if (i >= 0) c.maps.splice(i, 1); else c.maps.push(id);
        ch.classList.toggle('on');
      });
    });
    // части
    box.querySelectorAll('[data-part]').forEach(inp => {
      inp.addEventListener('input', () => {
        const i = Number(inp.dataset.i);
        if (inp.dataset.part === 'id') c.parts[i].id = inp.value;
        else c.parts[i].chance = Number(inp.value);
      });
    });
    box.querySelectorAll('[data-partdel]').forEach(btn => {
      btn.addEventListener('click', () => { c.parts.splice(Number(btn.dataset.partdel), 1); this.renderForm(); });
    });
    const addPart = box.querySelector('[data-act="addpart"]');
    if (addPart) addPart.addEventListener('click', () => { c.parts = c.parts || []; c.parts.push({ id: 'part_' + this._newCounter++, chance: 0.5 }); this.renderForm(); });
  },

  renderSpriteForm(box, c) {
    const animRows = Object.entries(c.anims || {}).map(([name, a]) => `
      <div class="anim-row">
        <input data-anim="name" data-a="${this.esc(name)}" value="${this.esc(name)}" style="flex:1;" placeholder="имя">
        <input data-anim="frames" data-a="${this.esc(name)}" value="${(a.frames || []).join(',')}" style="flex:2;" placeholder="кадры: 0,1,2">
        <input data-anim="fps" data-a="${this.esc(name)}" type="number" step="0.5" min="0.5" max="60" value="${a.fps || 6}" style="width:60px;" title="fps">
        <label class="chk" title="повтор"><input type="checkbox" data-anim="loop" data-a="${this.esc(name)}" ${a.loop !== false ? 'checked' : ''}>⟳</label>
        <button class="btn btn-del" data-animdel="${this.esc(name)}">✕</button>
      </div>`).join('');
    const animOpts = Object.keys(c.anims || {}).map(n => `<option ${this.previewAnim === n ? 'selected' : ''}>${n}</option>`).join('');
    box.innerHTML = `
      <h2>🎨 ${this.isNew ? 'Новый спрайт' : 'Спрайт: ' + c.id}</h2>
      <div class="row">
        <div class="field" style="flex:1;"><label>id (латиница)</label><input data-k="id" value="${this.esc(c.id)}" ${c.isNew ? '' : 'readonly'}></div>
        <div class="field" style="flex:2;"><label>Лист (путь к PNG в data/sprites/)</label><input data-k="sheet" value="${this.esc(c.sheet)}"></div>
        <div class="field" style="width:90px;"><label>Кадр W</label><input data-k="frameW" type="number" min="8" max="512" value="${c.frameW || 64}"></div>
        <div class="field" style="width:90px;"><label>Кадр H</label><input data-k="frameH" type="number" min="8" max="512" value="${c.frameH || 64}"></div>
      </div>
      <div class="field">
        <label>Анимации (имя · кадры через запятую · fps · повтор)</label>
        <div id="anim-box">${animRows || '<div style="color:#6f6790; font-size:12px;">нет анимаций</div>'}</div>
        <button class="btn" data-act="addanim">＋ анимация</button>
      </div>
      <div class="row">
        <div class="field" style="flex:1;"><label>Превью-анимация</label><select id="preview-anim">${animOpts}</select></div>
        <div class="field" style="display:flex; align-items:flex-end;"><button class="btn btn-save2" data-act="savesprite">💾 Сохранить манифест</button></div>
      </div>
      <div style="font-size:11px; color:#6f6790; margin-top:8px; line-height:1.5;">
        Кадры нумеруются слева-направо по листу, затем сверху вниз.<br>
        Сохранение пишет весь манифест data/sprites.json — игра и другие вкладки подхватят его сразу.<br>
        Новые PNG кладите в папку data/sprites/ (загрузка файлов через редактор — в планах).
      </div>`;
    this.wireForm(box, c);
    // анимации
    box.querySelectorAll('[data-anim]').forEach(inp => {
      inp.addEventListener('input', () => {
        const old = inp.dataset.a;
        const a = c.anims[old];
        if (!a) return;
        const kind = inp.dataset.anim;
        if (kind === 'name') {
          const nn = inp.value.trim();
          if (nn && nn !== old) {
            c.anims[nn] = a; delete c.anims[old];
            inp.dataset.a = nn;
            this.previewAnim = nn;
            this.renderForm();
          }
        } else if (kind === 'frames') {
          a.frames = inp.value.split(',').map(s => Math.max(0, parseInt(s.trim(), 10) || 0)).filter((v, i, arr) => arr.indexOf(v) === i);
        } else if (kind === 'fps') {
          a.fps = Math.max(0.5, Math.min(60, Number(inp.value) || 6));
        } else if (kind === 'loop') {
          a.loop = inp.checked;
        }
      });
    });
    box.querySelectorAll('[data-animdel]').forEach(btn => {
      btn.addEventListener('click', () => { delete c.anims[btn.dataset.animdel]; this.previewAnim = null; this.renderForm(); });
    });
    const addA = box.querySelector('[data-act="addanim"]');
    if (addA) addA.addEventListener('click', () => {
      const name = 'anim' + this._newCounter++;
      c.anims[name] = { frames: [0], fps: 6, loop: true };
      this.previewAnim = name;
      this.renderForm();
    });
    const sel = box.querySelector('#preview-anim');
    if (sel) sel.addEventListener('change', () => { this.previewAnim = sel.value; });
  },

  // общие поля data-k
  wireForm(box, c) {
    box.querySelectorAll('[data-k]').forEach(inp => {
      inp.addEventListener('input', () => {
        const k = inp.dataset.k;
        if (k === 'zeny0') { c.zeny = c.zeny || [5, 15]; c.zeny[0] = Number(inp.value); }
        else if (k === 'zeny1') { c.zeny = c.zeny || [5, 15]; c.zeny[1] = Number(inp.value); }
        else if (k === 'magic') c.magic = inp.checked;
        else if (k === 'x' || k === 'y') c[k] = Math.max(0, Math.min(1, Number(inp.value) || 0));
        else if (['level', 'hp', 'exp', 'atk', 'def', 'speed', 'aggroRange', 'attackRange', 'count', 'frameW', 'frameH', 'mp'].includes(k)) {
          c[k] = Math.round(Number(inp.value) || 0);
        } else if (k === 'dropChance') c.dropChance = Math.max(0, Math.min(1, Number(inp.value) || 0));
        else c[k] = inp.value;
        if (k === 'emoji' || k === 'sprite' || k === 'sheet' || k === 'frameW' || k === 'frameH') this.renderListSoft();
      });
    });
    const saveBtn = box.querySelector('[data-act="save"], [data-act="savemonster"], [data-act="savesprite"]');
    if (saveBtn) saveBtn.addEventListener('click', () => this.save());
    const delBtn = box.querySelector('[data-act="delete"], [data-act="deletemonster"]');
    if (delBtn) delBtn.addEventListener('click', () => this.removeEntity());
  },

  renderListSoft() { /* лёгкое обновление подписей списка без потери фокуса формы */ },

  // ---------- Сохранение ----------
  async save() {
    const c = this.cur();
    if (!c) return;
    if (!Editor.session) return Editor.status('Сначала войдите в редакторе (справа вверху)');
    const id = String(c.id || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{2,20}$/.test(id)) return Editor.status('Некорректный id: 2-20 символов, латиница/цифры/_');
    c.id = id;

    const post = async (url, data) => {
      const res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: Editor.session.user, token: Editor.session.token, id, data }),
      });
      return res.json();
    };

    try {
      if (this.tab === 'npc') {
        const r = await post('/api/editor/save-npc', {
          name: c.name, emoji: c.emoji, map: c.map, x: c.x, y: c.y, type: c.type, dialog: c.dialog,
          ...(c.sprite ? { sprite: c.sprite } : {}),
        });
        if (!r.ok) return Editor.status('Ошибка: ' + (r.error || ''));
        // обновляем игровую копию
        if (GameData.npcs[id]) Object.assign(GameData.npcs[id], c); else GameData.npcs[id] = { ...c };
        c.isNew = false; this.isNew = false;
        Editor.status(`NPC «${c.name}» сохранён`);
      } else if (this.tab === 'monster') {
        const r = await post('/api/editor/save-monster', c);
        if (!r.ok) return Editor.status('Ошибка: ' + (r.error || ''));
        if (GameData.monsters[id]) Object.assign(GameData.monsters[id], c); else GameData.monsters[id] = { ...c };
        c.isNew = false; this.isNew = false;
        Editor.status(`Монстр «${c.name}» сохранён`);
      } else if (this.tab === 'sprite') {
        // отправляем весь манифест: существующие + текущие правки
        const manifest = {};
        for (const [sid, d] of Object.entries(Assets.defs)) manifest[sid] = d;
        manifest[id] = { sheet: c.sheet, frameW: c.frameW, frameH: c.frameH, anims: c.anims };
        const res = await fetch('/api/editor/save-sprites', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user: Editor.session.user, token: Editor.session.token, data: manifest }),
        });
        const r = await res.json();
        if (!r.ok) return Editor.status('Ошибка: ' + (r.error || ''));
        Assets.defs = manifest; // локально тоже обновляем
        c.isNew = false; this.isNew = false;
        Editor.status(`Спрайт «${id}» сохранён в манифест`);
      }
      this.items = this.getList();
      this.renderList();
      this.renderForm();
    } catch { Editor.status('Сервер недоступен'); }
  },

  async removeEntity() {
    const c = this.cur();
    if (!c || c.isNew) return;
    // Удаления файлов через API пока нет — подсказываем, как сделать вручную
    Editor.status(`Удаление файлов через редактор не поддерживается — удалите вручную: data/${this.tab === 'npc' ? 'npcs' : 'monsters'}/${c.id}.js`);
  },

  // ---------- Превью ----------
  startPreviewLoop() {
    cancelAnimationFrame(this._raf);
    const cv = document.getElementById('preview-canvas');
    const g = cv.getContext('2d');
    const strip = document.getElementById('frame-strip');
    const info = document.getElementById('preview-info');
    const loop = () => {
      this._raf = requestAnimationFrame(loop);
      if (!document.getElementById('content-view').classList.contains('active')) return;
      const t = performance.now();
      g.clearRect(0, 0, cv.width, cv.height);
      const c = this.cur();
      if (!c) return;

      if (this.tab === 'sprite') {
        this.previewAnim = this.previewAnim || Object.keys(c.anims || {})[0] || null;
        this.drawSpritePreview(g, cv, c, t, strip, info);
      } else if (this.tab === 'npc') {
        this.drawEntityPreview(g, cv, c, t, { sprite: c.sprite, emoji: c.emoji || '🙂', anim: 'idle', info });
      } else {
        this.drawEntityPreview(g, cv, c, t, { sprite: c.sprite, emoji: c.emoji || '👾', anim: 'walk', color: c.color, info });
      }
    };
    loop();
  },

  drawEntityPreview(g, cv, c, t, opts) {
    const info = document.getElementById('preview-info');
    g.save();
    g.translate(cv.width / 2, cv.height / 2);
    // тень
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.ellipse(0, 55, 40, 12, 0, 0, Math.PI * 2); g.fill();
    let drawn = false;
    if (opts.sprite && Assets.has(opts.sprite)) {
      const anim = Assets.pickAnim(opts.sprite, opts.anim) || 'idle';
      drawn = Assets.drawAnim(g, opts.sprite, anim, t, 0, 55, 110, 1);
      if (info) info.textContent = `Анимация: ${anim} (из манифеста)`;
    }
    if (!drawn && opts.sprite && this.sheetImgs[opts.sprite]) {
      drawn = true;
      g.font = '80px Segoe UI Emoji'; g.textAlign = 'center';
      g.fillText(opts.sprite, 0, 30);
    }
    if (!drawn) {
      // процедурный блоб как в игре
      const col = opts.color || '#e91e8c';
      g.fillStyle = col;
      g.beginPath(); g.ellipse(0, 20, 42, 36, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.beginPath(); g.ellipse(-14, 4, 14, 9, -0.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#222';
      g.beginPath(); g.ellipse(-12, 16, 5, 7, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(12, 16, 5, 7, 0, 0, Math.PI * 2); g.fill();
      if (info) info.textContent = opts.sprite ? `Спрайт «${opts.sprite}» не найден в манифесте — показан заглушка` : 'Без спрайта — процедурный вид';
    }
    g.restore();
  },

  drawSpritePreview(g, cv, c, t, strip, info) {
    const img = this.getSheetImage(c.sheet);
    const animName = this.previewAnim;
    const anim = animName && c.anims ? c.anims[animName] : null;
    if (info) info.textContent = anim ? `${animName}: кадры [${(anim.frames || []).join(', ')}] @ ${anim.fps} fps ${anim.loop !== false ? '⟳' : ''}` : 'Нет анимации для превью';

    if (!img || !img.complete || !img.naturalWidth) {
      g.fillStyle = '#6f6790'; g.font = '13px Segoe UI'; g.textAlign = 'center';
      g.fillText(img ? 'загрузка листа…' : 'лист не найден: ' + c.sheet, cv.width / 2, cv.height / 2);
      this.renderFrameStrip(strip, null, c, -1);
      return;
    }
    // большой кадр по центру
    if (anim && anim.frames && anim.frames.length) {
      const cols = Math.max(1, Math.floor(img.naturalWidth / (c.frameW || 64)));
      const idx = this.animFrameIndex(anim, t);
      const frame = anim.frames[idx] || 0;
      const fw = c.frameW || 64, fh = c.frameH || 64;
      const sx = (frame % cols) * fw, sy = Math.floor(frame / cols) * fh;
      const scale = Math.min(140 / fw, 140 / fh);
      g.imageSmoothingEnabled = false;
      g.drawImage(img, sx, sy, fw, fh, cv.width / 2 - fw * scale / 2, cv.height / 2 - fh * scale / 2, fw * scale, fh * scale);
      this.renderFrameStrip(strip, img, c, frame);
    } else {
      this.renderFrameStrip(strip, img, c, -1);
    }
  },

  animFrameIndex(anim, t) {
    const n = (anim.frames || []).length;
    if (n <= 1) return 0;
    const tt = t / 1000 * (anim.fps || 6);
    if (anim.loop === false) return Math.min(n - 1, Math.floor(tt));
    return ((Math.floor(tt) % n) + n) % n;
  },

  getSheetImage(path) {
    if (!path) return null;
    if (!this.sheetImgs[path]) {
      const img = new Image();
      img.src = path;
      this.sheetImgs[path] = img;
    }
    return this.sheetImgs[path];
  },

  renderFrameStrip(strip, img, c, curFrame) {
    strip.innerHTML = '';
    if (!img || !img.complete || !img.naturalWidth) return;
    const fw = c.frameW || 64, fh = c.frameH || 64;
    const cols = Math.max(1, Math.floor(img.naturalWidth / fw));
    const rows = Math.max(1, Math.floor(img.naturalHeight / fh));
    const total = Math.min(cols * rows, 32);
    for (let f = 0; f < total; f++) {
      const d = document.createElement('canvas');
      d.width = 40; d.height = 40;
      d.className = 'fr' + (f === curFrame ? ' cur' : '');
      const g = d.getContext('2d');
      g.imageSmoothingEnabled = false;
      try { g.drawImage(img, (f % cols) * fw, Math.floor(f / cols) * fh, fw, fh, 0, 0, 40, 40); } catch {}
      strip.appendChild(d);
    }
  },

  esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
};