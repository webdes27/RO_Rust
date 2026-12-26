// ============ Главный модуль: лобби → мир, цикл, камера, ввод, сеть ============
const game = {
  map: null,
  player: null,
  monsters: [],
  drops: null,
  others: new Map(),   // "user:name" -> удалённый игрок
  npcs: [],            // NPC текущей карты
  camera: {
    x: 0, y: 0,
    shakeAmount: 0,
    shake(d) {
      if (typeof UI !== 'undefined' && UI.opts && UI.opts.shake === false) return;
      this.shakeAmount = Math.max(this.shakeAmount, d);
    },
    update(dt) {
      this.shakeAmount = Math.max(0, this.shakeAmount - dt * 30);
      const tx = game.player.x - canvas.width / 2 / CONFIG.ZOOM;
      const ty = game.player.y - canvas.height / 2 / CONFIG.ZOOM;
      const mapW = CONFIG.MAP_W * CONFIG.TILE_SIZE;
      const mapH = CONFIG.MAP_H * CONFIG.TILE_SIZE;
      const cx = Utils.clamp(tx, 0, Math.max(0, mapW - canvas.width / CONFIG.ZOOM));
      const cy = Utils.clamp(ty, 0, Math.max(0, mapH - canvas.height / CONFIG.ZOOM));
      this.x = Utils.lerp(this.x, cx, Math.min(1, dt * 6));
      this.y = Utils.lerp(this.y, cy, Math.min(1, dt * 6));
    },
  },
  time: 0,
  lastFrame: 0,
  minimapTimer: 0,
  saveTimer: 0,
  portalCooldown: 0,
  npcTarget: null,   // NPC, к которому идём для диалога
  inspectTarget: null, // выбранный удалённый игрок (таргет-кольцо)
  keyWarn: 0,        // таймер подсказки о ключе данжа
  gm: 10,            // игровое время в часах (0..24), день/ночь
  party: null,       // { id, members: [{key,name}] } — текущая группа
};

let canvas, ctx;

