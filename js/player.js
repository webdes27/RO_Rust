// ============ Игрок ============
class Player extends Entity {
  // charData — объект персонажа с сервера (см. server.js)
  constructor(charData) {
    super(charData.x || 0, charData.y || 0);
    this.kind = 'player';
    this.name = charData.name;
    this.size = 34;

    const P = CONFIG.PLAYER;
    this.level = charData.level || 1;
    this.exp = charData.exp || 0;
    this.zeny = charData.zeny ?? 100;
    this.classId = charData.classId || 'swordsman';

    this.str = charData.str ?? P.baseAtk;
    this.agi = charData.agi ?? 8;
    this.vit = charData.vit ?? P.baseDef;
    this.int = charData.int ?? 5;

    // предметы: с сервера приходят как {id, count, plus?} — раскрываем в определения
    // (старые «заточные камни» и универсальные свитки заточки удалены из игры)
    this.inventory = (charData.inventory || [])
      .filter(i => i.id !== 'enchant_stone' && i.id !== 'enchant_scroll')
      .map(i => { const it = { ...ItemDB[i.id], count: i.count }; if (i.plus) it.plus = i.plus; return it; })
      .filter(i => i.id);
    // экипировка: слот -> {id, plus} (старые сохранения могли содержать просто id-строку)
    const slots = (CONFIG.EQUIP_SLOTS || ['weapon', 'armor', 'accessory']);
    this.equipment = Object.fromEntries(slots.map(s => [s, null]));
    Object.assign(this.equipment, charData.equipment || {});
    for (const slot of slots) {
      const v = this.equipment[slot];
      if (v && typeof v === 'string') this.equipment[slot] = { id: v, plus: 0 };
      else if (v && typeof v === 'object' && v.id) this.equipment[slot] = { id: v.id, plus: v.plus || 0 };
      else this.equipment[slot] = null;
    }
    this.hotbar = Array.isArray(charData.hotbar) ? charData.hotbar.slice(0, 5) : [null, null, null, null, null];
    while (this.hotbar.length < 5) this.hotbar.push(null);

    // производные статы
    this.recalcStats();
    this.hp = charData.hp != null ? Utils.clamp(charData.hp, 0, this.maxHp) : this.maxHp;
    this.sp = charData.sp != null ? Utils.clamp(charData.sp, 0, this.maxSp) : this.maxSp;

    this.attackCooldown = 0;
    this.target = null;
    this.moveSpeed = P.moveSpeed;
    this.regenTimer = 0;
    this.skillCooldowns = {}; // id -> timestamp готовности

    // квесты и бафы
    this.quests = charData.quests || {};          // id -> {progress, done}
    this.buffs = charData.buffs || { expUntil: 0 };
    this.gatherNode = null;                        // узел, к которому идём для сбора
    this.channel = null;                           // {node, start, dur}
  }

  get classDef() { return CONFIG.CLASSES[this.classId] || CONFIG.CLASSES.swordsman; }

  // Снаряжение даёт бонусы; заточка (+N) усиливает их через Reforge.statValue.
  // Возвращаем точное значение без округления: иначе +6% от малого стата
  // «съедались» округлением и статы росли визуально только с +4.
  equipBonus(key) {
    let sum = 0;
    for (const slot of (CONFIG.EQUIP_SLOTS || ['weapon', 'armor', 'accessory'])) {
      const eq = this.equipment[slot];
      if (eq && eq.id && ItemDB[eq.id] && ItemDB[eq.id][key]) {
        sum += Reforge.statValue(ItemDB[eq.id][key], eq.plus || 0) - ItemDB[eq.id][key];
      }
    }
    return sum;
  }

  recalcStats() {
    const P = CONFIG.PLAYER;
    const cls = this.classDef;
    const clsHp = (cls.bonus && cls.bonus.hp) || 0;
    this.maxHp = P.baseHp + P.hpPerLevel * (this.level - 1) + clsHp + Math.round(this.equipBonus('hp'));
    this.maxSp = P.baseSp + P.spPerLevel * (this.level - 1);
    this.hp = Utils.clamp(this.hp, 0, this.maxHp);
    this.sp = Utils.clamp(this.sp, 0, this.maxSp);
  }

