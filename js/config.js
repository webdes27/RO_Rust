// ============ Конфигурация игры ============
const CONFIG = {
  // Мир
  TILE_SIZE: 48,
  MAP_W: 64,
  MAP_H: 64,
  ZOOM: 1,

  // ---------- Карты ----------
  MAPS: {
    payon: {
      id: 'payon', name: 'Поля Пайона', kind: 'field', seed: 4242,
      desc: 'Охотничьи поля у деревни Пайон.',
    },
    prontera: {
      id: 'prontera', name: 'Город Пронтера', kind: 'city',
      desc: 'Столица Королевства Ровере.',
    },
    morroc: {
      id: 'morroc', name: 'Пустыня Моррок', kind: 'desert', seed: 777,
      desc: 'Жаркие пески, полные опасностей.',
    },
    dungeon: {
      id: 'dungeon', name: 'Затерянная шахта', kind: 'dungeon', seed: 909,
      desc: 'Тёмные ходы старой шахты. Вход — по ключу.',
    },
  },
  START_MAP: 'payon',

  // Игрок
  PLAYER: {
    name: 'Гeronimo',
    startLevel: 1,
    baseHp: 100,
    baseSp: 30,
    hpPerLevel: 12,
    spPerLevel: 4,
    strPerLevel: 2,
    agiPerLevel: 1,
    vitPerLevel: 2,
    intPerLevel: 1,
    baseAtk: 9,
    baseDef: 3,
    attackRange: 70,
    attackSpeed: 900,
    moveSpeed: 170,
    maxWeight: 1000,     // максимальный вес сумки; при перевесе герой замедляется, при 100% — встаёт
  },

  // ---------- Классы (профессии по уровням) ----------
  // sprite — id ассета из data/sprites.json (если нет — рисуется процедурно)
  CLASSES: {
    swordsman: { id: 'swordsman', name: 'Мечник', minLevel: 1, sprite: 'hero', bonus: {} },
    knight:    { id: 'knight',    name: 'Рыцарь',    minLevel: 10, sprite: 'hero', bonus: { str: 5, vit: 5 } },
    crusader:  { id: 'crusader',  name: 'Крестоносец', minLevel: 20, sprite: 'hero', bonus: { str: 8, vit: 6, hp: 60 } },
    paladin:   { id: 'paladin',   name: 'Паладин',   minLevel: 30, sprite: 'hero', bonus: { str: 10, vit: 8, hp: 120 } },
  },
  // эволюция: level -> classId
  CLASS_EVOLUTION: [
    { level: 10, classId: 'knight' },
    { level: 20, classId: 'crusader' },
    { level: 30, classId: 'paladin' },
  ],

  // ---------- Умения ----------
  SKILLS: {
    bash: {
      id: 'bash', name: 'Нанеси удар', emoji: '⚔️', unlockLevel: 6,
      sp: 5, cooldown: 4000, type: 'attack', mult: 1.9, range: 90,
      desc: 'Мощный удар: 190% урона.',
    },
    heal: {
      id: 'heal', name: 'Исцеление', emoji: '✨', unlockLevel: 12,
      sp: 10, cooldown: 6000, type: 'heal', amount: 80,
      desc: 'Восстанавливает 80 HP.',
    },
    whirlwind: {
      id: 'whirlwind', name: 'Вихрь клинков', emoji: '🌪️', unlockLevel: 20,
      sp: 16, cooldown: 8000, type: 'aoe', mult: 1.5, radius: 130,
      desc: 'Поражает всех врагов вокруг (150% урона).',
    },
  },

  // Опыт
  EXP_BASE: 100,
  EXP_GROWTH: 1.35,

  // ---------- Монстры ----------
  // Описания монстров лежат в отдельных файлах: data/monsters/*.js
  // Загружаются через GameData.loadAll(). Чтобы добавить или изменить монстра —
  // правьте/добавляйте файл в папке, код трогать не нужно.
  get MONSTERS() {
    return (typeof GameData !== 'undefined') ? Object.values(GameData.monsters) : [];
  },

  // ---------- Расходники (дроп + продажа) ----------
  // random:false — не попадает в случайный дроп с мобов
  DROPS: [
    { id: 'green_herb', name: 'Зелёная трава', emoji: '🌿', weight: 5, value: 15, heal: 40 },
    { id: 'red_potion', name: 'Красное зелье', emoji: '🧪', weight: 12, value: 50, heal: 100 },
    { id: 'banana_baby', name: 'Банан-бэби', emoji: '🍌', weight: 4, value: 20, heal: 25 },
    { id: 'blue_potion', name: 'Синее зелье', emoji: '💙', weight: 12, value: 60, sp: 40 },
    { id: 'red_herb', name: 'Красная трава', emoji: '🌾', weight: 6, value: 35, heal: 80, random: false },
    { id: 'big_red_potion', name: 'Большое красное зелье', emoji: '⚗️', weight: 8, value: 140, heal: 250, random: false },
    { id: 'big_blue_potion', name: 'Большое синее зелье', emoji: '💧', weight: 8, value: 160, sp: 120, random: false },
    { id: 'life_bank', name: 'Банка жизни', emoji: '❤️', weight: 3, value: 600, heal: 99999, random: false },
    { id: 'mana_bank', name: 'Банка маны', emoji: '💦', weight: 3, value: 600, sp: 99999, random: false },
    { id: 'exp_talisman', name: 'Талисман опыта', emoji: '📿', weight: 2, value: 400, buff: 'exp', random: false },
    // материалы сбора
    { id: 'stone', name: 'Камень', emoji: '🪨', weight: 0, value: 6, random: false },
    { id: 'iron_ore', name: 'Железная руда', emoji: '⛏️', weight: 0, value: 30, random: false },
    { id: 'sun_crystal', name: 'Солнечный кристалл', emoji: '💎', weight: 0, value: 70, random: false },
    // части мобов
    { id: 'poring_gel', name: 'Слизь поринга', emoji: '🫧', weight: 0, value: 12, random: false },
    { id: 'fabre_sting', name: 'Жало фабре', emoji: '🪲', weight: 0, value: 14, random: false },
    { id: 'lunatic_horn', name: 'Рог лунатика', emoji: '🦴', weight: 0, value: 26, random: false },
    { id: 'pick_feather', name: 'Перо пик-пи', emoji: '🪶', weight: 0, value: 30, random: false },
    { id: 'marin_scale', name: 'Чешуя марина', emoji: '🐚', weight: 0, value: 40, random: false },
    { id: 'rat_tail', name: 'Хвост крысы', emoji: '🐁', weight: 0, value: 35, random: false },
    { id: 'golem_core', name: 'Ядро голема', emoji: '🔮', weight: 0, value: 90, random: false },
    // ключ
    { id: 'dungeon_key', name: 'Ключ шахты', emoji: '🗝️', weight: 1, value: 200, random: false },
    // заточка: свитки по типам предметов + кристалл для талисманов.
    // Расходуется при каждой попытке — и при удаче, и при провале.
    { id: 'scroll_weapon',   name: 'Свиток заточки: Оружие',  emoji: '📜', weight: 2, value: 400, random: false, openEnchant: true, enchantFor: 'weapon',   desc: 'Точит оружие (+N). Расходуется при каждой попытке.' },
    { id: 'scroll_armor',    name: 'Свиток заточки: Доспехи', emoji: '📜', weight: 2, value: 450, random: false, openEnchant: true, enchantFor: 'armor',    desc: 'Точит броню, щиты, шлемы, перчатки и ботинки. Расходуется при каждой попытке.' },
    { id: 'scroll_jewel',    name: 'Свиток заточки: Бижутерия', emoji: '📜', weight: 2, value: 500, random: false, openEnchant: true, enchantFor: 'jewel',  desc: 'Точит кольца, ожерелья и серьги. Расходуется при каждой попытке.' },
    { id: 'enchant_crystal', name: 'Кристалл зачарования',    emoji: '💠', weight: 2, value: 550, random: false, openEnchant: true, enchantFor: 'talisman', desc: 'Заряжает талисманы (+N). Расходуется при каждой попытке.' },
    // свитки телепорта в центр локации
    { id: 'scroll_field',   name: 'Свиток: Поля Пайона',  emoji: '📜', weight: 1, value: 150, teleport: 'payon',    random: false, desc: 'Телепортирует в центр Полей Пайона.' },
    { id: 'scroll_capital', name: 'Свиток: Пронтера',     emoji: '📜', weight: 1, value: 150, teleport: 'prontera', random: false, desc: 'Телепортирует в центр Пронтеры.' },
    { id: 'scroll_dunes',   name: 'Свиток: Моррок',       emoji: '📜', weight: 1, value: 150, teleport: 'morroc',   random: false, desc: 'Телепортирует в центр Пустыни Моррок.' },
  ],

  // ---------- Узлы сбора ----------
  // time — длительность канала (мс), respawn — время восстановления (с)
  // tool — инструмент в руках при сборе: sickle (серп) / pickaxe (кирка)
  GATHER: {
    herb:    { item: 'green_herb', item2: 'red_herb', emoji: '🌿', name: 'Травы',        time: 1800, respawn: 50, tool: 'sickle' },
    rock:    { item: 'stone',      emoji: '🪨',        name: 'Валун',          time: 2400, respawn: 60, tool: 'pickaxe' },
    ore:     { item: 'iron_ore',   emoji: '⛏️',        name: 'Жила руды',      time: 3000, respawn: 80, tool: 'pickaxe' },
    crystal: { item: 'sun_crystal',emoji: '💎',        name: 'Кристалл',       time: 3200, respawn: 110, tool: 'pickaxe' },
  },
  // сколько узлов спавнить на карте
  NODES_PER_MAP: {
    payon:    { herb: 16, rock: 8 },
    prontera: { herb: 6 },
    morroc:   { ore: 10, rock: 6, crystal: 6 },
    dungeon:  { crystal: 10, ore: 8, herb: 6 },
  },

  // ---------- Рецепты крафта ----------
  RECIPES: [
    { id: 'rc_red',       out: 'red_potion',     count: 2, mats: { green_herb: 3 }, zeny: 10 },
    { id: 'rc_blue',      out: 'blue_potion',    count: 2, mats: { green_herb: 2, poring_gel: 1 }, zeny: 20 },
    { id: 'rc_big_red',   out: 'big_red_potion', count: 1, mats: { red_potion: 2, green_herb: 2, poring_gel: 1 }, zeny: 60 },
    { id: 'rc_big_blue',  out: 'big_blue_potion',count: 1, mats: { blue_potion: 2, lunatic_horn: 1 }, zeny: 60 },
    { id: 'rc_life_bank', out: 'life_bank',      count: 1, mats: { big_red_potion: 2, poring_gel: 5, sun_crystal: 1 }, zeny: 300 },
    { id: 'rc_mana_bank', out: 'mana_bank',      count: 1, mats: { big_blue_potion: 2, sun_crystal: 1, lunatic_horn: 2 }, zeny: 300 },
    { id: 'rc_exp',       out: 'exp_talisman',   count: 1, mats: { red_potion: 1, iron_ore: 1, poring_gel: 3 }, zeny: 250 },
    { id: 'rc_iron_sword',out: 'iron_sword',     count: 1, mats: { iron_ore: 4, stone: 3 }, zeny: 100 },
    { id: 'rc_steel_sword',out:'steel_sword',    count: 1, mats: { iron_ore: 6, stone: 4, fabre_sting: 5 }, zeny: 300 },
    { id: 'rc_plate',     out: 'plate_armor',    count: 1, mats: { iron_ore: 8, stone: 6, lunatic_horn: 3 }, zeny: 400 },
    { id: 'rc_ring',      out: 'life_ring',      count: 1, mats: { sun_crystal: 2, poring_gel: 6 }, zeny: 250 },
    { id: 'rc_key',       out: 'dungeon_key',    count: 1, mats: { iron_ore: 3, sun_crystal: 2 }, zeny: 150 },
  ],

  // ---------- Квесты ----------
  // type: kill | gather | craft | talk | map
  QUESTS: [
    { id: 'q_fabre',   type: 'kill',   target: 'fabre',        count: 10, title: 'Фабре-бедствие', desc: 'Уничтожьте 10 фабре на полях Пайона.', reward: { exp: 600, zeny: 400, item: 'red_potion', itemCount: 5 } },
    { id: 'q_poring',  type: 'kill',   target: 'poring',       count: 8,  title: 'Поринг-бедствие', desc: 'Уничтожьте 8 порингов.', reward: { exp: 800, zeny: 500, item: 'blue_potion', itemCount: 5 } },
    { id: 'q_lunatic', type: 'kill',   target: 'lunatic',      count: 8,  title: 'Рога лунатиков', desc: 'Убейте 8 лунатиков и соберите их рога.', reward: { exp: 1200, zeny: 800 } },
    { id: 'q_marin',   type: 'kill',   target: 'marin',        count: 5,  title: 'Морские чешуи', desc: 'Охотьтесь на 5 Маринов в Морроке.', reward: { exp: 2000, zeny: 1200, item: 'big_blue_potion', itemCount: 3 } },
    { id: 'q_golem',   type: 'kill',   target: 'golem',        count: 3,  title: 'Сердце шахты', desc: 'Разрушьте 3 каменных голема в шахте.', reward: { exp: 4000, zeny: 2500, item: 'golem_core', itemCount: 1 } },
    { id: 'q_herb',    type: 'gather', target: 'green_herb',   count: 12, title: 'Травник', desc: 'Соберите 12 зелёных трав.', reward: { exp: 500, zeny: 300 } },
    { id: 'q_stone',   type: 'gather', target: 'stone',        count: 10, title: 'Каменотёс', desc: 'Накопайте 10 камней.', reward: { exp: 400, zeny: 250 } },
    { id: 'q_ore',     type: 'gather', target: 'iron_ore',     count: 6,  title: 'Рудная лихорадка', desc: 'Добудьте 6 железной руды.', reward: { exp: 900, zeny: 600 } },
    { id: 'q_crystal', type: 'gather', target: 'sun_crystal',  count: 4,  title: 'Солнечные искры', desc: 'Добудьте 4 солнечных кристалла.', reward: { exp: 1500, zeny: 1000 } },
    { id: 'q_gel',     type: 'gather', target: 'poring_gel',   count: 8,  title: 'Слизь не помеха', desc: 'Соберите 8 поринговых слизей.', reward: { exp: 600, zeny: 400 } },
    { id: 'q_craft_potion', type: 'craft', target: 'red_potion',   count: 4, title: 'Юный алхимик', desc: 'Скрафтите 4 красных зелья.', reward: { exp: 700, zeny: 400 } },
    { id: 'q_craft_sword',  type: 'craft', target: 'iron_sword',   count: 1, title: 'Первый меч', desc: 'Скуйте железный меч.', reward: { exp: 900, zeny: 500 } },
    { id: 'q_craft_key',    type: 'craft', target: 'dungeon_key',  count: 1, title: 'Ключ от шахты', desc: 'Скуйте ключ шахты.', reward: { exp: 1200, zeny: 800 } },
    { id: 'q_talk_elder',   type: 'talk',  target: 'elder',        count: 1, title: 'Совет старейшины', desc: 'Поговорите со старейшиной Пайона.', reward: { exp: 300, zeny: 200 } },
    { id: 'q_talk_crafter', type: 'talk',  target: 'crafter',      count: 1, title: 'Молот и наковальня', desc: 'Зайдите в лавку кузнеца Торвальда.', reward: { exp: 300, zeny: 200 } },
    { id: 'q_dungeon',      type: 'map',   target: 'dungeon',      count: 1, title: 'В глубины', desc: 'Спуститесь в Затерянную шахту.', reward: { exp: 1500, zeny: 1000, item: 'life_bank', itemCount: 1 } },
  ],

  // ---------- Снаряжение ----------
  EQUIP_SLOTS: ['weapon', 'shield', 'helmet', 'armor', 'gloves', 'boots', 'necklace', 'ring1', 'ring2', 'earring1', 'earring2', 'accessory'],
  EQUIP_NAMES: {
    weapon: 'Оружие', shield: 'Щит', helmet: 'Шлем', armor: 'Броня',
    gloves: 'Перчатки', boots: 'Ботинки', necklace: 'Ожерелье',
    ring1: 'Кольцо I', ring2: 'Кольцо II', earring1: 'Серьга I', earring2: 'Серьга II',
    accessory: 'Талисман',
  },
  EQUIPMENT: [
    { id: 'wood_sword',  name: 'Деревянный меч',   emoji: '🗡️', weight: 30, value: 100,  slot: 'weapon',    atk: 4 },
    { id: 'iron_sword',  name: 'Железный меч',     emoji: '⚔️', weight: 60, value: 400,  slot: 'weapon',    atk: 9 },
    { id: 'steel_sword', name: 'Стальной меч',     emoji: '🔪', weight: 80, value: 1200, slot: 'weapon',    atk: 16 },
    { id: 'wood_shield', name: 'Деревянный щит',   emoji: '🛡️', weight: 40, value: 250,  slot: 'shield',    def: 3 },
    { id: 'iron_shield', name: 'Железный щит',     emoji: '🛡️', weight: 70, value: 800,  slot: 'shield',    def: 7 },
    { id: 'leather_helmet', name: 'Кожаный шлем',  emoji: '🪖', weight: 20, value: 150,  slot: 'helmet',    def: 2 },
    { id: 'iron_helmet', name: 'Железный шлем',    emoji: '⛑️', weight: 40, value: 500,  slot: 'helmet',    def: 5 },
    { id: 'leather_armor', name: 'Кожаная броня',  emoji: '🦺', weight: 50, value: 300,  slot: 'armor',     def: 4 },
    { id: 'plate_armor', name: 'Латная броня',     emoji: '🥋', weight: 120, value: 900, slot: 'armor',     def: 9 },
    { id: 'leather_gloves', name: 'Кожаные перчатки', emoji: '🧤', weight: 10, value: 120, slot: 'gloves', str: 2 },
    { id: 'iron_gloves', name: 'Латные рукавицы',  emoji: '🤜', weight: 25, value: 450,  slot: 'gloves',    str: 4 },
    { id: 'leather_boots', name: 'Кожаные сапоги', emoji: '🥾', weight: 15, value: 130,  slot: 'boots',     agi: 2 },
    { id: 'swift_boots', name: 'Быстрые сапоги',   emoji: '👟', weight: 20, value: 480,  slot: 'boots',     agi: 5 },
    { id: 'wisdom_necklace', name: 'Ожерелье мудрости', emoji: '📿', weight: 3, value: 420, slot: 'necklace', int: 3 },
    { id: 'power_ring', name: 'Кольцо силы',       emoji: '💍', weight: 3,  value: 400,  slot: 'ring',      str: 3 },
    { id: 'agi_earring', name: 'Серьга ловкости',  emoji: '✨', weight: 2,  value: 380,  slot: 'earring',   agi: 3 },
    // Талисманы (слот accessory) — специальные эффекты
    { id: 'life_ring',      name: 'Талисман жизни',    emoji: '❤️', weight: 3, value: 500, slot: 'accessory', hp: 60 },
    { id: 'agi_charm',      name: 'Талисман ловкости', emoji: '🧿', weight: 3, value: 450, slot: 'accessory', agi: 5 },
    { id: 'weight_charm',   name: 'Талисман ноши',     emoji: '🎒', weight: 3, value: 350, slot: 'accessory', weightBonus: 200 },
    { id: 'swift_charm',    name: 'Талисман ветра',    emoji: '💨', weight: 3, value: 600, slot: 'accessory', speedPct: 10 },
    { id: 'str_charm',      name: 'Талисман силы',     emoji: '💪', weight: 3, value: 380, slot: 'accessory', str: 4 },
    { id: 'guard_charm',    name: 'Талисман защиты',   emoji: '🧿', weight: 3, value: 420, slot: 'accessory', def: 4 },
  ],

  // ---------- Магазины ----------
  SHOPS: {
    general: {
      name: 'Общий магазин',
      npc: 'Торговец Губер',
      // id: цена (в 2 раза выше value при покупке)
      items: [
        { id: 'green_herb', price: 30 },
        { id: 'red_potion', price: 100 },
        { id: 'blue_potion', price: 120 },
        { id: 'banana_baby', price: 40 },
        { id: 'scroll_field', price: 300 },
        { id: 'scroll_capital', price: 300 },
        { id: 'scroll_dunes', price: 350 },
        { id: 'scroll_weapon', price: 800 },
        { id: 'scroll_armor', price: 850 },
        { id: 'scroll_jewel', price: 900 },
        { id: 'enchant_crystal', price: 1000 },
      ],
    },
    weapon: {
      name: 'Оружейная лавка',
      npc: 'Оружейник Кайн',
      items: [
        { id: 'wood_sword', price: 200 },
        { id: 'iron_sword', price: 800 },
        { id: 'steel_sword', price: 2400 },
        { id: 'leather_armor', price: 600 },
        { id: 'plate_armor', price: 1800 },
        { id: 'life_ring', price: 1000 },
        { id: 'agi_charm', price: 900 },
        { id: 'weight_charm', price: 700 },
        { id: 'swift_charm', price: 1200 },
        { id: 'str_charm', price: 760 },
        { id: 'guard_charm', price: 840 },
        { id: 'wood_shield', price: 500 },
        { id: 'iron_shield', price: 1600 },
        { id: 'leather_helmet', price: 300 },
        { id: 'iron_helmet', price: 1000 },
        { id: 'leather_gloves', price: 250 },
        { id: 'iron_gloves', price: 900 },
        { id: 'leather_boots', price: 260 },
        { id: 'swift_boots', price: 950 },
        { id: 'wisdom_necklace', price: 850 },
        { id: 'power_ring', price: 800 },
        { id: 'agi_earring', price: 760 },
        { id: 'scroll_weapon', price: 700 },
        { id: 'scroll_armor', price: 750 },
        { id: 'scroll_jewel', price: 800 },
        { id: 'enchant_crystal', price: 900 },
      ],
    },
  },

  // ---------- NPC ----------
  // Описания NPC лежат в отдельных файлах: data/npcs/*.js
  // Загружаются через GameData.loadAll(). Добавление/правка — через файлы.
  get NPCS() {
    return (typeof GameData !== 'undefined') ? Object.values(GameData.npcs) : [];
  },

  // ---------- Заточка ----------
  // chances[n] — шанс успеха при заточке с +n-1 до +n (индекс = целевой уровень).
  // +1..+3 — 100%, +4 — 95%, +5 — 80%, +6 — 60%, дальше падает до +25.
  // При провале: с шансом destroyChance предмет разрушается, иначе заточка откатывается.
  REFORGE: {
    maxPlus: 25,
    chances: [0, 1, 1, 1, 0.95, 0.8, 0.6, 0.5, 0.42, 0.35, 0.3,
              0.25, 0.21, 0.18, 0.15, 0.13, 0.11, 0.09, 0.08, 0.07, 0.06,
              0.05, 0.04, 0.03, 0.02, 0.01],
    costBase: 100,        // базовая цена заточки
    costPerPlus2: 50,     // цена = costBase + plus^2 * costPerPlus2
    destroyFromPlus: 5,   // с +5 при провале возможен разрушение предмета
    destroyPerPlus: 0.05, // destroyChance = (plus - destroyFromPlus + 1) * destroyPerPlus
    destroyMax: 0.5,
    dropDiv: 4,           // откат: минус 1 + floor(max(0, plus-3)/dropDiv) уровней
    // слот -> предмет, которым точится этот слот (расходуется при каждой попытке)
    scrolls: {
      weapon:    'scroll_weapon',
      armor:     'scroll_armor', shield: 'scroll_armor', helmet: 'scroll_armor',
      gloves:    'scroll_armor', boots:  'scroll_armor',
      ring1:     'scroll_jewel', ring2: 'scroll_jewel', necklace: 'scroll_jewel',
      earring1:  'scroll_jewel', earring2: 'scroll_jewel',
      accessory: 'enchant_crystal',
    },
  },
};