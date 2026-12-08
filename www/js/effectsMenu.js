(function (root) {
  const C = root.GoguConstants;
  const Fx = root.GoguCardEffects;
  const Renderer = root.GoguCardRenderer;

  const PREVIEW_CARDS = [
    { id: 'fx-cobalt', color: 'cobalt', kind: 'shape', symbol: 'star', label: 'Blue Star' },
    { id: 'fx-crimson', color: 'crimson', kind: 'shape', symbol: 'diamond', label: 'Crimson Diamond' },
    { id: 'fx-emerald', color: 'emerald', kind: 'shape', symbol: 'hexagon', label: 'Emerald Hexagon' },
    { id: 'fx-amber', color: 'amber', kind: 'action', symbol: 'draw2', label: 'Amber +2' },
    { id: 'fx-wild', color: 'wild', kind: 'wild', symbol: 'wild4', label: 'Prism +4' },
  ];

  const FILTERS = ['All', 'Unlocked', 'Locked', 'Starter', 'Rare', 'Epic', 'Legendary', 'Mythic'];

  class CardEffectsMenuController {
    constructor(options) {
      this.getTheme = options.getTheme;
      this.getEquippedId = options.getEquippedId;
      this.getUnlockedAchievements = options.getUnlockedAchievements; // returns Set<string>
      this.onEquip = options.onEquip;
      this.onToast = options.onToast;
      this.activeFilter = 'All';
      this.activeSeries = 'Core';
      this.searchQuery = '';
      this.page = 1;
      this.previewEffectId = null;
      this.previewCardIdx = 0;
    }

    init() {
      const cycleBtn = document.getElementById('btn-effects-cycle-card');
      if (cycleBtn) {
        cycleBtn.addEventListener('click', () => {
          this.previewCardIdx = (this.previewCardIdx + 1) % PREVIEW_CARDS.length;
          this.renderStage();
        });
      }
      const equipStageBtn = document.getElementById('btn-effects-equip-stage');
      if (equipStageBtn) {
        equipStageBtn.addEventListener('click', () => {
          const targetId = this.previewEffectId || this.getEquippedId() || 'none';
          this.tryEquip(targetId);
        });
      }
      this.render();
    }

    getAchievementMeta(achId) {
      return C.ACHIEVEMENTS.find((a) => a.id === achId) || { title: achId, desc: '' };
    }

    tryEquip(effectId) {
      const unlocked = this.getUnlockedAchievements();
      const fx = Fx.getEffect(effectId);
      if (!Fx.isEffectUnlocked(fx.id, unlocked)) {
        const ach = this.getAchievementMeta(fx.unlockAchievement);
        this.onToast(`Locked! Unlock "${ach.title}" (${ach.desc}) to equip ${fx.name}.`);
        return;
      }
      this.previewEffectId = fx.id;
      this.onEquip(fx.id);
      this.render();
      this.onToast(`Equipped card effect: ${fx.name}!`);
    }

    renderStage() {
      const stageWrap = document.getElementById('effects-stage-preview');
      const titleEl = document.getElementById('effects-stage-title');
      const descEl = document.getElementById('effects-stage-desc');
      const reqEl = document.getElementById('effects-stage-req');
      const equipBtn = document.getElementById('btn-effects-equip-stage');
      if (!stageWrap) return;

      const equippedId = this.getEquippedId() || 'none';
      const shownId = this.previewEffectId || equippedId;
      const fx = Fx.getEffect(shownId);
      const unlockedSet = this.getUnlockedAchievements();
      const isUnlocked = Fx.isEffectUnlocked(fx.id, unlockedSet);
      const isEquipped = fx.id === equippedId;

      stageWrap.innerHTML = '';
      stageWrap.appendChild(Renderer.renderCardElement(PREVIEW_CARDS[this.previewCardIdx], this.getTheme(), fx.id));

      if (titleEl) {
        titleEl.innerHTML = `${fx.name} <span class="rarity-badge rarity-${fx.rarity}">${fx.rarity}</span>`;
      }
      if (descEl) descEl.textContent = fx.desc;
      if (reqEl) {
        if (!fx.unlockAchievement) {
          reqEl.textContent = 'Starter Effect — Always Unlocked';
          reqEl.style.color = '#86efac';
        } else {
          const ach = this.getAchievementMeta(fx.unlockAchievement);
          reqEl.textContent = isUnlocked
            ? `Unlocked via Achievement: ${ach.title} ✓`
            : `🔒 Unlock by completing "${ach.title}": ${ach.desc}`;
          reqEl.style.color = isUnlocked ? '#86efac' : '#fca5a5';
        }
      }
      if (equipBtn) {
        if (!isUnlocked) {
          equipBtn.textContent = '🔒 Locked (Complete Achievement)';
          equipBtn.disabled = true;
        } else if (isEquipped) {
          equipBtn.textContent = 'Equipped ✓';
          equipBtn.disabled = true;
        } else {
          equipBtn.textContent = `Equip "${fx.name}"`;
          equipBtn.disabled = false;
        }
      }
    }

    render() {
      const unlockedSet = this.getUnlockedAchievements();
      const equippedId = this.getEquippedId() || 'none';
      const unlockedCount = Fx.getUnlockedCount(unlockedSet);

      const counterEl = document.getElementById('effects-unlocked-counter');
      if (counterEl) {
        counterEl.textContent = `${unlockedCount} / ${Fx.CARD_EFFECTS.length} Unlocked`;
      }

      const menuSummary = document.getElementById('menu-effect-pill');
      if (menuSummary) {
        menuSummary.textContent = `Effect: ${Fx.getEffect(equippedId).name}`;
      }

      // Compact Uncluttered Toolbar (Rarity + Series + Search)
      const filterBar = document.getElementById('effects-filter-bar');
      if (filterBar) {
        filterBar.innerHTML = '';
        const toolbar = document.createElement('div');
        toolbar.className = 'studio-browse-toolbar';
        toolbar.style.width = '100%';

        const seriesSel = document.createElement('select');
        seriesSel.setAttribute('aria-label', 'Filter Effect Series');
        const seriesOpts = [
          { id: 'Core', label: 'Core Effects (39)' },
          { id: 'All', label: `All Effects (${Fx.CARD_EFFECTS.length})` },
          ...(Fx.VAULT_SERIES || []).map((s) => ({ id: s.name, label: `${s.name} Series (30)` })),
        ];
        for (const s of seriesOpts) {
          const opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = s.label;
          if (s.id === this.activeSeries) opt.selected = true;
          seriesSel.appendChild(opt);
        }
        seriesSel.addEventListener('change', () => {
          this.activeSeries = seriesSel.value;
          this.page = 1;
          this.renderGrid();
        });

        const rarSel = document.createElement('select');
        rarSel.setAttribute('aria-label', 'Filter Effect Rarity');
        for (const f of FILTERS) {
          const opt = document.createElement('option');
          opt.value = f;
          opt.textContent = f === 'All' ? 'All Rarities' : f;
          if (f === this.activeFilter) opt.selected = true;
          rarSel.appendChild(opt);
        }
        rarSel.addEventListener('change', () => {
          this.activeFilter = rarSel.value;
          this.page = 1;
          this.renderGrid();
        });

        const searchIn = document.createElement('input');
        searchIn.type = 'search';
        searchIn.placeholder = `Search ${Fx.CARD_EFFECTS.length} effects...`;
        searchIn.value = this.searchQuery;
        searchIn.addEventListener('input', () => {
          this.searchQuery = searchIn.value;
          this.page = 1;
          this.renderGrid();
        });

        toolbar.appendChild(seriesSel);
        toolbar.appendChild(rarSel);
        toolbar.appendChild(searchIn);
        filterBar.appendChild(toolbar);
      }

      this.renderGrid();
      this.renderStage();
    }

    renderGrid() {
      const unlockedSet = this.getUnlockedAchievements();
      const equippedId = this.getEquippedId() || 'none';
      const grid = document.getElementById('effects-grid');
      if (!grid) return;

      grid.innerHTML = '';
      const theme = this.getTheme();
      const sampleCard = PREVIEW_CARDS[0];
      const q = (this.searchQuery || '').trim().toLowerCase();

      const filtered = Fx.CARD_EFFECTS.filter((fx) => {
        if (this.activeSeries === 'Core' && fx.isVault) return false;
        if (this.activeSeries !== 'All' && this.activeSeries !== 'Core' && fx.series !== this.activeSeries) return false;
        if (q) {
          const hay = `${fx.name} ${fx.series || ''} ${fx.rarity} ${fx.desc || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        const isUnl = Fx.isEffectUnlocked(fx.id, unlockedSet);
        if (this.activeFilter === 'All') return true;
        if (this.activeFilter === 'Unlocked') return isUnl;
        if (this.activeFilter === 'Locked') return !isUnl;
        return fx.rarity === this.activeFilter;
      });

      const PAGE_SIZE = 12;
      const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      if (this.page > totalPages) this.page = totalPages;
      if (this.page < 1) this.page = 1;

      if (!filtered.length) {
        grid.innerHTML = '<div class="muted small" style="padding:12px;">No card effects match your filter.</div>';
        return;
      }

      const slice = filtered.slice((this.page - 1) * PAGE_SIZE, this.page * PAGE_SIZE);
      for (const fx of slice) {
        const isUnl = Fx.isEffectUnlocked(fx.id, unlockedSet);
        const isEq = fx.id === equippedId;
        const tile = document.createElement('button');
        tile.className = `effect-tile ${isEq ? 'equipped' : ''} ${isUnl ? '' : 'locked'}`;
        tile.dataset.effectId = fx.id;

        const miniStage = document.createElement('div');
        miniStage.className = 'effect-mini-stage';
        miniStage.appendChild(Renderer.renderCardElement(sampleCard, theme, fx.id));

        const nameEl = document.createElement('strong');
        nameEl.style.fontSize = '12.5px';
        nameEl.textContent = `${isUnl ? '' : '🔒 '}${fx.name}`;

        const badge = document.createElement('span');
        badge.className = `rarity-badge rarity-${fx.rarity}`;
        badge.textContent = fx.rarity;

        tile.appendChild(miniStage);
        tile.appendChild(nameEl);
        tile.appendChild(badge);

        if (isEq) {
          const tag = document.createElement('div');
          tag.className = 'effect-equipped-tag';
          tag.textContent = 'Equipped ✓';
          tile.appendChild(tag);
        } else if (!isUnl && fx.unlockAchievement) {
          const ach = this.getAchievementMeta(fx.unlockAchievement);
          const note = document.createElement('div');
          note.className = 'effect-lock-note';
          note.textContent = `Unlock: ${ach.title}`;
          tile.appendChild(note);
        }

        tile.addEventListener('click', () => {
          this.previewEffectId = fx.id;
          if (isUnl) {
            this.tryEquip(fx.id);
          } else {
            this.renderStage();
            const ach = this.getAchievementMeta(fx.unlockAchievement);
            this.onToast(`Previewing ${fx.name} — complete "${ach.title}" (${ach.desc}) to unlock!`);
          }
        });

        grid.appendChild(tile);
      }

      if (totalPages > 1) {
        const pager = document.createElement('div');
        pager.className = 'studio-pager';
        pager.style.gridColumn = '1 / -1';
        const info = document.createElement('span');
        info.textContent = `Page ${this.page} / ${totalPages} (${filtered.length} effects)`;
        const btns = document.createElement('div');
        btns.className = 'btn-row';
        const prev = document.createElement('button');
        prev.type = 'button';
        prev.className = 'btn btn-xs btn-secondary';
        prev.textContent = '◀ Prev';
        prev.disabled = this.page <= 1;
        prev.addEventListener('click', () => { this.page -= 1; this.renderGrid(); });
        const next = document.createElement('button');
        next.type = 'button';
        next.className = 'btn btn-xs btn-secondary';
        next.textContent = 'Next ▶';
        next.disabled = this.page >= totalPages;
        next.addEventListener('click', () => { this.page += 1; this.renderGrid(); });
        btns.appendChild(prev);
        btns.appendChild(next);
        pager.appendChild(info);
        pager.appendChild(btns);
        grid.appendChild(pager);
      }
    }
  }

  root.GoguEffectsMenuController = CardEffectsMenuController;
})(window);
