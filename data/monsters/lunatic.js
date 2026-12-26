// Монстр: Лунатик — поля Пайона и пустыня Моррок.
GameData.addMonster({
  id: 'lunatic', name: 'Лунатик', emoji: '🐐', color: '#e8d9b0',
  level: 5, hp: 150, exp: 80, zeny: [25, 60],
  atk: 16, def: 4, speed: 85, aggroRange: 180, attackRange: 46,
  count: 10, dropChance: 0.35, maps: ['payon', 'morroc'],
  parts: [{ id: 'lunatic_horn', chance: 0.5 }],
  // sprite: 'data/monsters/lunatic.png',
});