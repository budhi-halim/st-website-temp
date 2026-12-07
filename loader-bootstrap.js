/* Prepare the illustrated loader independently of the page's heavier modules.
   The inline, device-colored screen remains in place until these assets can
   paint together. This module never changes image URLs or starts a frame loop. */
const PREPARATION_TIMEOUT = 12000;

function visibleDeadline(callback, duration) {
  let remaining = duration;
  let started = null;
  let timer = null;
  let stopped = false;

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", update);
  }

  function update() {
    if (stopped) return;
    clearTimeout(timer);
    if (started !== null) remaining -= performance.now() - started;
    started = null;
    if (document.hidden) return;
    started = performance.now();
    timer = setTimeout(() => {
      stop();
      callback();
    }, Math.max(0, remaining));
  }

  document.addEventListener("visibilitychange", update);
  update();
  return stop;
}

function prepareImage(image, signal) {
  return new Promise(resolve => {
    let finished = false;
    let decoding = false;

    function finish(ready) {
      if (finished) return;
      finished = true;
      image.removeEventListener("load", loaded);
      image.removeEventListener("error", failed);
      signal.removeEventListener("abort", failed);
      image.dataset.loaderAsset = ready ? "ready" : "failed";
      if (!ready) {
        // Keep its place, but never show a broken icon or a late decoration.
        image.style.visibility = "hidden";
      }
      resolve(ready);
    }

    function failed() {
      finish(false);
    }

    async function loaded() {
      if (finished || decoding) return;
      if (!image.complete || image.naturalWidth === 0) return failed();
      decoding = true;
      try {
        if (typeof image.decode === "function") await image.decode();
        finish(image.complete && image.naturalWidth > 0);
      } catch {
        failed();
      }
    }

    image.addEventListener("load", loaded);
    image.addEventListener("error", failed);
    signal.addEventListener("abort", failed, { once: true });
    image.loading = "eager";
    image.decoding = "async";
    image.fetchPriority = "high";
    if (signal.aborted) failed();
    else if (image.complete) loaded();
  });
}

function prepareStylesheet(link, signal) {
  if (link.sheet) return Promise.resolve(true);
  return new Promise(resolve => {
    let finished = false;
    function finish(ready) {
      if (finished) return;
      finished = true;
      link.removeEventListener("load", loaded);
      link.removeEventListener("error", failed);
      signal.removeEventListener("abort", failed);
      resolve(ready);
    }
    const loaded = () => finish(true);
    const failed = () => finish(false);
    link.addEventListener("load", loaded);
    link.addEventListener("error", failed);
    signal.addEventListener("abort", failed, { once: true });
    if (signal.aborted) failed();
    else if (link.sheet) loaded();
  });
}

function prepareFonts(loader, signal) {
  if (!document.fonts) return Promise.resolve(true);
  const caption = loader.querySelector(".loader-caption")?.textContent || "Sweet Times";
  const eyebrow = loader.querySelector(".loader-eyebrow")?.textContent || "Sweet Times";
  const body = [...loader.querySelectorAll(".loader-status, .loader-enter")]
    .map(element => element.textContent).join(" ") || "Sweet Times";
  const requests = [
    ['400 16px "Cormorant Garamond"', caption],
    ['400 16px "DM Sans"', body],
    ['600 16px "DM Sans"', eyebrow]
  ];

  return new Promise(resolve => {
    let finished = false;
    function finish(ready) {
      if (finished) return;
      finished = true;
      signal.removeEventListener("abort", failed);
      loader.dataset.loaderFonts = ready ? "ready" : "failed";
      if (!ready) {
        // A failed font must not swap into an already visible fallback loader.
        loader.style.fontFamily = "Arial, sans-serif";
        const heading = loader.querySelector(".loader-caption");
        if (heading) heading.style.fontFamily = "Georgia, serif";
      }
      resolve(ready);
    }
    const failed = () => finish(false);
    signal.addEventListener("abort", failed, { once: true });
    if (signal.aborted) return failed();
    Promise.all(requests.map(([font, text]) => document.fonts.load(font, text)))
      .then(groups => finish(groups.every(faces => faces.length > 0 &&
        faces.every(face => face.status === "loaded"))), failed);
  });
}

