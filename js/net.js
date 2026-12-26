// ============ Сетевой клиент: REST (лобби) + WebSocket (мир) ============
const Net = {
  ws: null,
  user: null,
  token: null,
  connected: false,
  selfKey: null,

  // колбэки (ставит main.js)
  onWorld: null,   // (others, chat, msg) => {}
  onPos: null,     // (key, x, y, facing, attack, hp, sp) => {}
  onJoin: null,    // (obj) => {}
  onLeave: null,   // (key) => {}
  onChat: null,    // (from, text) => {}
  onKicked: null,  // () => {}
  // синхронизация мира (монстры / узлы / время)
  onMapData: null, // (msg) => {}
  onMDmg: null,    // (msg) => {}
  onMDie: null,    // (msg) => {}
  onMSpawn: null,  // (obj) => {}
  onMMove: null,   // (msg) => {}  список позиций монстров
  onMAttack: null, // (msg) => {}  атака монстра по цели
  onPSkill: null,  // (msg) => {}  применение умения игроком
  onNodeMsg: null, // (obj) => {}
  onTime: null,    // (gm) => {}
  // награды
  onExpGain: null, // (msg) => {}
  onLootGain: null,// (msg) => {}
  onZenyGain: null,// (msg) => {}
  // группа и торговля
  onPartyInvite: null, // (obj) => {}
  onPartyInfo: null,   // (obj) => {}
  onPartyBump: null,   // (obj) => {}
  onPartyNotify: null, // (obj) => {}
  onTradeMsg: null,    // (obj) => {}
  // склад / почта / аукцион
  onStorageData: null, // (obj) => {}
  onStorageAck: null,  // (obj) => {}
  onMailBadge: null,   // (obj) => {}
  onMailData: null,    // (obj) => {}
  onMailAck: null,     // (obj) => {}
  onMailClaimed: null, // (obj) => {}
  onAuctionData: null, // (obj) => {}
  onAuctionAck: null,  // (obj) => {}

  selfHp: 0,
  selfSp: 0,
  selfMaxHp: 0,
  selfMaxSp: 0,
  selfDead: false,

  _posTimer: 0,
  _lastSent: { x: -1, y: -1 },

  // ---------- REST ----------
  async api(path, body) {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    return res.json();
  },

  // ---------- WebSocket ----------
  connect(user, token, onOpen, onError) {
    this.user = user;
    this.token = token;
    this._onOpen = onOpen;   // сохраняем как поля, а не обёрткой handle —
    this._onError = onError; // иначе при повторном connect() хендлеры задваивались
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      ws.send(JSON.stringify({ type: 'auth', user, token }));
    };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      this.handle(msg);
    };
    ws.onclose = () => {
      this.connected = false;
      if (this._onError) this._onError('Соединение с сервером потеряно');
    };
    ws.onerror = () => { /* onclose придёт следом */ };
  },

  handle(msg) {
    if (msg.type === 'auth_ok') { if (this._onOpen) this._onOpen(); return; }
    switch (msg.type) {
      case 'world':
        if (this.onWorld) {
          const others = (msg.others || []).filter(o => o.key !== this.selfKey);
          this.onWorld(others, msg.chat, msg);
        }
        break;
      case 'pos':
        if (msg.key !== this.selfKey && this.onPos) this.onPos(msg.key, msg.x, msg.y, msg.facing, msg.attack, msg.hp, msg.sp, msg.mh, msg.ms);
        break;
      case 'join':
        if (msg.key !== this.selfKey && this.onJoin) this.onJoin(msg);
        break;
      case 'leave':
        if (msg.key !== this.selfKey && this.onLeave) this.onLeave(msg.key);
        break;
      case 'chat':  if (this.onChat) this.onChat(msg.from, msg.text); break;
      case 'kicked': if (this.onKicked) this.onKicked(); break;
      case 'error': if (this.onChat) this.onChat('Сервер', msg.error); break;
      // --- мир ---
      case 'mapdata': if (this.onMapData) this.onMapData(msg); break;
      case 'mdmg': if (this.onMDmg) this.onMDmg(msg); break;
      case 'mdie': if (this.onMDie) this.onMDie(msg); break;
      case 'mspawn': if (this.onMSpawn) this.onMSpawn(msg); break;
      case 'mmove': if (this.onMMove) this.onMMove(msg); break;
      case 'mattack': if (this.onMAttack) this.onMAttack(msg); break;
      case 'pskill': if (this.onPSkill) this.onPSkill(msg); break;
      case 'node': if (this.onNodeMsg) this.onNodeMsg(msg); break;
      case 'time': if (this.onTime) this.onTime(msg.gm); break;
      // --- награды ---
      case 'exp_gain': if (this.onExpGain) this.onExpGain(msg); break;
      case 'loot_gain': if (this.onLootGain) this.onLootGain(msg); break;
      case 'zeny_gain': if (this.onZenyGain) this.onZenyGain(msg); break;
      // --- группа / торговля ---
      case 'party_invite': if (this.onPartyInvite) this.onPartyInvite(msg); break;
      case 'party_info': if (this.onPartyInfo) this.onPartyInfo(msg); break;
      case 'party_bump': if (this.onPartyBump) this.onPartyBump(msg); break;
      case 'party_notify': if (this.onPartyNotify) this.onPartyNotify(msg); break;
      case 'trade_open': case 'trade_offer': case 'trade_accept': case 'trade_cancel': case 'trade_done':
        if (this.onTradeMsg) this.onTradeMsg(msg); break;
      // --- склад / почта / аукцион ---
      case 'storage_data': if (this.onStorageData) this.onStorageData(msg); break;
      case 'storage_ack': if (this.onStorageAck) this.onStorageAck(msg); break;
      case 'mail_badge': if (this.onMailBadge) this.onMailBadge(msg); break;
      case 'mail_data': if (this.onMailData) this.onMailData(msg); break;
      case 'mail_ack': if (this.onMailAck) this.onMailAck(msg); break;
      case 'mail_claimed': if (this.onMailClaimed) this.onMailClaimed(msg); break;
      case 'auction_data': if (this.onAuctionData) this.onAuctionData(msg); break;
      case 'auction_ack': if (this.onAuctionAck) this.onAuctionAck(msg); break;
    }
  },

  // произвольное сообщение серверу
  send(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  },

  enterWorld(charName, map) {
    this.selfKey = this.user + ':' + charName;
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'enter', char: charName, map }));
    }
  },

  // Позиция с троттлингом (вызывается каждый кадр)
  syncPos(x, y, map, facing, attack) {
    const now = performance.now();
    if (now - this._posTimer < 120) return;
    const moved = Math.abs(x - this._lastSent.x) > 2 || Math.abs(y - this._lastSent.y) > 2;
    // heartbeat: даже стоя отправляем hp/sp раз в 2 секунды
    const stale = now - (this._lastSent.t || 0) > 2000;
    if (!moved && !attack && !map && !stale) return;
    this._posTimer = now;
    this._lastSent = { x, y, t: now };
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({
        type: 'pos', x: Math.round(x), y: Math.round(y), map, facing, attack: attack || 0,
        hp: Math.round(this.selfHp), sp: Math.round(this.selfSp),
        mh: Math.round(this.selfMaxHp), ms: Math.round(this.selfMaxSp),
        dead: this.selfDead ? 1 : 0,
      }));
    }
  },

  // Немедленно сообщить серверу о смене карты (без троттлинга)
  setMap(x, y, map) {
    this._posTimer = 0;
    this.syncPos(x, y, map, 1, 0);
  },

  sendChat(text) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'chat', text }));
    }
  },

  save(data) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'save', data }));
    }
  },

  // принудительный сей перед серверными операциями с деньгами/предметами
  // (сообщения идут по порядку — сервер применит сей первым)
  saveNow() {
    if (this.connected && typeof game !== 'undefined' && game.player) this.save(game.player.toSaveData());
  },

  disconnect() {
    if (this.ws) { try { this.ws.close(); } catch {} this.ws = null; }
    this.connected = false;
  },
};