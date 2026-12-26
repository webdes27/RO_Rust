// ============ Предметы и дроп ============
// (логика инвентаря в Player; здесь — визуальные эффекты дропа)

// Общий индекс предметов: id -> определение (расходники + снаряжение)
const ItemDB = {};
for (const d of CONFIG.DROPS) ItemDB[d.id] = d;
for (const e of CONFIG.EQUIPMENT) ItemDB[e.id] = e;

// ============ Заточка (+N) ============
// Формулы и попытка заточки. Состояние — в player.equipment[slot] = {id, plus}.
const Reforge = {
  // Шанс успеха заточки с (plus) до (plus+1)
  chance(plus) {
    const c = CONFIG.REFORGE.chances;
    const idx = plus + 1;
    return idx < c.length ? c[idx] : 0;
  },
  // Цена заточки: базовая + квадратичный рост
  cost(plus) {
    const r = CONFIG.REFORGE;
    return r.costBase + plus * plus * r.costPerPlus2;
  },
  // Шанс разрушения при провале
  destroyChance(plus) {
    const r = CONFIG.REFORGE;
    if (plus < r.destroyFromPlus) return 0;
    return Math.min(r.destroyMax, (plus - r.destroyFromPlus + 1) * r.destroyPerPlus);
  },
  // На сколько падает заточка при провале (без разрушения)
  dropSteps(plus) {
    const r = CONFIG.REFORGE;
    return 1 + Math.floor(Math.max(0, plus - 3) / r.dropDiv);
  },
  // Максимальная заточка для предмета
  maxPlus() { return CONFIG.REFORGE.maxPlus; },

  // Значение стата предмета с заточкой +N: +6% за уровень, но минимум +1.
  // Благодаря минимуму каждая заточка всегда усиливает предмет — иначе у
  // вещей с малыми статами (+2..+3) прирост 6% съедалось округлением.
  statValue(base, plus) {
    if (!plus) return base;
    return base + plus * Math.max(1, Math.round(base * 0.06));
  },

  // Какой свиток/кристалл нужен для слота: {id, def} или null
  requiredItem(slot) {
    const id = CONFIG.REFORGE.scrolls[slot];
    return id && ItemDB[id] ? { id, def: ItemDB[id] } : null;
  },

  // Попытка заточки предмета в слоте. Возвращает {ok, error} или {ok, result, ...}
  attempt(player, slot) {
    const eq = player.equipment[slot];
    if (!eq || !eq.id) return { ok: false, error: 'Нет предмета в этом слоте' };
    const def = ItemDB[eq.id];
    const plus = eq.plus || 0;
    if (plus >= this.maxPlus()) return { ok: false, error: 'Достигнута максимальная заточка' };

    const req = this.requiredItem(slot);
    if (req && player.itemCount(req.id) < 1) {
      return { ok: false, error: `Нужен предмет: ${req.def.emoji} ${req.def.name} (продаётся у торговцев)` };
    }

    const cost = this.cost(plus);
    if (player.zeny < cost) return { ok: false, error: 'Недостаточно зены' };

    player.zeny -= cost; // цена списывается всегда, даже при провале
    if (req) player.removeItem(req.id, 1); // свиток/кристалл расходуется при каждой попытке
    const success = Math.random() < this.chance(plus);

    if (success) {
      eq.plus = plus + 1;
      player.recalcStats();
      return { ok: true, result: 'up', plus: eq.plus, name: def.name, emoji: def.emoji, cost };
    }

    // провал: разрушение или откат
    if (Math.random() < this.destroyChance(plus)) {
      player.equipment[slot] = null;
      player.recalcStats();
      return { ok: true, result: 'destroy', name: def.name, emoji: def.emoji, plus, cost };
    }
    const drop = this.dropSteps(plus);
    const newPlus = Math.max(0, plus - drop);
    eq.plus = newPlus;
    player.recalcStats();
    return { ok: true, result: 'down', from: plus, plus: newPlus, name: def.name, emoji: def.emoji, cost };
  },
};

class Drop {
  constructor(x, y, item) {
    this.x = x;
    this.y = y;
    this.item = item;
    this.life = 12; // сек
  }
}

class DropsManager {
  constructor() {
    this.drops = [];
  }

  spawn(x, y, item) {
    this.drops.push(new Drop(x + Utils.rand(-8, 8), y + Utils.rand(-8, 8), item));
  }

  update(dt) {
    const p = game.player;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.life -= dt;
      // подбор при касании
      if (!p.dead && Utils.dist(p.x, p.y, d.x, d.y) < 34) {
        p.addItem(d.item);
        UI.log(`Поднято: ${d.item.emoji} ${d.item.name}`, 'loot');
        this.drops.splice(i, 1);
        UI.refreshAll();
        continue;
      }
      if (d.life <= 0) this.drops.splice(i, 1);
    }
  }

  draw(ctx) {
    for (const d of this.drops) {
      const t = performance.now() * 0.003;
      const bob = Math.sin(t + d.x) * 3;
      ctx.save();
      ctx.font = '22px Segoe UI Emoji';
      ctx.textAlign = 'center';
      // свечение
      ctx.shadowColor = '#ffe27a';
      ctx.shadowBlur = 12;
      ctx.fillText(d.item.emoji, d.x, d.y + bob);
      ctx.restore();
    }
  }
}