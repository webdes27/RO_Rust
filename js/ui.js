// ============ UI: лобби, HUD, чат, окна, магазин ============
const UI = {
  chatFilters: { system: true, combat: true, loot: true, info: true, player: true },
  selectedChar: null,
  currentShop: null,
  shopTab: 'buy',
  currentNPC: null,

  // ================= ЛОББИ =================
  initLobby() {
    const session = this.loadSession();

    document.getElementById('btn-login').addEventListener('click', () => this.doLogin());
    document.getElementById('btn-register').addEventListener('click', () => this.doRegister());
    document.getElementById('btn-logout').addEventListener('click', () => this.logout());
    document.getElementById('btn-new-char').addEventListener('click', () => {
      document.getElementById('char-create').classList.toggle('hidden');
    });
    document.getElementById('btn-cancel-create').addEventListener('click', () => {
      document.getElementById('char-create').classList.add('hidden');
    });
    document.getElementById('btn-create-char').addEventListener('click', () => this.createChar());

    ['login-user', 'login-pass'].forEach(id => {
      document.getElementById(id).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.doLogin();
      });
    });

    // авто-вход по сохранённой сессии
    if (session) {
      const refresh = session.role ? Promise.resolve(session) : Net.api('/api/me', { user: session.user, token: session.token })
        .then(me => {
          if (me.ok) { session.role = me.role; this.saveSession(session); }
          return session;
        }).catch(() => session);
      refresh.then(sess => {
        Net.api('/api/chars', { user: sess.user, token: sess.token }).then(res => {
          if (res.ok) this.showCharPanel(sess, res.chars);
        }).catch(() => {});
      });
    }
  },

  loadSession() {
    try { return JSON.parse(localStorage.getItem('ro_session')); } catch { return null; }
  },

  saveSession(s) { localStorage.setItem('ro_session', JSON.stringify(s)); },
  clearSession() { localStorage.removeItem('ro_session'); },

  lobbyError(msg, second = false) {
    const el = document.getElementById(second ? 'lobby-error2' : 'lobby-error');
    el.textContent = msg;
    el.classList.remove('hidden');
  },

  async doLogin() {
    const user = document.getElementById('login-user').value.trim();
    const pass = document.getElementById('login-pass').value;
    try {
      const res = await Net.api('/api/login', { user, pass });
      if (!res.ok) return this.lobbyError(res.error);
      const session = { user: res.user, token: res.token, role: res.role || 'user' };
      this.saveSession(session);
      const charsRes = await Net.api('/api/chars', { user: session.user, token: session.token });
      this.showCharPanel(session, charsRes.chars || []);
    } catch {
      this.lobbyError('Сервер недоступен. Запустите: node server/server.js');
    }
  },

  async doRegister() {
    const user = document.getElementById('login-user').value.trim();
    const pass = document.getElementById('login-pass').value;
    try {
      const res = await Net.api('/api/register', { user, pass });
      if (!res.ok) return this.lobbyError(res.error);
      const session = { user: res.user, token: res.token, role: res.role || 'user' };
      this.saveSession(session);
      this.showCharPanel(session, []);
    } catch {
      this.lobbyError('Сервер недоступен. Запустите: node server/server.js');
    }
  },

  logout() {
    this.clearSession();
    location.reload();
  },

  showCharPanel(session, chars) {
    this.session = session;
    document.getElementById('lobby-auth').classList.add('hidden');
    document.getElementById('lobby-chars').classList.remove('hidden');
    const roleBadge = session.role === 'admin' ? ' · администратор' : '';
    document.getElementById('lobby-account').textContent = `— ${session.user}${roleBadge}`;
    this.renderCharList(chars);
  },

  renderCharList(chars) {
    const list = document.getElementById('char-list');
    list.innerHTML = '';
    if (!chars.length) {
      list.innerHTML = '<div class="char-empty">Персонажей нет. Создайте первого!</div>';
      return;
    }
    for (const c of chars) {
      const cls = CONFIG.CLASSES[c.classId] ? CONFIG.CLASSES[c.classId].name : c.classId;
      const card = document.createElement('div');
      card.className = 'char-card';
      card.innerHTML = `
        <div class="char-card-portrait">🧝</div>
        <div class="char-card-info">
          <div class="char-card-name">${c.name}</div>
          <div class="char-card-meta">${cls} · ур. ${c.level} · ${c.zeny} z</div>
          <div class="char-card-meta">${CONFIG.MAPS[c.map] ? CONFIG.MAPS[c.map].name : c.map}</div>
        </div>
        <div class="char-card-buttons">
          <button class="ro-btn btn-play">Играть</button>
          <button class="ro-btn ro-btn-alt btn-delete">Удалить</button>
        </div>`;
      card.querySelector('.btn-play').addEventListener('click', () => this.playChar(c));
      card.querySelector('.btn-delete').addEventListener('click', () => this.deleteChar(c));
      list.appendChild(card);
    }
  },

  async playChar(c) {
    try {
      const res = await Net.api('/api/char', {
        user: this.session.user, token: this.session.token,
        name: c.name, load: true,
      });
      if (!res.ok) return this.lobbyError(res.error, true);
      Main.startWorld(res.char);
    } catch {
      this.lobbyError('Сервер недоступен', true);
    }
  },

  async deleteChar(c) {
    if (!confirm(`Удалить персонажа ${c.name}? Это действие необратимо.`)) return;
    const res = await Net.api('/api/char/delete', {
      user: this.session.user, token: this.session.token, name: c.name,
    });
    if (res.ok) {
      const charsRes = await Net.api('/api/chars', { user: this.session.user, token: this.session.token });
      this.renderCharList(charsRes.chars || []);
    }
  },

  async createChar() {
    const name = document.getElementById('new-char-name').value.trim();
    const res = await Net.api('/api/char', { user: this.session.user, token: this.session.token, name });
    if (!res.ok) return this.lobbyError(res.error, true);
    document.getElementById('new-char-name').value = '';
    document.getElementById('char-create').classList.add('hidden');
    const charsRes = await Net.api('/api/chars', { user: this.session.user, token: this.session.token });
    this.renderCharList(charsRes.chars || []);
  },

  // ================= ИГРОВОЙ UI =================
  init() {
    document.getElementById('chat-window').classList.remove('hidden');
    this.loadOpts();

    // тултип для слотов экипировки; клик по занятому слоту — сразу открыть заточку
    document.querySelectorAll('.equip-slot').forEach(slot => {
      slot.addEventListener('mousemove', (e) => {
        const eq = game.player && game.player.equipment[slot.dataset.equip];
        if (eq && eq.id && ItemDB[eq.id]) this.showTooltip(this.itemTipHTML({ id: eq.id, plus: eq.plus }), e.clientX, e.clientY);
        else this.hideTooltip();
      });
      slot.addEventListener('mouseleave', () => this.hideTooltip());
      slot.addEventListener('click', () => {
        const eq = game.player && game.player.equipment[slot.dataset.equip];
        if (eq && eq.id) { this.hideTooltip(); this.openEnchant(slot.dataset.equip); }
      });
    });

    // закрытие окон
    document.querySelectorAll('.window-close').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.close).classList.add('hidden');
      });
    });

    // кнопки окон в HUD
    document.querySelectorAll('#window-buttons button[data-win]').forEach(btn => {
      btn.addEventListener('click', () => this.toggleWindow(btn.dataset.win));
    });
    this.setupSocialWindows();

    // Esc-меню: опции / помощь / сохранить и выйти
    document.getElementById('esc-options').addEventListener('click', () => {
      this.toggleEscMenu(false);
      this.toggleWindow('options-window');
    });
    document.getElementById('esc-help').addEventListener('click', () => {
      this.toggleEscMenu(false);
      this.renderHelp();
      this.showWindow('help-window');
    });
    document.getElementById('esc-save-exit').addEventListener('click', () => Main.saveAndExit());
    // клик мимо кнопок (или по затемнению) закрывает Esc-меню
    document.getElementById('esc-menu').addEventListener('click', (e) => {
      if (e.target.id === 'esc-menu') this.toggleEscMenu(false);
    });

    // авто-бот
    AutoBot.load();
    document.getElementById('btn-autobot').addEventListener('click', () => this.toggleBot());
    document.getElementById('bot-toggle').addEventListener('click', () => this.toggleBot());
    const botRadius = document.getElementById('bot-radius');
    botRadius.addEventListener('change', () => {
      AutoBot.cfg.radius = Utils.clamp(parseInt(botRadius.value) || 300, 80, 900);
      botRadius.value = AutoBot.cfg.radius;
      AutoBot.saveCfg();
    });
    document.getElementById('bot-potion').addEventListener('change', (e) => {
      AutoBot.cfg.potion = e.target.checked;
      AutoBot.saveCfg();
    });
    const botPct = document.getElementById('bot-potion-pct');
    botPct.addEventListener('change', () => {
      AutoBot.cfg.potionPct = Utils.clamp(parseInt(botPct.value) || 50, 5, 95);
      botPct.value = AutoBot.cfg.potionPct;
      AutoBot.saveCfg();
    });
    this.refreshBotWindow();

    // окно цели
    document.getElementById('tw-close').addEventListener('click', () => this.clearTarget());
    document.getElementById('tw-party-btn').addEventListener('click', () => {
      const ent = this.targetEnt;
      if (ent && ent.kind === 'player' && Net.connected) {
        Net.send({ type: 'party_invite', to: ent.key });
        this.chat(`Приглашение в группу отправлено: ${ent.name}`, 'info');
      }
    });
    document.getElementById('tw-trade-btn').addEventListener('click', () => {
      const ent = this.targetEnt;
      if (ent && ent.kind === 'player') this.openTrade(ent.key, ent.name);
    });

    // группа
    document.getElementById('party-leave').addEventListener('click', () => {
      Net.send({ type: 'party_leave' });
      game.party = null;
      document.getElementById('party-window').classList.add('hidden');
      this.chat('Вы покинули группу.', 'system');
    });

    // торговля
    document.getElementById('trade-accept').addEventListener('click', () => this.tradeAccept());
    document.getElementById('trade-cancel').addEventListener('click', () => {
      if (this.trade.active && Net.connected) Net.send({ type: 'trade_cancel', to: this.trade.partnerKey });
      this.closeTrade('Торговля отменена.');
    });
    document.getElementById('trade-my-zeny').addEventListener('change', () => this.sendTradeOffer());
    document.querySelector('#trade-window .window-close').addEventListener('click', () => {
      if (this.trade.active && Net.connected) Net.send({ type: 'trade_cancel', to: this.trade.partnerKey });
      this.closeTrade();
    });

    // перетаскивание окон за заголовок
    document.querySelectorAll('.game-window').forEach(win => {
      const title = win.querySelector('[data-drag]');
      if (!title) return;
      title.addEventListener('mousedown', (e) => {
        if (e.target.closest('button') || e.target.closest('.chat-settings-btn')) return;
        const rect = win.getBoundingClientRect();
        const offX = e.clientX - rect.left;
        const offY = e.clientY - rect.top;
        const move = (ev) => {
          win.style.left = `${ev.clientX - offX}px`;
          win.style.top = `${ev.clientY - offY}px`;
          win.style.right = 'auto';
          win.style.bottom = 'auto';
        };
        const up = () => {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
        e.preventDefault();
      });
    });

    // хотбар: клик — использовать, ПКМ — очистить, drop — приём предмета/умения
    document.querySelectorAll('.hotbar-slot').forEach((slot, i) => {
      slot.addEventListener('click', () => this.useHotbarSlot(i));
      slot.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        game.player.hotbar[i] = null;
        this.refreshHotbar();
      });
      slot.addEventListener('dragover', (e) => { e.preventDefault(); slot.classList.add('drag-over'); });
      slot.addEventListener('dragleave', () => slot.classList.remove('drag-over'));
      slot.addEventListener('drop', (e) => {
        e.preventDefault();
        slot.classList.remove('drag-over');
        try {
          const data = JSON.parse(e.dataTransfer.getData('text/plain'));
          game.player.hotbar[i] = data;
          this.refreshHotbar();
        } catch {}
      });
    });

    // слоты экипировки: клик — снять
    document.querySelectorAll('.equip-slot').forEach(slot => {
      slot.addEventListener('click', () => {
        game.player.unequipItem(slot.dataset.equip);
      });
    });

    // чат: отправка
    const chatInput = document.getElementById('chat-input');
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const text = chatInput.value.trim();
        chatInput.value = '';
        if (!text) { chatInput.blur(); return; }
        this.sendChat(text);
      }
      e.stopPropagation();
    });

    // настройки чата
    document.getElementById('chat-settings-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      document.getElementById('chat-settings').classList.toggle('hidden');
    });
    document.querySelectorAll('[data-chat-filter]').forEach(cb => {
      cb.addEventListener('change', () => {
        this.chatFilters[cb.dataset.chatFilter] = cb.checked;
        this.applyChatFilters();
      });
    });

    // магазин: табы
    document.getElementById('shop-tab-buy').addEventListener('click', () => this.setShopTab('buy'));
    document.getElementById('shop-tab-sell').addEventListener('click', () => this.setShopTab('sell'));
    this.initSellWindow();
    this.initDeleteWindow();
    this.initInventoryExtras();

    document.getElementById('respawn-btn').addEventListener('click', () => game.player.respawn());

    this.refreshAll();
  },

  // ---------- Чат ----------
  chat(text, type = 'info') {
    const box = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = `chat-line chat-${type}`;
    div.dataset.cat = type;
    div.textContent = text;
    if (!this.chatFilters[type]) div.style.display = 'none';
    box.appendChild(div);
    while (box.children.length > 60) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  },

  applyChatFilters() {
    document.querySelectorAll('#chat-messages .chat-line').forEach(div => {
      div.style.display = this.chatFilters[div.dataset.cat] ? '' : 'none';
    });
  },

  sendChat(text) {
    if (text.startsWith('/')) {
      this.handleChatCommand(text);
      return;
    }
    Net.sendChat(text);
    this.chat(`${game.player.name}: ${text}`, 'player');
  },

  handleChatCommand(cmd) {
    const parts = cmd.slice(1).split(/\s+/);
    switch (parts[0]) {
      case 'help':
        this.chat('Команды: /who — список игроков, /save — сохранить, /help — справка', 'system');
        break;
      case 'who': {
        const names = [...game.others.values()].map(o => o.name);
        this.chat(`Рядом: ${names.length ? names.join(', ') : 'никто'} (всего онлайн на карте: ${names.length + 1})`, 'system');
        break;
      }
      case 'save':
        Net.save(game.player.toSaveData());
        this.chat('Персонаж сохраняется...', 'system');
        break;
      default:
        this.chat(`Неизвестная команда: ${cmd}`, 'system');
    }
  },

  // ---------- Хотбар ----------
  useHotbarSlot(index) {
    const slot = game.player.hotbar[index];
    if (!slot) { this.chat('Слот пуст. Перетащите предмет или умение из окна.', 'info'); return; }
    if (slot.kind === 'item') game.player.useItemById(slot.id);
    else if (slot.kind === 'skill') game.player.useSkill(slot.id);
    this.refreshHotbar();
  },

  refreshHotbar() {
    const p = game.player;
    if (!p) return;
    const now = performance.now();
    document.querySelectorAll('.hotbar-slot').forEach((slot, i) => {
      const icon = slot.querySelector('.icon');
      const count = slot.querySelector('.count');
      const entry = p.hotbar[i];
      icon.textContent = '';
      count.textContent = '';
      slot.classList.remove('on-cooldown');
      const oldCd = slot.querySelector('.cd-overlay');
      if (oldCd) oldCd.remove();
      if (!entry) return;
      if (entry.kind === 'item') {
        const def = ItemDB[entry.id];
        if (def) {
          icon.textContent = def.emoji;
          const inBag = p.inventory.find(it => it.id === entry.id);
          count.textContent = inBag ? inBag.count : '';
        }
      } else if (entry.kind === 'skill') {
        const skill = CONFIG.SKILLS[entry.id];
        if (skill) {
          icon.textContent = skill.emoji;
          const remain = (p.skillCooldowns[entry.id] || 0) - now;
          if (remain > 0) {
            slot.classList.add('on-cooldown');
            // затемняющая полоса снизу + таймер в секундах
            const cd = document.createElement('span');
            cd.className = 'cd-overlay';
            const pct = Utils.clamp(remain / skill.cooldown * 100, 0, 100);
            cd.style.height = `${pct}%`;
            cd.textContent = remain >= 3000 ? Math.ceil(remain / 1000) : (remain / 1000).toFixed(1);
            slot.appendChild(cd);
          }
        }
      }
    });
  },

  // ---------- Лог/чат-сообщения из игры ----------
  log(text, type = 'info') {
    this.chat(text, type);
  },

  // ---------- Полосы ----------
  refreshBars() {
    const p = game.player;
    if (!p) return;
    document.getElementById('hp-fill').style.width = `${(p.hp / p.maxHp) * 100}%`;
    document.getElementById('hp-label').textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    document.getElementById('sp-fill').style.width = `${(p.sp / p.maxSp) * 100}%`;
    document.getElementById('sp-label').textContent = `${Math.ceil(p.sp)} / ${p.maxSp}`;

    const expPct = (p.exp / p.expToNext()) * 100;
    document.getElementById('exp-fill').style.width = `${expPct}%`;
    document.getElementById('exp-label').textContent = `${Math.floor(expPct)}%`;

    this.refreshHotbar();
  },

  refreshCharPanel() {
    const p = game.player;
    if (!p) return;
    document.getElementById('char-name').textContent = p.name;
    document.getElementById('char-job').textContent = p.classDef.name;
    document.getElementById('char-level').textContent = p.level;
  },

  // ---------- Инвентарь ----------
  refreshInventory() {
    const p = game.player;
    if (!p) return;

    // слоты экипировки ({id, plus})
    document.querySelectorAll('.equip-slot').forEach(slot => {
      const eq = p.equipment[slot.dataset.equip];
      const icon = slot.querySelector('.equip-icon');
      icon.textContent = eq && eq.id && ItemDB[eq.id] ? ItemDB[eq.id].emoji : '';
      slot.classList.toggle('filled', !!(eq && eq.id));
      let plusEl = slot.querySelector('.equip-plus');
      if (eq && eq.id && (eq.plus || 0) > 0) {
        if (!plusEl) {
          plusEl = document.createElement('span');
          plusEl.className = 'equip-plus';
          slot.appendChild(plusEl);
        }
        plusEl.textContent = `+${eq.plus}`;
      } else if (plusEl) {
        plusEl.remove();
      }
    });

    const grid = document.getElementById('inventory-grid');
    grid.innerHTML = '';
    const slots = Math.max(20, p.inventory.length);
    for (let i = 0; i < slots; i++) {
      const div = document.createElement('div');
      div.className = 'inv-slot';
      const item = p.inventory[i];
      if (item) {
        const def = ItemDB[item.id] || item;
        div.innerHTML = `${def.emoji || ''}${item.plus ? `<span class="inv-plus">+${item.plus}</span>` : ''}<span class="count">${item.count}</span>`;
        div.draggable = true;
        div.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'item', id: item.id }));
        });
        div.addEventListener('click', () => {
          if (this.trade.active) this.tradeAddItem(item.id);
          else if (this.mailAttachmentMode()) this.mailAddItem(i);
          else p.useItem(i);
        });
        // тултип
        div.addEventListener('mousemove', (e) => this.showTooltip(this.itemTipHTML(item), e.clientX, e.clientY));
        div.addEventListener('mouseleave', () => this.hideTooltip());
      }
      grid.appendChild(div);
    }
    const weight = p.inventory.reduce((s, i) => s + (i.weight || 0) * i.count, 0);
    const maxW = p.maxWeight; // базовый вес + талисманы ноши
    const wl = document.getElementById('weight-label');
    wl.textContent = `${weight.toFixed(1)} / ${maxW}`;
    const ratio = weight / maxW;
    wl.classList.toggle('weight-max', ratio >= 1);
    wl.classList.toggle('weight-heavy', ratio >= 0.6 && ratio < 1);
    wl.parentElement.title = ratio >= 1
      ? 'Перегруз! Вы не можете двигаться.'
      : ratio >= 0.6 ? 'Перегруз — вы замедляетесь.' : '';
    document.getElementById('zeny-label').textContent = p.zeny;
  },

  // ---------- Статы ----------
  refreshStatus() {
    const p = game.player;
    if (!p) return;
    document.getElementById('stat-level').textContent = p.level;
    document.getElementById('stat-class').textContent = p.classDef.name;
    const statWithBonus = (base, key) => {
      const b = Math.round(game.player.equipBonus(key));
      return `${base}${b ? ` (+${b})` : ''}`;
    };
    document.getElementById('stat-str').textContent = statWithBonus(p.str, 'str');
    document.getElementById('stat-agi').textContent = statWithBonus(p.agi, 'agi');
    document.getElementById('stat-vit').textContent = statWithBonus(p.vit, 'vit');
    document.getElementById('stat-int').textContent = statWithBonus(p.int, 'int');
    document.getElementById('stat-atk').textContent = Math.round(p.effStr * 2 + p.level + p.equipBonus('atk'));
    document.getElementById('stat-def').textContent = Math.round(p.vit + p.equipBonus('def'));
    document.getElementById('stat-exp').textContent = `${p.exp} / ${p.expToNext()}`;
    document.getElementById('stat-zeny').textContent = `${p.zeny} z`;
  },

  // ---------- Умения ----------
  refreshSkillWindow() {
    const p = game.player;
    if (!p) return;
    const list = document.getElementById('skill-list');
    list.innerHTML = '';
    for (const skill of Object.values(CONFIG.SKILLS)) {
      const unlocked = skill.unlockLevel <= p.level;
      const div = document.createElement('div');
      div.className = 'skill-row' + (unlocked ? '' : ' locked');
      div.innerHTML = `
        <span class="skill-emoji">${unlocked ? skill.emoji : '🔒'}</span>
        <span class="skill-info">
          <b>${skill.name}</b> <i>${skill.sp} SP</i>
          <small>${unlocked ? skill.desc : `Откроется на ${skill.unlockLevel} уровне`}</small>
        </span>`;
      if (unlocked) {
        div.title = 'Клик — применить; перетащите на хотбар';
        div.draggable = true;
        div.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'skill', id: skill.id }));
        });
        div.addEventListener('click', () => p.useSkill(skill.id));
      }
      list.appendChild(div);
    }
  },

  // ---------- Магазин ----------
  openShop(shopId, npcName) {
    this.currentShop = shopId;
    this.setShopTab('buy');
    document.getElementById('shop-title').textContent = CONFIG.SHOPS[shopId].name;
    document.getElementById('shop-window').classList.remove('hidden');
    this.closeNPC();
  },

  setShopTab(tab) {
    this.shopTab = tab;
    document.getElementById('shop-tab-buy').classList.toggle('active', tab === 'buy');
    document.getElementById('shop-tab-sell').classList.toggle('active', tab === 'sell');
    this.renderShop();
  },

  renderShop() {
    const p = game.player;
    if (!p || !this.currentShop) return;
    const box = document.getElementById('shop-items');
    box.innerHTML = '';
    document.getElementById('shop-zeny-label').textContent = p.zeny;

    if (this.shopTab === 'buy') {
      for (const entry of CONFIG.SHOPS[this.currentShop].items) {
        const def = ItemDB[entry.id];
        if (!def) continue;
        const row = document.createElement('div');
        row.className = 'shop-row';
        row.innerHTML = `<span class="shop-item-name">${def.emoji} ${def.name}</span><span class="shop-price">${entry.price} z</span>`;
        row.addEventListener('mousemove', (e) => this.showTooltip(this.itemTipHTML({ id: entry.id }), e.clientX, e.clientY));
        row.addEventListener('mouseleave', () => this.hideTooltip());
        const btn = document.createElement('button');
        btn.className = 'ro-btn';
        btn.textContent = 'Купить';
        btn.disabled = p.zeny < entry.price;
        btn.addEventListener('click', () => {
          if (p.zeny < entry.price) return;
          p.zeny -= entry.price;
          p.addItem({ ...def });
          this.chat(`Куплено: ${def.emoji} ${def.name} за ${entry.price} z`, 'loot');
          this.renderShop();
          this.refreshAll();
        });
        row.appendChild(btn);
        box.appendChild(row);
      }
    } else {
      if (!p.inventory.length) box.innerHTML = '<div class="char-empty">В сумке ничего нет</div>';
      for (let i = 0; i < p.inventory.length; i++) {
        const item = p.inventory[i];
        const def = ItemDB[item.id] || item;
        const price = Math.floor((def.value || 10) / 2);
        const row = document.createElement('div');
        row.className = 'shop-row';
        row.innerHTML = `<span class="shop-item-name">${def.emoji || ''} ${def.name} ×${item.count}</span><span class="shop-price">+${price} z</span>`;
        row.addEventListener('mousemove', (e) => this.showTooltip(this.itemTipHTML(item), e.clientX, e.clientY));
        row.addEventListener('mouseleave', () => this.hideTooltip());
        const btn = document.createElement('button');
        btn.className = 'ro-btn';
        btn.textContent = item.count > 1 ? 'Продать…' : 'Продать';
        btn.addEventListener('click', () => {
          if (item.count > 1) { this.openSellDialog(item.id); return; }
          p.removeItem(item.id, 1);
          p.zeny += price;
          this.chat(`Продано: ${def.name} за ${price} z`, 'loot');
          this.renderShop();
          this.refreshAll();
        });
        row.appendChild(btn);
        box.appendChild(row);
      }
    }
  },

  // ---------- Сортировка сумки и корзина ----------
  initInventoryExtras() {
    document.getElementById('inv-sort-btn').addEventListener('click', () => this.sortInventory());
    const trash = document.getElementById('inventory-trash');
    trash.addEventListener('dragover', (e) => { e.preventDefault(); trash.classList.add('trash-over'); });
    trash.addEventListener('dragleave', () => trash.classList.remove('trash-over'));
    trash.addEventListener('drop', (e) => {
      e.preventDefault();
      trash.classList.remove('trash-over');
      let data = null;
      try { data = JSON.parse(e.dataTransfer.getData('text/plain')); } catch { /* игнорируем */ }
      if (!data || data.kind !== 'item' || !game.player) return;
      const item = game.player.inventory.find(i => i.id === data.id);
      if (!item) return;
      if (item.count > 1) this.openDeleteDialog(item.id);
      else this.deleteItem(item.id, 1);
    });
  },

  sortInventory() {
    const p = game.player;
    if (!p) return;
    p.inventory.sort((a, b) => {
      const na = (ItemDB[a.id] || a).name || a.id;
      const nb = (ItemDB[b.id] || b).name || b.id;
      return na.localeCompare(nb, 'ru') || b.count - a.count;
    });
    this.refreshAll();
    this.chat('🎒 Сумка отсортирована по названию.', 'info');
  },

  deleteItem(itemId, n) {
    const p = game.player;
    const item = p.inventory.find(i => i.id === itemId);
    if (!item) return;
    const def = ItemDB[itemId] || item;
    const cnt = Utils.clamp(n, 1, item.count);
    p.removeItem(itemId, cnt);
    this.chat(`🗑️ Выброшено: ${def.name} ×${cnt}`, 'system');
    this.refreshAll();
  },

  openDeleteDialog(itemId) {
    const p = game.player;
    const item = p.inventory.find(i => i.id === itemId);
    if (!item || item.count < 2) return;
    const def = ItemDB[itemId] || item;
    this._deleteItemId = itemId;
    document.getElementById('delete-info').innerHTML =
      `${def.emoji || ''} <b>${def.name}</b> — в сумке ×${item.count}. Сколько выбросить?`;
    const inp = document.getElementById('delete-count');
    inp.max = item.count;
    inp.value = item.count;
    document.getElementById('delete-window').classList.remove('hidden');
  },

  doDelete() {
    const item = game.player.inventory.find(i => i.id === this._deleteItemId);
    if (!item) { document.getElementById('delete-window').classList.add('hidden'); return; }
    const n = Utils.clamp(parseInt(document.getElementById('delete-count').value) || 1, 1, item.count);
    this.deleteItem(item.id, n);
    document.getElementById('delete-window').classList.add('hidden');
  },

  initDeleteWindow() {
    const inp = document.getElementById('delete-count');
    const getMax = () => {
      const item = game.player && game.player.inventory.find(i => i.id === this._deleteItemId);
      return item ? item.count : 1;
    };
    document.getElementById('delete-btn-1').addEventListener('click', () => { inp.value = 1; });
    document.getElementById('delete-btn-10').addEventListener('click', () => { inp.value = Math.min(10, getMax()); });
    document.getElementById('delete-btn-half').addEventListener('click', () => { inp.value = Math.max(1, Math.floor(getMax() / 2)); });
    document.getElementById('delete-btn-max').addEventListener('click', () => { inp.value = getMax(); });
    document.getElementById('delete-confirm').addEventListener('click', () => this.doDelete());
    document.getElementById('delete-cancel').addEventListener('click', () => {
      document.getElementById('delete-window').classList.add('hidden');
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.doDelete(); });
  },

  // ---------- Продажа стопками: окно ввода количества ----------
  openSellDialog(itemId) {
    const p = game.player;
    const item = p.inventory.find(i => i.id === itemId);
    if (!item || item.count < 2) return;
    const def = ItemDB[item.id] || item;
    const price = Math.floor((def.value || 10) / 2);
    this._sellItemId = itemId;
    document.getElementById('sell-info').innerHTML =
      `${def.emoji || ''} <b>${def.name}</b> — в сумке ×${item.count}. Цена: ${price} z за шт.`;
    const inp = document.getElementById('sell-count');
    inp.max = item.count;
    inp.value = item.count;
    document.getElementById('sell-window').classList.remove('hidden');
  },

  doSell() {
    const p = game.player;
    const item = p.inventory.find(i => i.id === this._sellItemId);
    if (!item) { document.getElementById('sell-window').classList.add('hidden'); return; }
    const def = ItemDB[item.id] || item;
    const price = Math.floor((def.value || 10) / 2);
    const n = Utils.clamp(parseInt(document.getElementById('sell-count').value) || 1, 1, item.count);
    p.removeItem(item.id, n);
    p.zeny += price * n;
    this.chat(`Продано: ${def.name} ×${n} за ${price * n} z`, 'loot');
    document.getElementById('sell-window').classList.add('hidden');
    this.renderShop();
    this.refreshAll();
  },

  initSellWindow() {
    const inp = document.getElementById('sell-count');
    const getMax = () => {
      const item = game.player && game.player.inventory.find(i => i.id === this._sellItemId);
      return item ? item.count : 1;
    };
    document.getElementById('sell-btn-1').addEventListener('click', () => { inp.value = 1; });
    document.getElementById('sell-btn-10').addEventListener('click', () => { inp.value = Math.min(10, getMax()); });
    document.getElementById('sell-btn-half').addEventListener('click', () => { inp.value = Math.max(1, Math.floor(getMax() / 2)); });
    document.getElementById('sell-btn-max').addEventListener('click', () => { inp.value = getMax(); });
    document.getElementById('sell-confirm').addEventListener('click', () => this.doSell());
    document.getElementById('sell-cancel').addEventListener('click', () => {
      document.getElementById('sell-window').classList.add('hidden');
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.doSell(); });
  },

  // ---------- NPC ----------
  openNPC(npc) {
    this.currentNPC = npc;
    document.getElementById('npc-title').textContent = npc.name;
    document.getElementById('npc-avatar').textContent = npc.emoji;
    document.getElementById('npc-text').textContent = npc.dialog;
    const btns = document.getElementById('npc-buttons');
    btns.innerHTML = '';
    if (typeof Quests !== 'undefined') Quests.onTalk(npc.id);
    if (npc.type === 'shop') {
      const b = document.createElement('button');
      b.className = 'ro-btn';
      b.textContent = 'Торговать';
      b.addEventListener('click', () => this.openShop(npc.shop, npc.name));
      btns.appendChild(b);
    }
    if (npc.type === 'craft') {
      const b = document.createElement('button');
      b.className = 'ro-btn';
      b.textContent = '🔨 Крафт';
      b.addEventListener('click', () => { this.showWindow('craft-window'); this.closeNPC(); });
      btns.appendChild(b);
      const b2 = document.createElement('button');
      b2.className = 'ro-btn';
      b2.textContent = '⚒ Заточка';
      b2.addEventListener('click', () => { this.openEnchant(); this.closeNPC(); });
      btns.appendChild(b2);
    }
    if (npc.type === 'quest') {
      const b = document.createElement('button');
      b.className = 'ro-btn';
      b.textContent = '❗ Задания';
      b.addEventListener('click', () => { this.showWindow('quest-window'); this.closeNPC(); });
      btns.appendChild(b);
    }
    if (npc.type === 'heal') {
      const b = document.createElement('button');
      b.className = 'ro-btn';
      b.textContent = 'Исцелиться';
      b.addEventListener('click', () => {
        const p = game.player;
        p.hp = p.maxHp;
        p.sp = p.maxSp;
        this.chat(`${npc.name} исцелила вас полностью!`, 'system');
        this.refreshAll();
        this.closeNPC();
      });
      btns.appendChild(b);
    }
    if (npc.type === 'storage') {
      const b = document.createElement('button');
      b.className = 'ro-btn';
      b.textContent = '🏦 Открыть склад';
      b.addEventListener('click', () => this.openStorage());
      btns.appendChild(b);
    }
    if (npc.type === 'auction') {
      const b = document.createElement('button');
      b.className = 'ro-btn';
      b.textContent = '🏛 Аукцион';
      b.addEventListener('click', () => { this.openAuction(); this.closeNPC(); });
      btns.appendChild(b);
    }
    const close = document.createElement('button');
    close.className = 'ro-btn ro-btn-alt';
    close.textContent = 'Закрыть';
    close.addEventListener('click', () => this.closeNPC());
    btns.appendChild(close);
    document.getElementById('npc-window').classList.remove('hidden');
  },

  closeNPC() {
    document.getElementById('npc-window').classList.add('hidden');
    this.currentNPC = null;
  },

  // ---------- Задания ----------
  renderQuestDialog() {
    this.showWindow('quest-window');
  },

  refreshQuests() {
    const p = game.player;
    if (!p) return;
    const win = document.getElementById('quest-window');
    if (win && !win.classList.contains('hidden')) this.renderQuests();
    const btn = document.querySelector('#window-buttons button[data-win="quest-window"]');
    if (btn) {
      const active = Quests.active(p).length;
      btn.classList.toggle('has-badge', active > 0);
      btn.dataset.badge = active > 0 ? String(active) : '';
    }
  },

  renderQuests() {
    const p = game.player;
    const box = document.getElementById('quest-list');
    if (!p || !box) return;
    box.innerHTML = '';

    const active = Quests.active(p);
    const avail = Quests.available(p);
    const done = CONFIG.QUESTS.filter(q => p.quests[q.id] && p.quests[q.id].done);

    const section = (title) => {
      const h = document.createElement('div');
      h.className = 'quest-section-title';
      h.textContent = title;
      box.appendChild(h);
    };

    if (!active.length && !avail.length && !done.length) {
      box.innerHTML = '<div class="char-empty">Заданий пока нет. Поговорите с писарем Марты в Пронтере или охотником Ренцем в Пайоне.</div>';
      return;
    }

    if (active.length) {
      section(`Активные (${active.length})`);
      for (const q of active) {
        const st = p.quests[q.id];
        const row = document.createElement('div');
        row.className = 'quest-row active';
        const reward = [];
        if (q.reward.exp) reward.push(`+${q.reward.exp} опыта`);
        if (q.reward.zeny) reward.push(`+${q.reward.zeny} z`);
        if (q.reward.item) reward.push(`${ItemDB[q.reward.item]?.emoji || ''} ${ItemDB[q.reward.item]?.name || q.reward.item} x${q.reward.itemCount || 1}`);
        row.innerHTML = `
          <div class="quest-title">❗ ${q.title}</div>
          <div class="quest-desc">${q.desc}</div>
          <div class="quest-prog"><div class="quest-prog-fill" style="width:${Math.round(st.progress / q.count * 100)}%"></div><span>${st.progress}/${q.count}</span></div>
          <div class="quest-reward">Награда: ${reward.join(', ')}</div>`;
        box.appendChild(row);
      }
    }

    if (avail.length) {
      section(`Доступные (${avail.length})`);
      for (const q of avail) {
        const row = document.createElement('div');
        row.className = 'quest-row';
        row.innerHTML = `
          <div class="quest-title">📜 ${q.title}</div>
          <div class="quest-desc">${q.desc}</div>
          <div class="quest-reward">Награда: ${[q.reward.exp ? `+${q.reward.exp} опыта` : '', q.reward.zeny ? `+${q.reward.zeny} z` : '', q.reward.item ? `${ItemDB[q.reward.item]?.emoji || ''} ${ItemDB[q.reward.item]?.name} x${q.reward.itemCount || 1}` : ''].filter(Boolean).join(', ')}</div>`;
        const btn = document.createElement('button');
        btn.className = 'ro-btn quest-accept';
        btn.textContent = 'Взять';
        btn.addEventListener('click', () => Quests.accept(p, q.id));
        row.appendChild(btn);
        box.appendChild(row);
      }
    }

    if (done.length) {
      section(`Выполненные (${done.length})`);
      for (const q of done) {
        const row = document.createElement('div');
        row.className = 'quest-row done';
        row.innerHTML = `<div class="quest-title">✅ ${q.title}</div><div class="quest-desc">${q.desc}</div>`;
        box.appendChild(row);
      }
    }
  },

  // ---------- Крафт ----------
  renderCraft() {
    const p = game.player;
    const box = document.getElementById('craft-list');
    if (!p || !box) return;
    box.innerHTML = '';
    document.getElementById('craft-zeny-label').textContent = p.zeny;

    for (const r of CONFIG.RECIPES) {
      const out = ItemDB[r.out];
      if (!out) continue;
      const can = Craft.can(p, r);
      const mats = Object.entries(r.mats).map(([id, n]) => {
        const have = p.itemCount(id);
        const ok = have >= n;
        return `<span class="craft-mat ${ok ? 'ok' : 'lack'}">${ItemDB[id]?.emoji || ''}${ItemDB[id]?.name || id} ${have}/${n}</span>`;
      }).join(' ');
      const row = document.createElement('div');
      row.className = 'craft-row' + (can ? '' : ' locked');
      row.innerHTML = `
        <div class="craft-out">${out.emoji} <b>${out.name}</b>${(r.count || 1) > 1 ? ' x' + r.count : ''}</div>
        <div class="craft-mats">${mats} <span class="craft-mat ${p.zeny >= r.zeny ? 'ok' : 'lack'}">💰 ${r.zeny} z</span></div>`;
      const btn = document.createElement('button');
      btn.className = 'ro-btn';
      btn.textContent = 'Создать';
      btn.disabled = !can;
      btn.addEventListener('click', () => Craft.do(p, r));
      row.appendChild(btn);
      box.appendChild(row);
    }
  },

  showWindow(id) {
    const win = document.getElementById(id);
    win.classList.remove('hidden');
    if (id === 'quest-window') this.renderQuests();
    if (id === 'craft-window') this.renderCraft();
    if (id === 'inventory-window') { this.refreshInventory(); this.refreshStatus(); }
    if (id === 'status-window') this.refreshStatus();
    if (id === 'skill-window') this.refreshSkillWindow();
    if (id === 'shop-window') this.renderShop();
    if (id === 'bot-window') this.refreshBotInputs();
    if (id === 'options-window') this.renderOptions();
    if (id === 'enchant-window') this.renderEnchant();
    if (id === 'help-window') this.renderHelp();
    if (id === 'mail-window' && Net.connected) Net.send({ type: 'mail_list' });
    if (id === 'auction-window') this.refreshAuction();
  },

  // ---------- Прочее ----------
  refreshAll() {
    this.refreshBars();
    this.refreshCharPanel();
    this.refreshInventory();
    this.refreshStatus();
    this.refreshSkillWindow();
    if (typeof Quests !== 'undefined') this.refreshQuests();
  },

  showLevelUp(text) {
    const banner = document.getElementById('levelup-banner');
    if (text) banner.textContent = text;
    else banner.textContent = '★ УРОВЕНЬ ПОВЫШЕН! ★';
    banner.classList.remove('hidden');
    banner.style.animation = 'none';
    void banner.offsetWidth;
    banner.style.animation = '';
    setTimeout(() => banner.classList.add('hidden'), 2400);
  },

  showMapName(name) {
    const el = document.getElementById('map-name');
    el.textContent = name;
    el.classList.remove('hidden');
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    clearTimeout(this._mapNameTimer);
    this._mapNameTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  },

  showDeath() { document.getElementById('death-screen').classList.remove('hidden'); },
  hideDeath() { document.getElementById('death-screen').classList.add('hidden'); },

  toggleWindow(id) {
    const win = document.getElementById(id);
    const opening = win.classList.contains('hidden');
    win.classList.toggle('hidden');
    if (opening) this.showWindow(id);
  },

  // ================= Опции / Esc-меню / Помощь =================
  opts: { dmgText: true, shake: true, nameplates: true },

  loadOpts() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem('ro_opts') || '{}') || {}; } catch { o = {}; }
    this.opts = Object.assign({ dmgText: true, shake: true, nameplates: true }, o);
  },

  saveOpts() {
    try { localStorage.setItem('ro_opts', JSON.stringify(this.opts)); } catch { /* ignore */ }
  },

  isEscMenuOpen() {
    return !document.getElementById('esc-menu').classList.contains('hidden');
  },

  toggleEscMenu(force) {
    const lobby = document.getElementById('lobby-screen');
    if (lobby && !lobby.classList.contains('hidden')) return; // в лобби не работает
    const el = document.getElementById('esc-menu');
    const show = (force != null) ? force : el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
  },

  renderOptions() {
    const body = document.getElementById('options-body');
    const rows = [
      ['dmgText', 'Показывать числа урона'],
      ['shake', 'Тряска экрана при попаданиях'],
      ['nameplates', 'Имена и полоски HP над существами'],
    ];
    const cfg = AutoBot.cfg;
    const skillRows = Object.entries(cfg.skills).map(([id, st]) => {
      const skill = CONFIG.SKILLS[id];
      if (!skill) return '';
      return `<div class="opt-row bot-skill-row">
        <label><input type="checkbox" data-bot-skill="${id}" ${st.on ? 'checked' : ''}> ${skill.emoji} ${skill.name} (${skill.sp} SP)</label>
        <label class="opt-every">каждые <input type="number" data-bot-every="${id}" min="1" max="60" value="${st.every}"> сек</label>
      </div>`;
    }).join('');

    body.innerHTML =
      rows.map(([k, label]) =>
        `<label class="opt-row"><input type="checkbox" data-opt="${k}" ${this.opts[k] ? 'checked' : ''}> ${label}</label>`
      ).join('') +
      `<div class="window-hint">Настройки сохраняются автоматически. Фильтры чата — в настройках окна чата (⚙).</div>` +
      `<h3 class="opt-section-title">🤖 Автобой</h3>` +
      `<label class="opt-row"><input type="checkbox" data-bot="attack" ${cfg.attack ? 'checked' : ''}> Простая атака (подходить к монстру и бить)</label>` +
      `<div class="opt-row"><label>Радиус охоты, px
        <input type="number" id="opt-bot-radius" min="80" max="900" step="20" value="${cfg.radius}"></label></div>` +
      `<h4 class="opt-subtitle">Умения в авто-режиме</h4>${skillRows}` +
      `<h4 class="opt-subtitle">Зелья</h4>` +
      `<label class="opt-row"><input type="checkbox" data-bot="potion" ${cfg.potion ? 'checked' : ''}> Авто-зелья при низком HP/SP</label>` +
      `<div class="opt-row"><label>Порог зелья, % HP
        <input type="number" id="opt-bot-pct" min="5" max="95" step="5" value="${cfg.potionPct}"></label></div>` +
      `<h4 class="opt-subtitle">Автосбор ресурсов</h4>` +
      `<label class="opt-row"><input type="checkbox" data-bot="gather" ${cfg.gather ? 'checked' : ''}> Автоматически собирать ресурсы рядом</label>` +
      `<div class="opt-row opt-priority"><label><input type="radio" name="opt-bot-prio" value="mob" ${cfg.priority === 'mob' ? 'checked' : ''}> Сначала монстров</label>` +
      `<label><input type="radio" name="opt-bot-prio" value="gather" ${cfg.priority === 'gather' ? 'checked' : ''}> Сначала ресурсы (риск атаки)</label></div>` +
      `<div class="window-hint">«Сначала монстров» — бот убивает врагов рядом с ресурсом и только потом собирает. «Сначала ресурсы» — собирает сразу, даже если рядом враги.</div>`;

    body.querySelectorAll('[data-opt]').forEach(cb => {
      cb.addEventListener('change', () => {
        this.opts[cb.dataset.opt] = cb.checked;
        this.saveOpts();
      });
    });
    // --- автобой ---
    body.querySelectorAll('[data-bot]').forEach(cb => {
      cb.addEventListener('change', () => {
        cfg[cb.dataset.bot] = cb.checked;
        AutoBot.saveCfg();
        this.refreshBotInputs();
      });
    });
    body.querySelectorAll('[data-bot-skill]').forEach(cb => {
      cb.addEventListener('change', () => {
        cfg.skills[cb.dataset.skill].on = cb.checked;
        AutoBot.saveCfg();
      });
    });
    body.querySelectorAll('[data-bot-every]').forEach(inp => {
      inp.addEventListener('change', () => {
        const k = inp.dataset.botEvery;
        cfg.skills[k].every = Utils.clamp(parseInt(inp.value) || 5, 1, 60);
        inp.value = cfg.skills[k].every;
        AutoBot.saveCfg();
      });
    });
    const rad = body.querySelector('#opt-bot-radius');
    rad.addEventListener('change', () => {
      cfg.radius = Utils.clamp(parseInt(rad.value) || 300, 80, 900);
      rad.value = cfg.radius;
      AutoBot.saveCfg();
      this.refreshBotInputs();
    });
    const pct = body.querySelector('#opt-bot-pct');
    pct.addEventListener('change', () => {
      cfg.potionPct = Utils.clamp(parseInt(pct.value) || 50, 5, 95);
      pct.value = cfg.potionPct;
      AutoBot.saveCfg();
      this.refreshBotInputs();
    });
    body.querySelectorAll('input[name="opt-bot-prio"]').forEach(r => {
      r.addEventListener('change', () => {
        if (r.checked) {
          cfg.priority = r.value;
          AutoBot.saveCfg();
        }
      });
    });
  },

  renderHelp() {
    const body = document.getElementById('help-body');
    body.innerHTML = `
      <section class="help-section">
        <h3>🎮 Управление</h3>
        <div class="help-row"><span class="hk">ЛКМ по врагу</span><span class="hv">атаковать (герой сам подойдёт)</span></div>
        <div class="help-row"><span class="hk">ЛКМ по NPC</span><span class="hv">dialog, магазин, квесты</span></div>
        <div class="help-row"><span class="hk">ЛКМ по земле</span><span class="hv">идти в точку</span></div>
        <div class="help-row"><span class="hk">ЛКМ по игроку</span><span class="hv">окно: группа, торговля</span></div>
        <div class="help-row"><span class="hk"><span class="kbd">Enter</span></span><span class="hv">написать в чат</span></div>
        <div class="help-row"><span class="hk"><span class="kbd">1</span>–<span class="kbd">5</span></span><span class="hv">ячейки хотбара</span></div>
        <div class="help-row"><span class="hk"><span class="kbd">I</span> <span class="kbd">C</span> <span class="kbd">K</span> <span class="kbd">J</span> <span class="kbd">B</span></span><span class="hv">сумка · персонаж · умения · задания · крафт</span></div>
        <div class="help-row"><span class="hk"><span class="kbd">Esc</span></span><span class="hv">меню: опции, помощь, сохранение и выход</span></div>
      </section>
      <section class="help-section">
        <h3>⚔ Бой</h3>
        <div class="help-row"><span class="hv">Клик по монстру — герой подходит и бьёт. Опыт и добыча — за победу.</span></div>
        <div class="help-row"><span class="hv">Умения (кнопка ✨): удар, лечение, вихрь — тратят SP.</span></div>
        <div class="help-row"><span class="hv">🤖 Авто-охота: бот сам ищет врагов в радиусе, лечится и использует умения. Настроения — в окне бота.</span></div>
      </section>
      <section class="help-section">
        <h3>🌾 Сбор ресурсов</h3>
        <div class="help-row"><span class="hv">Клик по дереву / руде / травам — герой подойдёт и начнёт сбор.</span></div>
        <div class="help-row"><span class="hv">Если вас атаковали во время сбора — сбор прерывается.</span></div>
      </section>
      <section class="help-section">
        <h3>⚒ Заточка</h3>
        <div class="help-row"><span class="hv">Кузнец в Пронтере → «Заточка», либо кликните 📜 свиток заточки в сумке — окно откроется само. Либо кликните по слоту экипировки. Улучшает экипировку до +25.</span></div>
        <div class="help-row"><span class="hv">Свитки — по типам: «Оружие», «Доспехи» (броня, щиты, шлемы, перчатки, ботинки), «Бижутерия» (кольца, ожерелья, серьги). Талисманы точатся 💠 Кристаллом зачарования.</span></div>
        <div class="help-row"><span class="hv">Нужен подходящий свиток + зенри. Свиток расходуется при каждой попытке — и при удаче, и при провале.</span></div>
        <div class="help-row"><span class="hv">+1…+3 — всегда успех; далее шанс падает (с +4 — 95%, +5 — 80%, +6 — 60%…).</span></div>
        <div class="help-row"><span class="hv">Оружие от +3 светится: чем выше заточка, тем ярче свечение.</span></div>
        <div class="help-row"><span class="hv">При провале заточка может упасть, а с +5 есть шанс разрушить предмет.</span></div>
      </section>
      <section class="help-section">
        <h3>📜 Свитки телепорта</h3>
        <div class="help-row"><span class="hv">Используйте свиток из сумки — мгновенный перенос в центр локации (Поле, Пронтера, Пустоши).</span></div>
      </section>
      <section class="help-section">
        <h3>👥 Группа и торговля</h3>
        <div class="help-row"><span class="hv">Клик по другому игроку → пригласить в группу или начать обмен.</span></div>
      </section>`;
  },

  // ================= Заточка =================
  enchantSlot: 'weapon',

  // slot — заранее выбранный слот; item — свиток/кристалл, которым открыли окно
  openEnchant(slot, item) {
    const p = game.player;
    if (p) {
      if (slot && p.equipment[slot] && p.equipment[slot].id) {
        this.enchantSlot = slot;
      } else if (item && item.enchantFor) {
        const fit = CONFIG.EQUIP_SLOTS.filter(s =>
          CONFIG.REFORGE.scrolls[s] === item.enchantFor && p.equipment[s] && p.equipment[s].id);
        this.enchantSlot = fit[0] || CONFIG.EQUIP_SLOTS.find(s => p.equipment[s] && p.equipment[s].id) || this.enchantSlot;
      } else if (!p.equipment[this.enchantSlot] || !p.equipment[this.enchantSlot].id) {
        this.enchantSlot = CONFIG.EQUIP_SLOTS.find(s => p.equipment[s] && p.equipment[s].id) || this.enchantSlot;
      }
    }
    this.showWindow('enchant-window');
  },

  renderEnchant(result) {
    const body = document.getElementById('enchant-body');
    const p = game.player;
    if (!p || !body) return;
    const slots = CONFIG.EQUIP_SLOTS;
    const slotNames = CONFIG.EQUIP_NAMES;
    // компактная сетка слотов: иконка + текущий +N
    let grid = '';
    for (const s of slots) {
      const eq = p.equipment[s];
      const filled = !!(eq && eq.id && ItemDB[eq.id]);
      const sel = s === this.enchantSlot;
      const tip = filled ? `${ItemDB[eq.id].name} +${eq.plus || 0}` : `${slotNames[s]} — пусто`;
      grid += `<div class="ecell ${sel ? 'sel' : ''} ${filled ? 'filled' : ''}" data-slot="${s}" title="${tip}">
        <span class="ecell-icon">${filled ? ItemDB[eq.id].emoji : '▫'}</span>
        ${filled && eq.plus ? `<span class="ecell-plus">+${eq.plus}</span>` : ''}
      </div>`;
    }
    // панель деталей выбранного слота — всегда под сеткой, кнопка рядом
    const s = this.enchantSlot;
    const eq = p.equipment[s];
    let detail;
    let canAct = false;
    if (eq && eq.id && ItemDB[eq.id]) {
      const def = ItemDB[eq.id];
      const plus = eq.plus || 0;
      const req = Reforge.requiredItem(s);
      const maxed = plus >= Reforge.maxPlus();
      const chance = Math.round(Reforge.chance(plus) * 100);
      const cost = Reforge.cost(plus);
      const have = req ? p.itemCount(req.id) : 0;
      canAct = !maxed && have > 0 && p.zeny >= cost;
      detail = `
        <div class="enc-detail">
          <div class="enc-d-name">${def.emoji} ${def.name} <span class="ei-plus">+${plus}</span></div>
          ${maxed
            ? '<div class="enc-d-line ok-line">Достигнута максимальная заточка</div>'
            : `<div class="enc-d-line">Шанс на <b>+${plus + 1}</b>: <b>${chance}%</b> · Цена: <b>${cost} z</b></div>
               <div class="enc-d-line ${have > 0 ? '' : 'no-req'}">${req ? `${req.def.emoji} ${req.def.name}: <b>${have}</b>` : '—'}${have > 0 ? '' : ' — купите у торговца'}</div>`}
        </div>`;
    } else {
      detail = `
        <div class="enc-detail">
          <div class="enc-d-name">${slotNames[s]} — пусто</div>
          <div class="enc-d-line">Сначала экипируйте предмет в этот слот</div>
        </div>`;
    }
    let resultHtml = '';
    if (result) {
      const cls = result.result === 'up' ? 'ok' : result.result === 'destroy' ? 'destroy' : 'fail';
      const txt = {
        up: `✨ Заточка удалась! ${result.name} теперь +${result.plus}.`,
        destroy: `💥 Предмет «${result.name}» разрушился!`,
        down: `💔 Заточка не удалась: «${result.name}» упал с +${result.from} до +${result.plus}.`,
      }[result.result];
      resultHtml = `<div class="enchant-result ${cls}">${txt}</div>`;
    }
    body.innerHTML = `
      <div class="enc-grid">${grid}</div>
      ${detail}
      <div class="enchant-buttons">
        <button class="ro-btn" id="enchant-go" ${canAct ? '' : 'disabled'}>⚒ Заточить</button>
      </div>
      ${resultHtml}`;
    body.querySelectorAll('.ecell').forEach(cell => {
      cell.addEventListener('click', () => { this.enchantSlot = cell.dataset.slot; this.renderEnchant(); });
    });
    const go = document.getElementById('enchant-go');
    if (go) go.addEventListener('click', () => this.doEnchant());
  },

  doEnchant() {
    const p = game.player;
    const res = Reforge.attempt(p, this.enchantSlot);
    if (!res.ok) { this.chat(res.error, 'info'); return; }
    const slotNames = CONFIG.EQUIP_NAMES;
    if (res.result === 'up') {
      this.chat(`${res.emoji} ${res.name} теперь +${res.plus}!`, 'info');
      UI.log(`Заточка удалась: ${slotNames[this.enchantSlot]} → +${res.plus}`, 'info');
    } else if (res.result === 'destroy') {
      this.chat(`💥 ${res.name} разрушился при заточке!`, 'system');
      UI.log(`Заточка провалена: ${res.name} разрушен!`, 'combat');
    } else {
      this.chat(`Заточка не удалась: ${res.name} упал до +${res.plus}.`, 'system');
      UI.log(`Заточка провалена: +${res.from} → +${res.plus}`, 'combat');
    }
    this.renderEnchant(res);
    this.refreshAll();
  },

  // ================= Тултипы =================
  showTooltip(html, x, y) {
    const tt = document.getElementById('tooltip');
    if (!tt) return;
    tt.innerHTML = html;
    tt.classList.remove('hidden');
    this.moveTooltip(x, y);
  },

  moveTooltip(x, y) {
    const tt = document.getElementById('tooltip');
    if (!tt || tt.classList.contains('hidden')) return;
    const pad = 16;
    const r = tt.getBoundingClientRect();
    let px = x + pad, py = y + pad;
    if (px + r.width > window.innerWidth - 8) px = x - r.width - pad;
    if (py + r.height > window.innerHeight - 8) py = y - r.height - pad;
    tt.style.left = Math.max(4, px) + 'px';
    tt.style.top = Math.max(4, py) + 'px';
  },

  hideTooltip() {
    const tt = document.getElementById('tooltip');
    if (tt) tt.classList.add('hidden');
  },

  itemTipHTML(item) {
    const def = ItemDB[item.id] || item;
    const plus = item.plus || 0;
    const statNames = { atk: 'Атака', def: 'Защита', hp: 'HP', sp: 'SP', agi: 'Ловкость', str: 'Сила', vit: 'Витализ', int: 'Интеллект', weightBonus: 'Вместимость сумки', speedPct: 'Скорость, %' };
    const slotNames = Object.assign({ weapon: 'Оружие', armor: 'Броня' }, typeof CONFIG !== 'undefined' && CONFIG.EQUIP_NAMES ? CONFIG.EQUIP_NAMES : {});
    const lines = [];
    for (const [k, v] of Object.entries(def)) {
      if (typeof v === 'number' && statNames[k]) {
        const val = plus > 0 ? Reforge.statValue(v, plus) : v;
        const bonus = (plus > 0 && val !== v) ? ` <span class="tt-plus">(база ${v})</span>` : '';
        lines.push(`<div class="tt-stat">${statNames[k]}: <span class="tt-value">+${val}</span>${bonus}</div>`);
      }
    }
    if (def.heal) lines.push(`<div class="tt-stat">Восстанавливает <span class="tt-value">${def.heal} HP</span></div>`);
    if (def.sp) lines.push(`<div class="tt-stat">Восстанавливает <span class="tt-value">${def.sp} SP</span></div>`);
    if (def.buff === 'exp') lines.push(`<div class="tt-stat">Удваивает получаемый опыт</div>`);
    if (def.teleport) {
      const mapName = CONFIG.MAPS[def.teleport] ? CONFIG.MAPS[def.teleport].name : def.teleport;
      lines.push(`<div class="tt-stat">Телепортирует в: <span class="tt-value">${mapName}</span> (центр)</div>`);
    }
    if (def.slot) lines.push(`<div class="tt-stat">Слот: <span class="tt-value">${slotNames[def.slot] || def.slot}</span></div>`);
    const type = def.slot ? 'Снаряжение'
      : (def.heal || def.sp || def.buff || def.teleport) ? 'Расходник'
      : 'Материал';
    const hint = def.slot ? 'Клик — экипировать' : (def.heal || def.sp || def.buff || def.teleport) ? 'Клик — использовать' : 'Перетащите на хотбар';
    return `
      <div class="tt-name">${def.emoji || ''} ${def.name}${plus > 0 ? ` <span class="tt-plus">+${plus}</span>` : ''}</div>
      <div class="tt-type">${type} · ${def.value || 0} z</div>
      ${lines.join('')}
      ${def.desc ? `<div class="tt-desc">${def.desc}</div>` : ''}
      <div class="tt-hint">${hint}</div>`;
  },

  // ================= Окно цели =================
  targetEnt: null,

  setTarget(ent) {
    this.targetEnt = ent;
    document.getElementById('target-window').classList.remove('hidden');
    const isPlayer = ent.kind === 'player';
    document.getElementById('tw-player-actions').classList.toggle('hidden', !isPlayer);
    this.updateTargetWindow();
  },

  // закрыть окно цели (цель атаки при этом НЕ сбрасывается)
  clearTarget() {
    this.targetEnt = null;
    const win = document.getElementById('target-window');
    if (win) win.classList.add('hidden');
  },

  updateTargetWindow() {
    const win = document.getElementById('target-window');
    if (!win || win.classList.contains('hidden')) return;
    let ent = this.targetEnt;
    if (!ent) { this.clearTarget(); return; }

    if (ent.kind === 'player') {
      const o = game.others.get(ent.key);
      if (!o) { this.clearTarget(); return; }
      this.targetEnt = ent = o;
      document.getElementById('tw-name').textContent = o.name;
      document.getElementById('tw-level').textContent = `ур. ${o.level}`;
      const maxHp = o.maxHp || (60 + o.level * 25);
      const hp = o.hp != null ? o.hp : maxHp;
      document.getElementById('tw-hp-fill').style.width = `${Utils.clamp(hp / maxHp * 100, 0, 100)}%`;
      document.getElementById('tw-hp-label').textContent = `${Math.ceil(hp)} / ${maxHp}`;
      const spWrap = document.getElementById('tw-sp-wrap');
      if (o.maxSp) {
        spWrap.classList.remove('hidden');
        const sp = o.sp != null ? o.sp : 0;
        document.getElementById('tw-sp-fill').style.width = `${Utils.clamp(sp / o.maxSp * 100, 0, 100)}%`;
        document.getElementById('tw-sp-label').textContent = `Мана ${Math.ceil(sp)} / ${o.maxSp}`;
      } else {
        spWrap.classList.add('hidden');
      }
      const pw = document.getElementById('party-window');
      if (pw && !pw.classList.contains('hidden')) this.renderParty();
      return;
    }

    // монстр
    const def = ent.def;
    document.getElementById('tw-name').textContent = def ? def.name : '???';
    document.getElementById('tw-level').textContent = `ур. ${def ? def.level : '?'}`;
    const maxHp = ent.maxHp || 1;
    document.getElementById('tw-hp-fill').style.width = `${Utils.clamp(ent.hp / maxHp * 100, 0, 100)}%`;
    document.getElementById('tw-hp-label').textContent = `${Math.max(0, Math.ceil(ent.hp))} / ${maxHp}`;
    const spWrap = document.getElementById('tw-sp-wrap');
    if (def && def.magic && ent.maxSp) {
      spWrap.classList.remove('hidden');
      document.getElementById('tw-sp-fill').style.width = `${Utils.clamp(ent.sp / ent.maxSp * 100, 0, 100)}%`;
      document.getElementById('tw-sp-label').textContent = `Мана ${Math.ceil(ent.sp)} / ${ent.maxSp}`;
    } else {
      spWrap.classList.add('hidden');
    }
  },

  // ================= Авто-бот =================
  toggleBot() {
    AutoBot.toggle();
  },

  refreshBotInputs() {
    document.getElementById('bot-radius').value = AutoBot.cfg.radius;
    document.getElementById('bot-potion').checked = AutoBot.cfg.potion;
    document.getElementById('bot-potion-pct').value = AutoBot.cfg.potionPct;
    this.renderBotSkills();
  },

  renderBotSkills() {
    const box = document.getElementById('bot-skill-list');
    if (!box) return;
    box.innerHTML = '';
    for (const [id, st] of Object.entries(AutoBot.cfg.skills)) {
      const skill = CONFIG.SKILLS[id];
      if (!skill) continue;
      const row = document.createElement('div');
      row.className = 'bot-skill-row';
      row.innerHTML = `
        <label><input type="checkbox" data-skill="${id}" ${st.on ? 'checked' : ''}> ${skill.emoji} ${skill.name}</label>
        <span class="mp-cost">${skill.sp} SP</span>
        <input type="number" data-every="${id}" min="1" max="60" value="${st.every}" title="Интервал, сек">`;
      box.appendChild(row);
    }
    box.querySelectorAll('input[data-skill]').forEach(cb => {
      cb.addEventListener('change', () => {
        AutoBot.cfg.skills[cb.dataset.skill].on = cb.checked;
        AutoBot.saveCfg();
      });
    });
    box.querySelectorAll('input[data-every]').forEach(inp => {
      inp.addEventListener('change', () => {
        const k = inp.dataset.every;
        AutoBot.cfg.skills[k].every = Utils.clamp(parseInt(inp.value) || 5, 1, 60);
        inp.value = AutoBot.cfg.skills[k].every;
        AutoBot.saveCfg();
      });
    });
  },

  refreshBotWindow() {
    const st = document.getElementById('bot-status');
    const btn = document.getElementById('bot-toggle');
    const hudBtn = document.getElementById('btn-autobot');
    if (!st) return;
    const on = AutoBot.enabled;
    st.textContent = on ? 'охотится' : 'выключен';
    st.className = 'bot-status ' + (on ? 'on' : 'off');
    if (btn) btn.textContent = on ? 'Остановить' : 'Включить';
    if (hudBtn) hudBtn.style.filter = on ? 'drop-shadow(0 0 6px #7dff9c)' : '';
  },

  // ================= Группа =================
  _confirm(text, cb) {
    const win = document.getElementById('confirm-window');
    document.getElementById('confirm-text').textContent = text;
    win.classList.remove('hidden');
    const yes = document.getElementById('confirm-yes');
    const no = document.getElementById('confirm-no');
    const done = (v) => {
      win.classList.add('hidden');
      yes.removeEventListener('click', onY);
      no.removeEventListener('click', onN);
      cb(v);
    };
    const onY = () => done(true);
    const onN = () => done(false);
    yes.addEventListener('click', onY);
    no.addEventListener('click', onN);
  },

  onPartyInvite(msg) {
    this.chat(`🤝 Игрок ${msg.fromName} предлагает вам вступить в группу!`, 'info');
    this._confirm(`Игрок ${msg.fromName} (ур. ${msg.level}) приглашает вас в группу для совместной охоты и заданий. Принять?`, (yes) => {
      Net.send({ type: 'party_reply', inviter: msg.from, accept: yes });
      if (yes) this.chat('Приглашение принято.', 'system');
    });
  },

  onPartyInfo(msg) {
    game.party = { id: msg.id, members: msg.members, leader: msg.leader, dropPriority: msg.dropPriority, max: msg.max || 7 };
    this.renderParty();
    document.getElementById('party-window').classList.remove('hidden');
    const names = msg.members.map(m => (m.key === msg.leader ? '👑' + m.name : m.name)).join(', ');
    this.chat(`🤝 Группа: ${names}`, 'system');
  },

  renderParty() {
    const box = document.getElementById('party-members');
    if (!box || !game.party) return;
    const me = Net.selfKey;
    const isLeader = game.party.leader === me;
    // счётчик участников
    const cnt = document.getElementById('party-count');
    if (cnt) cnt.textContent = `${game.party.members.length} / ${game.party.max || 7}`;
    // панель настроек видна только лидеру
    const setPanel = document.getElementById('party-settings');
    if (setPanel) {
      setPanel.classList.toggle('hidden', !isLeader);
      if (isLeader) {
        const radio = document.querySelector(`input[name="party-drop"][value="${game.party.dropPriority || 'random'}"]`);
        if (radio) radio.checked = true;
        // список для передачи лидерства
        const sel = document.getElementById('party-transfer-select');
        if (sel) {
          sel.innerHTML = '';
          for (const m of game.party.members) {
            if (m.key === me) continue;
            const opt = document.createElement('option');
            opt.value = m.key;
            opt.textContent = m.name;
            sel.appendChild(opt);
          }
          sel.disabled = game.party.members.length < 2;
        }
      }
    }
    box.innerHTML = '';
    for (const m of game.party.members) {
      const isSelf = m.key === me;
      const isLead = m.key === game.party.leader;
      const o = game.others.get(m.key);
      const hpTxt = o && o.hp != null && o.maxHp ? `❤️ ${Math.ceil(o.hp)}/${o.maxHp}` : '';
      const row = document.createElement('div');
      row.className = 'party-member' + (isLead ? ' leader' : '');
      row.innerHTML = `<span class="pm-name">${isLead ? '👑 ' : ''}${m.name}${isSelf ? ' (вы)' : ''}</span><span class="pm-hp">${hpTxt}</span>`;
      box.appendChild(row);
    }
  },

  onPartyBump(msg) {
    if (msg.bump) Quests.bump(game.player, msg.bump.type, msg.bump.target, msg.bump.n, true);
  },

  // ================= Торговля =================
  trade: {
    active: false, partnerKey: null, partnerName: null,
    myItems: [], myZeny: 0, theirItems: [], theirZeny: 0,
    myAccept: false, theirAccept: false,
  },

  openTrade(key, name) {
    if (!Net.connected || this.trade.active) return;
    const t = this.trade;
    t.active = true; t.partnerKey = key; t.partnerName = name;
    t.myItems = []; t.myZeny = 0; t.theirItems = []; t.theirZeny = 0;
    t.myAccept = false; t.theirAccept = false;
    document.getElementById('trade-partner').textContent = name;
    document.getElementById('trade-my-zeny').value = 0;
    document.getElementById('trade-window').classList.remove('hidden');
    this.refreshTrade();
    Net.send({ type: 'trade_open', to: key });
    this.chat(`⚖️ Торговля с ${name}. Кликайте по предметам в сумке.`, 'info');
  },

  closeTrade(reason) {
    this.trade.active = false;
    document.getElementById('trade-window').classList.add('hidden');
    if (reason) this.chat(reason, 'info');
  },

  tradeAddItem(id) {
    const t = this.trade;
    if (!t.active) return;
    const p = game.player;
    const inOffer = t.myItems.reduce((s, i) => s + (i.id === id ? i.count : 0), 0);
    const have = p.itemCount(id);
    if (inOffer >= have) { this.chat(`Больше нет: ${ItemDB[id] ? ItemDB[id].name : id}`, 'info'); return; }
    const ex = t.myItems.find(i => i.id === id);
    if (ex) ex.count++;
    else t.myItems.push({ id, count: 1, name: ItemDB[id].name, emoji: ItemDB[id].emoji });
    t.myAccept = false;
    this.sendTradeOffer();
  },

  tradeRemoveItem(id) {
    const t = this.trade;
    const i = t.myItems.findIndex(x => x.id === id);
    if (i < 0) return;
    t.myItems[i].count--;
    if (t.myItems[i].count <= 0) t.myItems.splice(i, 1);
    t.myAccept = false;
    this.sendTradeOffer();
  },

  sendTradeOffer() {
    const t = this.trade;
    if (!t.active) return;
    const want = parseInt(document.getElementById('trade-my-zeny').value) || 0;
    t.myZeny = Utils.clamp(want, 0, game.player.zeny);
    document.getElementById('trade-my-zeny').value = t.myZeny;
    Net.send({
      type: 'trade_offer', to: t.partnerKey,
      items: t.myItems.map(i => ({ id: i.id, count: i.count })),
      zeny: t.myZeny,
    });
    this.refreshTrade();
  },

  onTradeMsg(msg) {
    const t = this.trade;
    switch (msg.type) {
      case 'trade_open':
        if (!t.active) this.openTrade(msg.from, msg.fromName);
        else this.sendTradeOffer(); // уже в торговле — синхронизируем предложение
        break;
      case 'trade_offer':
        if (!t.active || msg.from !== t.partnerKey) return;
        t.theirItems = (msg.items || []).map(i => ({ ...ItemDB[i.id], count: i.count })).filter(i => i.id);
        t.theirZeny = msg.zeny || 0;
        t.theirAccept = false; t.myAccept = false;
        this.refreshTrade();
        break;
      case 'trade_accept':
        if (!t.active || msg.from !== t.partnerKey) return;
        t.theirAccept = true;
        if (t.myAccept) this.completeTrade();
        else this.refreshTrade();
        break;
      case 'trade_cancel':
        if (!t.active) return;
        this.closeTrade(`${t.partnerName} отменил(а) торговлю.`);
        break;
    }
  },

  tradeAccept() {
    const t = this.trade;
    if (!t.active) return;
    t.myAccept = true;
    Net.send({ type: 'trade_accept', to: t.partnerKey });
    if (t.theirAccept) this.completeTrade();
    else this.refreshTrade();
  },

  completeTrade() {
    const t = this.trade;
    const p = game.player;
    for (const i of t.myItems) p.removeItem(i.id, i.count);
    p.zeny -= t.myZeny;
    for (const i of t.theirItems) if (ItemDB[i.id]) p.addItems({ ...ItemDB[i.id] }, i.count);
    p.zeny += t.theirZeny;
    this.chat(`⚖️ Торговля с ${t.partnerName} завершена.`, 'system');
    this.closeTrade();
    this.refreshAll();
    Net.save(p.toSaveData());
  },

  refreshTrade(status) {
    const t = this.trade;
    const myBox = document.getElementById('trade-my-list');
    const theirBox = document.getElementById('trade-their-list');
    if (!myBox) return;
    myBox.innerHTML = t.myItems.length
      ? t.myItems.map(i => `<div class="trade-item">${i.emoji} ${i.name} <span class="ti-count">x${i.count}</span><button class="ti-remove" data-id="${i.id}">✕</button></div>`).join('')
      : '<div class="char-empty">Пусто</div>';
    theirBox.innerHTML = t.theirItems.length
      ? t.theirItems.map(i => `<div class="trade-item">${i.emoji} ${i.name} <span class="ti-count">x${i.count}</span></div>`).join('')
      : '<div class="char-empty">Пусто</div>';
    myBox.querySelectorAll('.ti-remove').forEach(b => {
      b.addEventListener('click', () => this.tradeRemoveItem(b.dataset.id));
    });
    document.getElementById('trade-their-zeny').textContent = t.theirZeny;
    const st = document.getElementById('trade-status');
    if (st) {
      st.textContent = status || (
        t.myAccept && t.theirAccept ? 'Обмен завершён!' :
        t.myAccept ? 'Вы приняли — ждём подтверждения партнёра…' :
        t.theirAccept ? `${t.partnerName} принял(а) — подтвердите вашу часть.` :
        'Кликайте по предметам в сумке, чтобы добавить их в предложение.'
      );
    }
    const acc = document.getElementById('trade-accept');
    if (acc) acc.textContent = t.myAccept ? '⏳ Принято' : '✅ Принять';
  },

  // Миникарта
  drawMinimap() {
    const canvas = document.getElementById('minimap');
    const g = canvas.getContext('2d');
    const map = game.map;
    const scale = canvas.width / map.w;

    g.fillStyle = '#15101f';
    g.fillRect(0, 0, canvas.width, canvas.height);

    for (let ty = 0; ty < map.h; ty++) {
      for (let tx = 0; tx < map.w; tx++) {
        const t = map.tileAt(tx, ty);
        let c = null;
        switch (t) {
          case TILE.WATER: c = '#1d5380'; break;
          case TILE.TREE: c = '#274d22'; break;
          case TILE.ROCK: c = '#5a5d62'; break;
          case TILE.PATH: c = '#8a7448'; break;
          case TILE.SAND: c = '#d8b56a'; break;
          case TILE.CACTUS: c = '#7a9a4a'; break;
          case TILE.ROAD: c = '#8f8a80'; break;
          case TILE.WALL: c = '#9c6b4a'; break;
          case TILE.DOOR: c = '#5d4037'; break;
          case TILE.FOUNTAIN: c = '#3fa7d6'; break;
          default: c = '#3e6b36';
        }
        g.fillStyle = c;
        g.fillRect(tx * scale, ty * scale, scale + 0.5, scale + 0.5);
      }
    }

    // порталы
    g.fillStyle = '#8cd8ff';
    for (const p of map.portals) {
      g.fillRect(p.tx * scale - 1.5, p.ty * scale - 1.5, 4, 4);
    }

    // монстры
    g.fillStyle = '#ff6b5e';
    for (const m of game.monsters) {
      if (m.dead) continue;
      const t = map.worldToTile(m.x, m.y);
      g.fillRect(t.tx * scale - 1, t.ty * scale - 1, 3, 3);
    }

    // другие игроки
    g.fillStyle = '#8fd4ff';
    for (const o of game.others.values()) {
      const t = map.worldToTile(o.x, o.y);
      g.fillRect(t.tx * scale - 2, t.ty * scale - 2, 4, 4);
    }

    // игрок
    const pt = map.worldToTile(game.player.x, game.player.y);
    g.fillStyle = '#ffe27a';
    g.fillRect(pt.tx * scale - 2, pt.ty * scale - 2, 5, 5);

    // координаты и игровое время (обновляются вместе с миникартой)
    const p = game.player;
    document.getElementById('minimap-coords').textContent =
      `X: ${Math.round(p.x)} · Y: ${Math.round(p.y)}`;
    const h = game.gm % 24;
    const hh = String(Math.floor(h)).padStart(2, '0');
    const mm = String(Math.floor((h % 1) * 60)).padStart(2, '0');
    let phase;
    if (h >= 7 && h < 19) phase = '☀️';        // день
    else if (h >= 19 && h < 21) phase = '🌆';  // закат
    else if (h >= 5 && h < 7) phase = '🌅';    // рассвет
    else phase = '🌙';                          // ночь
    document.getElementById('minimap-time').textContent = `${phase} ${hh}:${mm}`;
  },

  // ================= Звук =================
  _actx: null,
  mailSound() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = this._actx || (this._actx = new AC());
      const t0 = ctx.currentTime;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(880, t0);
      o.frequency.setValueAtTime(1174, t0 + 0.13);
      g.gain.setValueAtTime(0.09, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4);
      o.connect(g); g.connect(ctx.destination);
      o.start(t0); o.stop(t0 + 0.42);
    } catch { /* звук не критичен */ }
  },

  // ================= Группа: настройки =================
  wirePartySettings() {
    const btn = document.getElementById('party-settings-btn');
    if (btn) btn.addEventListener('click', () => {
      const panel = document.getElementById('party-settings');
      if (!game.party) return;
      if (game.party.leader !== Net.selfKey) { this.chat('Настройки группы доступны только лидеру.', 'info'); return; }
      panel.classList.toggle('hidden');
    });
    document.querySelectorAll('input[name="party-drop"]').forEach(r => {
      r.addEventListener('change', () => {
        if (!r.checked || !game.party) return;
        Net.send({ type: 'party_settings', dropPriority: r.value });
        this.chat('Приоритет дропа обновлён.', 'system');
      });
    });
    const tb = document.getElementById('party-transfer-btn');
    if (tb) tb.addEventListener('click', () => {
      const sel = document.getElementById('party-transfer-select');
      if (!sel.value) { this.chat('Выберите, кому передать лидерство.', 'info'); return; }
      Net.send({ type: 'party_transfer', to: sel.value });
      this.chat('Передача лидерства отправлена.', 'system');
    });
  },

  // ================= Склад =================
  storageItems: [],
  openStorage() {
    if (!Net.connected) { this.chat('Склад доступен только онлайн.', 'info'); return; }
    Net.saveNow();
    Net.send({ type: 'storage_open' });
    this.showWindow('storage-window');
    this.closeNPC();
    this.renderStorage();
  },

  onStorageData(msg) {
    this.storageItems = msg.items || [];
    this._storageFee = msg.fee || 10;
    this.renderStorage();
  },

  renderStorage() {
    const win = document.getElementById('storage-window');
    if (!win || win.classList.contains('hidden')) return;
    const p = game.player;
    const hint = document.getElementById('storage-hint');
    if (hint) hint.textContent = `Вклад: ${this._storageFee || 10} zеньи за предмет. Снятие — бесплатно. Зеньи: ${p ? p.zeny : 0}`;
    const invBox = document.getElementById('storage-inv');
    const stBox = document.getElementById('storage-list');
    invBox.innerHTML = '';
    stBox.innerHTML = '';
    // сумка -> клик = вклад
    (p ? p.inventory : []).forEach((it, i) => {
      const def = ItemDB[it.id] || it;
      const row = document.createElement('div');
      row.className = 'trade-item';
      row.title = `Вложить за ${(this._storageFee || 10) * it.count} z`;
      row.innerHTML = `<span>${def.emoji} ${def.name}${it.plus ? ` +${it.plus}` : ''}</span><span>×${it.count}</span>`;
      row.addEventListener('click', () => {
        Net.saveNow();
        Net.send({ type: 'storage_deposit', index: i });
      });
      invBox.appendChild(row);
    });
    // склад -> клик = снятие
    this.storageItems.forEach((it, i) => {
      const def = ItemDB[it.id] || it;
      const row = document.createElement('div');
      row.className = 'trade-item';
      row.title = 'Забрать (бесплатно)';
      row.innerHTML = `<span>${def.emoji} ${def.name}${it.plus ? ` +${it.plus}` : ''}</span><span>×${it.count}</span>`;
      row.addEventListener('click', () => {
        Net.saveNow();
        Net.send({ type: 'storage_take', index: i });
      });
      stBox.appendChild(row);
    });
    if (!this.storageItems.length) stBox.innerHTML = '<div class="trade-empty">Склад пуст.</div>';
    if (!(p && p.inventory.length)) invBox.innerHTML = '<div class="trade-empty">Сумка пуста.</div>';
  },

  onStorageAck(msg) {
    if (!msg.ok) { this.chat(msg.error || 'Ошибка склада.', 'info'); return; }
    this.storageItems = msg.items || [];
    if (game.player) game.player.zeny = msg.zeny;
    this.renderStorage();
    this.refreshInventory();
    this.refreshStatus();
  },

  // ================= Почта =================
  mailCompose: [], // [{id, plus, count}]
  mailData: [],

  mailAttachmentMode() {
    const win = document.getElementById('mail-window');
    const send = document.getElementById('mail-send');
    return !!(Net.connected && win && !win.classList.contains('hidden') && send && !send.classList.contains('hidden'));
  },

  onMailBadge(msg) {
    const btn = document.getElementById('btn-mail');
    if (!btn) return;
    const n = msg.n || 0;
    btn.classList.toggle('has-badge', n > 0);
    btn.dataset.badge = n > 0 ? String(n) : '';
    if (msg.notify) {
      this.mailSound();
      this.chat('✉️ Новое письмо!', 'info');
    }
  },

  onMailData(msg) {
    this.mailData = msg.mails || [];
    this.onMailBadge({ n: msg.unread || 0 });
    this.renderMailInbox();
  },

  renderMailInbox() {
    const win = document.getElementById('mail-window');
    if (!win || win.classList.contains('hidden')) return;
    const box = document.getElementById('mail-list');
    if (!box) return;
    box.innerHTML = '';
    if (!this.mailData.length) {
      box.innerHTML = '<div class="char-empty">Писем нет.</div>';
      return;
    }
    for (const m of this.mailData.slice().reverse()) {
      const row = document.createElement('div');
      row.className = 'mail-row' + (m.read ? '' : ' unread');
      const items = (m.items || []).map(it => {
        const def = ItemDB[it.id] || it;
        return `${def.emoji || ''} ${def.name || it.id}${(it.count || 1) > 1 ? ' ×' + it.count : ''}`;
      }).join(', ');
      const date = new Date(m.t);
      const ds = `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      row.innerHTML = `
        <div class="mail-head"><b>${m.from}</b> <span class="mail-date">${ds}</span>${m.read ? '' : ' <span class="mail-new">NEW</span>'}</div>
        ${m.text ? `<div class="mail-text">${this.esc(m.text)}</div>` : ''}
        ${items ? `<div class="mail-items">📦 ${items}</div>` : ''}
        ${m.zeny ? `<div class="mail-zeny">💰 ${m.zeny} z</div>` : ''}`;
      if ((m.items && m.items.length) || m.zeny) {
        const btn = document.createElement('button');
        btn.className = 'ro-btn ro-btn-sm';
        btn.textContent = 'Забрать';
        btn.addEventListener('click', () => { Net.send({ type: 'mail_claim', id: m.id }); });
        row.appendChild(btn);
      }
      box.appendChild(row);
    }
  },

  esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  onMailClaimed(msg) {
    const p = game.player;
    if (p) {
      p.zeny += msg.mailZeny || 0;
      for (const it of msg.items || []) {
        const def = ItemDB[it.id];
        if (def) p.addItem({ ...def, count: it.count || 1, ...(it.plus ? { plus: it.plus } : {}) });
      }
      this.refreshAll();
    }
    this.chat('Посылка получена.', 'loot');
    Net.send({ type: 'mail_list' });
  },

  onMailAck(msg) {
    if (!msg.ok) { this.chat(msg.error || 'Ошибка почты.', 'info'); return; }
    this.mailCompose = [];
    document.getElementById('mail-to').value = '';
    document.getElementById('mail-zeny').value = 0;
    document.getElementById('mail-text').value = '';
    if (game.player) game.player.zeny = msg.zeny;
    this.chat(`✉️ Письмо отправлено. Комиссия: ${msg.fee} z.`, 'system');
    this.renderMailCompose();
    this.refreshInventory();
    this.refreshStatus();
  },

  mailAddItem(index) {
    const p = game.player;
    if (!p || !p.inventory[index]) return;
    if (this.mailCompose.length >= 10) { this.chat('Максимум 10 предметов в посылке.', 'info'); return; }
    const it = p.inventory[index];
    const def = ItemDB[it.id] || it;
    this.mailCompose.push({ id: it.id, plus: it.plus || 0, count: it.count || 1 });
    this.chat(`Прикреплено: ${def.emoji} ${def.name} ×${it.count}`, 'info');
    this.renderMailCompose();
  },

  renderMailCompose() {
    const box = document.getElementById('mail-items-list');
    if (!box) return;
    box.innerHTML = '';
    this.mailCompose.forEach((pick, i) => {
      const def = ItemDB[pick.id] || pick;
      const row = document.createElement('div');
      row.className = 'trade-item';
      row.title = 'Убрать из посылки';
      row.innerHTML = `<span>${def.emoji || ''} ${def.name || pick.id}${pick.plus ? ` +${pick.plus}` : ''} ×${pick.count}</span><span>✕</span>`;
      row.addEventListener('click', () => { this.mailCompose.splice(i, 1); this.renderMailCompose(); });
      box.appendChild(row);
    });
    this.updateMailFee();
  },

  updateMailFee() {
    const hint = document.getElementById('mail-fee-hint');
    if (!hint) return;
    const n = this.mailCompose.length;
    const zeny = Math.max(0, parseInt(document.getElementById('mail-zeny').value) || 0);
    if (!n && !zeny) hint.textContent = 'Текст — бесплатно.';
    else hint.textContent = `Комиссия: ${25 + 15 * n + Math.ceil(zeny * 0.02)} z (25 + 15×${n} + 2% от ${zeny})`;
  },

  wireMail() {
    const inboxBtn = document.getElementById('mail-tab-inbox');
    const sendBtn = document.getElementById('mail-tab-send');
    const inbox = document.getElementById('mail-inbox');
    const send = document.getElementById('mail-send');
    if (inboxBtn) inboxBtn.addEventListener('click', () => {
      inboxBtn.classList.add('active'); sendBtn.classList.remove('active');
      inbox.classList.remove('hidden'); send.classList.add('hidden');
      this.renderMailInbox();
    });
    if (sendBtn) sendBtn.addEventListener('click', () => {
      sendBtn.classList.add('active'); inboxBtn.classList.remove('active');
      send.classList.remove('hidden'); inbox.classList.add('hidden');
      this.renderMailCompose();
    });
    const sendBtn2 = document.getElementById('mail-send-btn');
    if (sendBtn2) sendBtn2.addEventListener('click', () => {
      const to = document.getElementById('mail-to').value.trim();
      if (!to) { this.chat('Укажите, кому отправить письмо.', 'info'); return; }
      Net.saveNow();
      Net.send({
        type: 'mail_send', to,
        text: document.getElementById('mail-text').value,
        zeny: Math.max(0, parseInt(document.getElementById('mail-zeny').value) || 0),
        items: this.mailCompose,
      });
    });
    const zenyInput = document.getElementById('mail-zeny');
    if (zenyInput) zenyInput.addEventListener('input', () => this.updateMailFee());
  },

  // ================= Аукцион =================
  auctionLots: [],
  auctionUI: { cat: 'all', search: '', sort: 'price_asc', tab: 'buy' },

  auctionCategories() {
    return [
      { id: 'all', name: 'Все товары' },
      { id: 'weapon', name: '⚔️ Оружие' },
      { id: 'shield', name: '🛡️ Щиты' },
      { id: 'helmet', name: '🪖 Шлемы' },
      { id: 'armor', name: '🦺 Броня' },
      { id: 'gloves', name: '🧤 Перчатки' },
      { id: 'boots', name: '🥾 Ботинки' },
      { id: 'ring', name: '💍 Кольца' },
      { id: 'earring', name: '✨ Серьги' },
      { id: 'necklace', name: '📿 Ожерелья' },
      { id: 'accessory', name: '🧿 Талисманы' },
      { id: 'consume', name: '🧪 Расходники' },
    ];
  },

  itemCategory(def) {
    if (!def) return 'consume';
    return def.slot || 'consume';
  },

  itemLevel(def) {
    // «уровень» предмета — его базовая стоимость
    return def ? (def.value || 0) : 0;
  },

  openAuction() {
    this.showWindow('auction-window');
  },

  refreshAuction() {
    const win = document.getElementById('auction-window');
    if (!win || win.classList.contains('hidden')) return;
    // категории
    const catSel = document.getElementById('auction-cat');
    if (catSel && !catSel.options.length) {
      for (const c of this.auctionCategories()) {
        const opt = document.createElement('option');
        opt.value = c.id; opt.textContent = c.name;
        catSel.appendChild(opt);
      }
    }
    this.renderAuctionLots();
    this.renderAuctionSell();
  },

  renderAuctionLots() {
    const box = document.getElementById('auction-lots');
    if (!box) return;
    const ui = this.auctionUI;
    let lots = this.auctionLots.filter(l => !l.soldTo);
    if (ui.cat !== 'all') {
      lots = lots.filter(l => this.itemCategory(ItemDB[l.item.id]) === ui.cat);
    }
    if (ui.search) {
      const q = ui.search.toLowerCase();
      lots = lots.filter(l => String(l.item.name || (ItemDB[l.item.id] ? ItemDB[l.item.id].name : l.item.id)).toLowerCase().includes(q));
    }
    const lvl = l => this.itemLevel(ItemDB[l.item.id]);
    lots.sort((a, b) => ui.sort === 'price_asc' ? a.price - b.price
      : ui.sort === 'price_desc' ? b.price - a.price
      : ui.sort === 'lvl_asc' ? lvl(a) - lvl(b)
      : lvl(b) - lvl(a));
    box.innerHTML = '';
    if (!lots.length) {
      box.innerHTML = '<div class="char-empty">Лотов нет. Станьте первым продавцом!</div>';
      return;
    }
    const myKey = Net.selfKey;
    for (const lot of lots.slice(0, 60)) {
      const def = ItemDB[lot.item.id] || lot.item;
      const ms = lot.endsAt - Date.now();
      const left = ms > 86400000 ? `${Math.ceil(ms / 86400000)} дн.` : `${Math.max(1, Math.ceil(ms / 3600000))} ч.`;
      const row = document.createElement('div');
      row.className = 'auction-row';
      row.innerHTML = `
        <span class="au-item">${def.emoji || ''} ${def.name || lot.item.id}${lot.item.plus ? ` +${lot.item.plus}` : ''}${(lot.item.count || 1) > 1 ? ` ×${lot.item.count}` : ''}</span>
        <span class="au-seller">от ${lot.sellerName}</span>
        <span class="au-time">⏳ ${left}</span>
        <span class="au-price">${lot.price} z</span>`;
      if (lot.seller === myKey) {
        const tag = document.createElement('span');
        tag.className = 'au-mine';
        tag.textContent = 'ваш лот';
        row.appendChild(tag);
      } else {
        const btn = document.createElement('button');
        btn.className = 'ro-btn ro-btn-sm';
        btn.textContent = 'Купить';
        btn.addEventListener('click', () => {
          Net.saveNow();
          Net.send({ type: 'auction_buy', id: lot.id });
        });
        row.appendChild(btn);
      }
      box.appendChild(row);
    }
  },

  renderAuctionSell() {
    const p = game.player;
    const sel = document.getElementById('auction-sell-item');
    if (!sel || !p) return;
    const cur = sel.value;
    sel.innerHTML = '';
    p.inventory.forEach((it, i) => {
      const def = ItemDB[it.id] || it;
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = `${def.emoji || ''} ${def.name || it.id}${it.plus ? ` +${it.plus}` : ''} ×${it.count}`;
      sel.appendChild(opt);
    });
    if (cur) sel.value = cur;
    sel.disabled = !p.inventory.length;
    // мои лоты
    const myList = document.getElementById('auction-my-list');
    if (myList) {
      myList.innerHTML = '';
      const mine = this.auctionLots.filter(l => l.seller === Net.selfKey && !l.soldTo);
      for (const lot of mine) {
        const def = ItemDB[lot.item.id] || lot.item;
        const row = document.createElement('div');
        row.className = 'trade-item';
        row.innerHTML = `<span>${def.emoji || ''} ${def.name || lot.item.id} · ${lot.price} z · ${lot.days} дн.</span>`;
        const btn = document.createElement('button');
        btn.className = 'ro-btn ro-btn-sm';
        btn.textContent = 'Снять';
        btn.addEventListener('click', () => Net.send({ type: 'auction_cancel', id: lot.id }));
        row.appendChild(btn);
        myList.appendChild(row);
      }
      if (!mine.length) myList.innerHTML = '<div class="trade-empty">У вас нет активных лотов.</div>';
    }
  },

  onAuctionData(msg) {
    this.auctionLots = msg.lots || [];
    if (typeof game !== 'undefined' && game.player) this.renderAuction();
  },

  renderAuction() {
    const win = document.getElementById('auction-window');
    if (!win || win.classList.contains('hidden')) return;
    this.renderAuctionLots();
    this.renderAuctionSell();
  },

  onAuctionAck(msg) {
    if (!msg.ok) { this.chat(msg.error || 'Ошибка аукциона.', 'info'); return; }
    if (typeof msg.zeny === 'number' && game.player) game.player.zeny = msg.zeny;
    this.chat(msg.fee != null ? `🏷 Лот зарегистрирован. Сбор: ${msg.fee} z.` : '🛒 Покупка оформлена! Товар придёт почтой.', 'system');
    this.refreshAuction();
    this.refreshInventory();
    this.refreshStatus();
  },

  wireAuction() {
    const cat = document.getElementById('auction-cat');
    if (cat) cat.addEventListener('change', () => { this.auctionUI.cat = cat.value; this.renderAuctionLots(); });
    const search = document.getElementById('auction-search');
    if (search) search.addEventListener('input', () => { this.auctionUI.search = search.value.trim(); this.renderAuctionLots(); });
    const sort = document.getElementById('auction-sort');
    if (sort) sort.addEventListener('change', () => { this.auctionUI.sort = sort.value; this.renderAuctionLots(); });
    const buyTab = document.getElementById('auction-tab-buy');
    const sellTab = document.getElementById('auction-tab-sell');
    const sellBox = document.getElementById('auction-sell');
    const myList = document.getElementById('auction-my');
    const lotsBox = document.getElementById('auction-lots');
    const topRow = document.querySelector('.auction-top');
    if (buyTab) buyTab.addEventListener('click', () => {
      this.auctionUI.tab = 'buy';
      buyTab.classList.add('active'); sellTab.classList.remove('active');
      sellBox.classList.add('hidden'); myList.classList.add('hidden');
      lotsBox.classList.remove('hidden'); if (topRow) topRow.classList.remove('hidden');
    });
    if (sellTab) sellTab.addEventListener('click', () => {
      this.auctionUI.tab = 'sell';
      sellTab.classList.add('active'); buyTab.classList.remove('active');
      sellBox.classList.remove('hidden'); myList.classList.remove('hidden');
      lotsBox.classList.add('hidden'); if (topRow) topRow.classList.add('hidden');
      this.renderAuctionSell();
    });
    const listBtn = document.getElementById('auction-sell-btn');
    if (listBtn) listBtn.addEventListener('click', () => {
      const sel = document.getElementById('auction-sell-item');
      if (sel.disabled || sel.value === '') { this.chat('Выберите предмет для продажи.', 'info'); return; }
      const price = Math.floor(parseInt(document.getElementById('auction-sell-price').value) || 0);
      const days = parseInt(document.getElementById('auction-sell-days').value) || 1;
      if (price < 1) { this.chat('Укажите цену лота.', 'info'); return; }
      Net.saveNow();
      Net.send({ type: 'auction_list', index: parseInt(sel.value), price, days });
    });
  },

  setupSocialWindows() {
    this.wirePartySettings();
    this.wireMail();
    this.wireAuction();
  },
};