// ============ Монстры ============
class Monster extends Entity {
  constructor(def, x, y) {
    super(x, y);
    this.kind = 'monster';
    this.def = def;
    this.size = 26 + def.level * 1.5;

    this.maxHp = def.hp;
    this.hp = def.hp;
    this.mid = null;          // id на сервере (для синхронизации)
    this.synced = false;      // монителем управляет сервер
    this.maxSp = def.mp || 0; // мана магических мобов
    this.sp = this.maxSp;
    this.attackCooldown = Utils.rand(0, def.attackRange);
    this.state = 'idle'; // idle | wander | chase | attack | dead
    this.wanderTimer = Utils.rand(1, 4);
    this.respawnTimer = 0;
    this.spawnX = x;
    this.spawnY = y;
    this.homeRadius = 260;
  }

  update(dt) {
    // серверные монстры: позиции присылает сервер (mmove), ИИ локально не считаем
    if (this.synced) return this.updateSynced(dt);

    if (this.dead) {
      this.respawnTimer -= dt * 1000;
      if (this.respawnTimer <= 0) this.respawn();
      return;
    }

    this.updateAttackAnim(dt);
    this.attackCooldown -= dt * 1000;
    if (this.maxSp > 0 && this.sp < this.maxSp) this.sp = Math.min(this.maxSp, this.sp + dt * 3);

    const p = game.player;
    const dPlayer = p.dead ? Infinity : Utils.dist(this.x, this.y, p.x, p.y);
    const dHome = Utils.dist(this.x, this.y, this.spawnX, this.spawnY);

    // выбор поведения
    if (dPlayer < this.def.aggroRange && dHome < this.homeRadius * 2.2) {
      this.state = dPlayer <= this.def.attackRange ? 'attack' : 'chase';
    } else if (dHome > this.homeRadius) {
      this.state = 'chase'; // возвращаемся домой
    } else if (this.wanderTimer > 0) {
      this.state = 'idle';
    } else {
      this.state = 'wander';
    }

    switch (this.state) {
      case 'idle':
        this.wanderTimer -= dt;
        this.path = null;
        break;

      case 'wander': {
        if (!this.path || this.path.length === 0) {
          const spot = game.map.randomWalkableNear(this.spawnX, this.spawnY, 1, 4);
          this.buildPathTo(spot.x, spot.y);
          this.wanderTimer = Utils.rand(2, 6);
        }
        this.moveAlongPath(dt, this.def.speed);
        break;
      }

      case 'chase': {
        const target = dHome > this.homeRadius ? { x: this.spawnX, y: this.spawnY } : p;
        if (this.state === 'chase' && dPlayer <= this.def.attackRange) break; // дошли — атакуем в след. кадре
        if (!this.path || this.path.length === 0) {
          if (!this._chaseTimer || performance.now() - this._chaseTimer > 500) {
            this._chaseTimer = performance.now();
            this.buildPathTo(target.x, target.y);
          }
        }
        this.moveAlongPath(dt, this.def.speed);
        break;
      }

      case 'attack': {
        this.path = null;
        this.facing = p.x >= this.x ? 1 : -1;
        if (this.attackCooldown <= 0) {
          this.attackCooldown = 1400;
          this.attackAnim = 1;
          // магические мобы тратят ману на заклинания
          if (this.def.magic && this.sp >= 15 && Utils.chance(0.35)) {
            this.sp -= 15;
            const dmg = Math.round(this.def.atk * 1.5 * Utils.rand(0.9, 1.2));
            p.takeDamage(dmg, this);
            Combat.spawnDamageText(p.x + Utils.rand(-10, 10), p.y - 46, dmg, '#c77dff');
            Combat.spawnMagicEffect(this.x, this.y - this.size, p.x, p.y);
          } else {
            const dmg = Math.round(this.def.atk * Utils.rand(0.85, 1.25));
            p.takeDamage(dmg, this);
            Combat.spawnDamageText(p.x + Utils.rand(-10, 10), p.y - 40, dmg, '#ff9d5c');
          }
        }
        break;
      }
    }
  }