function paintedLoader() {
  // Two visible callbacks leave a paint opportunity between readiness and the
  // page-preparation clock. Hidden tabs do not spend the loader's entrance.
  return new Promise(resolve => {
    let frame = null;
    let frames = 0;
    const requestFrame = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame : callback => setTimeout(callback, 16);
    const cancelFrame = typeof cancelAnimationFrame === "function"
      ? cancelAnimationFrame : clearTimeout;

    function update() {
      if (document.hidden) {
        if (frame !== null) cancelFrame(frame);
        frame = null;
        return;
      }
      if (frame !== null) return;
      frame = requestFrame(() => {
        frame = null;
        if (document.hidden) return;
        if (++frames < 2) return update();
        document.removeEventListener("visibilitychange", update);
        resolve();
      });
    }
    document.addEventListener("visibilitychange", update);
    update();
  });
}

function revealLoader(loader, ready) {
  const root = document.documentElement;
  const mascot = loader.querySelector("[data-loader-mascot]");
  if (mascot?.dataset.loaderAsset === "failed") loader.dataset.mascot = "fallback";
  loader.dataset.loaderPreparation = ready ? "ready" : "failed";
  loader.dataset.loaderReady = "true";
  if (!ready) {
    loader.dataset.preparationFailed = "true";
    loader.querySelectorAll("[data-loader-retry], [data-loader-basic]")
      .forEach(button => { button.hidden = false; });
    const status = loader.querySelector("[data-loader-status]");
    if (status) status.textContent = root.lang === "id"
      ? "Beberapa detail belum berhasil disiapkan. Silakan coba lagi."
      : "A few details could not be prepared. Please try again.";
  }
  // Both class changes occur in one task: the device-colored screen snaps into
  // the completed illustration, without an opacity transition between them.
  root.classList.add("boot-loader-ready");
  root.classList.remove("boot-preparing");
}

async function prepareLoader() {
  if (document.readyState === "loading") {
    await new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
  }
  const root = document.documentElement;
  const loader = document.querySelector(".scene-loader");
  if (!loader || !root.classList.contains("booting")) return true;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let siteMotion = document.body.dataset.motion !== "paused";
  const syncVisibility = () => {
    loader.dataset.loaderHidden = String(document.hidden || !root.classList.contains("booting"));
  };
  const syncMotion = () => {
    loader.dataset.loaderMotion = siteMotion && !reducedMotion.matches ? "full" : "paused";
  };
  const motionChanged = event => {
    siteMotion = event.detail?.enabled !== false;
    syncMotion();
  };
  function cleanup() {
    document.removeEventListener("visibilitychange", syncVisibility);
    document.removeEventListener("st:motion", motionChanged);
    reducedMotion.removeEventListener("change", syncMotion);
    loader.dataset.loaderHidden = "true";
  }
  document.addEventListener("visibilitychange", syncVisibility);
  document.addEventListener("st:motion", motionChanged);
  reducedMotion.addEventListener("change", syncMotion);
  document.addEventListener("st:scene-visible", cleanup, { once: true });
  syncVisibility();
  syncMotion();

  const controller = new AbortController();
  const stopDeadline = visibleDeadline(() => controller.abort(), PREPARATION_TIMEOUT);
  const images = [...loader.querySelectorAll("img")];
  const styles = [...document.querySelectorAll("link[data-loader-style]")];
  let ready = false;
  try {
    const imageTasks = images.map(image => prepareImage(image, controller.signal));
    const styleTask = Promise.all(styles.map(link => prepareStylesheet(link, controller.signal)));
    const fontTask = styleTask.then(() => prepareFonts(loader, controller.signal));
    const results = await Promise.all([...imageTasks, styleTask.then(results => results.every(Boolean)), fontTask]);
    ready = results.every(Boolean);
  } catch {
    controller.abort();
  } finally {
    stopDeadline();
  }

  if (!root.classList.contains("booting")) {
    cleanup();
    document.removeEventListener("st:scene-visible", cleanup);
    return ready;
  }
  revealLoader(loader, ready);
  await paintedLoader();
  return ready;
}

export const loaderReady = prepareLoader().catch(async () => {
  // Even an unsupported browser API must release the blank stage. The inline
  // recovery handlers remain available if the main application cannot start.
  const loader = document.querySelector(".scene-loader");
  if (loader && document.documentElement.classList.contains("booting")) {
    for (const image of loader.querySelectorAll("img")) {
      if (image.dataset.loaderAsset === "ready") continue;
      image.dataset.loaderAsset = "failed";
      image.style.visibility = "hidden";
    }
    revealLoader(loader, false);
    await paintedLoader();
  }
  return false;
});