  get attackRange() { return CONFIG.PLAYER.attackRange + this.size * 0.3; }
  // эффективные статы: база + бонусы снаряжения (с заточкой)
  get effStr() { return this.str + this.equipBonus('str'); }
  get effVit() { return this.vit + this.equipBonus('vit'); }
  get effInt() { return this.int + this.equipBonus('int'); }
  get attackDamage() {
    const base = this.effStr * 2 + this.level + this.equipBonus('atk');
    return Math.max(1, Math.round(base * Utils.rand(0.9, 1.2)));
  }
  get defense() { return this.vit + this.equipBonus('def'); }
  get effAgi() { return this.agi + this.equipBonus('agi'); }

  expToNext() {
    return Math.round(CONFIG.EXP_BASE * Math.pow(CONFIG.EXP_GROWTH, this.level - 1));
  }

  unlockedSkills() {
    return Object.values(CONFIG.SKILLS).filter(s => s.unlockLevel <= this.level);
  }

  get expBoost() { return this.buffs.expUntil > Date.now(); }

  gainExp(amount) {
    if (this.expBoost) amount = amount * 2;
    this.exp += amount;
    let leveled = false;
    while (this.exp >= this.expToNext()) {
      this.exp -= this.expToNext();
      this.levelUp();
      leveled = true;
    }
    return leveled;
  }

  levelUp() {
    const P = CONFIG.PLAYER;
    this.level++;
    this.maxHp += P.hpPerLevel;
    this.maxSp += P.spPerLevel;
    this.str += P.strPerLevel;
    this.agi += P.agiPerLevel;
    this.vit += P.vitPerLevel;
    this.int += P.intPerLevel;
    this.hp = this.maxHp;
    this.sp = this.maxSp;
    UI.log(`★ Уровень повышен! Теперь вы ${this.level} уровня.`, 'system');
    UI.showLevelUp();
    this.checkClassEvolution();
    this.checkSkillUnlocks();
  }

  // Смена профессии при достижении уровня
  checkClassEvolution() {
    let next = null;
    for (const ev of CONFIG.CLASS_EVOLUTION) {
      if (this.level >= ev.level && ev.classId !== this.classId) next = ev;
    }
    if (!next) return;
    const cls = CONFIG.CLASSES[next.classId];
    if (!cls) return;
    this.classId = next.classId;
    if (cls.bonus) {
      if (cls.bonus.str) this.str += cls.bonus.str;
      if (cls.bonus.vit) this.vit += cls.bonus.vit;
      if (cls.bonus.hp) this.maxHp += cls.bonus.hp;
      if (cls.bonus.agi) this.agi += cls.bonus.agi;
      if (cls.bonus.int) this.int += cls.bonus.int;
    }
    this.hp = this.maxHp;
    this.sp = this.maxSp;
    UI.log(`★ Смена профессии! Теперь вы: ${cls.name}.`, 'system');
    UI.showLevelUp(`★ ${cls.name}! ★`);
  }

  checkSkillUnlocks() {
    for (const s of Object.values(CONFIG.SKILLS)) {
      if (s.unlockLevel === this.level) {
        UI.log(`★ Открыто умение: ${s.emoji} ${s.name} — ${s.desc}`, 'system');
      }
    }
    UI.refreshSkillWindow();
  }

  // ---------- Инвентарь ----------
  addItem(item) {
    const existing = this.inventory.find(i => i.id === item.id);
    if (existing) existing.count += 1;
    else this.inventory.push({ ...item, count: 1 });
  }

  addItems(item, count = 1) {
    const existing = this.inventory.find(i => i.id === item.id);
    if (existing) existing.count += count;
    else this.inventory.push({ ...item, count });
  }

  itemCount(id) {
    const it = this.inventory.find(i => i.id === id);
    return it ? it.count : 0;
  }

