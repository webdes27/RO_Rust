// Монстр: Шахтёрская крыса — шахты (dungeon).
GameData.addMonster({
  id: 'cave_rat', name: 'Шахтёрская крыса', emoji: '🐀', color: '#8a7a66',
  level: 14, hp: 420, exp: 320, zeny: [90, 160],
  atk: 38, def: 12, speed: 105, aggroRange: 200, attackRange: 48,
  count: 8, dropChance: 0.45, maps: ['dungeon'],
  parts: [{ id: 'rat_tail', chance: 0.5 }],
  // sprite: 'data/monsters/cave_rat.png',
});