  takeDamage(dmg) {
    this.hp -= dmg;
    Combat.spawnDamageText(this.x + Utils.rand(-12, 12), this.y - this.size, dmg, '#ffffff');
    // краткий «отскок» — отталкивание не делаем, но прерываем блуждание
    this.state = 'chase';
    // сообщаем серверу: hp синхронизируется между клиентами
    if (this.mid && Net.connected) {
      Net.send({ type: 'mdmg', mid: this.mid, dmg });
      if (this.hp <= 0) {
        // смерть подтверждает сервер (mdie), награды приходят отдельными сообщениями
        this.hp = 0;
        if (game.player.target === this) game.player.target = null;
      }
      return;
    }
    if (this.hp <= 0) this.die();
  }

  // плавное движение к серверной позиции (монстрами управляет сервер)
  updateSynced(dt) {
    if (this.dead) return; // оживляет сервер (mspawn)
    this.updateAttackAnim(dt);
    if (this.maxSp > 0 && this.sp < this.maxSp) this.sp = Math.min(this.maxSp, this.sp + dt * 3);
    if (this.netX == null) return;
    const dx = this.netX - this.x, dy = this.netY - this.y;
    const d = Math.hypot(dx, dy);
    if (d > 1.5) {
      const step = Math.min(d, Math.max((this.def.speed || 60) * dt * 2.2, dt * 120));
      this.x += dx / d * step;
      this.y += dy / d * step;
      if (this.state !== 'attack') this.facing = dx >= 0 ? 1 : -1;
    } else {
      this.x = this.netX; this.y = this.netY;
    }
    if (this.state !== 'attack') this.state = this.netSt || 'idle';
  }

  // смерть от чужого урона (сервер): без дропа и опыта, только «облачко»
  remoteDie() {
    if (this.dead) return;
    this.dead = true;
    this.hp = 0;
    Combat.spawnPoof(this.x, this.y);
    if (game.player.target === this) game.player.target = null;
  }

  die() {
    this.dead = true;
    this.hp = 0;
    // если монитор серверный — респавном управляет сервер
    this.respawnTimer = this.synced ? Infinity : Utils.rand(12000, 22000);
    if (this.synced && Net.connected && this.mid) {
      Net.send({ type: 'mresp', mid: this.mid, x: this.x, y: this.y });
    }
    if (game.player.target === this) game.player.target = null;

    const p = game.player;
    const zeny = Utils.randInt(this.def.zeny[0], this.def.zeny[1]);
    p.zeny += zeny;
    UI.log(`${this.def.name} повержен! +${this.def.exp} опыта, +${zeny} z.`, 'combat');

    // дроп предмета (только items с random !== false)
    if (Utils.chance(this.def.dropChance)) {
      const pool = CONFIG.DROPS.filter(d => d.random !== false);
      const item = { ...Utils.pick(pool) };
      p.addItem(item);
      UI.log(`Добыча: ${item.emoji} ${item.name}`, 'loot');
      Combat.spawnDropEffect(this.x, this.y, item.emoji);
    }

    // части мобов (крафт-материалы) — снимаем ножом
    let skinned = false;
    for (const part of this.def.parts || []) {
      if (Utils.chance(part.chance)) {
        const def = ItemDB[part.id];
        if (def) {
          p.addItem({ ...def });
          UI.log(`Часть: ${def.emoji} ${def.name}`, 'loot');
          if (typeof Quests !== 'undefined') Quests.onGather(part.id, 1);
          skinned = true;
        }
      }
    }
    if (skinned) {
      p.skin = { until: performance.now() + 900 };
      UI.log(`Вы сняли шкуру с: ${this.def.name}.`, 'loot');
    }

    if (typeof Quests !== 'undefined') Quests.onKill(this.def.id);

    const leveled = p.gainExp(this.def.exp);
    Combat.spawnExpEffect(this.x, this.y - 20, this.def.exp);
    game.camera.shake(4);
    UI.refreshAll();
  }

  respawn() {
    this.dead = false;
    this.hp = this.maxHp;
    const spot = game.map.randomWalkableNear(this.spawnX, this.spawnY, 0.5, 3);
    this.x = spot.x;
    this.y = spot.y;
    this.path = null;
    this.state = 'idle';
  }
}