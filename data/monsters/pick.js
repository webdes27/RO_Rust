// Монстр: Пик-пи — пустыня Моррок.
GameData.addMonster({
  id: 'pick', name: 'Пик-пи', emoji: '🐷', color: '#9b7a4a',
  level: 8, hp: 240, exp: 140, zeny: [40, 90],
  atk: 24, def: 7, speed: 95, aggroRange: 190, attackRange: 48,
  count: 8, dropChance: 0.4, maps: ['morroc'],
  parts: [{ id: 'pick_feather', chance: 0.4 }],
  // sprite: 'data/monsters/pick.png',
});