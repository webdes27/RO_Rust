// Монстр: Марин — пустыня Моррок (маг, дальняя атака).
GameData.addMonster({
  id: 'marin', name: 'Марин', emoji: '🐟', color: '#3fa7d6',
  magic: true, mp: 90,
  level: 12, hp: 380, exp: 260, zeny: [70, 140],
  atk: 34, def: 10, speed: 100, aggroRange: 200, attackRange: 50,
  count: 7, dropChance: 0.45, maps: ['morroc'],
  parts: [{ id: 'marin_scale', chance: 0.5 }],
  // sprite: 'data/monsters/marin.png',
});