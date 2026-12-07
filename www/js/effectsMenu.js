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

      // Filter pills
      const filterBar = document.getElementById('effects-filter-bar');
      if (filterBar) {
        filterBar.innerHTML = '';
        for (const f of FILTERS) {
          const btn = document.createElement('button');
          btn.className = `btn btn-xs ${this.activeFilter === f ? 'btn-accent' : 'btn-secondary'}`;
          btn.textContent = f === 'All' ? `All (${Fx.CARD_EFFECTS.length})` : f;
          btn.addEventListener('click', () => {
            this.activeFilter = f;
            this.render();
          });
          filterBar.appendChild(btn);
        }
      }

      // Render filtered gallery grid
      const grid = document.getElementById('effects-grid');
      if (grid) {
        grid.innerHTML = '';
        const theme = this.getTheme();
        const sampleCard = PREVIEW_CARDS[0];

        const filtered = Fx.CARD_EFFECTS.filter((fx) => {
          const isUnl = Fx.isEffectUnlocked(fx.id, unlockedSet);
          if (this.activeFilter === 'All') return true;
          if (this.activeFilter === 'Unlocked') return isUnl;
          if (this.activeFilter === 'Locked') return !isUnl;
          return fx.rarity === this.activeFilter;
        });

        for (const fx of filtered) {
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
      }

      this.renderStage();
    }
  }

  root.GoguEffectsMenuController = CardEffectsMenuController;
})(window);
