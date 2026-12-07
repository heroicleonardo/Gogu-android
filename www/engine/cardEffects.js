(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GoguCardEffects = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // 39 Distinct Special Card Effects (17 Starter + 22 Achievement-Unlockable incl. Circling Flames & Circling Water)
  const CARD_EFFECTS = [
    // === STARTER (17 unlocked from the start) ===
    { id: 'none', name: 'Clean Classic', rarity: 'Starter', unlockAchievement: null, desc: 'Crisp standard card border with no extra aura.' },
    { id: 'holographic', name: 'Holographic Foil', rarity: 'Starter', unlockAchievement: null, desc: 'Diagonal shimmering rainbow metallic foil sheet gliding across the card face.' },
    { id: 'neon-pulse', name: 'Neon Pulse', rarity: 'Starter', unlockAchievement: null, desc: 'Split cyan-top & magenta-bottom neon tube outline pulsing smoothly.' },
    { id: 'ember-blaze', name: 'Ember Hearth', rarity: 'Starter', unlockAchievement: null, desc: 'Warm molten glow rising softly from the bottom edge of the card.' },
    { id: 'frost-crystal', name: 'Frost Crystal', rarity: 'Starter', unlockAchievement: null, desc: 'Sharp icy triangular frost facets with crystalline silver glint.' },
    { id: 'electric-spark', name: 'Volt Surge', rarity: 'Starter', unlockAchievement: null, desc: 'Rapid high-voltage cobalt-white lightning flicker along the frame.' },
    { id: 'emerald-venom', name: 'Venom Mist', rarity: 'Starter', unlockAchievement: null, desc: 'Bubbling emerald-lime toxic corner aura glowing around the card.' },
    { id: 'sunset-vapor', name: 'Vaporwave Horizon', rarity: 'Starter', unlockAchievement: null, desc: 'Retro horizontal sunset stripes with synthwave pink-orange glow.' },
    { id: 'arcade-crt', name: 'Retro CRT', rarity: 'Starter', unlockAchievement: null, desc: 'Scrolling vintage arcade CRT television scanlines across the card.' },
    { id: 'bubblegum-pop', name: 'Bubblegum Gloss', rarity: 'Starter', unlockAchievement: null, desc: 'Glossy candy sheen with playful pastel pink & baby-blue rim.' },
    { id: 'ocean-wave', name: 'Tidal Undertow', rarity: 'Starter', unlockAchievement: null, desc: 'Gentle horizontal ocean swells rolling along the lower card face.' },
    { id: 'sakura-bloom', name: 'Sakura Blossom', rarity: 'Starter', unlockAchievement: null, desc: 'Delicate floating pink cherry-blossom petals & rose-gold rim.' },
    { id: 'solar-flare', name: 'Solar Corona', rarity: 'Starter', unlockAchievement: null, desc: 'Radiant golden sunbeams pouring down from the top edge.' },
    { id: 'cyber-grid', name: 'Cyber Matrix', rarity: 'Starter', unlockAchievement: null, desc: 'Crisp digital green-cyan wireframe grid etched over the card.' },
    { id: 'royal-velvet', name: 'Royal Amethyst', rarity: 'Starter', unlockAchievement: null, desc: 'Deep velvet purple inner vignette framed by antique gold trim.' },
    { id: 'midnight-mist', name: 'Midnight Fog', rarity: 'Starter', unlockAchievement: null, desc: 'Moody twilight indigo shadow fog drifting across the base.' },
    { id: 'silver-chrome', name: 'Liquid Chrome', rarity: 'Starter', unlockAchievement: null, desc: 'Mirror-polished metallic silver specular sweep across the surface.' },

    // === UNLOCKABLE BY ACHIEVEMENTS (22 Rare / Epic / Legendary / Mythic) ===
    { id: 'flame-orbit', name: 'Circling Flames', rarity: 'Legendary', unlockAchievement: 'FIRST_WIN', desc: 'Blazing tongues of fire literally circling 360° around the card border!' },
    { id: 'golden-aura', name: 'Midas Gold', rarity: 'Rare', unlockAchievement: 'FIRST_WIN', desc: 'Brushed 24k gold metallic glaze with sweeping golden shine.' },
    { id: 'champion-crown', name: 'Champion Halo', rarity: 'Rare', unlockAchievement: 'FIRST_WIN', desc: 'Radiant double white-gold victory halo around every card.' },
    { id: 'water-orbit', name: 'Circling Water', rarity: 'Legendary', unlockAchievement: 'GOGU_CALLER', desc: 'Swirling aqua waves and seafoam currents circling 360° around the card!' },
    { id: 'gogu-hyper', name: 'GOGU! Overdrive', rarity: 'Rare', unlockAchievement: 'GOGU_CALLER', desc: 'Explosive diagonal crimson-gold speed stripes pulsing fast.' },
    { id: 'sonic-ripple', name: 'Sonic Radar', rarity: 'Rare', unlockAchievement: 'GOGU_CALLER', desc: 'Expanding circular cyan shockwave rings radiating outward.' },
    { id: 'laser-lock', name: 'Target Lock', rarity: 'Rare', unlockAchievement: 'CATCH_EM', desc: 'Red tactical scanner beam sweeping vertically across the card.' },
    { id: 'crimson-fury', name: 'Crimson Nova', rarity: 'Epic', unlockAchievement: 'CATCH_EM', desc: 'Intense ruby radial supernova ring glowing from the corners.' },
    { id: 'season-orbit', name: 'Four-Season Orbit', rarity: 'Legendary', unlockAchievement: 'THEME_CREATOR', desc: 'Spring pink, Summer gold, Autumn copper & Winter frost circling the card!' },
    { id: 'prism-foil', name: 'Spinning Prism Ring', rarity: 'Epic', unlockAchievement: 'THEME_CREATOR', desc: '360° rotating full-spectrum rainbow prism border around the card.' },
    { id: 'stained-glass', name: 'Stained Glass', rarity: 'Epic', unlockAchievement: 'THEME_CREATOR', desc: 'Jewel-toned diagonal cathedral mosaic facets.' },
    { id: 'party-confetti', name: 'Party Confetti', rarity: 'Rare', unlockAchievement: 'MULTIPLAYER_HOST', desc: 'Multicolor sparkling celebration dots & lively frame.' },
    { id: 'wifi-wave', name: 'Hyperlink Signal', rarity: 'Rare', unlockAchievement: 'MULTIPLAYER_HOST', desc: 'Pulsing electric teal wireless signal waves.' },
    { id: 'wind-orbit', name: 'Circling Cyclone', rarity: 'Epic', unlockAchievement: 'SHAPE_MASTER', desc: 'High-speed silver-sky tempest wind streams circling around the card!' },
    { id: 'aurora-borealis', name: 'Aurora Curtains', rarity: 'Epic', unlockAchievement: 'SHAPE_MASTER', desc: 'Vertical undulating emerald, teal & violet northern lights curtains.' },
    { id: 'starlight-nebula', name: 'Starlight Nebula', rarity: 'Epic', unlockAchievement: 'SHAPE_MASTER', desc: 'Deep-space twinkling star cluster over cosmic violet stardust.' },
    { id: 'phoenix-flame', name: 'Phoenix Wings', rarity: 'Legendary', unlockAchievement: 'WIN_STREAK_3', desc: 'Symmetrical golden-scarlet wing flares glowing off both sides.' },
    { id: 'chaos-rift', name: 'Chaos Rift', rarity: 'Legendary', unlockAchievement: 'RULE_EXPLORER', desc: 'Spinning ultraviolet & crimson reality-tear energy ring.' },
    { id: 'synth-equalizer', name: 'Beat Equalizer', rarity: 'Epic', unlockAchievement: 'MUSIC_DJ', desc: 'Vertical neon audio-bar columns pulsing to a rhythm.' },
    { id: 'diamond-glint', name: 'Diamond Cut', rarity: 'Legendary', unlockAchievement: 'SOCIAL_BUTTERFLY', desc: 'Crisp faceted white diamond specular flash with icy sparkle.' },
    { id: 'black-hole', name: 'Void Singularity', rarity: 'Mythic', unlockAchievement: 'STACK_SURVIVOR', desc: 'Spinning violet accretion disk orbiting an obsidian void border.' },
    { id: 'celestial-prism', name: 'Celestial Mythic', rarity: 'Mythic', unlockAchievement: 'CARD_COLLECTOR', desc: 'Ultimate turbo-spinning celestial rainbow orbit + twin starlight flares!' },
  ];

  const EFFECT_MAP = {};
  for (const fx of CARD_EFFECTS) {
    EFFECT_MAP[fx.id] = fx;
  }

  function getEffect(id) {
    return EFFECT_MAP[id] || EFFECT_MAP.none;
  }

  function isEffectUnlocked(effectId, unlockedAchievementIds) {
    const fx = getEffect(effectId);
    if (!fx.unlockAchievement) return true;
    if (!unlockedAchievementIds) return false;
    if (Array.isArray(unlockedAchievementIds)) {
      return unlockedAchievementIds.includes(fx.unlockAchievement);
    }
    if (unlockedAchievementIds instanceof Set) {
      return unlockedAchievementIds.has(fx.unlockAchievement);
    }
    return Boolean(unlockedAchievementIds[fx.unlockAchievement]);
  }

  function getUnlockedCount(unlockedAchievementIds) {
    return CARD_EFFECTS.filter((fx) => isEffectUnlocked(fx.id, unlockedAchievementIds)).length;
  }

  return {
    CARD_EFFECTS,
    EFFECT_MAP,
    getEffect,
    isEffectUnlocked,
    getUnlockedCount,
  };
});
