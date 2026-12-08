(function (root) {
  function svgToDataUrl(svg) {
    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
  }

  // Built-in gamer profile avatar presets (plus distinct avatars for the 3 AI bots)
  const AVATAR_PRESETS = [
    {
      id: 'cyber-cat',
      label: 'Cyber Cat',
      url: svgToDataUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#6366f1"/><stop offset="100%" stop-color="#ec4899"/></linearGradient></defs><rect width="100" height="100" rx="50" fill="url(#g)"/><polygon points="22,42 32,16 44,34" fill="#1e1b4b"/><polygon points="78,42 68,16 56,34" fill="#1e1b4b"/><circle cx="50" cy="56" r="28" fill="#1e1b4b"/><rect x="30" y="47" width="40" height="12" rx="6" fill="#22d3ee"/><circle cx="40" cy="53" r="3" fill="#0f172a"/><circle cx="60" cy="53" r="3" fill="#0f172a"/><path d="M44,68 Q50,74 56,68" stroke="#f472b6" stroke-width="3" fill="none" stroke-linecap="round"/></svg>'),
    },
    {
      id: 'prism-fox',
      label: 'Prism Fox',
      url: svgToDataUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="50" fill="#1e293b"/><polygon points="20,46 28,14 48,36" fill="#f97316"/><polygon points="80,46 72,14 52,36" fill="#f97316"/><polygon points="20,46 50,86 80,46 50,28" fill="#fb923c"/><polygon points="32,56 50,86 68,56 50,62" fill="#fff7ed"/><circle cx="38" cy="50" r="4" fill="#0f172a"/><circle cx="62" cy="50" r="4" fill="#0f172a"/><circle cx="50" cy="70" r="4" fill="#0f172a"/></svg>'),
    },
    {
      id: 'star-pilot',
      label: 'Star Pilot',
      url: svgToDataUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="50" fill="#0f172a"/><circle cx="50" cy="52" r="30" fill="#e2e8f0"/><rect x="28" y="38" width="44" height="24" rx="12" fill="#0284c7"/><polygon points="50,42 53,48 60,49 55,53 56,59 50,56 44,59 45,53 40,49 47,48" fill="#fde047"/></svg>'),
    },
    {
      id: 'neon-dragon',
      label: 'Neon Dragon',
      url: svgToDataUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="50" fill="#064e3b"/><polygon points="24,22 38,38 22,42" fill="#34d399"/><polygon points="76,22 62,38 78,42" fill="#34d399"/><circle cx="50" cy="56" r="27" fill="#10b981"/><polygon points="36,48 46,52 38,56" fill="#fef08a"/><polygon points="64,48 54,52 62,56" fill="#fef08a"/><path d="M36,68 L44,64 L50,69 L56,64 L64,68" stroke="#064e3b" stroke-width="3" fill="none"/></svg>'),
    },
    {
      id: 'pixel-knight',
      label: 'Pixel Knight',
      url: svgToDataUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="50" fill="#312e81"/><rect x="26" y="24" width="48" height="54" rx="10" fill="#94a3b8"/><rect x="44" y="14" width="12" height="18" rx="4" fill="#ef4444"/><rect x="32" y="44" width="36" height="10" rx="3" fill="#0f172a"/><rect x="38" y="47" width="8" height="4" fill="#38bdf8"/><rect x="54" y="47" width="8" height="4" fill="#38bdf8"/></svg>'),
    },
    {
      id: 'prism-crown',
      label: 'Prism Crown',
      url: svgToDataUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="50" fill="#3b0764"/><polygon points="20,70 26,32 42,50 50,24 58,50 74,32 80,70" fill="#fbbf24"/><circle cx="26" cy="30" r="5" fill="#e5484d"/><circle cx="50" cy="22" r="5" fill="#2b7fff"/><circle cx="74" cy="30" r="5" fill="#22c55e"/></svg>'),
    },
  ];

  const BOT_AVATARS = [
    AVATAR_PRESETS[2].url, // Nova
    AVATAR_PRESETS[0].url, // Kairo
    AVATAR_PRESETS[3].url, // Vex
  ];

  function cropAvatarFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        return reject(new Error('Please choose a valid image file for your profile photo.'));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read profile photo.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Could not decode profile photo.'));
        img.onload = () => {
          const size = 128;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          const minSide = Math.min(img.naturalWidth || size, img.naturalHeight || size);
          const sx = Math.floor(((img.naturalWidth || size) - minSide) / 2);
          const sy = Math.floor(((img.naturalHeight || size) - minSide) / 2);
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          const out = canvas.toDataURL('image/webp', 0.88);
          resolve(out.startsWith('data:image/') ? out : canvas.toDataURL('image/png'));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function readAudioFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('No audio file selected.'));
      if (file.size > 8.5 * 1024 * 1024) {
        return reject(new Error('Music file is too large (max 8.5 MB so it can be shared cleanly in matches).'));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read audio file.'));
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        if (!dataUrl.startsWith('data:audio/')) {
          return reject(new Error('Please upload an audio file (MP3, WAV, OGG, M4A, or WebM).'));
        }
        const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 48) || 'Custom Track';
        resolve({ name: cleanName, dataUrl });
      };
      reader.readAsDataURL(file);
    });
  }

  function renderAvatarHtml(name, avatarUrl) {
    if (avatarUrl) {
      return `<img src="${avatarUrl}" alt="${(name || 'Player').replace(/"/g, '')}" class="avatar-img" referrerpolicy="no-referrer" draggable="false" />`;
    }
    const initials = String(name || 'P').trim().slice(0, 2).toUpperCase() || 'P';
    return `<span>${initials}</span>`;
  }

  root.GoguProfileMedia = {
    AVATAR_PRESETS,
    BOT_AVATARS,
    cropAvatarFile,
    readAudioFile,
    renderAvatarHtml,
  };
})(window);
