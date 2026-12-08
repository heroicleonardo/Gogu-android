(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants'));
  } else {
    root.GoguThemes = factory(root.GoguConstants);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (C) {
  const THEME_SCHEMA_VERSION = 1;
  const MAX_THEME_BYTES = 4 * 1024 * 1024; // 4 MiB cap per theme pack

  function encodeSvgBase64(svg) {
    if (typeof Buffer !== 'undefined') {
      return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
    }
    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
  }

  // Stylized vector card-back artwork for Element & Season built-in themes
  const ELEMENT_SEASON_BACKS = {
    allElements: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="110" height="160" x="0" y="0" fill="#dc2626"/><rect width="110" height="160" x="110" y="0" fill="#2B7FFF"/><rect width="110" height="160" x="0" y="160" fill="#16a34a"/><rect width="110" height="160" x="110" y="160" fill="#eab308"/><path d="M55,34 C72,62 84,82 78,112 C74,132 64,142 55,142 C46,142 36,132 32,112 C26,82 38,62 55,34 Z" fill="rgba(254,240,138,0.45)"/><path d="M165,36 C182,66 192,88 192,108 A27,27 0 1,1 138,108 C138,88 148,66 165,36 Z" fill="rgba(224,242,254,0.45)"/><path d="M24,284 C32,226 62,196 92,188 C86,232 68,272 24,284 Z" fill="rgba(220,252,231,0.48)"/><polygon points="172,180 142,240 164,240 154,292 192,226 168,226" fill="rgba(255,255,255,0.72)"/><circle cx="110" cy="160" r="46" fill="rgba(9,13,26,0.82)" stroke="#ffffff" stroke-width="4"/><text x="110" y="169" text-anchor="middle" font-family="system-ui,sans-serif" font-size="25" font-weight="900" letter-spacing="3" fill="#ffffff">GOGU</text></svg>'),
    fire: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><radialGradient id="g" cx="50%" cy="62%" r="65%"><stop offset="0%" stop-color="#fde047"/><stop offset="35%" stop-color="#f97316"/><stop offset="72%" stop-color="#b91c1c"/><stop offset="100%" stop-color="#1c0606"/></radialGradient></defs><rect width="220" height="320" fill="url(#g)"/><path d="M110,48 C142,102 178,136 168,202 C162,248 138,274 110,274 C82,274 58,248 52,202 C42,136 78,102 110,48 Z" fill="rgba(255,237,213,0.22)" stroke="#fed7aa" stroke-width="4"/><path d="M110,104 C130,138 148,162 142,204 C138,232 125,248 110,248 C95,248 82,232 78,204 C72,162 90,138 110,104 Z" fill="rgba(254,240,138,0.35)"/><text x="110" y="196" text-anchor="middle" font-family="system-ui,sans-serif" font-size="30" font-weight="900" letter-spacing="4" fill="#ffffff">GOGU</text></svg>'),
    water: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2B7FFF"/><stop offset="55%" stop-color="#0369a1"/><stop offset="100%" stop-color="#082f49"/></linearGradient></defs><rect width="220" height="320" fill="url(#g)"/><path d="M0,100 Q55,70 110,100 T220,100 L220,145 Q165,115 110,145 T0,145 Z" fill="rgba(125,211,252,0.25)"/><path d="M0,195 Q55,165 110,195 T220,195 L220,245 Q165,215 110,245 T0,245 Z" fill="rgba(56,189,248,0.28)"/><path d="M110,64 C138,112 154,146 154,176 A44,44 0 1,1 66,176 C66,146 82,112 110,64 Z" fill="rgba(224,242,254,0.22)" stroke="#bae6fd" stroke-width="4"/><text x="110" y="182" text-anchor="middle" font-family="system-ui,sans-serif" font-size="30" font-weight="900" letter-spacing="4" fill="#ffffff">GOGU</text></svg>'),
    electric: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><radialGradient id="g" cx="50%" cy="48%" r="68%"><stop offset="0%" stop-color="#facc15"/><stop offset="45%" stop-color="#ca8a04"/><stop offset="85%" stop-color="#422006"/><stop offset="100%" stop-color="#111827"/></radialGradient></defs><rect width="220" height="320" fill="url(#g)"/><polygon points="130,34 62,172 108,172 86,286 164,144 118,144" fill="rgba(254,249,195,0.42)" stroke="#fef08a" stroke-width="4" stroke-linejoin="round"/><polyline points="16,90 54,112 36,140 72,158" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="4" stroke-linecap="round"/><polyline points="204,220 166,198 184,170 150,154" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="4" stroke-linecap="round"/><text x="110" y="176" text-anchor="middle" font-family="system-ui,sans-serif" font-size="30" font-weight="900" letter-spacing="4" fill="#ffffff">GOGU</text></svg>'),
    grass: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#22c55e"/><stop offset="52%" stop-color="#15803d"/><stop offset="100%" stop-color="#052e16"/></linearGradient></defs><rect width="220" height="320" fill="url(#g)"/><path d="M36,266 C42,156 96,86 184,54 C178,154 134,238 36,266 Z" fill="rgba(187,247,208,0.24)" stroke="#86efac" stroke-width="4"/><path d="M36,266 Q106,164 184,54" fill="none" stroke="#dcfce7" stroke-width="4" stroke-linecap="round"/><path d="M88,200 L142,172 M116,154 L162,126 M64,234 L112,216" stroke="rgba(220,252,231,0.55)" stroke-width="3" stroke-linecap="round"/><text x="110" y="172" text-anchor="middle" font-family="system-ui,sans-serif" font-size="30" font-weight="900" letter-spacing="4" fill="#ffffff">GOGU</text></svg>'),
    spring: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f472b6"/><stop offset="52%" stop-color="#10b981"/><stop offset="100%" stop-color="#064e3b"/></linearGradient></defs><rect width="220" height="320" fill="url(#g)"/><circle cx="110" cy="116" r="24" fill="rgba(251,207,232,0.45)"/><circle cx="152" cy="148" r="24" fill="rgba(251,207,232,0.45)"/><circle cx="136" cy="196" r="24" fill="rgba(251,207,232,0.45)"/><circle cx="84" cy="196" r="24" fill="rgba(251,207,232,0.45)"/><circle cx="68" cy="148" r="24" fill="rgba(251,207,232,0.45)"/><circle cx="110" cy="160" r="20" fill="#fde047" opacity="0.8"/><text x="110" y="170" text-anchor="middle" font-family="system-ui,sans-serif" font-size="28" font-weight="900" letter-spacing="4" fill="#ffffff">GOGU</text></svg>'),
    summer: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f59e0b"/><stop offset="48%" stop-color="#f43f5e"/><stop offset="100%" stop-color="#0284c7"/></linearGradient></defs><rect width="220" height="320" fill="url(#g)"/><circle cx="110" cy="144" r="56" fill="rgba(254,240,138,0.42)" stroke="#fef08a" stroke-width="5"/><line x1="20" y1="226" x2="200" y2="226" stroke="rgba(255,255,255,0.45)" stroke-width="5"/><line x1="38" y1="248" x2="182" y2="248" stroke="rgba(255,255,255,0.35)" stroke-width="4"/><text x="110" y="155" text-anchor="middle" font-family="system-ui,sans-serif" font-size="30" font-weight="900" letter-spacing="4" fill="#ffffff">GOGU</text></svg>'),
    autumn: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#9a3412"/><stop offset="50%" stop-color="#b45309"/><stop offset="100%" stop-color="#451a03"/></linearGradient></defs><rect width="220" height="320" fill="url(#g)"/><polygon points="110,56 130,114 182,118 140,152 162,208 110,180 58,208 80,152 38,118 90,114" fill="rgba(253,186,116,0.28)" stroke="#fdba74" stroke-width="4"/><line x1="110" y1="180" x2="110" y2="262" stroke="#fdba74" stroke-width="6" stroke-linecap="round"/><text x="110" y="164" text-anchor="middle" font-family="system-ui,sans-serif" font-size="28" font-weight="900" letter-spacing="4" fill="#fff7ed">GOGU</text></svg>'),
    winter: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1e3a8a"/><stop offset="55%" stop-color="#0f172a"/><stop offset="100%" stop-color="#082f49"/></linearGradient></defs><rect width="220" height="320" fill="url(#g)"/><g stroke="rgba(186,230,253,0.58)" stroke-width="5" stroke-linecap="round"><line x1="110" y1="54" x2="110" y2="266"/><line x1="34" y1="116" x2="186" y2="204"/><line x1="186" y1="116" x2="34" y2="204"/></g><circle cx="110" cy="160" r="34" fill="rgba(224,242,254,0.2)" stroke="#e0f2fe" stroke-width="3"/><text x="110" y="170" text-anchor="middle" font-family="system-ui,sans-serif" font-size="28" font-weight="900" letter-spacing="4" fill="#ffffff">GOGU</text></svg>'),
  };

  // Per-color card face artwork so Element themes fit EVERY card color:
  // Red = Fire, Blue (#2B7FFF) = Water, Yellow = Electric, Green = Grass, Wild = All 4 Elements
  const ELEMENT_COLOR_FACES = {
    crimson: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#b91c1c"/><stop offset="55%" stop-color="#dc2626"/><stop offset="100%" stop-color="#7f1d1d"/></linearGradient><radialGradient id="glow" cx="50%" cy="88%" r="65%"><stop offset="0%" stop-color="#fef08a" stop-opacity="0.85"/><stop offset="45%" stop-color="#f97316" stop-opacity="0.6"/><stop offset="100%" stop-color="#dc2626" stop-opacity="0"/></radialGradient></defs><rect width="220" height="320" fill="url(#bg)"/><rect width="220" height="320" fill="url(#glow)"/><path d="M0,320 L0,210 Q28,162 48,220 Q72,126 110,188 Q144,114 174,210 Q198,164 220,218 L220,320 Z" fill="rgba(249,115,22,0.58)"/><path d="M0,320 L0,256 Q44,200 76,258 Q112,174 148,256 Q182,208 220,256 L220,320 Z" fill="rgba(253,224,71,0.48)"/><g fill="#fef08a" opacity="0.72"><circle cx="34" cy="96" r="4"/><circle cx="186" cy="82" r="3.5"/><circle cx="164" cy="132" r="2.8"/><circle cx="52" cy="146" r="3"/><circle cx="118" cy="54" r="3.2"/><circle cx="192" cy="166" r="2.5"/></g></svg>'),
    cobalt: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#2B7FFF"/><path d="M0,74 Q55,44 110,74 T220,74 L220,108 Q165,78 110,108 T0,108 Z" fill="rgba(224,242,254,0.2)"/><path d="M0,218 Q55,186 110,218 T220,218 L220,262 Q165,230 110,262 T0,262 Z" fill="rgba(186,230,253,0.34)"/><path d="M0,264 Q55,236 110,264 T220,264 L220,320 L0,320 Z" fill="rgba(255,255,255,0.22)"/><g fill="rgba(224,242,254,0.58)"><path d="M36,120 C44,136 48,144 48,152 A12,12 0 1,1 24,152 C24,144 28,136 36,120 Z"/><path d="M186,98 C193,112 196,120 196,126 A10,10 0 1,1 176,126 C176,120 179,112 186,98 Z"/><circle cx="176" cy="242" r="6"/><circle cx="50" cy="252" r="5"/><circle cx="122" cy="284" r="4"/></g></svg>'),
    amber: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#facc15"/><stop offset="55%" stop-color="#eab308"/><stop offset="100%" stop-color="#a16207"/></linearGradient></defs><rect width="220" height="320" fill="url(#bg)"/><polyline points="18,16 66,82 40,94 92,162 54,174 110,252" fill="none" stroke="rgba(255,255,255,0.68)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><polyline points="204,24 158,92 184,104 134,178 168,188 124,292" fill="none" stroke="rgba(254,249,195,0.72)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><polyline points="0,236 46,216 62,244 106,220" fill="none" stroke="rgba(255,255,255,0.48)" stroke-width="4" stroke-linecap="round"/><polyline points="220,254 176,232 162,262 126,244" fill="none" stroke="rgba(255,255,255,0.48)" stroke-width="4" stroke-linecap="round"/><g fill="#ffffff" opacity="0.82"><polygon points="36,192 40,202 50,206 40,210 36,220 32,210 22,206 32,202"/><polygon points="184,132 187,140 195,143 187,146 184,154 181,146 173,143 181,140"/></g></svg>'),
    emerald: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#22c55e"/><stop offset="58%" stop-color="#16a34a"/><stop offset="100%" stop-color="#14532d"/></linearGradient></defs><rect width="220" height="320" fill="url(#bg)"/><path d="M-10,124 C22,64 76,34 114,22 C96,76 58,118 -10,124 Z" fill="rgba(187,247,208,0.34)"/><path d="M230,104 C194,52 146,32 110,26 C132,74 170,108 230,104 Z" fill="rgba(134,239,172,0.3)"/><path d="M-8,320 C12,240 46,204 88,184 C74,244 50,288 -8,320 Z" fill="rgba(187,247,208,0.38)"/><path d="M228,320 C206,236 170,198 128,180 C142,242 168,288 228,320 Z" fill="rgba(134,239,172,0.36)"/><path d="M0,320 Q44,262 72,320 Q110,236 146,320 Q182,258 220,320 Z" fill="rgba(220,252,231,0.3)"/><path d="M10,308 Q52,242 86,188 M210,308 Q166,240 132,186" fill="none" stroke="rgba(220,252,231,0.55)" stroke-width="3" stroke-linecap="round"/><g fill="#dcfce7" opacity="0.7"><circle cx="44" cy="166" r="4"/><circle cx="178" cy="148" r="3.5"/><circle cx="110" cy="282" r="4"/></g></svg>'),
    wild: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect x="0" y="0" width="110" height="160" fill="#dc2626"/><rect x="110" y="0" width="110" height="160" fill="#2B7FFF"/><rect x="0" y="160" width="110" height="160" fill="#16a34a"/><rect x="110" y="160" width="110" height="160" fill="#eab308"/><path d="M46,30 C64,58 76,78 70,108 C66,126 56,134 46,134 C36,134 26,126 22,108 C16,78 28,58 46,30 Z" fill="rgba(254,240,138,0.45)"/><path d="M174,34 C190,62 198,82 198,100 A24,24 0 1,1 150,100 C150,82 158,62 174,34 Z" fill="rgba(224,242,254,0.45)"/><path d="M16,294 C28,236 58,204 90,192 C82,238 62,276 16,294 Z" fill="rgba(220,252,231,0.45)"/><polygon points="178,184 148,240 168,240 158,294 198,228 174,228" fill="rgba(255,255,255,0.68)"/></svg>'),
  };

  const ELEMENT_COLOR_BADGES = {
    crimson: 'FIRE',
    cobalt: 'WATER',
    amber: 'ELECTRIC',
    emerald: 'GRASS',
    wild: '4-ELEM',
  };

  // Per-color seasonal face motifs (cobalt always keeps #2B7FFF uniform blue)
  const SEASON_COLOR_FACES = {
    spring: {
      crimson: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#ec4899"/><g fill="rgba(253,242,248,0.42)"><circle cx="42" cy="64" r="18"/><circle cx="182" cy="84" r="16"/><circle cx="38" cy="248" r="20"/><circle cx="184" cy="240" r="18"/><circle cx="110" cy="284" r="14"/></g><g fill="#fde047" opacity="0.72"><circle cx="42" cy="64" r="6"/><circle cx="182" cy="84" r="5"/><circle cx="38" cy="248" r="6"/><circle cx="184" cy="240" r="6"/></g></svg>'),
      cobalt: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#2B7FFF"/><g stroke="rgba(224,242,254,0.52)" stroke-width="4" stroke-linecap="round"><line x1="34" y1="30" x2="22" y2="74"/><line x1="184" y1="36" x2="172" y2="80"/><line x1="48" y1="224" x2="36" y2="268"/><line x1="186" y1="216" x2="174" y2="260"/><line x1="112" y1="252" x2="100" y2="294"/></g></svg>'),
      amber: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#f59e0b"/><g stroke="rgba(254,249,195,0.42)" stroke-width="6" stroke-linecap="round"><line x1="110" y1="12" x2="110" y2="54"/><line x1="28" y1="54" x2="60" y2="82"/><line x1="192" y1="54" x2="160" y2="82"/><line x1="28" y1="264" x2="60" y2="236"/><line x1="192" y1="264" x2="160" y2="236"/></g></svg>'),
      emerald: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#10b981"/><path d="M12,312 C28,248 64,224 94,218 C82,262 56,296 12,312 Z" fill="rgba(209,250,229,0.42)"/><path d="M208,312 C192,248 156,224 126,218 C138,262 164,296 208,312 Z" fill="rgba(209,250,229,0.42)"/></svg>'),
    },
    summer: {
      crimson: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f97316"/><stop offset="100%" stop-color="#e11d48"/></linearGradient></defs><rect width="220" height="320" fill="url(#g)"/><circle cx="110" cy="274" r="70" fill="rgba(254,240,138,0.34)"/><line x1="14" y1="250" x2="206" y2="250" stroke="rgba(255,255,255,0.45)" stroke-width="5"/><line x1="34" y1="276" x2="186" y2="276" stroke="rgba(255,255,255,0.35)" stroke-width="4"/></svg>'),
      cobalt: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#2B7FFF"/><path d="M0,228 Q55,198 110,228 T220,228 L220,270 Q165,240 110,270 T0,270 Z" fill="rgba(255,255,255,0.3)"/><path d="M0,272 Q55,244 110,272 T220,272 L220,320 L0,320 Z" fill="rgba(186,230,253,0.28)"/></svg>'),
      amber: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#eab308"/><circle cx="110" cy="48" r="44" fill="rgba(254,249,195,0.4)"/><g stroke="rgba(254,249,195,0.46)" stroke-width="5" stroke-linecap="round"><line x1="22" y1="28" x2="54" y2="48"/><line x1="198" y1="28" x2="166" y2="48"/><line x1="36" y1="96" x2="64" y2="78"/><line x1="184" y1="96" x2="156" y2="78"/></g></svg>'),
      emerald: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#059669"/><path d="M0,92 Q64,44 110,82 Q64,84 0,118 Z" fill="rgba(167,243,208,0.38)"/><path d="M220,92 Q156,44 110,82 Q156,84 220,118 Z" fill="rgba(167,243,208,0.38)"/><path d="M0,264 Q66,220 110,254 Q64,258 0,292 Z" fill="rgba(167,243,208,0.34)"/></svg>'),
    },
    autumn: {
      crimson: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#c2410c"/><polygon points="44,44 52,64 72,66 56,78 64,98 44,88 24,98 32,78 16,66 36,64" fill="rgba(254,215,170,0.42)"/><polygon points="176,222 184,242 204,244 188,256 196,276 176,266 156,276 164,256 148,244 168,242" fill="rgba(254,215,170,0.42)"/></svg>'),
      cobalt: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#2B7FFF"/><path d="M0,248 Q64,220 120,248 T220,244 L220,320 L0,320 Z" fill="rgba(224,242,254,0.22)"/><g stroke="rgba(255,255,255,0.4)" stroke-width="3.5" stroke-linecap="round"><line x1="40" y1="36" x2="28" y2="82"/><line x1="184" y1="44" x2="172" y2="90"/><line x1="168" y1="210" x2="156" y2="256"/></g></svg>'),
      amber: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#d97706"/><g fill="rgba(254,243,199,0.42)"><ellipse cx="42" cy="70" rx="18" ry="8" transform="rotate(-35 42 70)"/><ellipse cx="180" cy="82" rx="18" ry="8" transform="rotate(35 180 82)"/><ellipse cx="44" cy="252" rx="18" ry="8" transform="rotate(30 44 252)"/><ellipse cx="176" cy="248" rx="18" ry="8" transform="rotate(-30 176 248)"/></g></svg>'),
      emerald: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#3f6212"/><polygon points="38,290 62,226 86,290" fill="rgba(217,249,157,0.34)"/><polygon points="134,290 158,226 182,290" fill="rgba(217,249,157,0.34)"/></svg>'),
    },
    winter: {
      crimson: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#be123c"/><g fill="rgba(255,255,255,0.5)"><circle cx="36" cy="56" r="5"/><circle cx="184" cy="74" r="6"/><circle cx="42" cy="252" r="6"/><circle cx="176" cy="244" r="5"/><circle cx="110" cy="284" r="4"/></g></svg>'),
      cobalt: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#2B7FFF"/><g stroke="rgba(224,242,254,0.58)" stroke-width="3.5" stroke-linecap="round"><line x1="42" y1="36" x2="42" y2="80"/><line x1="22" y1="48" x2="62" y2="68"/><line x1="62" y1="48" x2="22" y2="68"/><line x1="178" y1="226" x2="178" y2="270"/><line x1="158" y1="238" x2="198" y2="258"/><line x1="198" y1="238" x2="158" y2="258"/></g></svg>'),
      amber: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#ca8a04"/><g fill="rgba(254,249,195,0.55)"><polygon points="44,44 48,58 62,62 48,66 44,80 40,66 26,62 40,58"/><polygon points="178,228 182,242 196,246 182,250 178,264 174,250 160,246 174,242"/></g></svg>'),
      emerald: encodeSvgBase64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 320"><rect width="220" height="320" fill="#0f766e"/><polygon points="24,298 54,228 84,298" fill="rgba(204,251,241,0.34)"/><polygon points="136,298 166,228 196,298" fill="rgba(204,251,241,0.34)"/><circle cx="54" cy="228" r="5" fill="#ffffff" opacity="0.7"/><circle cx="166" cy="228" r="5" fill="#ffffff" opacity="0.7"/></svg>'),
    },
  };

  // All built-in themes keep cobalt at unified #2B7FFF so blue cards are consistent everywhere
  const PRESET_THEMES = [
    // === CLASSIC (4) ===
    {
      id: 'classic-felt',
      name: 'Gogu Promo Arena',
      category: 'Classic',
      author: 'Gogu Built-in',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#050912',
      tableAccent: '#0d2228',
      cardBorderColor: '#1e293b',
      cardBackStyle: 'radial-gradient(circle at 50% 46%, #182948 0%, #0b1324 58%, #050912 100%)',
      faceOverlayOpacity: 0.35,
      palette: { crimson: '#EF4444', cobalt: '#2B7FFF', emerald: '#22C55E', amber: '#F59E0B', wild: '#A855F7' },
      images: { cardBack: null, cardFace: null, tableMat: null, colorFaces: {}, shapes: {} },
    },
    {
      id: 'neon-arcade',
      name: 'Neon Arcade',
      category: 'Classic',
      author: 'Gogu Built-in',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#0b081b',
      tableAccent: '#25104b',
      cardBorderColor: '#e2e8f0',
      cardBackStyle: 'linear-gradient(135deg, #ff007a 0%, #5b21b6 50%, #06b6d4 100%)',
      faceOverlayOpacity: 0.32,
      palette: { crimson: '#FF2E63', cobalt: '#2B7FFF', emerald: '#00F5A0', amber: '#FFD166', wild: '#C026D3' },
      images: { cardBack: null, cardFace: null, tableMat: null, colorFaces: {}, shapes: {} },
    },
    {
      id: 'royal-parchment',
      name: 'Royal Tabletop',
      category: 'Classic',
      author: 'Gogu Built-in',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#23160f',
      tableAccent: '#4a2e1d',
      cardBorderColor: '#f6e7c1',
      cardBackStyle: 'radial-gradient(circle at 50% 40%, #7c2d12 0%, #3b1408 75%, #1c0a04 100%)',
      faceOverlayOpacity: 0.38,
      palette: { crimson: '#C83E3B', cobalt: '#2B7FFF', emerald: '#2D8A56', amber: '#D9941A', wild: '#7C3AED' },
      images: { cardBack: null, cardFace: null, tableMat: null, colorFaces: {}, shapes: {} },
    },
    {
      id: 'midnight-galaxy',
      name: 'Midnight Galaxy',
      category: 'Classic',
      author: 'Gogu Built-in',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#060c1d',
      tableAccent: '#132652',
      cardBorderColor: '#cbd5e1',
      cardBackStyle: 'radial-gradient(circle at 65% 30%, #1d4ed8 0%, #0f172a 60%, #020617 100%)',
      faceOverlayOpacity: 0.35,
      palette: { crimson: '#F43F5E', cobalt: '#2B7FFF', emerald: '#34D399', amber: '#FBBF24', wild: '#A855F7' },
      images: { cardBack: null, cardFace: null, tableMat: null, colorFaces: {}, shapes: {} },
    },

    // === ELEMENT THEMES (5: All 4 Elements + Fire, Water, Electric, Grass Arenas) ===
    // Every Element theme maps card colors to matching elements:
    // Red = Fire, Blue (#2B7FFF) = Water, Yellow = Electric, Green = Grass, Wild = 4-Element Fusion
    {
      id: 'element-all',
      name: 'Four Elements (Fire · Water · Electric · Grass)',
      category: 'Element',
      author: 'CLI games Elements',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#0b1120',
      tableAccent: '#1e293b',
      cardBorderColor: '#ffffff',
      cardBackStyle: 'conic-gradient(from 45deg, #dc2626, #2B7FFF, #eab308, #16a34a, #dc2626)',
      faceOverlayOpacity: 0.12,
      palette: { crimson: '#EF4444', cobalt: '#2B7FFF', emerald: '#22C55E', amber: '#FACC15', wild: '#9333EA' },
      colorBadges: { ...ELEMENT_COLOR_BADGES },
      images: { cardBack: ELEMENT_SEASON_BACKS.allElements, cardFace: null, tableMat: null, colorFaces: { ...ELEMENT_COLOR_FACES }, shapes: {} },
    },
    {
      id: 'element-fire',
      name: 'Fire Arena (Element)',
      category: 'Element',
      author: 'CLI games Elements',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#1f0805',
      tableAccent: '#6b1d0c',
      cardBorderColor: '#fb923c',
      cardBackStyle: 'radial-gradient(circle at 50% 60%, #f97316 0%, #991b1b 55%, #1c0606 100%)',
      faceOverlayOpacity: 0.12,
      palette: { crimson: '#EF4444', cobalt: '#2B7FFF', emerald: '#22C55E', amber: '#FACC15', wild: '#DC2626' },
      colorBadges: { ...ELEMENT_COLOR_BADGES },
      images: { cardBack: ELEMENT_SEASON_BACKS.fire, cardFace: null, tableMat: null, colorFaces: { ...ELEMENT_COLOR_FACES }, shapes: {} },
    },
    {
      id: 'element-water',
      name: 'Water Arena (Element)',
      category: 'Element',
      author: 'CLI games Elements',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#041a2b',
      tableAccent: '#0c4a6e',
      cardBorderColor: '#7dd3fc',
      cardBackStyle: 'linear-gradient(145deg, #2B7FFF 0%, #0369a1 50%, #082f49 100%)',
      faceOverlayOpacity: 0.12,
      palette: { crimson: '#EF4444', cobalt: '#2B7FFF', emerald: '#22C55E', amber: '#FACC15', wild: '#0EA5E9' },
      colorBadges: { ...ELEMENT_COLOR_BADGES },
      images: { cardBack: ELEMENT_SEASON_BACKS.water, cardFace: null, tableMat: null, colorFaces: { ...ELEMENT_COLOR_FACES }, shapes: {} },
    },
    {
      id: 'element-electric',
      name: 'Electric Arena (Element)',
      category: 'Element',
      author: 'CLI games Elements',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#1a1504',
      tableAccent: '#524008',
      cardBorderColor: '#fde047',
      cardBackStyle: 'radial-gradient(circle at 50% 45%, #facc15 0%, #a16207 55%, #111827 100%)',
      faceOverlayOpacity: 0.12,
      palette: { crimson: '#EF4444', cobalt: '#2B7FFF', emerald: '#22C55E', amber: '#FACC15', wild: '#EAB308' },
      colorBadges: { ...ELEMENT_COLOR_BADGES },
      images: { cardBack: ELEMENT_SEASON_BACKS.electric, cardFace: null, tableMat: null, colorFaces: { ...ELEMENT_COLOR_FACES }, shapes: {} },
    },
    {
      id: 'element-grass',
      name: 'Grass Arena (Element)',
      category: 'Element',
      author: 'CLI games Elements',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#0a1f10',
      tableAccent: '#1c4d2a',
      cardBorderColor: '#86efac',
      cardBackStyle: 'linear-gradient(160deg, #22c55e 0%, #15803d 55%, #052e16 100%)',
      faceOverlayOpacity: 0.12,
      palette: { crimson: '#EF4444', cobalt: '#2B7FFF', emerald: '#22C55E', amber: '#FACC15', wild: '#16A34A' },
      colorBadges: { ...ELEMENT_COLOR_BADGES },
      images: { cardBack: ELEMENT_SEASON_BACKS.grass, cardFace: null, tableMat: null, colorFaces: { ...ELEMENT_COLOR_FACES }, shapes: {} },
    },

    // === SEASON THEMES (4: Spring, Summer, Autumn, Winter) ===
    {
      id: 'season-spring',
      name: 'Spring Blossom (Season)',
      category: 'Season',
      author: 'CLI games Seasons',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#0f2920',
      tableAccent: '#2a5948',
      cardBorderColor: '#fbcfe8',
      cardBackStyle: 'linear-gradient(135deg, #f472b6 0%, #10b981 60%, #064e3b 100%)',
      faceOverlayOpacity: 0.14,
      palette: { crimson: '#EC4899', cobalt: '#2B7FFF', emerald: '#34D399', amber: '#FBBF24', wild: '#D946EF' },
      colorBadges: { crimson: 'PETAL', cobalt: 'RAIN', amber: 'BLOOM', emerald: 'SPROUT', wild: 'SPRING' },
      images: { cardBack: ELEMENT_SEASON_BACKS.spring, cardFace: null, tableMat: null, colorFaces: { ...SEASON_COLOR_FACES.spring }, shapes: {} },
    },
    {
      id: 'season-summer',
      name: 'Summer Solstice (Season)',
      category: 'Season',
      author: 'CLI games Seasons',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#132630',
      tableAccent: '#1f5769',
      cardBorderColor: '#fde047',
      cardBackStyle: 'linear-gradient(180deg, #f59e0b 0%, #f43f5e 52%, #0284c7 100%)',
      faceOverlayOpacity: 0.14,
      palette: { crimson: '#FB5A4F', cobalt: '#2B7FFF', emerald: '#10B981', amber: '#FACC15', wild: '#F97316' },
      colorBadges: { crimson: 'CORAL', cobalt: 'SURF', amber: 'SUN', emerald: 'PALM', wild: 'SUMMER' },
      images: { cardBack: ELEMENT_SEASON_BACKS.summer, cardFace: null, tableMat: null, colorFaces: { ...SEASON_COLOR_FACES.summer }, shapes: {} },
    },
    {
      id: 'season-autumn',
      name: 'Autumn Harvest (Season)',
      category: 'Season',
      author: 'CLI games Seasons',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#241208',
      tableAccent: '#5e2b10',
      cardBorderColor: '#fdba74',
      cardBackStyle: 'linear-gradient(140deg, #9a3412 0%, #b45309 55%, #451a03 100%)',
      faceOverlayOpacity: 0.14,
      palette: { crimson: '#C2410C', cobalt: '#2B7FFF', emerald: '#4D7C0F', amber: '#EA580C', wild: '#B45309' },
      colorBadges: { crimson: 'MAPLE', cobalt: 'MIST', amber: 'HARVEST', emerald: 'PINE', wild: 'AUTUMN' },
      images: { cardBack: ELEMENT_SEASON_BACKS.autumn, cardFace: null, tableMat: null, colorFaces: { ...SEASON_COLOR_FACES.autumn }, shapes: {} },
    },
    {
      id: 'season-winter',
      name: 'Winter Frost (Season)',
      category: 'Season',
      author: 'CLI games Seasons',
      builtin: true,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: '#071324',
      tableAccent: '#17365c',
      cardBorderColor: '#bae6fd',
      cardBackStyle: 'linear-gradient(180deg, #1e3a8a 0%, #0f172a 60%, #082f49 100%)',
      faceOverlayOpacity: 0.14,
      palette: { crimson: '#E11D48', cobalt: '#2B7FFF', emerald: '#0D9488', amber: '#EAB308', wild: '#6366F1' },
      colorBadges: { crimson: 'HOLLY', cobalt: 'ICE', amber: 'HEARTH', emerald: 'FIR', wild: 'WINTER' },
      images: { cardBack: ELEMENT_SEASON_BACKS.winter, cardFace: null, tableMat: null, colorFaces: { ...SEASON_COLOR_FACES.winter }, shapes: {} },
    },
  ];

  // ============================================================
  // 300 CURATED-RANDOM GOGU COLLECTOR THEMES (Achievement-Unlockable!)
  // Same Gogu Aesthetic: Deep obsidian-to-jewel tabletop arenas, crisp
  // readable 4-suit palettes, STRICT uniform #2B7FFF Cobalt Blue!
  // Distributed evenly across all 12 Gogu Achievements (25 themes / badge).
  // ============================================================
  const VAULT_SERIES = [
    { name: 'Prism',     hueBase: 0.56, prefixes: ['Prism', 'Crystal', 'Refract', 'Quartz', 'Opal', 'Diamond'],   suffixes: ['Citadel', 'Sanctum', 'Mirage', 'Crown', 'Nexus'],      badges: { crimson: 'RUBY', cobalt: 'PRISM', amber: 'TOPAZ', emerald: 'JADE', wild: 'SPECTRUM' } },
    { name: 'Obsidian',  hueBase: 0.68, prefixes: ['Obsidian', 'Onyx', 'Velvet', 'Noir', 'Eclipse', 'Shadow'],    suffixes: ['Lounge', 'Vault', 'Atelier', 'Hall', 'Throne'],        badges: { crimson: 'CRIMSON', cobalt: 'COBALT', amber: 'GOLD', emerald: 'JADE', wild: 'ONYX' } },
    { name: 'Elemental', hueBase: 0.05, prefixes: ['Magma', 'Tidal', 'Volt', 'Verdant', 'Tempest', 'Plasma'],     suffixes: ['Forge', 'Arena', 'Core', 'Spire', 'Basin'],            badges: { crimson: 'FIRE', cobalt: 'WATER', amber: 'ELECTRIC', emerald: 'GRASS', wild: '4-ELEM' } },
    { name: 'Cosmic',    hueBase: 0.75, prefixes: ['Nebula', 'Pulsar', 'Astral', 'Quasar', 'Starlight', 'Nova'],  suffixes: ['Horizon', 'Drift', 'Observatory', 'Void', 'Orbit'],    badges: { crimson: 'MARS', cobalt: 'NEPTUNE', amber: 'SOL', emerald: 'COMET', wild: 'COSMOS' } },
    { name: 'Arcade',    hueBase: 0.86, prefixes: ['Cyber', 'Synth', 'Laser', 'Hyper', 'Vector', 'Neon'],         suffixes: ['Grid', 'Circuit', 'Pulse', 'Deck', 'Arcade'],          badges: { crimson: 'LASER', cobalt: 'CYBER', amber: 'VOLT', emerald: 'MATRIX', wild: 'ARCADE' } },
    { name: 'Botanical', hueBase: 0.39, prefixes: ['Sakura', 'Jade', 'Lotus', 'Canopy', 'Bamboo', 'Fern'],        suffixes: ['Garden', 'Grove', 'Terrace', 'Glade', 'Blossom'],      badges: { crimson: 'PETAL', cobalt: 'DEW', amber: 'POLLEN', emerald: 'LEAF', wild: 'FLORA' } },
    { name: 'Royal',     hueBase: 0.94, prefixes: ['Imperial', 'Gilded', 'Sovereign', 'Velour', 'Regal', 'Crowned'], suffixes: ['Parlor', 'Palace', 'Manor', 'Table', 'Gallery'],    badges: { crimson: 'ROYAL', cobalt: 'SAPPHIRE', amber: 'CROWN', emerald: 'EMERALD', wild: 'IMPERIAL' } },
    { name: 'Arctic',    hueBase: 0.54, prefixes: ['Glacier', 'Polar', 'Frost', 'Aurora', 'Boreal', 'Iceberg'],   suffixes: ['Peak', 'Fjord', 'Sanctuary', 'Cavern', 'Expanse'],     badges: { crimson: 'HEARTH', cobalt: 'ICE', amber: 'AURORA', emerald: 'PINE', wild: 'ARCTIC' } },
    { name: 'Solar',     hueBase: 0.11, prefixes: ['Solar', 'Amber', 'Solstice', 'Dune', 'Helios', 'Mirage'],     suffixes: ['Oasis', 'Temple', 'Horizon', 'Dunes', 'Zenith'],       badges: { crimson: 'FLARE', cobalt: 'OASIS', amber: 'SOLAR', emerald: 'PALM', wild: 'HELIOS' } },
    { name: 'Mythic',    hueBase: 0.79, prefixes: ['Aether', 'Celestial', 'Dragon', 'Phoenix', 'Arcane', 'Rune'], suffixes: ['Rift', 'Citadel', 'Sanctum', 'Realm', 'Altar'],        badges: { crimson: 'PHOENIX', cobalt: 'AETHER', amber: 'RUNE', emerald: 'WYRM', wild: 'MYTHIC' } },
  ];

  function hsvToHex(h, s, v) {
    const hue = ((h % 1) + 1) % 1;
    const i = Math.floor(hue * 6);
    const f = hue * 6 - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);
    let r = 0, g = 0, b = 0;
    switch (i % 6) {
      case 0: r = v; g = t; b = p; break;
      case 1: r = q; g = v; b = p; break;
      case 2: r = p; g = v; b = t; break;
      case 3: r = p; g = q; b = v; break;
      case 4: r = t; g = p; b = v; break;
      case 5: r = v; g = p; b = q; break;
    }
    const toHex = (n) => Math.max(0, Math.min(255, Math.round(n * 255))).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  (function appendVaultThemes() {
    const achList = (C && Array.isArray(C.ACHIEVEMENTS) && C.ACHIEVEMENTS.length)
      ? C.ACHIEVEMENTS.map((a) => a.id)
      : ['FIRST_WIN', 'GOGU_CALLER', 'CATCH_EM', 'THEME_CREATOR', 'MULTIPLAYER_HOST', 'SHAPE_MASTER', 'WIN_STREAK_3', 'RULE_EXPLORER', 'MUSIC_DJ', 'SOCIAL_BUTTERFLY', 'STACK_SURVIVOR', 'CARD_COLLECTOR'];
    const rarities = ['Rare', 'Epic', 'Legendary', 'Mythic'];
    let seed = 20261208;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    let idx = 0;
    for (const ser of VAULT_SERIES) {
      for (let pIdx = 0; pIdx < ser.prefixes.length; pIdx++) {
        for (let uIdx = 0; uIdx < ser.suffixes.length; uIdx++) {
          idx += 1;
          const r1 = nextRand();
          const r2 = nextRand();
          const r3 = nextRand();
          const rarity = rarities[(idx - 1) % 4];
          const unlockAchievement = achList[(idx - 1) % achList.length];

          const h = (ser.hueBase + ((pIdx + 1) * 0.025) + ((uIdx + 1) * 0.015) + (r1 * 0.04)) % 1;
          const tableBgColor = hsvToHex(h, 0.42 + r2 * 0.22, 0.08 + r3 * 0.05);
          const tableAccent = hsvToHex((h + 0.04) % 1, 0.48 + r1 * 0.22, 0.16 + r2 * 0.09);
          const cardBorderColor = hsvToHex((h + 0.08) % 1, 0.22 + r3 * 0.25, 0.94);
          const backA = hsvToHex(h, 0.62 + r2 * 0.22, 0.44 + r1 * 0.24);
          const backB = hsvToHex((h + 0.14) % 1, 0.65 + r3 * 0.2, 0.18 + r2 * 0.14);

          const crimson = hsvToHex((0.97 + r1 * 0.05) % 1, 0.74 + r2 * 0.14, 0.88 + r3 * 0.08);
          const emerald = hsvToHex((0.36 + r2 * 0.09) % 1, 0.72 + r3 * 0.16, 0.76 + r1 * 0.14);
          const amber = hsvToHex((0.09 + r3 * 0.05) % 1, 0.82 + r1 * 0.12, 0.92 + r2 * 0.06);
          const wild = hsvToHex((0.74 + r1 * 0.12) % 1, 0.68 + r2 * 0.18, 0.86);

          const id = `vault-theme-${String(idx).padStart(3, '0')}`;
          PRESET_THEMES.push({
            id,
            name: `${ser.prefixes[pIdx]} ${ser.suffixes[uIdx]}`,
            category: ser.name,
            rarity,
            isVault: true,
            unlockAchievement,
            author: `CLI games ${ser.name}`,
            builtin: true,
            version: THEME_SCHEMA_VERSION,
            tableBgColor,
            tableAccent,
            cardBorderColor,
            cardBackStyle: `linear-gradient(135deg, ${backA} 0%, ${backB} 65%, #050912 100%)`,
            faceOverlayOpacity: 0.28,
            palette: { crimson, cobalt: '#2B7FFF', emerald, amber, wild },
            colorBadges: { ...ser.badges },
            images: { cardBack: null, cardFace: null, tableMat: null, colorFaces: {}, shapes: {} },
          });
        }
      }
    }
  })();

  function isThemeUnlocked(themeOrId, unlockedAchievementIds) {
    const theme = typeof themeOrId === 'string'
      ? PRESET_THEMES.find((t) => t.id === themeOrId)
      : themeOrId;
    if (!theme || !theme.unlockAchievement) return true;
    if (!unlockedAchievementIds) return false;
    if (Array.isArray(unlockedAchievementIds)) return unlockedAchievementIds.includes(theme.unlockAchievement);
    if (unlockedAchievementIds instanceof Set) return unlockedAchievementIds.has(theme.unlockAchievement);
    return Boolean(unlockedAchievementIds[theme.unlockAchievement]);
  }

  function getUnlockedThemeCount(unlockedAchievementIds) {
    return PRESET_THEMES.filter((t) => isThemeUnlocked(t, unlockedAchievementIds)).length;
  }

  function isSafeDataImageUrl(value) {
    if (value === null || value === undefined || value === '') return true;
    if (typeof value !== 'string') return false;
    return /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(value);
  }

  function cloneTheme(theme) {
    return JSON.parse(JSON.stringify(theme));
  }

  function createBlankCustomTheme(baseTheme, name) {
    const base = cloneTheme(baseTheme || PRESET_THEMES[0]);
    base.id = `custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    base.name = String(name || 'My Custom Deck').slice(0, 40);
    base.category = 'Custom';
    base.author = 'Player';
    base.builtin = false;
    base.version = THEME_SCHEMA_VERSION;
    base.updatedAt = new Date().toISOString();
    return base;
  }

  function validateThemePack(raw) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: 'Theme pack must be a JSON object.' };
    }
    const serialized = JSON.stringify(raw);
    if (serialized.length > MAX_THEME_BYTES) {
      return { ok: false, error: 'Theme pack exceeds the 4 MB size limit.' };
    }

    const base = cloneTheme(PRESET_THEMES[0]);
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 64) : `imported-${Date.now()}`;
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 48) : 'Imported Theme';
    const author = typeof raw.author === 'string' ? raw.author.slice(0, 48) : 'Community';

    const imagesIn = raw.images && typeof raw.images === 'object' ? raw.images : {};
    const cleanImages = {
      cardBack: null,
      cardFace: null,
      tableMat: null,
      colorFaces: {},
      shapes: {},
    };

    for (const slot of ['cardBack', 'cardFace', 'tableMat']) {
      if (imagesIn[slot]) {
        if (!isSafeDataImageUrl(imagesIn[slot])) {
          return { ok: false, error: `Invalid image format in slot "${slot}".` };
        }
        cleanImages[slot] = imagesIn[slot];
      }
    }

    if (imagesIn.colorFaces && typeof imagesIn.colorFaces === 'object') {
      for (const col of [...C.COLORS, 'wild']) {
        const img = imagesIn.colorFaces[col];
        if (img) {
          if (!isSafeDataImageUrl(img)) {
            return { ok: false, error: `Invalid image format for color face "${col}".` };
          }
          cleanImages.colorFaces[col] = img;
        }
      }
    }

    if (imagesIn.shapes && typeof imagesIn.shapes === 'object') {
      const validIds = new Set(C.ALL_SYMBOLS.map((s) => s.id));
      for (const [shapeId, img] of Object.entries(imagesIn.shapes)) {
        if (!validIds.has(shapeId) || !img) continue;
        if (!isSafeDataImageUrl(img)) {
          return { ok: false, error: `Invalid image format for shape "${shapeId}".` };
        }
        cleanImages.shapes[shapeId] = img;
      }
    }

    const palette = { ...base.palette };
    if (raw.palette && typeof raw.palette === 'object') {
      for (const col of [...C.COLORS, 'wild']) {
        if (typeof raw.palette[col] === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.palette[col])) {
          palette[col] = raw.palette[col];
        }
      }
    }

    const hexOr = (val, fallback) => (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val) ? val : fallback);
    const opacity = typeof raw.faceOverlayOpacity === 'number'
      ? Math.max(0.05, Math.min(0.85, raw.faceOverlayOpacity))
      : base.faceOverlayOpacity;

    const colorBadges = {};
    if (raw.colorBadges && typeof raw.colorBadges === 'object') {
      for (const col of [...C.COLORS, 'wild']) {
        if (typeof raw.colorBadges[col] === 'string' && raw.colorBadges[col].trim()) {
          colorBadges[col] = raw.colorBadges[col].trim().slice(0, 12);
        }
      }
    }

    const theme = {
      id,
      name,
      category: typeof raw.category === 'string' ? raw.category.slice(0, 20) : 'Custom',
      author,
      builtin: false,
      version: THEME_SCHEMA_VERSION,
      tableBgColor: hexOr(raw.tableBgColor, base.tableBgColor),
      tableAccent: hexOr(raw.tableAccent, base.tableAccent),
      cardBorderColor: hexOr(raw.cardBorderColor, base.cardBorderColor),
      cardBackStyle: typeof raw.cardBackStyle === 'string' ? raw.cardBackStyle.slice(0, 180) : base.cardBackStyle,
      faceOverlayOpacity: opacity,
      palette,
      colorBadges: Object.keys(colorBadges).length ? colorBadges : undefined,
      images: cleanImages,
      updatedAt: raw.updatedAt || new Date().toISOString(),
    };

    return { ok: true, theme };
  }

  function hasCustomImages(theme) {
    if (!theme || !theme.images) return false;
    if (theme.images.cardBack || theme.images.cardFace || theme.images.tableMat) return true;
    if (theme.images.colorFaces && Object.values(theme.images.colorFaces).some(Boolean)) return true;
    if (theme.images.shapes && Object.values(theme.images.shapes).some(Boolean)) return true;
    return false;
  }

  function countCustomImages(theme) {
    if (!theme || !theme.images) return 0;
    let count = 0;
    if (theme.images.cardBack) count++;
    if (theme.images.cardFace) count++;
    if (theme.images.tableMat) count++;
    if (theme.images.colorFaces) count += Object.values(theme.images.colorFaces).filter(Boolean).length;
    if (theme.images.shapes) count += Object.values(theme.images.shapes).filter(Boolean).length;
    return count;
  }

  return {
    THEME_SCHEMA_VERSION,
    MAX_THEME_BYTES,
    PRESET_THEMES,
    VAULT_SERIES,
    isThemeUnlocked,
    getUnlockedThemeCount,
    isSafeDataImageUrl,
    cloneTheme,
    createBlankCustomTheme,
    validateThemePack,
    hasCustomImages,
    countCustomImages,
  };
});
