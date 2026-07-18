const DESKTOP_GRAPHICS_DEFAULTS = Object.freeze({
  showFps: true,
  frameLimit: 120,
  reliefEnabled: true,
  reliefDistance: 8,
});

const MOBILE_GRAPHICS_DEFAULTS = Object.freeze({
  showFps: true,
  frameLimit: 60,
  reliefEnabled: false,
  reliefDistance: 4,
});

function createRuntimeProfile({
  search = globalThis.location?.search ?? "",
  width = globalThis.innerWidth ?? 1920,
  maxTouchPoints = globalThis.navigator?.maxTouchPoints ?? 0,
  coarsePointer = globalThis.matchMedia?.("(pointer: coarse)").matches ?? false,
} = {}) {
  const parameters = new URLSearchParams(search);
  const forcedMobile = parameters.get("mobile") === "1";
  const forcedDesktop = parameters.get("desktop") === "1";
  const mobile = forcedMobile || (
    !forcedDesktop && (coarsePointer || maxTouchPoints > 0 || width <= 820)
  );

  if (mobile) {
    return Object.freeze({
      id: "mobile",
      mobile: true,
      terrainSize: 144,
      maxPixelRatio: 1,
      materialMapSize: 256,
      preloadRelief: false,
      graphicsStorageKey: "craftgear.graphics-settings.mobile.v1",
      graphicsDefaults: MOBILE_GRAPHICS_DEFAULTS,
    });
  }

  return Object.freeze({
    id: "desktop",
    mobile: false,
    terrainSize: 288,
    maxPixelRatio: 2,
    materialMapSize: 1024,
    preloadRelief: true,
    graphicsStorageKey: "craftgear.graphics-settings.v1",
    graphicsDefaults: DESKTOP_GRAPHICS_DEFAULTS,
  });
}

export { createRuntimeProfile };