// ============ Точка входа ============
const Main = {
  boot() {
    canvas = document.getElementById('game-canvas');
    ctx = canvas.getContext('2d');
    this.resize();
    window.addEventListener('resize', () => this.resize());
    GameData.loadAll(); // начинаем грузить монстров/NPC заранее, пока игрок в лобби
    GameData.loadMaps(); // кастомные карты из data/maps/*.json
    Assets.load();       // спрайт-листы и анимации (data/sprites.json)
    UI.initLobby();
  },

  resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  },

  // ---------- Вход в мир ----------
  async startWorld(charData) {
    document.getElementById('lobby-screen').classList.add('hidden');
    document.getElementById('loading-screen').classList.remove('hidden');
    await Promise.all([GameData.loadAll(), GameData.loadMaps(), Assets.load()]);
    this.simulateLoading(() => this.setupWorld(charData));
  },

  simulateLoading(done) {
    const tips = ['Связь с сервером...', 'Загрузка карты...', 'Пробуждение персонажа...', 'Готово!'];
    const fill = document.getElementById('loading-fill');
    const tip = document.getElementById('loading-tip');
    let step = 0;
    const interval = setInterval(() => {
      step++;
      fill.style.width = `${Math.min(100, step * 25)}%`;
      tip.textContent = tips[Math.min(step, tips.length - 1)];
      if (step >= 4) {
        clearInterval(interval);
        document.getElementById('loading-screen').classList.add('hidden');
        document.getElementById('hud').classList.remove('hidden');
        done();
      }
    }, 220);
  },

  setupWorld(charData) {
    const mapId = charData.map && CONFIG.MAPS[charData.map] ? charData.map : CONFIG.START_MAP;
    game.map = new GameMap(CONFIG.MAPS[mapId]);
    game.player = new Player(charData);
    game.others = new Map();
    game.drops = new DropsManager();
    game.monsters = [];
    game.npcTarget = null;

    if (charData.x && charData.y) {
      game.player.x = charData.x;
      game.player.y = charData.y;
    } else {
      game.player.x = game.map.spawn.x;
      game.player.y = game.map.spawn.y;
    }

    game.camera.x = game.player.x - canvas.width / 2;
    game.camera.y = game.player.y - canvas.height / 2;

    this.spawnMonsters();
    this.buildNPCs();
    Gather.setup(game.map);

    UI.init();
    UI.chat(`Добро пожаловать, ${game.player.name}! карта: ${game.map.name}`, 'system');
    UI.chat('Клик по врагу — атака. Порталы перенесут вас между картами.', 'info');
    UI.showMapName(game.map.name);

    this.setupNet();
    this.setupInput();

    // автосохранение каждые 20 секунд
    clearInterval(this._saveInterval);
    this._saveInterval = setInterval(() => {
      if (game.player && Net.connected) Net.save(game.player.toSaveData());
    }, 20000);
    window.addEventListener('beforeunload', () => {
      if (game.player) Net.save(game.player.toSaveData());
    });

    requestAnimationFrame(loop);
  },

  spawnMonsters() {
    const map = game.map;
    if (map.kind === 'city') return; // в городе мирно
    for (const def of CONFIG.MONSTERS) {
      if (def.maps && !def.maps.includes(map.id)) continue;
      let placed = 0, attempts = 0;
      while (placed < def.count && attempts < def.count * 60) {
        attempts++;
        const tx = Utils.randInt(2, map.w - 3);
        const ty = Utils.randInt(2, map.h - 3);
        if (!map.walkable(tx, ty)) continue;
        const pos = map.tileToWorld(tx, ty);
        if (Utils.dist(pos.x, pos.y, map.spawn.x, map.spawn.y) < 560) continue;
        const m = new Monster(def, pos.x, pos.y);
        m.mid = `${def.id}:${placed}`; // детерминированный id для сервера
        game.monsters.push(m);
        placed++;
      }
    }
  },

  buildNPCs() {
    game.npcs = CONFIG.NPCS.filter(n => n.map === game.map.id).map(n => {
      const w = game.map.tileToWorld(
        Math.round(n.x * (game.map.w - 1)),
        Math.round(n.y * (game.map.h - 1))
      );
      return { ...n, wx: w.x, wy: w.y };
    });
  },

  // ---------- Сеть ----------
  setupNet() {
    const session = UI.session;
    Net.connect(session.user, session.token,
      () => { // auth_ok
        Net.enterWorld(game.player.name, game.map.id);
      },
      (err) => {
        UI.chat(err, 'system');
        setTimeout(() => location.reload(), 3000);
      }
    );

    Net.onWorld = (others, chat, msg) => {
      game.others.clear();
      for (const o of others) {
        game.others.set(o.key, {
          kind: 'player', remote: true,
          key: o.key, name: o.name, level: o.level, classId: o.classId,
          x: o.x, y: o.y, tx: o.x, ty: o.y,
          facing: o.facing || 1, attackAnim: 0, size: 34,
          hp: o.hp != null ? o.hp : null, sp: o.sp != null ? o.sp : null,
          maxHp: o.mh != null ? o.mh : null, maxSp: o.ms != null ? o.ms : null,
          bobOffset: Math.random() * 10,
        });
      }
      if (chat && chat.length) {
        for (const m of chat) UI.chat(`${m.from}: ${m.text}`, 'player');
      }
      this.applyWorldState(msg);
      UI.drawMinimap();
    };

    // состояние мира с сервера: монстры, узлы, время (вход и смена карты)
    this.applyWorldState = (msg) => {
      if (!msg || !game.map) return;
      if (typeof msg.gm === 'number') game.gm = msg.gm;
      if (msg.nodesTaken) {
        for (const [i, at] of Object.entries(msg.nodesTaken)) Gather.applyTaken(Number(i), Number(at));
      }
      if (Array.isArray(msg.monsters)) {
        if (msg.monsters.length > 0) {
          // серверный ростер — пересобираем монстров (общие hp/позиции для всех)
          const byId = {};
          for (const d of CONFIG.MONSTERS) byId[d.id] = d;
          const list = [];
          for (const e of msg.monsters) {
            const def = byId[e.defId];
            if (!def) continue;
            const m = new Monster(def, e.x, e.y);
            m.mid = e.mid;
            m.synced = true;
            m.maxHp = e.maxHp || def.hp;
            m.hp = Math.min(e.hp, m.maxHp);
            m.spawnX = e.x; m.spawnY = e.y;
            list.push(m);
          }
          game.monsters = list;
          if (game.player.target && game.player.target.kind === 'monster') game.player.target = null;
        } else if (game.map.kind !== 'city' && Net.connected) {
          // сервер ещё не знает монстров этой карты — отправляем свой ростер
          Net.send({
            type: 'mroster', map: game.map.id,
            list: game.monsters.map(m => ({
              mid: m.mid, defId: m.def.id, maxHp: m.maxHp, hp: m.hp,
              x: Math.round(m.x), y: Math.round(m.y),
            })),
          });
        }
      }
    };

    Net.onJoin = (o) => {
      if (game.others.has(o.key)) return;
      game.others.set(o.key, {
        kind: 'player', remote: true,
        key: o.key, name: o.name, level: o.level, classId: o.classId,
        x: o.x, y: o.y, tx: o.x, ty: o.y,
        facing: 1, attackAnim: 0, size: 34,
        bobOffset: Math.random() * 10,
        hp: o.hp, sp: o.sp, maxHp: o.mh, maxSp: o.ms,
      });
      UI.chat(`${o.name} вошёл на карту.`, 'player');
    };

    Net.onLeave = (key) => {
      const o = game.others.get(key);
      if (o) UI.chat(`${o.name} покинул карту.`, 'player');
      game.others.delete(key);
    };

    Net.onPos = (key, x, y, facing, attack, hp, sp, mh, ms) => {
      const o = game.others.get(key);
      if (!o) return;
      o.tx = x; o.ty = y;
      if (facing) o.facing = facing;
      if (attack) o.attackAnim = 1;
      if (hp !== undefined) o.hp = hp;
      if (sp !== undefined) o.sp = sp;
      if (mh !== undefined) o.maxHp = mh;
      if (ms !== undefined) o.maxSp = ms;
    };

    Net.onChat = (from, text) => {
      UI.chat(`${from}: ${text}`, 'player');
    };

    Net.onKicked = () => {
      UI.clearSession();
      alert('Ваш аккаунт был отключён администратором.');
      location.reload();
    };

    // --- синхронизация мира ---
    Net.onMapData = (msg) => this.applyWorldState(msg);

    Net.onMDmg = (msg) => {
      const m = game.monsters.find(mm => mm.mid === msg.mid);
      if (!m) return;
      m.hp = msg.hp;
      if (m.hp <= 0 && !m.dead) m.remoteDie();
    };

    Net.onMDie = (msg) => {
      const m = game.monsters.find(mm => mm.mid === msg.mid);
      if (!m) return;
      const iAmKiller = msg.killer === Net.selfKey;
      if (!m.dead) m.remoteDie();
      if (iAmKiller) {
        // убийство моё: эффекты + квест; опыт и лут придут сервером (exp_gain/loot_gain)
        Combat.spawnExpEffect(m.x, m.y - 20, msg.exp || m.def.exp || 0);
        game.camera.shake(4);
        UI.log(`${m.def.name} повержен!`, 'combat');
        if (typeof Quests !== 'undefined') Quests.onKill(m.def.id);
        if (game.player.target === m) game.player.target = null;
        UI.refreshAll();
      }
    };

    // позиции монстров от серверного ИИ
    Net.onMMove = (msg) => {
      if (msg.map && msg.map !== game.map.id) return;
      for (const mv of msg.list || []) {
        const m = game.monsters.find(mm => mm.mid === mv.mid);
        if (!m) continue;
        m.netX = mv.x; m.netY = mv.y; m.netSt = mv.st;
      }
    };

    // атака монстра (серверный ИИ): анимация + урон жертве
    Net.onMAttack = (msg) => {
      const m = game.monsters.find(mm => mm.mid === msg.mid);
      if (m) {
        m.attackAnim = 1;
        if (msg.target !== Net.selfKey) {
          const t = game.others.get(msg.target);
          if (t) m.facing = t.x >= m.x ? 1 : -1;
        } else {
          m.facing = game.player.x >= m.x ? 1 : -1;
        }
      }
      if (msg.target === Net.selfKey && !game.player.dead) {
        const p = game.player;
        p.takeDamage(msg.dmg, m || null);
        if (msg.magic) {
          Combat.spawnMagicEffect(m ? m.x : p.x, m ? m.y - (m.size || 26) : p.y, p.x, p.y);
          Combat.spawnDamageText(p.x + Utils.rand(-10, 10), p.y - 46, msg.dmg, '#c77dff');
        } else {
          Combat.spawnDamageText(p.x + Utils.rand(-10, 10), p.y - 40, msg.dmg, '#ff9d5c');
        }
      }
    };

    // применение умений другими игроками (видно на карте)
    Net.onPSkill = (msg) => {
      if (msg.map && msg.map !== game.map.id) return;
      const em = msg.skill === 'heal' ? '💚' : msg.skill === 'whirlwind' ? '🌪️' : '⚔️';
      Combat.effects.push({ type: 'emoji', x: msg.x, y: msg.y - 34, emoji: em, vy: -28, life: 0.9, maxLife: 0.9, size: 20 });
      if (msg.skill === 'bash' || msg.skill === 'whirlwind') Combat.spawnPoof(msg.x, msg.y);
    };

    // --- награды сервера ---
    Net.onExpGain = (msg) => {
      const p = game.player;
      if (!p) return;
      p.gainExp(msg.amount || 0);
      if (msg.mine) Combat.spawnExpEffect(p.x, p.y - 40, msg.amount || 0);
      else UI.log(`Группа: +${msg.amount} опыта за ${msg.from || 'монстра'}`, 'combat');
      UI.refreshAll();
    };

    Net.onLootGain = (msg) => {
      const p = game.player;
      if (!p) return;
      if (msg.zeny > 0) {
        p.zeny += msg.zeny;
        UI.log(`+${msg.zeny} зеньи`, 'loot');
      }
      for (const it of msg.items || []) {
        const def = ItemDB[it.id];
        if (!def) continue;
        p.addItem({ ...def, count: it.count || 1, ...(it.plus ? { plus: it.plus } : {}) });
        UI.log(`Добыча: ${def.emoji} ${def.name}${(it.count || 1) > 1 ? ' x' + it.count : ''}${msg.from ? ` (от ${msg.from})` : ''}`, 'loot');
        Combat.spawnDropEffect(p.x, p.y, def.emoji);
      }
      UI.refreshAll();
    };

    Net.onZenyGain = (msg) => {
      const p = game.player;
      if (!p) return;
      p.zeny += msg.amount || 0;
      UI.log(`Аукцион: +${msg.amount} zеньи (${msg.reason || ''})`, 'loot');
      UI.refreshAll();
    };

    Net.onMSpawn = (msg) => {
      const m = game.monsters.find(mm => mm.mid === msg.mid);
      if (!m) return;
      m.dead = false;
      m.hp = msg.hp;
      m.x = msg.x; m.y = msg.y;
      m.spawnX = msg.x; m.spawnY = msg.y;
      m.path = null; m.state = 'idle';
    };

    Net.onNodeMsg = (msg) => {
      if (msg.map !== game.map.id) return;
      if (msg.taken) Gather.applyTaken(Number(msg.i), Number(msg.respawnAt));
      else Gather.applyUp(Number(msg.i));
    };

    Net.onTime = (gm) => { game.gm = gm; };

    // --- группа и торговля ---
    Net.onPartyInvite = (msg) => UI.onPartyInvite(msg);
    Net.onPartyInfo = (msg) => UI.onPartyInfo(msg);
    Net.onPartyBump = (msg) => UI.onPartyBump(msg);
    Net.onPartyNotify = (msg) => UI.chat(msg.text, 'system');
    Net.onTradeMsg = (msg) => UI.onTradeMsg(msg);

    // --- склад / почта / аукцион ---
    Net.onStorageData = (msg) => UI.onStorageData(msg);
    Net.onStorageAck = (msg) => UI.onStorageAck(msg);
    Net.onMailBadge = (msg) => UI.onMailBadge(msg);
    Net.onMailData = (msg) => UI.onMailData(msg);
    Net.onMailAck = (msg) => UI.onMailAck(msg);
    Net.onMailClaimed = (msg) => UI.onMailClaimed(msg);
    Net.onAuctionData = (msg) => UI.onAuctionData(msg);
    Net.onAuctionAck = (msg) => UI.onAuctionAck(msg);
  },

  // ---------- Ввод ----------
  setupInput() {
    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || game.player.dead) return;
      const world = this.screenToWorld(e.clientX, e.clientY);

      // клик по узлу сбора
      const node = Gather.nodeAt(world.x, world.y);
      if (node) {
        game.npcTarget = null;
        game.inspectTarget = null;
        UI.clearTarget();
        Gather.click(game.player, node);
        return;
      }

      // любой другой клик прерывает сбор
      if (game.player.channel) Gather.cancel(game.player);

      // клик по NPC
      const npc = this.npcAt(world.x, world.y);
      if (npc) {
        const d = Utils.dist(game.player.x, game.player.y, npc.wx, npc.wy);
        if (d < 140) {
          UI.openNPC(npc);
        } else {
          game.npcTarget = npc;
          game.player.target = null;
          game.player.buildPathTo(npc.wx, npc.wy);
        }
        return;
      }

      // клик по монстру — атака
      const monster = this.monsterAt(world.x, world.y);
      if (monster && !monster.dead) {
        game.player.target = monster;
        game.npcTarget = null;
        game.inspectTarget = null;
        game.player.path = null;
        UI.setTarget(monster);
        UI.log(`Цель: ${monster.def.name} [${monster.def.level}]`, 'info');
        return;
      }

      // клик по удалённому игроку — выделение (таргет)
      const other = this.otherAt(world.x, world.y);
      if (other) {
        game.inspectTarget = other;
        game.player.target = null;
        game.npcTarget = null;
        UI.setTarget(other);
        UI.log(`Выделен игрок: ${other.name} [ур. ${other.level}]`, 'info');
        return;
      }

      // иначе — идти
      game.player.target = null;
      game.npcTarget = null;
      game.inspectTarget = null;
      UI.clearTarget();
      if (game.player.buildPathTo(world.x, world.y)) {
        game.clickMarker = { x: world.x, y: world.y, t: 0.5 };
      }
    });

    window.addEventListener('keydown', (e) => {
      // если печатаем в чате — не обрабатываем
      if (document.activeElement && document.activeElement.id === 'chat-input') return;
      const k = e.key.toLowerCase();
      if (k === 'i' || k === 'ш') UI.toggleWindow('inventory-window');
      else if (k === 'c' || k === 'с') UI.toggleWindow('status-window');
      else if (k === 'k' || k === 'л') UI.toggleWindow('skill-window');
      else if (k === 'j' || k === 'о') UI.toggleWindow('quest-window');
      else if (k === 'b' || k === 'и') UI.toggleWindow('craft-window');
      else if (k === 'enter') {
        e.preventDefault();
        document.getElementById('chat-input').focus();
      }
      else if (k >= '1' && k <= '5') UI.useHotbarSlot(Number(k) - 1);
      else if (k === 'escape') {
        UI.toggleEscMenu();
      }
    });
  },

  screenToWorld(sx, sy) {
    return {
      x: game.camera.x + sx / CONFIG.ZOOM,
      y: game.camera.y + sy / CONFIG.ZOOM,
    };
  },

  monsterAt(wx, wy) {
    let best = null, bestD = 30;
    for (const m of game.monsters) {
      if (m.dead) continue;
      const d = Utils.dist(wx, wy, m.x, m.y);
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  },

  npcAt(wx, wy) {
    for (const n of game.npcs) {
      if (Utils.dist(wx, wy, n.wx, n.wy) < 32) return n;
    }
    return null;
  },

  otherAt(wx, wy) {
    let best = null, bestD = 32;
    for (const o of game.others.values()) {
      const d = Utils.dist(wx, wy, o.x, o.y);
      if (d < bestD) { bestD = d; best = o; }
    }
    return best;
  },

  saveAndExit() {
    Net.save(game.player.toSaveData());
    setTimeout(() => {
      Net.disconnect();
      location.reload();
    }, 300);
  },

  // ---------- Смена карты (портал) ----------
  switchMap(toId, fromMapId, toCenter = false) {
    const def = CONFIG.MAPS[toId];
    if (!def) return;
    game.map = new GameMap(def);
    game.monsters = [];
    game.drops = new DropsManager();
    game.player.target = null;
    game.player.path = null;
    game.npcTarget = null;
    game.inspectTarget = null;
    game.player.channel = null;
    game.player.gatherNode = null;
    UI.clearTarget();

    const entry = toCenter ? null : game.map.entryNearPortal(fromMapId);
    game.player.x = entry ? entry.x : game.map.spawn.x;
    game.player.y = entry ? entry.y : game.map.spawn.y;
    game.portalCooldown = 1.5;

    // не ставим игрока ровно на портал — иначе мгновенный возврат назад
    if (!toCenter) {
      for (const portal of game.map.portals) {
        const w = game.map.tileToWorld(portal.tx, portal.ty);
        const d = Utils.dist(game.player.x, game.player.y, w.x, w.y);
        if (d < 40) {
          const ang = (d > 1) ? Math.atan2(game.player.y - w.y, game.player.x - w.x) : 0.7;
          game.player.x = w.x + Math.cos(ang) * 52;
          game.player.y = w.y + Math.sin(ang) * 52;
        }
      }
    }

    this.spawnMonsters();
    this.buildNPCs();
    Gather.setup(game.map);
    Quests.onMap(toId);

    game.camera.x = game.player.x - canvas.width / 2;
    game.camera.y = game.player.y - canvas.height / 2;

    UI.showMapName(game.map.name);
    UI.log(`Вы перешли на локацию: ${game.map.name}`, 'system');

    // сообщаем серверу о смене карты (однократно, без троттлинга)
    Net.setMap(game.player.x, game.player.y, game.map.id);
  },

  // ---------- Свиток телепорта: в центр локации ----------
  teleportCenter(mapId) {
    const def = CONFIG.MAPS[mapId];
    if (!def) return false;
    const p = game.player;
    if (game.map.id === mapId) {
      p.x = game.map.spawn.x;
      p.y = game.map.spawn.y;
      p.path = null;
      p.target = null;
      UI.clearTarget();
      game.camera.x = p.x - canvas.width / 2;
      game.camera.y = p.y - canvas.height / 2;
      Net.setMap(p.x, p.y, mapId);
      UI.log(`📜 Вы перенесены в центр: ${def.name}.`, 'system');
      return true;
    }
    UI.log(`📜 Вы разворачиваете свиток...`, 'system');
    this.switchMap(mapId, null, true);
    UI.log(`📜 Свиток телепортировал вас в центр: ${def.name}.`, 'system');
    return true;
  },
};

