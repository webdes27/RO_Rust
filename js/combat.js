// ============Combat: урон, эффекты ============
const Combat = {
  effects: [], // всплывающие тексты и эффекты

  playerAttack(player, monster) {
    const dmg = player.attackDamage;
    const reduced = Math.max(1, dmg - Math.floor(monster.def.def * 0.6));
    // шанс промаха от ловкости
    const hitChance = 0.9 + (player.effAgi - monster.def.level) * 0.01;
    if (!Utils.chance(Math.min(0.98, hitChance))) {
      this.spawnDamageText(monster.x, monster.y - monster.size, 'Промах', '#b8b8b8');
      UI.log(`Вы промахиваетесь по ${monster.def.name}.`, 'combat');
      return;
    }
    monster.takeDamage(reduced);
    game.camera.shake(2);
  },

  spawnDamageText(x, y, text, color) {
    if (typeof UI !== 'undefined' && UI.opts && UI.opts.dmgText === false) return;
    this.effects.push({
      type: 'text', x, y, text: String(text), color,
      vy: -46, life: 1.1, maxLife: 1.1, size: 17,
    });
  },

  spawnExpEffect(x, y, exp) {
    this.effects.push({
      type: 'text', x, y, text: `+${exp} EXP`, color: '#ffe27a',
      vy: -34, life: 1.4, maxLife: 1.4, size: 14,
    });
    // золотые искры
    for (let i = 0; i < 10; i++) {
      this.effects.push({
        type: 'spark',
        x: x + Utils.rand(-14, 14), y: y + Utils.rand(-10, 10),
        vx: Utils.rand(-50, 50), vy: Utils.rand(-90, -30),
        color: '#ffe27a', life: 0.8, maxLife: 0.8,
      });
    }
  },

  // магическая стрела от моба к игроку
  spawnMagicEffect(x, y, tx, ty) {
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      this.effects.push({
        type: 'spark', x: x + (tx - x) * t, y: y + (ty - y) * t - Math.sin(t * Math.PI) * 24,
        vx: 0, vy: 0, color: '#c77dff', life: 0.5, maxLife: 0.5,
      });
    }
  },

  // «облачко» при удалённой смерти моба
  spawnPoof(x, y) {
    for (let i = 0; i < 8; i++) {
      this.effects.push({
        type: 'spark', x: x + Utils.rand(-10, 10), y: y + Utils.rand(-14, 4),
        vx: Utils.rand(-40, 40), vy: Utils.rand(-70, -20),
        color: '#cfd6dd', life: 0.6, maxLife: 0.6,
      });
    }
  },

  spawnDropEffect(x, y, emoji) {
    this.effects.push({
      type: 'emoji', x, y: y - 10, emoji,
      vy: -40, life: 1.2, maxLife: 1.2, size: 20,
    });
  },

  update(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.life -= dt;
      if (e.vy !== undefined) e.y += e.vy * dt;
      if (e.vx !== undefined) { e.x += e.vx * dt; e.y += (e.vy || 0) * dt; e.vy += 120 * dt; }
      if (e.life <= 0) this.effects.splice(i, 1);
    }
  },

  draw(ctx) {
    for (const e of this.effects) {
      const alpha = Utils.clamp(e.life / e.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      if (e.type === 'text') {
        ctx.font = `bold ${e.size}px Segoe UI`;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.lineWidth = 3;
        ctx.strokeText(e.text, e.x, e.y);
        ctx.fillStyle = e.color;
        ctx.fillText(e.text, e.x, e.y);
      } else if (e.type === 'spark') {
        ctx.fillStyle = e.color;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'emoji') {
        ctx.font = `${e.size}px Segoe UI Emoji`;
        ctx.fillText(e.emoji, e.x, e.y);
      }
      ctx.restore();
    }
  },
};