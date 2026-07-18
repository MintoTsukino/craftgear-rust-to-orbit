import {
  DEFAULT_FRAME_LIMIT,
  normalizeFrameLimit,
} from "./frameLimiter.js";

const DEFAULT_SETTINGS = Object.freeze({
  showFps: true,
  frameLimit: DEFAULT_FRAME_LIMIT,
  reliefEnabled: true,
  reliefDistance: 8,
});

function clampDistance(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return DEFAULT_SETTINGS.reliefDistance;
  return Math.min(Math.max(parsed, 4), 16);
}

function sanitizeSettings(settings = {}, defaults = DEFAULT_SETTINGS) {
  return {
    showFps:
      typeof settings.showFps === "boolean"
        ? settings.showFps
        : defaults.showFps,
    frameLimit: normalizeFrameLimit(
      settings.frameLimit ?? defaults.frameLimit,
    ),
    reliefEnabled:
      typeof settings.reliefEnabled === "boolean"
        ? settings.reliefEnabled
        : defaults.reliefEnabled,
    reliefDistance: clampDistance(
      settings.reliefDistance ?? defaults.reliefDistance,
    ),
  };
}

function loadSettings(storageKey, defaults) {
  try {
    const saved = window.localStorage.getItem(storageKey);
    return saved
      ? sanitizeSettings(JSON.parse(saved), defaults)
      : { ...defaults };
  } catch {
    return { ...defaults };
  }
}

function saveSettings(storageKey, settings) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // 保存できないブラウザでも、現在のセッションでは設定を使える。
  }
}

function createGraphicsSettings({
  root,
  onChange,
  defaults = DEFAULT_SETTINGS,
  storageKey = "craftgear.graphics-settings.v1",
}) {
  const fpsInput = root.querySelector("[data-setting-fps]");
  const frameLimitInput = root.querySelector("[data-setting-frame-limit]");
  const reliefInput = root.querySelector("[data-setting-relief]");
  const distanceInput = root.querySelector("[data-setting-relief-distance]");
  const distanceValue = root.querySelector(
    "[data-setting-relief-distance-value]",
  );
  const normalizedDefaults = sanitizeSettings(defaults);
  let settings = loadSettings(storageKey, normalizedDefaults);

  function render() {
    fpsInput.checked = settings.showFps;
    frameLimitInput.value = String(settings.frameLimit);
    reliefInput.checked = settings.reliefEnabled;
    distanceInput.value = String(settings.reliefDistance);
    distanceInput.disabled = !settings.reliefEnabled;
    distanceValue.value = `${settings.reliefDistance}ブロック`;
  }

  function update(patch) {
    settings = sanitizeSettings(
      { ...settings, ...patch },
      normalizedDefaults,
    );
    saveSettings(storageKey, settings);
    render();
    onChange?.({ ...settings });
  }

  fpsInput.addEventListener("change", () => {
    update({ showFps: fpsInput.checked });
  });
  frameLimitInput.addEventListener("change", () => {
    update({ frameLimit: frameLimitInput.value });
  });
  reliefInput.addEventListener("change", () => {
    update({ reliefEnabled: reliefInput.checked });
  });
  distanceInput.addEventListener("input", () => {
    distanceValue.value = `${clampDistance(distanceInput.value)}ブロック`;
  });
  distanceInput.addEventListener("change", () => {
    update({ reliefDistance: distanceInput.value });
  });

  render();

  return {
    getValues: () => ({ ...settings }),
    toggleFps: () => update({ showFps: !settings.showFps }),
  };
}

export { createGraphicsSettings };