  removeItem(id, count = 1) {
    const item = this.inventory.find(i => i.id === id);
    if (!item || item.count < count) return false;
    item.count -= count;
    if (item.count <= 0) this.inventory.splice(this.inventory.indexOf(item), 1);
    return true;
  }

  // ---------- Экипировка ----------
  equipItem(id, plus = 0) {
    const def = ItemDB[id];
    if (!def || !def.slot) return false;
    if (!this.removeItem(id, 1)) return false;
    // парные слоты: кольцо/серьга — в первый пустой из пары
    let slot = def.slot;
    if (slot === 'ring') slot = (!this.equipment.ring1 || !this.equipment.ring1.id) ? 'ring1' : 'ring2';
    if (slot === 'earring') slot = (!this.equipment.earring1 || !this.equipment.earring1.id) ? 'earring1' : 'earring2';
    const prev = this.equipment[slot];
    if (prev && prev.id) this._returnToInventory(prev.id, prev.plus || 0);
    this.equipment[slot] = { id, plus: plus || 0 };
    this.recalcStats();
    const plusTxt = plus ? ` +${plus}` : '';
    UI.log(`Вы экипируете: ${def.emoji} ${def.name}${plusTxt}`, 'info');
    UI.refreshAll();
    return true;
  }

  unequipItem(slot) {
    const eq = this.equipment[slot];
    if (!eq || !eq.id) return false;
    this.equipment[slot] = null;
    this._returnToInventory(eq.id, eq.plus || 0);
    this.recalcStats();
    const plusTxt = eq.plus ? ` +${eq.plus}` : '';
    UI.log(`Вы сняли: ${ItemDB[eq.id].name}${plusTxt}`, 'info');
    UI.refreshAll();
    return true;
  }

  // кладёт предмет обратно в сумку, сохраняя заточку
  _returnToInventory(id, plus) {
    const def = ItemDB[id];
    if (!def) return;
    const existing = this.inventory.find(i => i.id === id);
    if (existing) {
      existing.count += 1;
      if (plus) existing.plus = Math.max(existing.plus || 0, plus);
    } else {
      const entry = { ...def, count: 1 };
      if (plus) entry.plus = plus;
      this.inventory.push(entry);
    }
  }

  // ---------- Использование ----------
  useItemById(id) {
    const idx = this.inventory.findIndex(i => i.id === id);
    if (idx < 0) { UI.log('Предмета нет в сумке.', 'info'); return false; }
    return this.useItem(idx);
  }

  useItem(index) {
    const item = this.inventory[index];
    if (!item) return false;
    if (item.slot) { // снаряжение — экипируем (с заточкой, если была)
      return this.equipItem(item.id, item.plus || 0);
    }
    if (item.openEnchant) { // свиток/кристалл заточки — открываем окно, выбрав подходящий слот
      UI.openEnchant(null, item);
      return true;
    }
    if (item.teleport) { // свиток телепорта — в центр локации
      if (typeof Main !== 'undefined' && Main.teleportCenter(item.teleport)) {
        item.count--;
        if (item.count <= 0) this.inventory.splice(index, 1);
        UI.refreshAll();
        return true;
      }
      UI.log('Этот свиток сейчас не сработал.', 'info');
      return false;
    }
    if (item.buff === 'exp') {
      this.buffs.expUntil = Date.now() + 10 * 60 * 1000;
      UI.log(`📿 ${item.name}: x2 опыт на 10 минут!`, 'info');
      item.count--;
      if (item.count <= 0) this.inventory.splice(index, 1);
      UI.refreshAll();
      return true;
    }
    if (item.heal) {
      if (this.hp >= this.maxHp) { UI.log('Здоровье уже полное.', 'info'); return false; }
      this.hp = Utils.clamp(this.hp + item.heal, 0, this.maxHp);
      UI.log(`Вы используете ${item.name}. +${item.heal} HP`, 'info');
    } else if (item.sp) {
      if (this.sp >= this.maxSp) { UI.log('Мана уже полная.', 'info'); return false; }
      this.sp = Utils.clamp(this.sp + item.sp, 0, this.maxSp);
      UI.log(`Вы используете ${item.name}. +${item.sp} SP`, 'info');
    } else {
      return false;
    }
    item.count--;
    if (item.count <= 0) this.inventory.splice(index, 1);
    UI.refreshAll();
    return true;
  }

