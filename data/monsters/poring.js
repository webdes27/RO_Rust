// Монстр: Поринг — поля Пайона.
GameData.addMonster({
  id: 'poring', name: 'Поринг', emoji: '🟢', color: '#e91e8c',
  level: 3, hp: 90, exp: 45, zeny: [15, 35],
  atk: 11, def: 2, speed: 70, aggroRange: 170, attackRange: 42,
  count: 12, dropChance: 0.3, maps: ['payon'],
  parts: [{ id: 'poring_gel', chance: 0.6 }],
  sprite: 'poring', // id ассета из data/sprites.json (анимированный спрайт-лист)
});