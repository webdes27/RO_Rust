// ============ Системы: сбор ресурсов, крафт, квесты ============

// ---------- Сбор (травы, валуны, руда, кристаллы) ----------
const Gather = {
  nodes: [],

  setup(map) {
    this.nodes = [];
    // Размещённые в редакторе узлы приоритетнее процедурных
    if (Array.isArray(map.def.nodes) && map.def.nodes.length) {
      for (const n of map.def.nodes) {
        const pos = map.tileToWorld(n.tx, n.ty);
        this.nodes.push({ type: n.type, tx: n.tx, ty: n.ty, x: pos.x, y: pos.y, alive: true, respawnAt: 0 });
      }
      return;
    }
    const counts = CONFIG.NODES_PER_MAP[map.id] || {};
    const rng = Utils.makeRng((map.def.seed || 1) * 7 + 13);
    const place = (type, n) => {
      let attempts = 0, placed = 0;
      while (placed < n && attempts < n * 120) {
        attempts++;
        const tx = 2 + Math.floor(rng() * (map.w - 4));
        const ty = 2 + Math.floor(rng() * (map.h - 4));
        const t = map.tileAt(tx, ty);
        let ok = false;
        if (type === 'herb') ok = t === TILE.GRASS || t === TILE.FLOWER || t === TILE.SAND;
        else if (type === 'rock') ok = t === TILE.ROCK || t === TILE.CACTUS;
        else ok = t === TILE.ROCK || t === TILE.SAND || t === TILE.CACTUS;
        if (!ok) continue;
        // не слишком далеко от спавна и не впритык к порталам
        if (map.portalAt(tx, ty)) continue;
        const pos = map.tileToWorld(tx, ty);
        if (Utils.dist(pos.x, pos.y, map.spawn.x, map.spawn.y) < 120) continue;
        // на одном месторождении не может расти два узла — держим дистанцию
        if (this.nodes.some(o => Utils.dist(pos.x, pos.y, o.x, o.y) < 44)) continue;
        this.nodes.push({ type, tx, ty, x: pos.x, y: pos.y, alive: true, respawnAt: 0 });
        placed++;
      }
    };
    for (const [type, n] of Object.entries(counts)) place(type, n);
  },

  nodeAt(wx, wy) {
    let best = null, bestD = 36;
    for (const n of this.nodes) {
      if (!n.alive) continue;
      const d = Utils.dist(wx, wy, n.x, n.y);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  },

  // клик игрока по узлу (вызывается из main.js)
  click(player, node) {
    const d = Utils.dist(player.x, player.y, node.x, node.y);
    if (d < 110) { this.start(player, node); return true; }
    player.gatherNode = node;
    player.target = null;
    player.buildPathTo(node.x, node.y);
    return true;
  },

  start(player, node) {
    player.channel = { node, start: performance.now(), dur: CONFIG.GATHER[node.type].time };
    player.gatherNode = null;
    player.path = null;
    player.target = null;
  },

  cancel(player, why) {
    if (player.channel) UI.log(why || 'Сбор прерван.', 'info');
    player.channel = null;
    player.gatherNode = null;
  },

  // серверная синхронизация: узлы собирает тот, кто кликнул; все видят одно и то же
  applyTaken(i, respawnAt) {
    const n = this.nodes[i];
    if (n) { n.alive = false; n.respawnAt = respawnAt; }
  },
  applyUp(i) {
    const n = this.nodes[i];
    if (n) { n.alive = true; n.respawnAt = 0; }
  },

  update(player, now) {
    // восстановление узлов — по серверному времени (Date.now), общее для всех
    const t = Date.now();
    for (const n of this.nodes) {
      if (!n.alive && t >= n.respawnAt) n.alive = true;
    }
    // подошли к узлу — начинаем сбор
    if (player.gatherNode && !player.channel && !player.dead) {
      const n = player.gatherNode;
      if (!n.alive) { player.gatherNode = null; return; }
      if (Utils.dist(player.x, player.y, n.x, n.y) < 95) this.start(player, n);
    }
    // каналлинг
    if (player.channel) {
      const c = player.channel;
      if (!c.node.alive || Utils.dist(player.x, player.y, c.node.x, c.node.y) > 140) {
        this.cancel(player, 'Сбор прерван — вы отошли.');
        return;
      }
      if (now - c.start >= c.dur) this.finish(player, c.node);
    }
  },

  finish(player, node) {
    const cfg = CONFIG.GATHER[node.type];
    const main = ItemDB[cfg.item];
    let n = 1 + (Math.random() < 0.35 ? 1 : 0);
    if (main) {
      player.addItems({ ...main }, n);
      UI.log(`Собрано: ${main.emoji} ${main.name} x${n}`, 'loot');
      Quests.onGather(cfg.item, n);
    }
    if (cfg.item2 && Math.random() < 0.15) {
      const alt = ItemDB[cfg.item2];
      if (alt) { player.addItems({ ...alt }, 1); UI.log(`Редкая трава: ${alt.emoji} ${alt.name}`, 'loot'); Quests.onGather(cfg.item2, 1); }
    }
    node.alive = false;
    node.respawnAt = Date.now() + cfg.respawn * 1000;
    // узлы синхронны между всеми игроками
    if (Net.connected && game.map) {
      Net.send({ type: 'node', map: game.map.id, i: this.nodes.indexOf(node), taken: true, respawnAt: node.respawnAt });
    }
    player.channel = null;
    UI.refreshAll();
  },

  // ---------- Отрисовка узлов (без «летающих эмодзи») ----------
  draw(ctx, now) {
    for (const n of this.nodes) {
      if (!n.alive) continue;
      ctx.save();
      ctx.translate(n.x, n.y);
      // тень-основание — всё стоит на земле
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 6, 13, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      if (n.type === 'herb') this.drawHerb(ctx, n, now);
      else if (n.type === 'rock') this.drawRock(ctx, n);
      else if (n.type === 'ore') this.drawOre(ctx, n);
      else this.drawCrystal(ctx, n, now);
      ctx.restore();
    }
    // полоска канала над игроком
    const p = game.player;
    if (p && p.channel) {
      const t = Utils.clamp((now - p.channel.start) / p.channel.dur, 0, 1);
      const w = 46;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(p.x - w / 2, p.y - 58, w, 6);
      ctx.fillStyle = '#8fd455';
      ctx.fillRect(p.x - w / 2 + 1, p.y - 57, (w - 2) * t, 4);
    }
  },

  // трава — пучок колосьев, качается на ветру
  drawHerb(ctx, n, now) {
    const sway = Math.sin(now / 700 + n.tx * 1.3) * 1.5;
    ctx.strokeStyle = '#4f9e3c';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 3, 6);
      ctx.quadraticCurveTo(i * 4 + sway, -4, i * 5 + sway * 1.6, -11 - (i % 2 === 0 ? 4 : 0));
      ctx.stroke();
    }
    if ((n.tx * 31 + n.ty) % 3 === 0) {
      ctx.fillStyle = '#e5533c';
      ctx.beginPath(); ctx.arc(sway, -9, 2.2, 0, Math.PI * 2); ctx.fill();
    }
  },

  // валун — серый камень
  drawRock(ctx, n) {
    ctx.fillStyle = '#7c828a';
    ctx.beginPath();
    ctx.moveTo(-11, 6); ctx.lineTo(-8, -4); ctx.lineTo(-1, -9); ctx.lineTo(8, -5); ctx.lineTo(11, 6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.moveTo(-8, -4); ctx.lineTo(-1, -9); ctx.lineTo(2, -3); ctx.lineTo(-5, 0);
    ctx.closePath(); ctx.fill();
  },

  // руда — камень с оранжевыми вкраплениями
  drawOre(ctx, n) {
    this.drawRock(ctx, n);
    ctx.fillStyle = '#e0862c';
    ctx.beginPath();
    ctx.arc(-3, 0, 2, 0, Math.PI * 2);
    ctx.arc(4, 2, 1.6, 0, Math.PI * 2);
    ctx.arc(1, -5, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,220,150,0.8)';
    ctx.beginPath(); ctx.arc(-3, -0.6, 0.8, 0, Math.PI * 2); ctx.fill();
  },

  // кристалл — россыпь гранёных кристаллов из земли + блеск
  drawCrystal(ctx, n, now) {
    const h1 = 13 + ((n.tx * 7 + n.ty * 3) % 5);
    const shards = [
      { x: -7, w: 5, h: h1 * 0.65, lean: -3 },
      { x: 0, w: 6.5, h: h1, lean: 1 },
      { x: 7, w: 4.5, h: h1 * 0.8, lean: 4 },
    ];
    for (const s of shards) {
      const grad = ctx.createLinearGradient(s.x, 6, s.x + s.lean, 6 - s.h);
      grad.addColorStop(0, '#1f7fb8');
      grad.addColorStop(0.6, '#3fc3e8');
      grad.addColorStop(1, '#c9f6ff');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(s.x - s.w / 2, 6);
      ctx.lineTo(s.x + s.lean, 6 - s.h);
      ctx.lineTo(s.x + s.w / 2, 6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(220,250,255,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // блеск — звезда над вершиной, чтобы кристалл было видно издалека
    const period = 2.6;
    const t = ((now / 1000) + ((n.tx * 13 + n.ty * 7) % period)) % period;
    if (t < 0.55) {
      const a = Math.sin((t / 0.55) * Math.PI);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      const cx = 1, cy = 6 - h1 - 3, r = 4 + a * 3;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
      ctx.stroke();
      ctx.fillStyle = 'rgba(190,240,255,0.9)';
      ctx.beginPath(); ctx.arc(cx, cy, 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  },
};

// ---------- Авто-охота (бот) ----------
const AutoBot = {
  enabled: false,
  cfg: {
    radius: 300,        // радиус охоты
    attack: true,       // использовать простую атаку (подходить и бить)
    gather: false,      // автоматически собирать ресурсы
    priority: 'mob',    // 'mob' — сначала монстров; 'gather' — собирать даже под атаками
    potion: true,       // использовать зелья
    potionPct: 50,      // процент HP, ниже которого пьём зелье
    skills: {
      bash:      { on: false, every: 4 },  // какие умения и как часто (сек)
      heal:      { on: true,  every: 8 },
      whirlwind: { on: true,  every: 6 },
    },
  },
  lastUse: {},

  load() {
    try {
      const s = localStorage.getItem('ro_bot_cfg');
      if (s) {
        const d = JSON.parse(s);
        if (typeof d.radius === 'number') this.cfg.radius = d.radius;
        if (typeof d.attack === 'boolean') this.cfg.attack = d.attack;
        if (typeof d.gather === 'boolean') this.cfg.gather = d.gather;
        if (d.priority === 'mob' || d.priority === 'gather') this.cfg.priority = d.priority;
        if (typeof d.potion === 'boolean') this.cfg.potion = d.potion;
        if (typeof d.potionPct === 'number') this.cfg.potionPct = d.potionPct;
        if (d.skills) for (const k in this.cfg.skills) if (d.skills[k]) Object.assign(this.cfg.skills[k], d.skills[k]);
      }
    } catch { /* игнорируем */ }
  },

  saveCfg() {
    try { localStorage.setItem('ro_bot_cfg', JSON.stringify(this.cfg)); } catch { /* игнорируем */ }
  },

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.lastUse = {};
      UI.log('🤖 Авто-охота включена.', 'system');
    } else {
      UI.log('🤖 Авто-охота выключена.', 'system');
      const p = game.player;
      if (p && p.target && p.target.kind === 'monster') { p.target = null; p.path = null; }
    }
    UI.refreshBotWindow();
    return this.enabled;
  },

  update() {
    if (!this.enabled) return;
    const p = game.player;
    if (!p || p.dead) return;
    const now = performance.now();

    // зелья
    if (this.cfg.potion) {
      const tryPotion = (...ids) => {
        for (const id of ids) if (p.itemCount(id) > 0 && p.useItemById(id)) return true;
        return false;
      };
      if (p.hp < p.maxHp * this.cfg.potionPct / 100) {
        tryPotion('big_red_potion', 'red_potion', 'green_herb');
      } else if (p.sp < p.maxSp * 0.3) {
        tryPotion('big_blue_potion', 'blue_potion');
      }
    }

    // во время сбора не вмешиваемся — дожидаемся окончания
    if (p.channel) return;

    // ближайший живой монстр в радиусе охоты
    let best = null, bd = this.cfg.radius;
    for (const m of game.monsters) {
      if (m.dead) continue;
      const d = Utils.dist(p.x, p.y, m.x, m.y);
      if (d < bd) { bd = d; best = m; }
    }

    // ближайший живой узел сбора
    let node = null;
    if (this.cfg.gather) {
      let nd = this.cfg.radius;
      for (const n of Gather.nodes) {
        if (!n.alive) continue;
        const d = Utils.dist(p.x, p.y, n.x, n.y);
        if (d < nd) { nd = d; node = n; }
      }
    }

    // приоритет: 'gather' — собираем даже если рядом монстры (под риском атаки);
    // 'mob' — сначала убиваем монстров, сбор только когда их рядом нет
    const gatherWins = !!node && (this.cfg.priority === 'gather' || !best);

    if (this.cfg.attack && best && !gatherWins) {
      if (p.target !== best) p.target = best; // player.update сам подойдёт и бьёт
    } else {
      if (p.target && p.target.kind === 'monster') { p.target = null; p.path = null; }
      if (gatherWins && p.gatherNode !== node) {
        p.gatherNode = node;
        p.path = null;
        p.buildPathTo(node.x, node.y); // Gather.update сам начнёт сбор у узла
      }
    }

    // умения по расписанию
    for (const [id, s] of Object.entries(this.cfg.skills)) {
      if (!s.on) continue;
      const skill = CONFIG.SKILLS[id];
      if (!skill || skill.unlockLevel > p.level) continue;
      if (now - (this.lastUse[id] || 0) < s.every * 1000) continue;
      if ((p.skillCooldowns[id] || 0) > now) continue;
      if (p.sp < skill.sp) continue;
      if (skill.type === 'attack') {
        if (p.target && p.target.kind === 'monster' && !p.target.dead &&
            Utils.dist(p.x, p.y, p.target.x, p.target.y) <= skill.range + p.target.size) {
          p.useSkill(id); this.lastUse[id] = now;
        }
      } else if (skill.type === 'heal') {
        if (p.hp < p.maxHp * 0.75) { p.useSkill(id); this.lastUse[id] = now; }
      } else if (skill.type === 'aoe') {
        let around = 0;
        for (const m of game.monsters) {
          if (!m.dead && Utils.dist(p.x, p.y, m.x, m.y) <= skill.radius + m.size) around++;
        }
        if (around >= 2) { p.useSkill(id); this.lastUse[id] = now; }
      }
    }
  },
};

// ---------- Крафт ----------
const Craft = {
  can(player, r) {
    if (player.zeny < r.zeny) return false;
    return Object.entries(r.mats).every(([id, n]) => player.itemCount(id) >= n);
  },
  do(player, r) {
    if (!this.can(player, r)) { UI.log('Не хватает материалов или зенри.', 'info'); return false; }
    for (const [id, n] of Object.entries(r.mats)) player.removeItem(id, n);
    player.zeny -= r.zeny;
    const out = ItemDB[r.out];
    player.addItems({ ...out }, r.count || 1);
    UI.log(`🔨 Создано: ${out.emoji} ${out.name}${(r.count || 1) > 1 ? ' x' + r.count : ''}`, 'loot');
    Quests.onCraft(r.out, r.count || 1);
    UI.refreshAll();
    UI.renderCraft();
    return true;
  },
};

// ---------- Квесты ----------
const Quests = {
  byId(id) { return CONFIG.QUESTS.find(q => q.id === id); },
  available(player) { return CONFIG.QUESTS.filter(q => !player.quests[q.id]); },
  active(player) { return CONFIG.QUESTS.filter(q => player.quests[q.id] && !player.quests[q.id].done); },

  accept(player, id) {
    if (player.quests[id]) return;
    const q = this.byId(id);
    if (!q) return;
    player.quests[id] = { progress: 0, done: false };
    UI.log(`📜 Взят квест: «${q.title}». ${q.desc}`, 'system');
    // если игрок уже на нужной карте (квест типа map) — засчитываем сразу
    if (q.type === 'map' && game.map && game.map.id === q.target) this.bump(player, 'map', q.target, 1);
    UI.refreshQuests();
  },

  bump(player, type, target, n, fromParty) {
    if (!player) return;
    let changed = false;
    for (const q of CONFIG.QUESTS) {
      const st = player.quests[q.id];
      if (!st || st.done) continue;
      if (q.type !== type || q.target !== target) continue;
      st.progress = Math.min(q.count, st.progress + (n || 1));
      changed = true;
      if (st.progress >= q.count) this.complete(player, q);
      else UI.log(`📜 «${q.title}»: ${st.progress}/${q.count}`, 'system');
    }
    if (changed) UI.refreshQuests();
    // сообщаем группе, чтобы их задания тоже продвигались
    if (changed && !fromParty && game.party && Net.connected) {
      Net.send({ type: 'party_bump', bump: { type, target, n: n || 1 } });
    }
  },

  complete(player, q) {
    const st = player.quests[q.id];
    st.done = true;
    const r = q.reward || {};
    player.zeny += r.zeny || 0;
    if (r.exp) player.gainExp(r.exp);
    if (r.item && ItemDB[r.item]) {
      player.addItems({ ...ItemDB[r.item] }, r.itemCount || 1);
      UI.log(`Награда: ${ItemDB[r.item].emoji} ${ItemDB[r.item].name} x${r.itemCount || 1}`, 'loot');
    }
    UI.showLevelUp(`📜 Квест выполнен: «${q.title}»!`);
    UI.log(`📜 Квест «${q.title}» выполнен! +${r.exp || 0} опыта, +${r.zeny || 0} z.`, 'system');
  },

  onKill(monsterId) { this.bump(game.player, 'kill', monsterId, 1); },
  onGather(itemId, n) { this.bump(game.player, 'gather', itemId, n || 1); },
  onCraft(itemId, n) { this.bump(game.player, 'craft', itemId, n || 1); },
  onTalk(npcId) { this.bump(game.player, 'talk', npcId, 1); },
  onMap(mapId) { this.bump(game.player, 'map', mapId, 1); },
};