  useSkill(id) {
    const skill = CONFIG.SKILLS[id];
    if (!skill) return false;
    if (skill.unlockLevel > this.level) { UI.log('Умение ещё не открыто.', 'info'); return false; }
    const now = performance.now();
    if ((this.skillCooldowns[id] || 0) > now) { UI.log('Умение ещё перезаряжается.', 'info'); return false; }
    if (this.sp < skill.sp) { UI.log('Недостаточно маны.', 'info'); return false; }

    if (skill.type === 'attack') {
      if (!this.target || this.target.dead) { UI.log('Сначала выберите цель.', 'info'); return false; }
      const d = Utils.dist(this.x, this.y, this.target.x, this.target.y);
      if (d > skill.range + this.target.size) { UI.log('Цель слишком далеко.', 'info'); return false; }
    }

    this.sp -= skill.sp;
    this.skillCooldowns[id] = now + skill.cooldown;

    if (skill.type === 'attack') {
      this.attackAnim = 1;
      this.facing = this.target.x >= this.x ? 1 : -1;
      const dmg = Math.max(1, Math.round(this.attackDamage * skill.mult - Math.floor(this.target.def.def * 0.6)));
      UI.log(`Вы применяете ${skill.emoji} ${skill.name}!`, 'combat');
      this.target.takeDamage(dmg);
      Combat.spawnDamageText(this.target.x, this.target.y - this.target.size - 14, `${skill.name}!`, '#ffd27a');
      game.camera.shake(4);
    } else if (skill.type === 'heal') {
      this.hp = Utils.clamp(this.hp + skill.amount, 0, this.maxHp);
      UI.log(`${skill.emoji} ${skill.name}: +${skill.amount} HP`, 'info');
      Combat.spawnDamageText(this.x, this.y - 44, `+${skill.amount}`, '#7dff9e');
    } else if (skill.type === 'aoe') {
      UI.log(`Вы применяете ${skill.emoji} ${skill.name}!`, 'combat');
      let hit = 0;
      for (const m of game.monsters) {
        if (m.dead) continue;
        if (Utils.dist(this.x, this.y, m.x, m.y) <= skill.radius + m.size) {
          const dmg = Math.max(1, Math.round(this.attackDamage * skill.mult - Math.floor(m.def.def * 0.6)));
          m.takeDamage(dmg);
          hit++;
        }
      }
      if (!hit) UI.log('Рядом нет врагов.', 'info');
      game.camera.shake(5);
    }
    // показываем умение остальным игрокам на карте
    if (Net.connected) {
      Net.send({ type: 'pskill', skill: id, x: Math.round(this.x), y: Math.round(this.y) });
    }
    UI.refreshBars();
    return true;
  }

