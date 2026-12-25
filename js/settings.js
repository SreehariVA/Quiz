// Appearance preferences are isolated from quiz state and saved locally.
const APPEARANCE_PREFERENCE_KEY = 'quizHubCyberAppearance';
const ALLOWED_CYBER_PALETTES = new Set(['cyan', 'violet', 'magenta', 'lime', 'matrix', 'sunset']);
const ALLOWED_CURSOR_STYLES = new Set(['orbit', 'crosshair', 'comet', 'pixel', 'glow', 'diamond']);
const ALLOWED_INTERFACE_THEMES = new Set(['cyberpunk', 'exam']);
let appearancePreferences = { interface: 'cyberpunk', palette: 'cyan', cursor: 'orbit' };

function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.THEME);
  const isDark = saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.classList.toggle('light', !isDark);
}

function toggleTheme() {
  const isDark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.classList.toggle('light', !isDark);
  if (!isDark) document.getElementById('cyberCursor').classList.remove('is-visible', 'is-pressed');
  localStorage.setItem(STORAGE_KEYS.THEME, isDark ? 'dark' : 'light');
  updateAppearanceSettingsAvailability();
}

function loadAppearancePreferences() {
  const saved = localStorage.getItem(APPEARANCE_PREFERENCE_KEY);
  if (!saved) return;

  try {
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed === 'object') {
      if (ALLOWED_INTERFACE_THEMES.has(parsed.interface)) appearancePreferences.interface = parsed.interface;
      if (ALLOWED_CYBER_PALETTES.has(parsed.palette)) appearancePreferences.palette = parsed.palette;
      if (ALLOWED_CURSOR_STYLES.has(parsed.cursor)) appearancePreferences.cursor = parsed.cursor;
    }
  } catch (error) {
    console.warn('Could not read saved appearance preferences:', error);
  }
}

function applyAppearancePreferences() {
  const root = document.documentElement;
  root.dataset.interfaceTheme = appearancePreferences.interface;
  root.dataset.cyberTheme = appearancePreferences.palette;
  const cursor = document.getElementById('cyberCursor');
  if (cursor) {
    cursor.dataset.style = appearancePreferences.cursor;
    if (appearancePreferences.interface === 'exam') cursor.classList.remove('is-visible', 'is-pressed');
  }
}

function updateAppearanceSettingsAvailability() {
  const isDark = document.documentElement.classList.contains('dark');
  const preset = document.getElementById('appearancePresetSelect');
  const fields = document.getElementById('cyberSettingsFields');
  const saveButton = document.getElementById('saveAppearanceSettingsBtn');
  const hint = document.getElementById('settingsDarkModeHint');
  if (!fields || !saveButton || !hint) return;

  const selectedInterface = preset ? preset.value : appearancePreferences.interface;
  const canCustomizeCyberpunk = isDark && selectedInterface === 'cyberpunk';
  fields.disabled = !canCustomizeCyberpunk;
  hint.textContent = selectedInterface === 'exam'
    ? 'Exam Hall uses a calm, high-contrast layout for focused practice. Your selection is saved in this browser.'
    : isDark
      ? 'Cyberpunk colors and cursor styles are saved in this browser and apply only in dark mode.'
      : 'You can select Exam Hall now. Cyberpunk colors and cursor styles are available in dark mode.';
}

function initSettings() {
  loadAppearancePreferences();
  applyAppearancePreferences();
  document.getElementById('appearancePresetSelect').value = appearancePreferences.interface;
  document.getElementById('cyberColorThemeSelect').value = appearancePreferences.palette;
  document.getElementById('cyberCursorTypeSelect').value = appearancePreferences.cursor;
  updateAppearanceSettingsAvailability();
}

function openSettingsModal() {
  document.getElementById('appearancePresetSelect').value = appearancePreferences.interface;
  document.getElementById('cyberColorThemeSelect').value = appearancePreferences.palette;
  document.getElementById('cyberCursorTypeSelect').value = appearancePreferences.cursor;
  document.getElementById('settingsStatus').classList.add('hidden');
  updateAppearanceSettingsAvailability();
  document.getElementById('appearanceSettingsModal').classList.remove('hidden');
}

function closeSettingsModal() {
  document.getElementById('appearanceSettingsModal').classList.add('hidden');
}

function saveAppearanceSettings() {
  const interfaceTheme = document.getElementById('appearancePresetSelect').value;
  const palette = document.getElementById('cyberColorThemeSelect').value;
  const cursor = document.getElementById('cyberCursorTypeSelect').value;
  if (!ALLOWED_INTERFACE_THEMES.has(interfaceTheme) || !ALLOWED_CYBER_PALETTES.has(palette) || !ALLOWED_CURSOR_STYLES.has(cursor)) {
    showAppearanceSettingsStatus('Choose a valid interface style, palette, and cursor style.');
    return;
  }

  const nextPreferences = { interface: interfaceTheme, palette, cursor };
  try {
    localStorage.setItem(APPEARANCE_PREFERENCE_KEY, JSON.stringify(nextPreferences));
  } catch (error) {
    console.error('Could not save appearance preferences:', error);
    showAppearanceSettingsStatus('Could not save preferences in this browser.');
    return;
  }

  appearancePreferences = nextPreferences;
  applyAppearancePreferences();
  closeSettingsModal();
}

function showAppearanceSettingsStatus(message) {
  const status = document.getElementById('settingsStatus');
  status.textContent = message;
  status.classList.remove('hidden', 'bg-emerald-100', 'text-emerald-800', 'dark:bg-emerald-950/60', 'dark:text-emerald-200');
  status.classList.add('bg-rose-100', 'text-rose-800', 'dark:bg-rose-950/60', 'dark:text-rose-200');
}

function initCyberCursor() {
  const cursor = document.getElementById('cyberCursor');
  if (!cursor || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  let frameRequested = false;
  let pointerX = 0;
  let pointerY = 0;
  const interactiveSelector = 'a, button, [role="button"], input, select, textarea, label';
  document.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return;
    const target = event.target instanceof Element ? event.target : null;
    cursor.classList.toggle('is-interactive', !!(target && target.closest(interactiveSelector)));
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (frameRequested) return;
    frameRequested = true;
    requestAnimationFrame(() => {
      cursor.style.transform = `translate3d(${pointerX}px, ${pointerY}px, 0)`;
      cursor.classList.add('is-visible');
      frameRequested = false;
    });
  }, { passive: true });
  document.addEventListener('pointerdown', () => cursor.classList.add('is-pressed'));
  document.addEventListener('pointerup', () => cursor.classList.remove('is-pressed'));
  document.addEventListener('pointerleave', () => cursor.classList.remove('is-visible', 'is-pressed', 'is-interactive'));
}
