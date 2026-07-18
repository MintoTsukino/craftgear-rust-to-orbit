const SYNC_TO_DISPLAY = 0;
const SUPPORTED_FRAME_LIMITS = Object.freeze([SYNC_TO_DISPLAY, 120, 90, 72, 60]);
const DEFAULT_FRAME_LIMIT = 120;

function normalizeFrameLimit(value) {
  const parsed = Number.parseInt(value, 10);
  return SUPPORTED_FRAME_LIMITS.includes(parsed)
    ? parsed
    : DEFAULT_FRAME_LIMIT;
}

function createFrameLimiter(initialLimit = DEFAULT_FRAME_LIMIT) {
  let frameLimit = normalizeFrameLimit(initialLimit);
  let previousTimestamp = null;
  let accumulatedTime = 0;

  function reset() {
    previousTimestamp = null;
    accumulatedTime = 0;
  }

  function setLimit(value) {
    const nextLimit = normalizeFrameLimit(value);
    if (nextLimit === frameLimit) return;
    frameLimit = nextLimit;
    reset();
  }

  function shouldRender(timestamp) {
    if (frameLimit === SYNC_TO_DISPLAY) return true;

    if (!Number.isFinite(timestamp) || previousTimestamp === null) {
      previousTimestamp = timestamp;
      accumulatedTime = 0;
      return true;
    }

    const elapsed = Math.max(timestamp - previousTimestamp, 0);
    previousTimestamp = timestamp;

    // タブ復帰後に長い待ち時間を持ち越さず、最初の1枚をすぐ描画する。
    if (elapsed > 250) {
      accumulatedTime = 0;
      return true;
    }

    const frameInterval = 1000 / frameLimit;
    accumulatedTime += elapsed;
    if (accumulatedTime + 0.1 < frameInterval) return false;

    accumulatedTime = Math.max(accumulatedTime - frameInterval, 0);
    return true;
  }

  return {
    getLimit: () => frameLimit,
    setLimit,
    shouldRender,
  };
}

export {
  DEFAULT_FRAME_LIMIT,
  SUPPORTED_FRAME_LIMITS,
  createFrameLimiter,
  normalizeFrameLimit,
};
