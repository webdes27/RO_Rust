// Монстр: Каменный голем — шахты (dungeon), strong маг.
GameData.addMonster({
  id: 'golem', name: 'Каменный голем', emoji: '🗿', color: '#7d7d8a',
  magic: true, mp: 140,
  level: 18, hp: 700, exp: 520, zeny: [140, 240],
  atk: 52, def: 18, speed: 60, aggroRange: 180, attackRange: 54,
  count: 5, dropChance: 0.55, maps: ['dungeon'],
  parts: [{ id: 'golem_core', chance: 0.6 }],
  // sprite: 'data/monsters/golem.png',
});