// ============ Игровой цикл ============
function loop(now) {
  const dt = Math.min(0.05, (now - game.lastFrame) / 1000 || 0.016);
  game.lastFrame = now;
  game.time = now;

  update(dt);
  render(now);

  requestAnimationFrame(loop);
}

function update(dt) {
  const p = game.player;
  p.update(dt);

  for (const m of game.monsters) m.update(dt);
  game.drops.update(dt);
  Combat.update(dt);
  game.camera.update(dt);

  // интерполяция других игроков
  for (const o of game.others.values()) {
    o.x = Utils.lerp(o.x, o.tx, Math.min(1, dt * 10));
    o.y = Utils.lerp(o.y, o.ty, Math.min(1, dt * 10));
    if (o.attackAnim > 0) o.attackAnim = Math.max(0, o.attackAnim - dt * 3);
  }

  // подход к NPC — открыть диалог
  if (game.npcTarget) {
    const d = Utils.dist(p.x, p.y, game.npcTarget.wx, game.npcTarget.wy);
    if (d < 140) {
      const npc = game.npcTarget;
      game.npcTarget = null;
      p.path = null;
      UI.openNPC(npc);
    }
  }

  // порталы
  if (game.keyWarn > 0) game.keyWarn -= dt;
  if (game.portalCooldown > 0) game.portalCooldown -= dt;
  else if (!p.dead) {
    const t = game.map.worldToTile(p.x, p.y);
    const portal = game.map.portalAt(t.tx, t.ty);
    if (portal) {
      const center = game.map.tileToWorld(t.tx, t.ty);
      if (Utils.dist(p.x, p.y, center.x, center.y) < 34) {
        if (portal.requiresKey && p.itemCount(portal.requiresKey) <= 0) {
          if (game.keyWarn <= 0) {
            game.keyWarn = 3;
            const keyName = ItemDB[portal.requiresKey]?.name || 'ключ';
            UI.log(`🔒 ${portal.label} заперт. Нужен предмет: ${keyName}.`, 'info');
          }
        } else {
          Main.switchMap(portal.to, game.map.id);
        }
      }
    }
  }

  // сбор ресурсов
  Gather.update(p, performance.now());

  // авто-охота (бот)
  AutoBot.update();

  // игровое время: 1 реальная минута = 1 игровой час (как gameHours() на сервере)
  game.gm = (game.gm + dt / 60) % 24;

  // синхронизация позиции (+ hp/mp для окна таргета других игроков)
  Net.selfHp = p.hp;
  Net.selfSp = p.sp;
  Net.selfMaxHp = p.maxHp;
  Net.selfMaxSp = p.maxSp;
  Net.syncPos(p.x, p.y, null, p.facing, p.attackAnim > 0.8 ? 1 : 0);

  if (game.clickMarker) {
    game.clickMarker.t -= dt;
    if (game.clickMarker.t <= 0) game.clickMarker = null;
  }

  game.minimapTimer += dt;
  if (game.minimapTimer > 0.2) {
    game.minimapTimer = 0;
    UI.drawMinimap();
  }

  UI.refreshBars();
  UI.updateTargetWindow();
}

