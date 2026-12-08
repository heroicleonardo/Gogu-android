(function (root) {
  const C = root.GoguConstants;
  const Themes = root.GoguThemes;

  // Compress/resize uploaded images cleanly so custom theme packs stay crisp and under 4 MB
  function processUploadedImage(file, maxDim) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        return reject(new Error('Please select a valid image file (PNG, JPG, WebP, GIF, or SVG).'));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        // Keep SVGs and small GIFs intact if <= 280 KB
        if ((file.type === 'image/svg+xml' || file.type === 'image/gif') && dataUrl.length < 380000) {
          return resolve(dataUrl);
        }
        const img = new Image();
        img.onerror = () => reject(new Error('Could not decode image.'));
        img.onload = () => {
          const limit = maxDim || 512;
          let w = img.naturalWidth || limit;
          let h = img.naturalHeight || limit;
          if (w > limit || h > limit) {
            const scale = Math.min(limit / w, limit / h);
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          // Preserve alpha for shapes/icons with PNG; use WebP/JPEG for larger backgrounds
          const isIcon = limit <= 256;
          const out = isIcon ? canvas.toDataURL('image/png') : canvas.toDataURL('image/webp', 0.86);
          resolve(out.startsWith('data:image/') ? out : canvas.toDataURL('image/png'));
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || '#1e293b').replace('#', '');
    if (clean.length !== 6) return `rgba(30,41,59,${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function buildSymbolMarkup(symbolId, theme) {
    const customImg = theme && theme.images && theme.images.shapes && theme.images.shapes[symbolId];
    if (customImg) {
      return `<img src="${customImg}" alt="${symbolId}" draggable="false" />`;
    }
    const svgInner = C.SHAPE_SVGS[symbolId] || C.SHAPE_SVGS.circle;
    return `<svg viewBox="0 0 100 100" aria-hidden="true">${svgInner}</svg>`;
  }

  function renderCardElement(card, theme, effectId) {
    const t = theme || Themes.PRESET_THEMES[0];
    const palette = t.palette || Themes.PRESET_THEMES[0].palette;
    const baseHex = palette[card.color] || (C.COLOR_META[card.color] && C.COLOR_META[card.color].hex) || '#9333EA';
    const faceImg = (t.images && t.images.colorFaces && t.images.colorFaces[card.color]) || (t.images && t.images.cardFace) || null;
    const symMeta = C.SYMBOL_MAP[card.symbol] || { label: card.symbol };
    const symMarkup = buildSymbolMarkup(card.symbol, t);

    const cardEl = document.createElement('div');
    const FxLib = root.GoguCardEffects;
    const fxObj = (FxLib && typeof effectId === 'string' && effectId && effectId !== 'none') ? FxLib.getEffect(effectId) : null;
    const genClass = (fxObj && fxObj.isVault && fxObj.style) ? ` fx-gen-${fxObj.style}` : '';
    const cleanFx = (typeof effectId === 'string' && effectId && effectId !== 'none') ? ` fx-${effectId}${genClass}` : ' fx-none';
    const accentHex = card.color === 'cobalt' ? C.COLOR_META.cobalt.hex : (card.color === 'wild' ? '#60A5FA' : baseHex);
    cardEl.className = `gogu-card color-${card.color}${cleanFx}${faceImg ? ' has-face-img' : ' promo-obsidian-card'}`;
    if (fxObj && fxObj.isVault && fxObj.colorA) {
      cardEl.style.setProperty('--fx-a', fxObj.colorA);
      cardEl.style.setProperty('--fx-b', fxObj.colorB || '#ffffff');
      cardEl.style.setProperty('--fx-speed', `${fxObj.speed || 2.6}s`);
    }
    cardEl.style.setProperty('--card-accent', accentHex);
    cardEl.style.setProperty('--card-glow', hexToRgba(accentHex, 0.58));
    cardEl.style.setProperty('--card-glow-soft', hexToRgba(accentHex, 0.24));
    cardEl.style.borderColor = faceImg ? (t.cardBorderColor || '#ffffff') : '#1e293b';

    if (faceImg) {
      if (card.color === 'wild') {
        cardEl.style.background = `conic-gradient(from 45deg, ${palette.crimson}, ${palette.cobalt}, ${palette.emerald}, ${palette.amber}, ${palette.crimson})`;
      } else if (card.color === 'cobalt') {
        cardEl.style.background = C.COLOR_META.cobalt.hex;
      } else {
        cardEl.style.background = `linear-gradient(150deg, ${baseHex} 0%, #0f172a 135%)`;
      }
    } else if (card.color === 'wild') {
      cardEl.style.background = 'linear-gradient(135deg, #0b1120 0%, rgba(239,68,68,0.34) 22%, rgba(43,127,255,0.4) 46%, rgba(34,197,94,0.34) 68%, rgba(245,158,11,0.4) 86%, #0b1120 100%)';
    } else {
      cardEl.style.background = `radial-gradient(circle at 50% 45%, ${hexToRgba(accentHex, 0.3)} 0%, #0b1322 58%, #050912 100%)`;
    }

    if (faceImg) {
      const img = document.createElement('img');
      img.className = 'gogu-card-bg-img';
      img.src = faceImg;
      img.alt = '';
      img.draggable = false;
      cardEl.appendChild(img);

      const tint = document.createElement('div');
      tint.className = 'gogu-card-tint';
      const isBuiltinColorArt = Boolean(t.builtin && t.images && t.images.colorFaces && t.images.colorFaces[card.color]);
      const opacity = typeof t.faceOverlayOpacity === 'number' ? t.faceOverlayOpacity : 0.35;
      const tintHex = card.color === 'cobalt' ? C.COLOR_META.cobalt.hex : baseHex;
      if (isBuiltinColorArt) {
        tint.style.background = card.color === 'wild'
          ? 'radial-gradient(circle at 50% 50%, rgba(15,23,42,0.08), rgba(15,23,42,0.2))'
          : hexToRgba(tintHex, Math.min(opacity, 0.14));
      } else {
        tint.style.background = card.color === 'wild'
          ? `linear-gradient(135deg, ${hexToRgba(palette.wild, opacity)}, rgba(15,23,42,${opacity + 0.15}))`
          : hexToRgba(tintHex, opacity + 0.12);
      }
      cardEl.appendChild(tint);
    }

    const paperStock = document.createElement('div');
    paperStock.className = 'gogu-card-paper-stock';
    cardEl.appendChild(paperStock);

    const paperSheen = document.createElement('div');
    paperSheen.className = 'gogu-card-paper-sheen';
    cardEl.appendChild(paperSheen);

    const plyFrame = document.createElement('div');
    plyFrame.className = 'gogu-card-ply-frame';
    cardEl.appendChild(plyFrame);

    const elemBadge = t.colorBadges && t.colorBadges[card.color];
    if (elemBadge) {
      const tag = document.createElement('div');
      tag.className = 'gogu-card-elem-tag';
      tag.textContent = elemBadge;
      cardEl.appendChild(tag);
    }

    const tl = document.createElement('div');
    tl.className = 'gogu-card-corner tl';
    tl.innerHTML = symMarkup;
    cardEl.appendChild(tl);

    const oval = document.createElement('div');
    oval.className = 'gogu-card-oval';
    const art = document.createElement('div');
    art.className = 'gogu-card-center-art';
    art.innerHTML = symMarkup;
    oval.appendChild(art);
    cardEl.appendChild(oval);

    const br = document.createElement('div');
    br.className = 'gogu-card-corner br';
    br.innerHTML = symMarkup;
    cardEl.appendChild(br);

    const lbl = document.createElement('div');
    lbl.className = 'gogu-card-label';
    lbl.textContent = symMeta.short || symMeta.label;
    cardEl.appendChild(lbl);

    return cardEl;
  }

  function renderCardBackElement(theme) {
    const t = theme || Themes.PRESET_THEMES[0];
    const el = document.createElement('div');
    el.className = 'gogu-card gogu-card-back';
    el.style.borderColor = t.cardBorderColor || '#ffffff';

    if (t.images && t.images.cardBack) {
      el.style.backgroundImage = `url("${t.images.cardBack}")`;
    } else {
      el.classList.add('promo-card-back');
      el.style.borderColor = '#1e293b';
      el.style.background = t.cardBackStyle || Themes.PRESET_THEMES[0].cardBackStyle;
      const emblem = document.createElement('div');
      emblem.className = 'promo-back-emblem';
      emblem.innerHTML =
        '<span class="pbe-shape pbe-red"></span>' +
        '<span class="pbe-shape pbe-blue"></span>' +
        '<span class="pbe-shape pbe-green"></span>' +
        '<span class="pbe-shape pbe-amber"></span>' +
        '<span class="pbe-spark"></span>';
      el.appendChild(emblem);
      const logo = document.createElement('div');
      logo.className = 'gogu-card-back-logo';
      logo.textContent = 'GOGU';
      el.appendChild(logo);
    }

    const paperStock = document.createElement('div');
    paperStock.className = 'gogu-card-paper-stock';
    el.appendChild(paperStock);

    const paperSheen = document.createElement('div');
    paperSheen.className = 'gogu-card-paper-sheen';
    el.appendChild(paperSheen);

    const plyFrame = document.createElement('div');
    plyFrame.className = 'gogu-card-ply-frame';
    el.appendChild(plyFrame);

    return el;
  }

  function applyTableMatStyle(el, theme) {
    const t = theme || Themes.PRESET_THEMES[0];
    if (t.images && t.images.tableMat) {
      el.classList.remove('promo-arena-table');
      el.style.backgroundImage = `url("${t.images.tableMat}")`;
      el.style.backgroundColor = t.tableBgColor || '#050912';
    } else {
      el.classList.add('promo-arena-table');
      el.style.setProperty('--arena-bg', t.tableBgColor || '#050912');
      el.style.setProperty('--arena-accent', t.tableAccent || '#0d2228');
      el.style.backgroundColor = t.tableBgColor || '#050912';
      el.style.backgroundImage = '';
    }
  }

  class ThemeStudioController {
    constructor(options) {
      this.onThemeChange = options.onThemeChange;
      this.onToast = options.onToast;
      this.onAchievement = options.onAchievement;
      this.getUnlockedAchievements = options.getUnlockedAchievements || (() => new Set());
      this.customThemes = [];
      this.activeThemeId = Themes.PRESET_THEMES[0].id;
      this.activeCategory = 'Core';
      this.searchQuery = '';
      this.page = 1;
      this.previewThemeId = null;
    }

    async init() {
      let loaded = null;
      if (window.GoguAndroidStorage) {
        loaded = await window.GoguAndroidStorage.get('kv', 'gogu_themes_v1');
      } else {
        try {
          const raw = localStorage.getItem('gogu_themes_v1');
          if (raw) loaded = JSON.parse(raw);
        } catch (_) {}
      }
      if (loaded && Array.isArray(loaded.customThemes)) {
        this.customThemes = loaded.customThemes;
      }
      if (loaded && loaded.activeThemeId) {
        this.activeThemeId = loaded.activeThemeId;
      }
      if (!this.getActiveTheme()) {
        this.activeThemeId = Themes.PRESET_THEMES[0].id;
      }
      this.bindDom();
      this.renderStudio();
      this.onThemeChange(this.getActiveTheme());
    }

    getAllThemes() {
      return [...Themes.PRESET_THEMES, ...this.customThemes];
    }

    getActiveTheme() {
      return this.getAllThemes().find((t) => t.id === this.activeThemeId) || Themes.PRESET_THEMES[0];
    }

    isThemeUnlocked(theme) {
      if (!theme || !theme.unlockAchievement) return true;
      return Themes.isThemeUnlocked(theme, this.getUnlockedAchievements());
    }

    getAchievementMeta(achId) {
      return C.ACHIEVEMENTS.find((a) => a.id === achId) || { title: achId, desc: '' };
    }

    async selectThemeById(themeId) {
      const found = this.getAllThemes().find((t) => t.id === themeId);
      if (!found) return null;
      if (!this.isThemeUnlocked(found)) {
        const ach = this.getAchievementMeta(found.unlockAchievement);
        this.previewThemeId = found.id;
        this.renderPreview(found);
        this.onToast(`Previewing "${found.name}" — unlock "${ach.title}" (${ach.desc}) to equip!`);
        return null;
      }
      this.previewThemeId = null;
      this.activeThemeId = found.id;
      await this.persist();
      this.renderStudio();
      this.onThemeChange(found);
      return found;
    }

    async persist() {
      const payload = {
        customThemes: this.customThemes,
        activeThemeId: this.activeThemeId,
      };
      if (window.GoguAndroidStorage) {
        await window.GoguAndroidStorage.set('kv', 'gogu_themes_v1', payload);
      } else {
        try {
          localStorage.setItem('gogu_themes_v1', JSON.stringify(payload));
        } catch (_) {
          this.onToast('Device storage full — export your theme pack to save a backup.');
        }
      }
    }

    ensureEditableCustomTheme() {
      const current = this.getActiveTheme();
      if (!current.builtin) return current;
      const cloned = Themes.createBlankCustomTheme(current, `${current.name} Custom`);
      this.customThemes.push(cloned);
      this.activeThemeId = cloned.id;
      this.onToast(`Created editable custom theme "${cloned.name}"!`);
      return cloned;
    }

    async handleSlotUpload(slot, file, subKey) {
      try {
        const maxDim = slot === 'tableMat' ? 1280 : (slot === 'shape' ? 256 : 512);
        const dataUrl = await processUploadedImage(file, maxDim);
        const theme = this.ensureEditableCustomTheme();
        if (slot === 'colorFace') {
          theme.images.colorFaces[subKey] = dataUrl;
        } else if (slot === 'shape') {
          theme.images.shapes[subKey] = dataUrl;
        } else {
          theme.images[slot] = dataUrl;
        }
        theme.updatedAt = new Date().toISOString();
        await this.persist();
        this.renderStudio();
        this.onThemeChange(theme);
        this.onToast('Custom image applied to your Gogu deck!');
        if (this.onAchievement) this.onAchievement('THEME_CREATOR');
      } catch (err) {
        this.onToast(err.message || 'Image upload failed.');
      }
    }

    async clearSlot(slot, subKey) {
      const current = this.getActiveTheme();
      if (current.builtin) return;
      if (slot === 'colorFace') {
        delete current.images.colorFaces[subKey];
      } else if (slot === 'shape') {
        delete current.images.shapes[subKey];
      } else {
        current.images[slot] = null;
      }
      await this.persist();
      this.renderStudio();
      this.onThemeChange(current);
    }

    bindDom() {
      const select = document.getElementById('theme-select');
      const nameInput = document.getElementById('theme-name-input');
      const opacitySlider = document.getElementById('face-opacity-slider');

      select.addEventListener('change', async () => {
        this.activeThemeId = select.value;
        await this.persist();
        this.renderStudio();
        this.onThemeChange(this.getActiveTheme());
      });

      nameInput.addEventListener('change', async () => {
        const val = nameInput.value.trim();
        if (!val) return;
        const theme = this.ensureEditableCustomTheme();
        theme.name = val.slice(0, 40);
        await this.persist();
        this.renderStudio();
        this.onThemeChange(theme);
      });

      opacitySlider.addEventListener('input', async () => {
        const pct = parseInt(opacitySlider.value, 10);
        document.getElementById('face-opacity-val').textContent = `${pct}%`;
        const theme = this.ensureEditableCustomTheme();
        theme.faceOverlayOpacity = pct / 100;
        this.renderPreview(theme);
        this.onThemeChange(theme);
        await this.persist();
      });

      document.getElementById('btn-new-theme').addEventListener('click', async () => {
        const created = Themes.createBlankCustomTheme(this.getActiveTheme(), `Custom Deck ${this.customThemes.length + 1}`);
        this.customThemes.push(created);
        this.activeThemeId = created.id;
        await this.persist();
        this.renderStudio();
        this.onThemeChange(created);
        this.onToast(`Created "${created.name}" — upload your own images!`);
      });

      document.getElementById('btn-delete-theme').addEventListener('click', async () => {
        const current = this.getActiveTheme();
        if (current.builtin) return;
        this.customThemes = this.customThemes.filter((t) => t.id !== current.id);
        this.activeThemeId = Themes.PRESET_THEMES[0].id;
        await this.persist();
        this.renderStudio();
        this.onThemeChange(this.getActiveTheme());
        this.onToast(`Deleted theme "${current.name}".`);
      });

      document.getElementById('btn-export-theme').addEventListener('click', async () => {
        const theme = this.getActiveTheme();
        const blob = new Blob([JSON.stringify(theme, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${theme.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.gogutheme.json`;
        a.click();
        URL.revokeObjectURL(url);
        this.onToast('Exported .gogutheme.json pack!');
      });

      document.getElementById('btn-import-theme').addEventListener('click', async () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = async () => {
          const file = input.files && input.files[0];
          if (!file) return;
          try {
            const raw = JSON.parse(await file.text());
            const res = Themes.validateThemePack(raw);
            if (!res.ok) return this.onToast(res.error);
            await this.addImportedTheme(res.theme);
          } catch (err) {
            this.onToast(`Invalid theme file: ${err.message}`);
          }
        };
        input.click();
      });

      // Core 3 slots file inputs + drag-and-drop
      document.querySelectorAll('input[data-slot]').forEach((input) => {
        input.addEventListener('change', () => {
          const file = input.files && input.files[0];
          if (file) this.handleSlotUpload(input.dataset.slot, file);
          input.value = '';
        });
      });

      document.querySelectorAll('[data-clear-slot]').forEach((btn) => {
        btn.addEventListener('click', () => this.clearSlot(btn.dataset.clearSlot));
      });

      document.querySelectorAll('[data-upload-slot]').forEach((tile) => {
        tile.addEventListener('dragover', (e) => {
          e.preventDefault();
          tile.classList.add('drag-over');
        });
        tile.addEventListener('dragleave', () => tile.classList.remove('drag-over'));
        tile.addEventListener('drop', (e) => {
          e.preventDefault();
          tile.classList.remove('drag-over');
          const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (file) this.handleSlotUpload(tile.dataset.uploadSlot, file);
        });
      });
    }

    async addImportedTheme(theme) {
      theme.id = `imported-${Date.now()}`;
      this.customThemes.push(theme);
      this.activeThemeId = theme.id;
      await this.persist();
      this.renderStudio();
      this.onThemeChange(theme);
      this.onToast(`Imported theme "${theme.name}"!`);
    }

    renderStudio() {
      const theme = this.getActiveTheme();
      const unlockedSet = this.getUnlockedAchievements();
      const select = document.getElementById('theme-select');
      select.innerHTML = '';
      const allThemes = this.getAllThemes();
      for (const t of allThemes) {
        if (!this.isThemeUnlocked(t)) continue;
        const opt = document.createElement('option');
        opt.value = t.id;
        const cat = t.category ? `${t.category} • ` : '';
        opt.textContent = t.builtin ? `${t.name} (${cat}Built-in)` : `${t.name} (Custom • ${Themes.countCustomImages(t)} imgs)`;
        select.appendChild(opt);
      }
      select.value = theme.id;

      const catTabs = document.getElementById('theme-category-tabs');
      const pillsWrap = document.getElementById('theme-preset-pills');
      if (catTabs && pillsWrap) {
        const unlockedTotal = Themes.getUnlockedThemeCount(unlockedSet);
        const seriesNames = (Themes.VAULT_SERIES || []).map((s) => s.name);
        const catOptions = [
          { id: 'Core', label: 'Core Themes (13)' },
          { id: 'Unlocked', label: `Unlocked (${unlockedTotal + this.customThemes.length})` },
          { id: 'All', label: `All Themes (${allThemes.length})` },
          { id: 'Element', label: 'Elements (5)' },
          { id: 'Season', label: 'Seasons (4)' },
          { id: 'Classic', label: 'Classic (4)' },
          ...seriesNames.map((n) => ({ id: n, label: `${n} Series (30)` })),
          { id: 'Custom', label: `My Custom (${this.customThemes.length})` },
        ];

        catTabs.innerHTML = '';
        const toolbar = document.createElement('div');
        toolbar.className = 'studio-browse-toolbar';

        const catSelect = document.createElement('select');
        catSelect.setAttribute('aria-label', 'Filter Theme Category');
        for (const optDef of catOptions) {
          const opt = document.createElement('option');
          opt.value = optDef.id;
          opt.textContent = optDef.label;
          if (optDef.id === this.activeCategory) opt.selected = true;
          catSelect.appendChild(opt);
        }
        catSelect.addEventListener('change', () => {
          this.activeCategory = catSelect.value;
          this.page = 1;
          this.renderStudio();
        });

        const searchIn = document.createElement('input');
        searchIn.type = 'search';
        searchIn.placeholder = `Search ${allThemes.length} themes...`;
        searchIn.value = this.searchQuery;
        searchIn.addEventListener('input', () => {
          this.searchQuery = searchIn.value;
          this.page = 1;
          this.renderThemePills(pillsWrap, theme);
        });

        const badgePill = document.createElement('span');
        badgePill.className = 'pill-badge';
        badgePill.textContent = `${unlockedTotal} / ${Themes.PRESET_THEMES.length} Unlocked`;

        toolbar.appendChild(catSelect);
        toolbar.appendChild(searchIn);
        toolbar.appendChild(badgePill);
        catTabs.appendChild(toolbar);

        this.renderThemePills(pillsWrap, theme);
      }

      document.getElementById('theme-name-input').value = theme.name;
      document.getElementById('btn-delete-theme').classList.toggle('hidden', Boolean(theme.builtin));
      document.getElementById('studio-builtin-note').classList.toggle('hidden', !theme.builtin);

      const pct = Math.round((theme.faceOverlayOpacity || 0.35) * 100);
      document.getElementById('face-opacity-slider').value = pct;
      document.getElementById('face-opacity-val').textContent = `${pct}%`;

      // Update core thumbs
      for (const slot of ['cardBack', 'cardFace', 'tableMat']) {
        const thumb = document.getElementById(`thumb-${slot}`);
        const imgUrl = theme.images && theme.images[slot];
        thumb.innerHTML = imgUrl ? `<img src="${imgUrl}" alt="${slot}" />` : 'No Image';
      }

      // Render per-color suit controls
      const colorList = document.getElementById('color-upload-list');
      colorList.innerHTML = '';
      for (const col of [...C.COLORS, 'wild']) {
        const meta = C.COLOR_META[col];
        const row = document.createElement('div');
        row.className = 'color-slot-row';
        const customFace = theme.images && theme.images.colorFaces && theme.images.colorFaces[col];
        row.innerHTML = `
          <input type="color" value="${(theme.palette && theme.palette[col]) || meta.hex}" title="${meta.label} Color" />
          <div style="flex:1;min-width:0;">
            <strong style="font-size:12px;display:block;">${meta.label}</strong>
            <span class="muted small">${customFace ? 'Custom art set' : 'Default face'}</span>
          </div>
          <label class="btn btn-xs btn-primary upload-label">
            Art
            <input type="file" accept="image/*" class="hidden-file" />
          </label>
          ${customFace ? '<button class="btn btn-xs btn-secondary">×</button>' : ''}
        `;

        const picker = row.querySelector('input[type="color"]');
        picker.addEventListener('change', async () => {
          const editable = this.ensureEditableCustomTheme();
          editable.palette[col] = picker.value;
          await this.persist();
          this.renderPreview(editable);
          this.onThemeChange(editable);
        });

        const fileIn = row.querySelector('input[type="file"]');
        fileIn.addEventListener('change', () => {
          const f = fileIn.files && fileIn.files[0];
          if (f) this.handleSlotUpload('colorFace', f, col);
        });

        const clearBtn = row.querySelector('button');
        if (clearBtn) {
          clearBtn.addEventListener('click', () => this.clearSlot('colorFace', col));
        }

        colorList.appendChild(row);
      }

      // Render per-shape & action icon uploaders
      const shapeGrid = document.getElementById('shape-upload-grid');
      shapeGrid.innerHTML = '';
      for (const sym of C.ALL_SYMBOLS) {
        const hasImg = Boolean(theme.images && theme.images.shapes && theme.images.shapes[sym.id]);
        const tile = document.createElement('div');
        tile.className = 'shape-tile';
        tile.innerHTML = `
          <div class="shape-tile-icon">${buildSymbolMarkup(sym.id, theme)}</div>
          <strong style="font-size:12px;">${sym.label}</strong>
          <div class="btn-row" style="justify-content:center;">
            <label class="btn btn-xs btn-primary upload-label">
              Upload
              <input type="file" accept="image/*" class="hidden-file" />
            </label>
            ${hasImg ? '<button class="btn btn-xs btn-secondary">Reset</button>' : ''}
          </div>
        `;

        const fileIn = tile.querySelector('input[type="file"]');
        fileIn.addEventListener('change', () => {
          const f = fileIn.files && fileIn.files[0];
          if (f) this.handleSlotUpload('shape', f, sym.id);
        });

        const resetBtn = tile.querySelector('button');
        if (resetBtn) {
          resetBtn.addEventListener('click', () => this.clearSlot('shape', sym.id));
        }

        tile.addEventListener('dragover', (e) => {
          e.preventDefault();
          tile.classList.add('drag-over');
        });
        tile.addEventListener('dragleave', () => tile.classList.remove('drag-over'));
        tile.addEventListener('drop', (e) => {
          e.preventDefault();
          tile.classList.remove('drag-over');
          const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) this.handleSlotUpload('shape', f, sym.id);
        });

        shapeGrid.appendChild(tile);
      }

      const previewTarget = (this.previewThemeId && this.getAllThemes().find((t) => t.id === this.previewThemeId)) || theme;
      this.renderPreview(previewTarget);
    }

    renderThemePills(pillsWrap, activeTheme) {
      const q = (this.searchQuery || '').trim().toLowerCase();
      const list = this.getAllThemes().filter((t) => {
        if (q) {
          const hay = `${t.name} ${t.category || ''} ${t.rarity || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (this.activeCategory === 'All') return true;
        if (this.activeCategory === 'Core') return t.builtin && !t.isVault;
        if (this.activeCategory === 'Unlocked') return this.isThemeUnlocked(t);
        if (this.activeCategory === 'Custom') return !t.builtin;
        return (t.category || 'Classic') === this.activeCategory;
      });

      const PAGE_SIZE = 12;
      const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
      if (this.page > totalPages) this.page = totalPages;
      if (this.page < 1) this.page = 1;

      pillsWrap.innerHTML = '';
      if (!list.length) {
        pillsWrap.innerHTML = '<div class="muted small" style="padding:8px 0;">No themes match your filter.</div>';
        return;
      }

      const slice = list.slice((this.page - 1) * PAGE_SIZE, this.page * PAGE_SIZE);
      for (const t of slice) {
        const unlocked = this.isThemeUnlocked(t);
        const btn = document.createElement('button');
        btn.className = `theme-quick-pill ${t.id === activeTheme.id ? 'active' : ''} ${unlocked ? '' : 'locked'}`;
        btn.dataset.themeId = t.id;
        const swatch = t.images && t.images.cardBack
          ? `background-image:url('${t.images.cardBack}');background-size:cover;background-position:center;`
          : `background:${t.cardBackStyle};`;
        const lockPrefix = unlocked ? '' : '🔒 ';
        btn.innerHTML = `<span class="theme-pill-swatch" style="${swatch}"></span><span>${lockPrefix}${t.name}</span>`;
        btn.addEventListener('click', async () => {
          if (!unlocked) {
            const ach = this.getAchievementMeta(t.unlockAchievement);
            this.previewThemeId = t.id;
            this.renderPreview(t);
            this.onToast(`Previewing "${t.name}" — complete "${ach.title}" (${ach.desc}) to unlock!`);
            return;
          }
          this.previewThemeId = null;
          this.activeThemeId = t.id;
          await this.persist();
          this.renderStudio();
          this.onThemeChange(this.getActiveTheme());
          this.onToast(`Switched card theme to "${t.name}"!`);
        });
        pillsWrap.appendChild(btn);
      }

      if (totalPages > 1) {
        const pager = document.createElement('div');
        pager.className = 'studio-pager';
        pager.style.gridColumn = '1 / -1';
        pager.style.width = '100%';
        const info = document.createElement('span');
        info.textContent = `Page ${this.page} / ${totalPages} (${list.length} themes)`;
        const btns = document.createElement('div');
        btns.className = 'btn-row';
        const prev = document.createElement('button');
        prev.type = 'button';
        prev.className = 'btn btn-xs btn-secondary';
        prev.textContent = '◀ Prev';
        prev.disabled = this.page <= 1;
        prev.addEventListener('click', () => { this.page -= 1; this.renderThemePills(pillsWrap, activeTheme); });
        const next = document.createElement('button');
        next.type = 'button';
        next.className = 'btn btn-xs btn-secondary';
        next.textContent = 'Next ▶';
        next.disabled = this.page >= totalPages;
        next.addEventListener('click', () => { this.page += 1; this.renderThemePills(pillsWrap, activeTheme); });
        btns.appendChild(prev);
        btns.appendChild(next);
        pager.appendChild(info);
        pager.appendChild(btns);
        pillsWrap.appendChild(pager);
      }
    }

    renderPreview(theme) {
      const mat = document.getElementById('studio-preview-mat');
      const cardsWrap = document.getElementById('studio-preview-cards');
      applyTableMatStyle(mat, theme);
      cardsWrap.innerHTML = '';

      cardsWrap.appendChild(renderCardBackElement(theme));
      const samples = [
        { id: 'p1', color: 'crimson', kind: 'shape', symbol: 'star' },
        { id: 'p2', color: 'cobalt', kind: 'shape', symbol: 'triangle' },
        { id: 'p3', color: 'emerald', kind: 'shape', symbol: 'hexagon' },
        { id: 'p4', color: 'amber', kind: 'action', symbol: 'draw2' },
        { id: 'p5', color: 'wild', kind: 'wild', symbol: 'wild4' },
      ];
      for (const sample of samples) {
        cardsWrap.appendChild(renderCardElement(sample, theme));
      }
    }
  }

  root.GoguCardRenderer = {
    renderCardElement,
    renderCardBackElement,
    applyTableMatStyle,
    buildSymbolMarkup,
    ThemeStudioController,
  };
})(window);
