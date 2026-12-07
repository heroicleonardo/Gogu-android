(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GoguConstants = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const COLORS = ['crimson', 'cobalt', 'emerald', 'amber'];

  const COLOR_META = {
    crimson: {
      id: 'crimson',
      label: 'Crimson',
      hex: '#E5484D',
      dark: '#9F1D24',
      light: '#FF8589',
      glow: 'rgba(229, 72, 77, 0.45)',
    },
    cobalt: {
      id: 'cobalt',
      label: 'Cobalt',
      hex: '#2B7FFF',
      dark: '#16469E',
      light: '#85B8FF',
      glow: 'rgba(43, 127, 255, 0.45)',
    },
    emerald: {
      id: 'emerald',
      label: 'Emerald',
      hex: '#22C55E',
      dark: '#137A3A',
      light: '#7CF0A6',
      glow: 'rgba(34, 197, 94, 0.45)',
    },
    amber: {
      id: 'amber',
      label: 'Amber',
      hex: '#F59E0B',
      dark: '#A66304',
      light: '#FCD36B',
      glow: 'rgba(245, 158, 11, 0.45)',
    },
    wild: {
      id: 'wild',
      label: 'Prism',
      hex: '#9333EA',
      dark: '#3B0764',
      light: '#D8B4FE',
      glow: 'rgba(147, 51, 234, 0.5)',
    },
  };

  // 8 shapes replace numbers 0-9 in Gogu
  const SHAPES = [
    { id: 'circle', label: 'Circle', symbol: '●', points: 2 },
    { id: 'triangle', label: 'Triangle', symbol: '▲', points: 3 },
    { id: 'square', label: 'Square', symbol: '■', points: 4 },
    { id: 'diamond', label: 'Diamond', symbol: '◆', points: 5 },
    { id: 'star', label: 'Star', symbol: '★', points: 6 },
    { id: 'hexagon', label: 'Hexagon', symbol: '⬡', points: 7 },
    { id: 'crescent', label: 'Crescent', symbol: '☾', points: 8 },
    { id: 'bolt', label: 'Bolt', symbol: '⚡', points: 9 },
  ];

  const ACTIONS = [
    { id: 'skip', label: 'Skip', short: 'SKIP', points: 20 },
    { id: 'reverse', label: 'Reverse', short: 'REV', points: 20 },
    { id: 'draw2', label: 'Draw +2', short: '+2', points: 20 },
  ];

  const WILDS = [
    { id: 'wild', label: 'Color Shift', short: 'WILD', points: 50 },
    { id: 'wild4', label: 'Prism +4', short: '+4', points: 50 },
  ];

  const ALL_SYMBOLS = [...SHAPES, ...ACTIONS, ...WILDS];

  const SYMBOL_MAP = {};
  for (const s of ALL_SYMBOLS) {
    SYMBOL_MAP[s.id] = s;
  }

  // Crisp inline SVG inner markup (viewBox 0 0 100 100) for every shape & action
  const SHAPE_SVGS = {
    circle: '<circle cx="50" cy="50" r="34" fill="currentColor"/><circle cx="50" cy="50" r="16" fill="rgba(0,0,0,0.18)"/>',
    triangle: '<polygon points="50,12 88,82 12,82" fill="currentColor" stroke="rgba(255,255,255,0.25)" stroke-width="3" stroke-linejoin="round"/>',
    square: '<rect x="18" y="18" width="64" height="64" rx="10" fill="currentColor"/><rect x="34" y="34" width="32" height="32" rx="5" fill="rgba(0,0,0,0.16)"/>',
    diamond: '<polygon points="50,10 88,50 50,90 12,50" fill="currentColor"/><polygon points="50,28 70,50 50,72 30,50" fill="rgba(255,255,255,0.22)"/>',
    star: '<polygon points="50,10 61,36 90,38 68,57 75,86 50,70 25,86 32,57 10,38 39,36" fill="currentColor"/>',
    hexagon: '<polygon points="50,10 84,30 84,70 50,90 16,70 16,30" fill="currentColor"/><polygon points="50,26 70,38 70,62 50,74 30,62 30,38" fill="rgba(0,0,0,0.16)"/>',
    crescent: '<path d="M62,14 A36,36 0 1,0 84,72 A28,28 0 1,1 62,14 Z" fill="currentColor"/>',
    bolt: '<polygon points="58,8 22,54 48,54 40,92 78,44 52,44" fill="currentColor"/>',
    skip: '<circle cx="50" cy="50" r="34" fill="none" stroke="currentColor" stroke-width="11"/><line x1="26" y1="26" x2="74" y2="74" stroke="currentColor" stroke-width="11" stroke-linecap="round"/>',
    reverse: '<path d="M24,42 A28,28 0 0,1 74,30" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round"/><polygon points="82,36 74,16 60,32" fill="currentColor"/><path d="M76,58 A28,28 0 0,1 26,70" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round"/><polygon points="18,64 26,84 40,68" fill="currentColor"/>',
    draw2: '<rect x="18" y="28" width="38" height="52" rx="7" fill="currentColor" opacity="0.72"/><rect x="40" y="16" width="38" height="52" rx="7" fill="currentColor" stroke="rgba(0,0,0,0.35)" stroke-width="3"/><text x="59" y="50" text-anchor="middle" font-size="24" font-weight="900" fill="#111827" font-family="system-ui,sans-serif">+2</text>',
    wild: '<path d="M50,14 A36,36 0 0,1 86,50 L50,50 Z" fill="#E5484D"/><path d="M86,50 A36,36 0 0,1 50,86 L50,50 Z" fill="#2B7FFF"/><path d="M50,86 A36,36 0 0,1 14,50 L50,50 Z" fill="#22C55E"/><path d="M14,50 A36,36 0 0,1 50,14 L50,50 Z" fill="#F59E0B"/><circle cx="50" cy="50" r="14" fill="#FFFFFF"/>',
    wild4: '<rect x="14" y="28" width="28" height="40" rx="5" fill="#E5484D" transform="rotate(-14 28 48)"/><rect x="28" y="20" width="28" height="40" rx="5" fill="#2B7FFF" transform="rotate(-5 42 40)"/><rect x="44" y="20" width="28" height="40" rx="5" fill="#22C55E" transform="rotate(5 58 40)"/><rect x="58" y="28" width="28" height="40" rx="5" fill="#F59E0B" transform="rotate(14 72 48)"/><circle cx="50" cy="58" r="18" fill="#111827" stroke="#FFFFFF" stroke-width="3"/><text x="50" y="65" text-anchor="middle" font-size="20" font-weight="900" fill="#FFFFFF" font-family="system-ui,sans-serif">+4</text>',
  };

  const ACHIEVEMENTS = [
    { id: 'FIRST_WIN', title: 'Gogu Champion', desc: 'Win your first match of Gogu.' },
    { id: 'GOGU_CALLER', title: 'Shout It Out', desc: 'Successfully call GOGU! on your last card.' },
    { id: 'CATCH_EM', title: 'Eagle Eye', desc: 'Catch an opponent who forgot to call GOGU!' },
    { id: 'THEME_CREATOR', title: 'Deck Artist', desc: 'Upload a custom image to create your own card theme.' },
    { id: 'MULTIPLAYER_HOST', title: 'Table Host', desc: 'Host a multiplayer lobby.' },
    { id: 'SHAPE_MASTER', title: 'Shape Shifter', desc: 'Win a game by playing a Wild or Action card last.' },
    { id: 'WIN_STREAK_3', title: 'Hot Streak', desc: 'Win 3 matches of Gogu.' },
    { id: 'RULE_EXPLORER', title: 'House Rules Master', desc: 'Customize Gogu Rule Settings or activate a custom preset.' },
    { id: 'MUSIC_DJ', title: 'Table DJ', desc: 'Upload a custom music track for your matches.' },
    { id: 'SOCIAL_BUTTERFLY', title: 'Table Talker', desc: 'Send a message in Table Chat.' },
    { id: 'STACK_SURVIVOR', title: 'Chain Breaker', desc: 'Play a Draw +2 or Prism +4 during a match.' },
    { id: 'CARD_COLLECTOR', title: 'Gogu Legend', desc: 'Unlock at least 6 Gogu achievements.' },
  ];

  const DEFAULT_RULES = {
    startingHandSize: 7,     // 5 (Speed) | 7 (Classic) | 10 (Marathon)
    startingHp: 100,         // Starting health pool per player (25..500)
    roundDamage: 25,         // HP knocked off every opponent per round win (5..500)
    stackDraw2: false,       // Cascade Draw: stack Draw +2 on Draw +2
    stackWild4: false,       // Prism Surge: stack Prism +4 on Draw +2 or Prism +4
    drawUntilPlayable: false,// Endless Draw: keep drawing until a playable card appears
    circleRotateHands: false,// Circle Orbit (0-rule): playing a Circle rotates all hands in turn direction
    starSwapHands: false,    // Star Swap (7-rule): playing a Star lets you swap hands with another player
    jumpIn: false,           // Shape Flash (Jump-In): play an exact color+shape duplicate out of turn
    forcePlayDrawn: false,   // Must Play Drawn: drawn playable cards must be played immediately
    noWildFinish: false,     // Shape Finish Only: cannot win on a Wild card as your last card
    mercyRule: false,        // Prism Mercy: 25+ cards eliminates a player from the round
    enableGoguCatch: true,   // Strict GOGU!: forgetting to shout GOGU! on 1 card risks +2 penalty
  };

  const RULE_PRESETS = {
    classic: {
      id: 'classic',
      name: 'Classic Gogu',
      desc: 'Standard 7-card Gogu rules with GOGU! call & catch.',
      rules: { ...DEFAULT_RULES },
    },
    chaos: {
      id: 'chaos',
      name: 'Chaos Prism',
      desc: 'Stacking +2/+4, Circle Orbit hand rotation, Star Swap & Shape Flash Jump-In!',
      rules: {
        ...DEFAULT_RULES,
        stackDraw2: true,
        stackWild4: true,
        circleRotateHands: true,
        starSwapHands: true,
        jumpIn: true,
      },
    },
    mercy: {
      id: 'mercy',
      name: 'Gogu No Mercy',
      desc: '10-card hands, Endless Draw, brutal +2/+4 stacking & 25-card Prism Mercy knockouts!',
      rules: {
        ...DEFAULT_RULES,
        startingHandSize: 10,
        stackDraw2: true,
        stackWild4: true,
        drawUntilPlayable: true,
        mercyRule: true,
        noWildFinish: true,
      },
    },
    speed: {
      id: 'speed',
      name: 'Speed Shapes',
      desc: 'Fast 5-card rounds with Force Play Drawn & Shape Flash Jump-In.',
      rules: {
        ...DEFAULT_RULES,
        startingHandSize: 5,
        jumpIn: true,
        forcePlayDrawn: true,
      },
    },
  };

  const RULE_DEFINITIONS = [
    { key: 'stackDraw2', name: 'Cascade Draw (+2 Stacking)', desc: 'Stack a Draw +2 on top of Draw +2 to pass a growing penalty to the next seat.' },
    { key: 'stackWild4', name: 'Prism Surge (+4 Stacking)', desc: 'Stack a Prism +4 onto Prism +4 (or escalate a Draw +2 with Prism +4).' },
    { key: 'drawUntilPlayable', name: 'Endless Draw', desc: 'Drawing pulls cards until you find a playable Color or Shape match.' },
    { key: 'circleRotateHands', name: 'Circle Orbit', desc: 'Playing any Circle card rotates every active player\'s entire hand in the turn direction.' },
    { key: 'starSwapHands', name: 'Star Swap', desc: 'Playing any Star card lets you swap your entire hand with another active player.' },
    { key: 'jumpIn', name: 'Shape Flash (Jump-In)', desc: 'Play an exact Color + Shape duplicate of the top card out of turn to steal the turn!' },
    { key: 'forcePlayDrawn', name: 'Must Play Drawn', desc: 'If you draw a playable card, you must play it immediately (no passing).' },
    { key: 'noWildFinish', name: 'Shape Finish Only', desc: 'Your final winning card cannot be a Wild — finish on a colored Shape or Action card.' },
    { key: 'mercyRule', name: 'Prism Mercy (25-Card KO)', desc: 'Holding 25 or more cards eliminates a player from the round (last standing wins).' },
    { key: 'enableGoguCatch', name: 'Strict GOGU! Penalty', desc: 'Players down to 1 card who forget to shout GOGU! can be caught for +2 penalty cards.' },
  ];

  const DEFAULT_BOT_NAMES = ['Nova (Bot)', 'Kairo (Bot)', 'Vex (Bot)'];

  return {
    COLORS,
    COLOR_META,
    SHAPES,
    ACTIONS,
    WILDS,
    ALL_SYMBOLS,
    SYMBOL_MAP,
    SHAPE_SVGS,
    ACHIEVEMENTS,
    DEFAULT_RULES,
    RULE_PRESETS,
    RULE_DEFINITIONS,
    DEFAULT_BOT_NAMES,
    INITIAL_HAND_SIZE: 7,
    MERCY_LIMIT: 25,
    MIN_PLAYERS: 2,
    MAX_PLAYERS: 4,
  };
});
