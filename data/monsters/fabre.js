// Монстр: Фабре — поля Пайона.
// Параметры можно менять прямо здесь. Спрайт (необязательно): положите картинку
// в data/monsters/ и раскомментируйте строку sprite ниже.
GameData.addMonster({
  id: 'fabre', name: 'Фабре', emoji: '🐛', color: '#c0392b',
  level: 1, hp: 55, exp: 25, zeny: [8, 20],
  atk: 7, def: 1, speed: 55, aggroRange: 160, attackRange: 42,
  count: 14, dropChance: 0.25, maps: ['payon'],
  parts: [{ id: 'fabre_sting', chance: 0.45 }],
  sprite: 'fabre', // id ассета из data/sprites.json (анимированный спрайт-лист)
});