function createScreenshotFilename(now = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  const timestamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
  ].join("-") + `_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  return `craftgear-${timestamp}.png`;
}

function createScreenshotCapture({ renderer, toast }) {
  let isRequested = false;
  let toastTimer = null;

  function showToast(message, isError = false) {
    if (!toast) return;
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle("is-error", isError);
    toast.classList.add("is-visible");
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("is-visible");
    }, 2200);
  }

  function request() {
    isRequested = true;
  }

  function captureIfRequested() {
    if (!isRequested) return;
    isRequested = false;

    const filename = createScreenshotFilename();
    renderer.domElement.toBlob((blob) => {
      if (!blob) {
        showToast("スクリーンショットを保存できなかった", true);
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`スクリーンショット保存：${filename}`);
    }, "image/png");
  }

  return { request, captureIfRequested };
}

export { createScreenshotCapture };
