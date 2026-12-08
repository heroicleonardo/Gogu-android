const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Engine = require('../www/engine/gameEngine');
const Themes = require('../www/engine/themeStore');
const CardEffects = require('../www/engine/cardEffects');
const { startMobileServer } = require('../server/mobileServer');

const ROOT = path.join(__dirname, '..');

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

test('android version has ZERO Steam references in www/ and server/', () => {
  const files = [...walkFiles(path.join(ROOT, 'www')), ...walkFiles(path.join(ROOT, 'server'))];
  for (const f of files) {
    if (!/\.(html|js|css|json)$/i.test(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    assert.equal(/\bsteam\b|steamworks/i.test(text), false, `Unexpected Steam reference found in ${f}`);
  }
});

test('Google Account UI and Capacitor Android native project are properly generated and synced', () => {
  const html = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  assert.match(html, /id="view-google"/);
  assert.match(html, /id="btn-google-oauth"/);
  assert.match(html, /id="btn-google-local-signin"/);
  assert.match(html, /id="btn-android-share"/);
  assert.match(html, /CLI games/);

  // Capacitor native Android assets & manifest
  assert.equal(fs.existsSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public', 'js', 'googleAccount.js')), true);
  const manifest = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /usesCleartextTraffic="true"/);
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.match(manifest, /com\.google\.android\.gms\.permission\.AD_ID/);
  assert.match(manifest, /android:scheme="com\.cligames\.gogu"/);
  assert.match(manifest, /android:host="spotify-callback"/);
  const appGradle = fs.readFileSync(path.join(ROOT, 'android', 'app', 'build.gradle'), 'utf8');
  assert.match(appGradle, /debugSymbolLevel\s*=\s*['"](FULL|SYMBOL_TABLE)['"]/);
  assert.match(appGradle, /versionCode\s+(1[8-9]|[2-9]\d)/);
  const varsGradle = fs.readFileSync(path.join(ROOT, 'android', 'variables.gradle'), 'utf8');
  assert.match(varsGradle, /targetSdkVersion\s*=\s*3[6-9]/);
  assert.match(varsGradle, /compileSdkVersion\s*=\s*3[6-9]/);
  assert.equal(fs.existsSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'mipmap-xxxhdpi', 'ic_launcher.png')), true);
});

test('Android Gogu engine enforces 2-4 players, custom rules, 313 themes (13 Core + 300 Achievement Collector), 339 card effects, and uniform cobalt blue', () => {
  assert.throws(() => Engine.createGame({ playerCount: 1 }), /at least 2 players/i);
  const g = Engine.createGame({ playerCount: 3, seed: 77, rules: { stackDraw2: true, circleRotateHands: true } });
  assert.equal(g.players.length, 3);
  assert.equal(g.rules.stackDraw2, true);
  assert.equal(g.rules.circleRotateHands, true);
  assert.equal(Themes.PRESET_THEMES.length, 313);
  const vaultThemes = Themes.PRESET_THEMES.filter((t) => t.isVault);
  assert.equal(vaultThemes.length, 300);
  for (const reqTheme of [
    'element-all', 'element-fire', 'element-water', 'element-electric', 'element-grass',
    'season-spring', 'season-summer', 'season-autumn', 'season-winter',
  ]) {
    assert.equal(Themes.PRESET_THEMES.some((t) => t.id === reqTheme), true, `Missing theme ${reqTheme}`);
  }
  for (const p of Themes.PRESET_THEMES) {
    assert.equal(p.palette.cobalt, '#2B7FFF');
    if (p.isVault) {
      assert.ok(p.unlockAchievement, `Vault theme ${p.id} must unlock via achievement`);
      assert.equal(Themes.isThemeUnlocked(p, new Set()), false);
      assert.equal(Themes.isThemeUnlocked(p, new Set([p.unlockAchievement])), true);
    }
    if (p.category === 'Element') {
      assert.equal(p.colorBadges.crimson, 'FIRE');
      assert.equal(p.colorBadges.cobalt, 'WATER');
      assert.equal(p.colorBadges.amber, 'ELECTRIC');
      assert.equal(p.colorBadges.emerald, 'GRASS');
      assert.ok(p.images.colorFaces.crimson && p.images.colorFaces.cobalt && p.images.colorFaces.amber && p.images.colorFaces.emerald);
    }
  }
  assert.equal(CardEffects.CARD_EFFECTS.length, 339);
  const vaultFx = CardEffects.CARD_EFFECTS.filter((e) => e.isVault);
  assert.equal(vaultFx.length, 300);
  for (const fx of vaultFx) {
    assert.ok(fx.unlockAchievement, `Vault effect ${fx.id} must unlock via achievement`);
    assert.equal(CardEffects.isEffectUnlocked(fx.id, new Set()), false);
    assert.equal(CardEffects.isEffectUnlocked(fx.id, new Set([fx.unlockAchievement])), true);
  }
  for (const reqFx of ['holographic', 'flame-orbit', 'water-orbit', 'wind-orbit', 'season-orbit']) {
    assert.equal(CardEffects.CARD_EFFECTS.some((e) => e.id === reqFx), true, `Missing effect ${reqFx}`);
  }
});

test('mobile preview server serves all Android web assets cleanly (HTTP 200)', async () => {
  const srv = await startMobileServer(0);
  try {
    const routes = [
      '/',
      '/manifest.json',
      '/styles.css',
      '/card-effects.css',
      '/assets/gogu-icon.png',
      '/engine/constants.js',
      '/engine/gameEngine.js',
      '/engine/botAi.js',
      '/engine/themeStore.js',
      '/engine/cardEffects.js',
      '/js/googleConfig.js',
      '/js/firebaseInit.js',
      '/js/firebaseLobbyClient.js',
      '/js/androidStorage.js',
      '/js/googleAccount.js',
      '/js/sfx.js',
      '/js/acidJazzMenu.js',
      '/js/musicAndProfile.js',
      '/js/themeStudio.js',
      '/js/effectsMenu.js',
      '/js/app.js',
    ];
    for (const r of routes) {
      const resp = await fetch(`http://127.0.0.1:${srv.port}${r}`);
      assert.equal(resp.status, 200, `Expected 200 for ${r}, got ${resp.status}`);
    }
    const netResp = await fetch(`http://127.0.0.1:${srv.port}/api/network-info`);
    assert.equal(netResp.status, 200);
    const netJson = await netResp.json();
    assert.equal(netJson.ok, true);
    assert.equal(Array.isArray(netJson.lanIps), true);
    assert.equal(netJson.port, srv.port);
  } finally {
    await srv.close();
  }
});
