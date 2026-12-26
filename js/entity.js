// ============ Базовая сущность ============
class Entity {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.kind = 'entity';
    this.facing = 1;
    this.size = 30;
    this.bobOffset = Math.random() * 10;
    this.attackAnim = 0; // 1..0, затухает
    this.path = null;    // массив тайлов для движения
    this.dead = false;
  }

  get tilePos() {
    return game.map.worldToTile(this.x, this.y);
  }

  // Движение по пути с коллизиями
  moveAlongPath(dt, speed) {
    if (!this.path || this.path.length === 0) return false;

    const next = this.path[0];
    const target = game.map.tileToWorld(next.tx, next.ty);
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const d = Math.hypot(dx, dy);
    const step = speed * dt;

    if (d <= step) {
      this.x = target.x;
      this.y = target.y;
      this.path.shift();
    } else {
      this.x += (dx / d) * step;
      this.y += (dy / d) * step;
      if (Math.abs(dx) > 0.5) this.facing = dx > 0 ? 1 : -1;
    }
    return true;
  }

  buildPathTo(wx, wy) {
    const from = this.tilePos;
    const to = game.map.worldToTile(wx, wy);
    const path = game.map.findPath(from.tx, from.ty, to.tx, to.ty);
    if (path && path.length > 0) {
      this.path = path;
      return true;
    }
    return false;
  }

  updateAttackAnim(dt) {
    if (this.attackAnim > 0) {
      this.attackAnim = Math.max(0, this.attackAnim - dt * 3);
    }
  }
}