  takeDamage(dmg, attacker) {
    // получен урон — сбор ресурсов прерывается
    if (this.channel && typeof Gather !== 'undefined') {
      Gather.cancel(this, 'Сбор прерван — вас атаковали!');
    }
    const reduced = Math.max(1, dmg - Math.floor(this.defense * 0.5));
    this.hp -= reduced;
    Combat.spawnDamageText(this.x, this.y - 30, reduced, '#ff6b5e');
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      Net.selfDead = true; // серверный ИИ не будет выбирать меня целью
      UI.showDeath();
      UI.log(`Вы погибли от ${attacker ? (attacker.def ? attacker.def.name : attacker.name) : 'неизвестного врага'}...`, 'combat');
    }
    UI.refreshAll();
  }

  respawn() {
    this.dead = false;
    Net.selfDead = false;
    this.hp = this.maxHp;
    this.sp = this.maxSp;
    this.x = game.map.spawn.x;
    this.y = game.map.spawn.y;
    this.path = null;
    this.target = null;
    // не возрождаемся ровно на портал (иначе мгновенный телепорт назад)
    game.portalCooldown = 3;
    for (const portal of game.map.portals) {
      const w = game.map.tileToWorld(portal.tx, portal.ty);
      const d = Utils.dist(this.x, this.y, w.x, w.y);
      if (d < 40) {
        const ang = (d > 1) ? Math.atan2(this.y - w.y, this.x - w.x) : 0.7;
        this.x = w.x + Math.cos(ang) * 52;
        this.y = w.y + Math.sin(ang) * 52;
      }
    }
    UI.hideDeath();
    UI.log('Вы воскресли.', 'system');
    UI.refreshAll();
  }

  // текущий вес сумки
  carryWeight() {
    return this.inventory.reduce((s, i) => s + (i.weight || 0) * i.count, 0);
  }

  // допустимый вес с учётом талисманов (+N к вместимости)
  get maxWeight() {
    return (CONFIG.PLAYER.maxWeight || 1000) + Math.round(this.equipBonus('weightBonus'));
  }

  // скорость с учётом перегруза: полная до самого лимита (1000),
  // выше лимита — линейно падает до 0 при +50% сверхлимитного веса
  moveFactor() {
    const max = this.maxWeight;
    const carry = this.carryWeight();
    if (carry <= max) return 1;
    const over = (carry - max) / max; // 0..0.5+
    return Utils.clamp(1 - over * 2, 0, 1);
  }

  update(dt) {
    if (this.dead) return;
    this.updateAttackAnim(dt);
    if (this.attackCooldown > 0) this.attackCooldown -= dt * 1000;

    // регенерация
    this.regenTimer += dt;
    if (this.regenTimer >= 2) {
      this.regenTimer = 0;
      this.hp = Utils.clamp(this.hp + 1 + Math.floor(this.effVit / 5), 0, this.maxHp);
      this.sp = Utils.clamp(this.sp + 1, 0, this.maxSp);
      UI.refreshBars();
    }

    // преследование цели
    if (this.target && !this.target.dead) {
      const d = Utils.dist(this.x, this.y, this.target.x, this.target.y);
      if (d <= this.attackRange) {
        this.path = null;
        if (this.attackCooldown <= 0) {
          this.attack(this.target);
        }
      } else if (!this.path || this.path.length === 0) {
        if (!this._chaseTimer || performance.now() - this._chaseTimer > 400) {
          this._chaseTimer = performance.now();
          this.buildPathTo(this.target.x, this.target.y);
        }
      }
    } else if (this.target && this.target.dead) {
      this.target = null;
      this.path = null;
    }

    // перегруз: чем тяжелее сумка — тем медленнее; при 100% веса — полная остановка
    const f = this.moveFactor();
    if (f <= 0) {
      if (!this._overloaded) {
        this._overloaded = true;
        UI.log('🏋️ Перегруз! Сумка полна — вы не можете двигаться. Продайте или сбросьте вещи.', 'system');
      }
      return;
    }
    if (this._overloaded && f > 0) this._overloaded = false;
    const speedBonus = 1 + this.equipBonus('speedPct') / 100; // талисманы скорости
    this.moveAlongPath(dt, this.moveSpeed * f * speedBonus);
  }

  attack(monster) {
    this.attackCooldown = CONFIG.PLAYER.attackSpeed;
    this.attackAnim = 1;
    this.facing = monster.x >= this.x ? 1 : -1;
    Combat.playerAttack(this, monster);
  }

  // Данные для сохранения на сервер
  toSaveData() {
    return {
      level: this.level, exp: this.exp, zeny: this.zeny,
      str: this.str, agi: this.agi,
      vit: this.vit, int: this.int,
      maxHp: this.maxHp, maxSp: this.maxSp,
      hp: Math.ceil(this.hp), sp: Math.ceil(this.sp),
      classId: this.classId,
      map: game.map.id, x: this.x, y: this.y,
      inventory: this.inventory.map(i => {
        const o = { id: i.id, count: i.count };
        if (i.plus) o.plus = i.plus;
        return o;
      }),
      equipment: { ...this.equipment },
      hotbar: this.hotbar,
      quests: JSON.parse(JSON.stringify(this.quests)),
      buffs: { ...this.buffs },
    };
  }
}