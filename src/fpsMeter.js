const DEFAULT_SAMPLE_INTERVAL = 500;

function createFpsMeter({
  root,
  sampleInterval = DEFAULT_SAMPLE_INTERVAL,
}) {
  const fpsValue = root.querySelector("[data-fps-value]");
  const frameTimeValue = root.querySelector("[data-frame-time]");
  let sampleStartedAt = performance.now();
  let frameCount = 0;
  let frameLimit = 0;

  function resetSample(now = performance.now()) {
    sampleStartedAt = now;
    frameCount = 0;
  }

  function update(now = performance.now()) {
    if (root.hidden) {
      resetSample(now);
      return;
    }

    frameCount += 1;
    const elapsed = now - sampleStartedAt;
    if (elapsed < sampleInterval) return;

    const measuredFps = (frameCount * 1000) / elapsed;
    const fps = frameLimit > 0
      ? Math.min(measuredFps, frameLimit)
      : measuredFps;
    const frameTime = 1000 / fps;
    fpsValue.textContent = `${Math.round(fps)} FPS`;
    frameTimeValue.textContent = `${frameTime.toFixed(1)} ms`;
    root.dataset.level = fps < 30 ? "critical" : fps < 45 ? "warning" : "good";
    resetSample(now);
  }

  function setVisible(visible) {
    root.hidden = !visible;
    resetSample();
    return !root.hidden;
  }

  function reset() {
    fpsValue.textContent = "-- FPS";
    frameTimeValue.textContent = "-- ms";
    root.dataset.level = "good";
    resetSample();
  }

  function setFrameLimit(value) {
    const parsed = Number.parseInt(value, 10);
    frameLimit = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    resetSample();
  }

  return { reset, setFrameLimit, update, setVisible };
}

export { createFpsMeter };
