// ============ Отрисовка (тайлы и существа рисуются кодом) ============
const Sprites = {
  // Кэш предрендеренных тайлов
  tileCache: new Map(),

  drawTile(ctx, map, tx, ty) {
    const key = map.tileAt(tx, ty);
    const S = CONFIG.TILE_SIZE;
    const x = tx * S, y = ty * S;

    // базовый травинок-паттерн через хэш тайла (детерминированный)
    const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;

    let cached = this.tileCache.get(key);
    if (!cached) {
      cached = this.renderBaseTile(key, S, hash);
      this.tileCache.set(key, cached);
    }
    ctx.drawImage(cached, x, y);

    // вариации деталей поверх
    if (key === TILE.GRASS && hash % 7 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(x + (hash % 30), y + ((hash >> 3) % 30), 3, 3);
    }
    if (key === TILE.FLOWER) {
      const colors = ['#ff8fb3', '#ffd75e', '#b39dff', '#ffffff'];
      for (let i = 0; i < 3; i++) {
        const fx = x + ((hash >> (i * 4)) % (S - 12)) + 6;
        const fy = y + ((hash >> (i * 4 + 2)) % (S - 12)) + 6;
        ctx.fillStyle = colors[(hash + i) % colors.length];
        ctx.beginPath();
        ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  },

  renderBaseTile(key, S, hash) {
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const g = c.getContext('2d');

    switch (key) {
      case TILE.GRASS: {
        g.fillStyle = '#4a7c3f';
        g.fillRect(0, 0, S, S);
        g.fillStyle = 'rgba(0,0,0,0.06)';
        for (let i = 0; i < 4; i++) {
          g.fillRect((hash >> (i * 3)) % (S - 6), (hash >> (i * 3 + 2)) % (S - 6), 4, 2);
        }
        g.fillStyle = 'rgba(255,255,255,0.05)';
        g.fillRect((hash >> 5) % (S - 8), (hash >> 7) % (S - 8), 3, 3);
        break;
      }
      case TILE.PATH: {
        g.fillStyle = '#a08654';
        g.fillRect(0, 0, S, S);
        g.fillStyle = 'rgba(0,0,0,0.08)';
        g.beginPath();
        g.arc((hash % 20) + 14, ((hash >> 4) % 20) + 14, 8, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.07)';
        g.beginPath();
        g.arc(((hash >> 6) % 24) + 12, ((hash >> 8) % 24) + 12, 5, 0, Math.PI * 2);
        g.fill();
        break;
      }
      case TILE.FLOWER: {
        g.fillStyle = '#508a44';
        g.fillRect(0, 0, S, S);
        break;
      }
      case TILE.WATER: {
        const grad = g.createLinearGradient(0, 0, S, S);
        grad.addColorStop(0, '#2a6b9e');
        grad.addColorStop(1, '#1d5380');
        g.fillStyle = grad;
        g.fillRect(0, 0, S, S);
        g.strokeStyle = 'rgba(255,255,255,0.15)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(6, (hash % 16) + 12);
        g.quadraticCurveTo(S / 2, (hash % 16) + 6, S - 6, (hash % 16) + 14);
        g.stroke();
        break;
      }
      case TILE.TREE: {
        // трава под деревом
        g.fillStyle = '#3e6b36';
        g.fillRect(0, 0, S, S);
        // крона
        g.fillStyle = '#274d22';
        g.beginPath();
        g.arc(S / 2, S / 2 + 2, S * 0.44, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#356b2c';
        g.beginPath();
        g.arc(S / 2 - 4, S / 2 - 4, S * 0.34, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#4a8a3d';
        g.beginPath();
        g.arc(S / 2 - 8, S / 2 - 9, S * 0.2, 0, Math.PI * 2);
        g.fill();
        break;
      }
      case TILE.ROCK: {
        g.fillStyle = '#4a7c3f';
        g.fillRect(0, 0, S, S);
        g.fillStyle = '#7a7d82';
        g.beginPath();
        g.moveTo(S * 0.2, S * 0.8);
        g.lineTo(S * 0.35, S * 0.3);
        g.lineTo(S * 0.6, S * 0.22);
        g.lineTo(S * 0.82, S * 0.55);
        g.lineTo(S * 0.7, S * 0.82);
        g.closePath();
        g.fill();
        g.fillStyle = '#9ba0a6';
        g.beginPath();
        g.moveTo(S * 0.35, S * 0.3);
        g.lineTo(S * 0.6, S * 0.22);
        g.lineTo(S * 0.62, S * 0.5);
        g.closePath();
        g.fill();
        break;
      }
      case TILE.SAND: {
        g.fillStyle = '#d8b56a';
        g.fillRect(0, 0, S, S);
        g.fillStyle = 'rgba(160,120,50,0.25)';
        for (let i = 0; i < 3; i++) {
          g.fillRect((hash >> (i * 3)) % (S - 10), (hash >> (i * 3 + 2)) % (S - 6), 8, 2);
        }
        g.fillStyle = 'rgba(255,240,200,0.25)';
        g.fillRect((hash >> 5) % (S - 6), (hash >> 7) % (S - 6), 3, 3);
        break;
      }
      case TILE.CACTUS: {
        g.fillStyle = '#d8b56a';
        g.fillRect(0, 0, S, S);
        // кактус
        g.fillStyle = '#3f7d3a';
        g.beginPath();
        g.roundRect(S * 0.4, S * 0.15, S * 0.2, S * 0.7, S * 0.1);
        g.fill();
        g.beginPath();
        g.roundRect(S * 0.18, S * 0.3, S * 0.14, S * 0.35, S * 0.07);
        g.fill();
        g.beginPath();
        g.roundRect(S * 0.68, S * 0.22, S * 0.14, S * 0.4, S * 0.07);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.fillRect(S * 0.44, S * 0.2, 2, S * 0.55);
        break;
      }
      case TILE.ROAD: {
        g.fillStyle = '#8f8a80';
        g.fillRect(0, 0, S, S);
        // брусчатка
        g.strokeStyle = 'rgba(60,55,48,0.5)';
        g.lineWidth = 1.5;
        const half = S / 2;
        for (let yy = 0; yy < 2; yy++) {
          for (let xx = 0; xx < 2; xx++) {
            const ox = (xx + (yy % 2) * 0.5) * half;
            g.strokeRect(ox % S, yy * half, half, half);
          }
        }
        g.fillStyle = 'rgba(255,255,255,0.06)';
        g.fillRect((hash % 30) + 4, ((hash >> 4) % 30) + 4, 5, 3);
        break;
      }
      case TILE.WALL: {
        // стена здания — кирпич
        g.fillStyle = '#9c6b4a';
        g.fillRect(0, 0, S, S);
        g.strokeStyle = 'rgba(70,45,28,0.6)';
        g.lineWidth = 1.5;
        for (let row = 0; row < 4; row++) {
          const yy = row * (S / 4);
          g.beginPath(); g.moveTo(0, yy); g.lineTo(S, yy); g.stroke();
          const off = row % 2 ? S / 4 : 0;
          for (let col = 0; col <= 2; col++) {
            const xx = (off + col * (S / 2)) % S;
            g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx, yy + S / 4); g.stroke();
          }
        }
        // окно
        if (hash % 3 !== 0) {
          g.fillStyle = '#2c3e50';
          g.fillRect(S * 0.3, S * 0.28, S * 0.4, S * 0.4);
          g.strokeStyle = '#5d4037';
          g.lineWidth = 2;
          g.strokeRect(S * 0.3, S * 0.28, S * 0.4, S * 0.4);
          g.beginPath();
          g.moveTo(S * 0.5, S * 0.28); g.lineTo(S * 0.5, S * 0.68);
          g.moveTo(S * 0.3, S * 0.48); g.lineTo(S * 0.7, S * 0.48);
          g.stroke();
        }
        break;
      }
      case TILE.DOOR: {
        // стена + деревянная дверь
        g.fillStyle = '#9c6b4a';
        g.fillRect(0, 0, S, S);
        g.fillStyle = '#5d4037';
        g.beginPath();
        g.roundRect(S * 0.25, S * 0.2, S * 0.5, S * 0.8, [S * 0.25, S * 0.25, 0, 0]);
        g.fill();
        g.strokeStyle = '#3e2a24';
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = '#c9a84c';
        g.beginPath();
        g.arc(S * 0.62, S * 0.6, 2.5, 0, Math.PI * 2);
        g.fill();
        break;
      }
      case TILE.FOUNTAIN: {
        g.fillStyle = '#8f8a80';
        g.fillRect(0, 0, S, S);
        g.fillStyle = '#7a8894';
        g.beginPath();
        g.arc(S / 2, S / 2, S * 0.42, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#3fa7d6';
        g.beginPath();
        g.arc(S / 2, S / 2, S * 0.32, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.5)';
        g.beginPath();
        g.arc(S / 2 - 4, S / 2 - 4, 4, 0, Math.PI * 2);
        g.fill();
        break;
      }
    }
    return c;
  },

  // Портал — светящееся кольцо
  drawPortal(ctx, x, y, time, label) {
    const t = time * 0.002;
    const pulse = 0.75 + Math.sin(t * 2) * 0.25;
    ctx.save();
    ctx.translate(x, y);
    // свечение
    const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 34);
    grad.addColorStop(0, `rgba(140, 200, 255, ${0.55 * pulse})`);
    grad.addColorStop(1, 'rgba(140, 200, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();
    // кольцо
    ctx.strokeStyle = `rgba(170, 220, 255, ${0.9 * pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.5 * pulse})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 7, 0, 0, Math.PI * 2);
    ctx.stroke();
    // подпись
    ctx.font = 'bold 11px Segoe UI';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 3;
    ctx.strokeText(label, 0, -22);
    ctx.fillStyle = '#bfe3ff';
    ctx.fillText(label, 0, -22);
    ctx.restore();
  },

  // NPC
  drawNPC(ctx, npc, time) {
    const bob = Math.sin(time * 0.003 + npc.x) * 2;
    ctx.save();
    ctx.translate(npc.wx, npc.wy + bob);
    // тень
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 20 - bob, 16, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    // тело: анимированный ассет (Assets) > кастомный спрайт-картинка > эмодзи
    const spr = npc.sprite;
    let drawn = false;
    if (spr && typeof Assets !== 'undefined' && Assets.has(spr)) {
      drawn = Assets.drawAnim(ctx, spr, 'idle', time, 0, 18, 46, 1);
    }
    if (!drawn && spr && typeof GameData !== 'undefined') {
      const img = GameData.getImage(spr);
      if (GameData.isImageReady(img)) {
        const h = 46;
        const w = h * (img.naturalWidth / img.naturalHeight || 1);
        ctx.drawImage(img, -w / 2, 18 - h, w, h);
        drawn = true;
      }
    }
    if (!drawn) {
      ctx.font = '30px Segoe UI Emoji';
      ctx.textAlign = 'center';
      ctx.fillText(npc.emoji, 0, 10);
    }
    // имя
    ctx.font = 'bold 11px Segoe UI';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 3;
    ctx.strokeText(npc.name, 0, -20);
    ctx.fillStyle = npc.type === 'shop' ? '#ffe27a' : '#a8d8ff';
    ctx.fillText(npc.name, 0, -20);
    ctx.restore();
  },

  // Существа: спрайт-анимация (Assets) либо процедурное «чиби»-тело
  drawCreature(ctx, ent, time) {
    const { x, y } = ent;
    const size = ent.size || 30;
    const bob = Math.sin(time * 0.004 + (ent.bobOffset || 0)) * 2.5;
    const facing = ent.facing || 1;

    // --- слой 2.0: анимированный спрайт, если для существа есть ассет ---
    const sprId = this.resolveSpriteId(ent);
    if (typeof Assets !== 'undefined' && sprId && Assets.has(sprId)) {
      const st = this.animState(ent);
      const anim = Assets.pickAnim(sprId, st);
      if (anim) {
        // для анимаций без цикла (атака) отсчёт кадров — от начала анимации
        if (st === 'attack' && ent._lastAnimState !== 'attack') ent._animStart = time;
        ent._lastAnimState = st;
        const t = (st === 'attack' && ent._animStart != null) ? time - ent._animStart : time;
        ctx.save();
        ctx.translate(x, y + bob);
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.ellipse(0, size * 0.55 - bob, size * 0.6, size * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
        Assets.drawAnim(ctx, sprId, anim, t, 0, size * 0.55, size * 2.2, facing);
        ctx.restore();
        this.drawNamePlate(ctx, ent, size, bob);
        return;
      }
    }

    ctx.save();
    ctx.translate(x, y + bob);

    // тень
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, size * 0.55 - bob, size * 0.6, size * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    if (ent.kind === 'player') {
      this.drawHero(ctx, size, facing, ent);
    } else {
      this.drawMonster(ctx, ent, size, facing, time);
    }

    ctx.restore();

    // имя и ХП над головой
    this.drawNamePlate(ctx, ent, size, bob);
  },

  // id спрайт-ассета для существа: монстры — из def.sprite, игроки — из класса
  resolveSpriteId(ent) {
    if (ent.kind === 'monster') return ent.def ? ent.def.sprite : null;
    if (ent.kind === 'player' || ent.remote) {
      const cls = (typeof CONFIG !== 'undefined' && ent.classId) ? CONFIG.CLASSES[ent.classId] : null;
      return (cls && cls.sprite) || null;
    }
    return null;
  },

  // состояние для выбора анимации: die > attack > walk > idle
  animState(ent) {
    if (ent.dead) return 'die';
    if (ent.attackAnim > 0) return 'attack';
    if (ent.remote) {
      const d = Math.abs((ent.tx != null ? ent.tx : ent.x) - ent.x) + Math.abs((ent.ty != null ? ent.ty : ent.y) - ent.y);
      return d > 2 ? 'walk' : 'idle';
    }
    if (ent.kind === 'player') {
      return (ent.path && ent.path.length > 0) ? 'walk' : 'idle';
    }
    return (ent.state === 'wander' || ent.state === 'chase') ? 'walk' : 'idle';
  },

  drawHero(ctx, size, facing, ent) {
    const s = size;
    // тело (туника)
    ctx.fillStyle = '#3b5bd6';
    ctx.beginPath();
    ctx.roundRect(-s * 0.38, -s * 0.05, s * 0.76, s * 0.62, s * 0.2);
    ctx.fill();
    // голова
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath();
    ctx.arc(0, -s * 0.32, s * 0.34, 0, Math.PI * 2);
    ctx.fill();
    // волосы
    ctx.fillStyle = '#6b4a2b';
    ctx.beginPath();
    ctx.arc(0, -s * 0.42, s * 0.32, Math.PI, Math.PI * 2);
    ctx.fill();
    // глаза
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(facing * s * 0.1 - s * 0.08, -s * 0.3, s * 0.045, 0, Math.PI * 2);
    ctx.arc(facing * s * 0.1 + s * 0.1, -s * 0.3, s * 0.045, 0, Math.PI * 2);
    ctx.fill();
    // оружие — всегда в руке; от +3 светится, чем выше заточка, тем ярче
    const wpn = (ent.equipment && ent.equipment.weapon) ? ent.equipment.weapon : null;
    if (wpn && typeof ItemDB !== 'undefined' && ItemDB[wpn.id]) {
      const plus = wpn.plus || 0;
      const blades = { wood_sword: '#a07850', iron_sword: '#c8ccd4', steel_sword: '#eef2f8' };
      ctx.save();
      if (ent.attackAnim > 0) {
        ctx.rotate((1 - ent.attackAnim) * facing * 1.2 - 0.4);
      } else {
        ctx.rotate(facing * 0.55); // в покое — опущено
      }
      if (plus >= 3) {
        ctx.shadowColor = plus < 6 ? '#4aa3ff' : plus < 11 ? '#b45aff' : plus < 16 ? '#ffb020' : '#ff4d4d';
        ctx.shadowBlur = 4 + plus * 1.4;
      }
      ctx.strokeStyle = blades[wpn.id] || '#dcdce6';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(facing * s * 0.4, 0);
      ctx.lineTo(facing * s * 1.1, -s * 0.35);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#c9a84c';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(facing * s * 0.34, s * 0.06);
      ctx.lineTo(facing * s * 0.46, -s * 0.06);
      ctx.stroke();
      ctx.restore();
    }

    // инструменты: кирка/серп при сборе, нож при снятии шкуры
    if (ent.channel) {
      const gcfg = CONFIG.GATHER[ent.channel.node.type];
      const prog = Utils.clamp((performance.now() - ent.channel.start) / ent.channel.dur, 0, 1);
      ctx.save();
      ctx.translate(facing * s * 0.42, s * 0.05);
      this.drawTool(ctx, gcfg.tool, prog * 3, facing);
      ctx.restore();
    }
    if (ent.skin && ent.skin.until > performance.now()) {
      const prog = 1 - (ent.skin.until - performance.now()) / 900;
      ctx.save();
      ctx.translate(facing * s * 0.42, s * 0.05);
      this.drawTool(ctx, 'knife', prog * 3, facing);
      ctx.restore();
    }
  },

  // Инструмент в руке: pickaxe / sickle / knife. swing — фаза (0..N оборотов)
  drawTool(ctx, type, swing, facing) {
    ctx.save();
    ctx.scale(facing, 1);
    const a = -1.1 + Math.abs(Math.sin(swing * Math.PI)) * 1.6; // замах-удар
    ctx.rotate(a);
    ctx.lineCap = 'round';
    if (type === 'pickaxe') {
      ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(15, -4); ctx.stroke();
      ctx.strokeStyle = '#aeb6bd'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(15, -4, 8, Math.PI * 0.75, Math.PI * 1.75); ctx.stroke();
    } else if (type === 'sickle') {
      ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(9, 3); ctx.stroke();
      ctx.strokeStyle = '#dfe6ee'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(9, 3, 7, -Math.PI * 0.55, Math.PI * 0.55); ctx.stroke();
    } else { // knife
      ctx.strokeStyle = '#6b4a2b'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(5, 1); ctx.stroke();
      ctx.fillStyle = '#e8eef4';
      ctx.beginPath(); ctx.moveTo(5, -1); ctx.lineTo(15, -4); ctx.lineTo(6, 3); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  },

  drawMonster(ctx, ent, size, facing, time) {
    const s = size;
    // кастомный спрайт (поле sprite в файле монстра) — если загружен, рисуем картинку
    const sprPath = ent.def.sprite;
    if (sprPath && typeof GameData !== 'undefined') {
      const img = GameData.getImage(sprPath);
      if (GameData.isImageReady(img)) {
        ctx.save();
        ctx.scale(facing, 1);
        const w = s * 1.5, h = s * 1.5;
        ctx.drawImage(img, -w / 2, s * 0.4 - h, w, h);
        ctx.restore();
        if (ent.attackAnim > 0) { // лёгкая подсветка при атаке
          ctx.save();
          ctx.globalAlpha = 0.25 * ent.attackAnim;
          ctx.fillStyle = '#ff3b30';
          ctx.beginPath();
          ctx.ellipse(0, -s * 0.15, s * 0.6, s * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        return;
      }
    }
    const c = ent.def.color;
    const squish = 1 + Math.sin(time * 0.006 + (ent.bobOffset || 0)) * 0.06;

    ctx.save();
    ctx.scale(1, squish);

    // тело
    const grad = ctx.createRadialGradient(-s * 0.15, -s * 0.4, s * 0.1, 0, -s * 0.2, s * 0.75);
    grad.addColorStop(0, this.lighten(c, 45));
    grad.addColorStop(1, c);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.15, s * 0.55, s * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // блик
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(-s * 0.18, -s * 0.42, s * 0.14, s * 0.09, -0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // глаза
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(facing * s * 0.08 - s * 0.12, -s * 0.28, s * 0.06, 0, Math.PI * 2);
    ctx.arc(facing * s * 0.08 + s * 0.14, -s * 0.28, s * 0.06, 0, Math.PI * 2);
    ctx.fill();

    // рот при атаке
    if (ent.attackAnim > 0) {
      ctx.fillStyle = '#7a1010';
      ctx.beginPath();
      ctx.arc(facing * s * 0.01, -s * 0.08, s * 0.12, 0, Math.PI);
      ctx.fill();
    }
  },

  lighten(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = Utils.clamp(((n >> 16) & 255) + amt, 0, 255);
    const g = Utils.clamp(((n >> 8) & 255) + amt, 0, 255);
    const b = Utils.clamp((n & 255) + amt, 0, 255);
    return `rgb(${r},${g},${b})`;
  },

  drawNamePlate(ctx, ent, size, bob) {
    if (typeof UI !== 'undefined' && UI.opts && UI.opts.nameplates === false) return;
    const top = ent.y + bob - size * 0.95;
    ctx.save();
    ctx.textAlign = 'center';

    if (ent.kind === 'monster') {
      // имя
      ctx.font = 'bold 11px Segoe UI';
      ctx.fillStyle = '#ffb1a8';
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 3;
      ctx.strokeText(`${ent.def.name} [${ent.def.level}]`, ent.x, top - 8);
      ctx.fillText(`${ent.def.name} [${ent.def.level}]`, ent.x, top - 8);

      // хп-бар
      const w = 46, h = 5;
      const pct = Utils.clamp(ent.hp / ent.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(ent.x - w / 2 - 1, top, w + 2, h + 2);
      ctx.fillStyle = pct > 0.4 ? '#e74c3c' : '#8e1a10';
      ctx.fillRect(ent.x - w / 2, top + 1, w * pct, h);
    } else if (ent.kind === 'player' && ent.remote) {
      // другой игрок: имя и уровень
      ctx.font = 'bold 12px Segoe UI';
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 3;
      const label = `${ent.name} [${ent.level || 1}]`;
      ctx.strokeText(label, ent.x, top - 8);
      ctx.fillStyle = '#8fd4ff';
      ctx.fillText(label, ent.x, top - 8);
      if (ent.classId && CONFIG.CLASSES[ent.classId]) {
        ctx.font = '10px Segoe UI';
        const job = CONFIG.CLASSES[ent.classId].name;
        ctx.strokeText(job, ent.x, top + 4);
        ctx.fillStyle = '#c9bda0';
        ctx.fillText(job, ent.x, top + 4);
      }
    }
    ctx.restore();
  },
};