function render(now) {
  const cam = game.camera;
  const shakeX = cam.shakeAmount > 0 ? Utils.rand(-cam.shakeAmount, cam.shakeAmount) : 0;
  const shakeY = cam.shakeAmount > 0 ? Utils.rand(-cam.shakeAmount, cam.shakeAmount) : 0;

  ctx.save();
  ctx.fillStyle = '#0a0812';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(-cam.x * CONFIG.ZOOM + shakeX, -cam.y * CONFIG.ZOOM + shakeY);
  ctx.scale(CONFIG.ZOOM, CONFIG.ZOOM);

  // видимый диапазон тайлов
  const S = CONFIG.TILE_SIZE;
  const x0 = Math.max(0, Math.floor(cam.x / S) - 1);
  const y0 = Math.max(0, Math.floor(cam.y / S) - 1);
  const x1 = Math.min(game.map.w - 1, Math.ceil((cam.x + canvas.width / CONFIG.ZOOM) / S) + 1);
  const y1 = Math.min(game.map.h - 1, Math.ceil((cam.y + canvas.height / CONFIG.ZOOM) / S) + 1);

  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      Sprites.drawTile(ctx, game.map, tx, ty);
    }
  }

  // порталы
  for (const portal of game.map.portals) {
    const w = game.map.tileToWorld(portal.tx, portal.ty);
    Sprites.drawPortal(ctx, w.x, w.y, now, portal.label);
  }

  // маркер клика
  if (game.clickMarker) {
    const m = game.clickMarker;
    ctx.strokeStyle = `rgba(255, 226, 122, ${m.t * 2})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 14 * (1.6 - m.t), 0, Math.PI * 2);
    ctx.stroke();
  }

  // таргет-кольцо (монстр или выделенный игрок)
  const tgt = game.player.target || game.inspectTarget;
  if (tgt && !tgt.dead) {
    const pulse = 1 + Math.sin(now / 180) * 0.08;
    ctx.save();
    ctx.strokeStyle = game.player.target ? 'rgba(255, 96, 96, 0.9)' : 'rgba(120, 200, 255, 0.9)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(tgt.x, tgt.y + 6, 26 * pulse, now / 900, now / 900 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (tgt.name) {
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      const tw = ctx.measureText(tgt.name).width;
      ctx.fillRect(tgt.x - tw / 2 - 4, tgt.y - 46, tw + 8, 16);
      ctx.fillStyle = '#cfe8ff';
      ctx.fillText(tgt.name, tgt.x, tgt.y - 34);
    }
    ctx.restore();
  }

  // узлы сбора
  Gather.draw(ctx, now);

  // дроп
  game.drops.draw(ctx);

  // NPC
  for (const n of game.npcs) Sprites.drawNPC(ctx, n, now);

  // существа сортируются по Y: монстры, другие игроки, свой игрок
  const ents = [
    ...game.monsters.filter(m => !m.dead),
    ...game.others.values(),
    game.player,
  ].sort((a, b) => a.y - b.y);
  for (const e of ents) Sprites.drawCreature(ctx, e, now);

  // день/ночь — затемняющий оверлей по игровому времени
  const dark = nightAlpha(game.gm);
  if (dark > 0.01) {
    ctx.fillStyle = `rgba(10, 16, 48, ${dark})`;
    ctx.fillRect(cam.x - 8, cam.y - 8, canvas.width / CONFIG.ZOOM + 16, canvas.height / CONFIG.ZOOM + 16);
  }

  // эффекты поверх
  Combat.draw(ctx);

  ctx.restore();
}

// ночь: до 0.5 затемнения; день 7–19 часов
function nightAlpha(gm) {
  const h = gm % 24;
  if (h >= 7 && h < 19) return 0;
  if (h >= 19 && h < 21) return ((h - 19) / 2) * 0.5;   // закат
  if (h >= 5 && h < 7) return (1 - (h - 5) / 2) * 0.5;  // рассвет
  return 0.5;
}

// ============ Запуск ============
window.addEventListener('DOMContentLoaded', () => Main.boot());