const root = new URL('./', import.meta.url);
const url = path => new URL(path, root).href;
const records = new WeakMap();
const choose = (variants, width) => variants.find(v => v.width >= width) || variants.at(-1);

export function configureResponsivePhoto(img, photo) {
  const variants = photo?.responsive;
  if (!variants?.length) {
    delete img.dataset.photoOriginal;
    delete img.dataset.responsiveSelected;
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    if (photo?.src) img.src = url(photo.src);
    else img.removeAttribute('src');
    return;
  }
  if (img.dataset.photoOriginal === photo.src && img.getAttribute('src')) return;
  const fallback = choose(variants, 640);
  const sizes = img.closest('.chips-feature') ? '(max-width: 700px) 90vw, 45vw' :
    img.closest('.product-grid') ? '(max-width: 700px) 45vw, 30vw' :
    '(max-width: 700px) 90vw, 45vw';
  img.dataset.photoOriginal = photo.src;
  delete img.dataset.responsiveSelected;
  img.sizes = sizes;
  img.srcset = variants.map(v => url(v.src) + ' ' + v.width + 'w').join(', ');
  img.src = url(fallback.src);
}

export function requiredPhotoWidth(width, height, ratio, fit, density) {
  if (fit === 'cover') width = Math.max(width, height * ratio);
  else if (fit === 'contain') width = Math.min(width, height * ratio);
  return Math.max(1, Math.ceil(width * density));
}

export function installAdaptivePhotos(photos) {
  const byPath = new Map(Object.values(photos).filter(p => p?.responsive?.length).map(p => [p.src, p]));
  const states = [];
  let started = false, suspended = false, disposed = false, timer = 0, downgradeTimer = 0;
  let running = 0, queue = new Set(), observed = false, media;
  let density = (window.devicePixelRatio || 1) * (window.visualViewport?.scale || 1);
  const removers = [];
  const on = (target, type, fn) => {
    target?.addEventListener(type, fn, {passive: true});
    removers.push(() => target?.removeEventListener(type, fn));
  };
  function measure(s) {
    const w = s.img.clientWidth, h = s.img.clientHeight;
    if (w && h) { s.w = w; s.h = h; s.fit = getComputedStyle(s.img).objectFit; }
  }
  function demand(s) {
    return requiredPhotoWidth(s.w || 640, s.h || 0, s.photo.width / s.photo.height, s.fit, density);
  }
  function assign(s, v) {
    s.img.src = url(v.src);
    s.img.removeAttribute('srcset');
    s.img.removeAttribute('sizes');
    s.current = v;
    s.img.dataset.responsiveSelected = String(v.width);
  }
  // The parser uses native srcset first. Before the existing loader inventories
  // its sources, lock the exact crop-aware candidate to a single stable URL.
  for (const img of document.querySelectorAll('img[data-photo-original]')) {
    const photo = byPath.get(img.dataset.photoOriginal);
    if (!photo) continue;
    const s = {img, photo, w:0, h:0, fit:'fill', near:false, current:null, desired:null,
      pending:null, revision:0, lowSince:0};
    records.set(img, s);
    states.push(s);
    measure(s);
    const v = choose(photo.responsive, demand(s));
    assign(s, v);
    s.desired = v;
  }
  function pump() {
    if (!started || suspended || disposed || document.hidden) return;
    while (running < 2 && queue.size) {
      const s = queue.values().next().value;
      queue.delete(s);
      if (s.pending || s.desired === s.current || !s.near || !s.img.isConnected) continue;
      const v = s.desired, revision = s.revision;
      let decoded = false;
      const pre = new Image();
      s.pending = v;
      running++;
      pre.decoding = 'async';
      pre.fetchPriority = 'low';
      pre.src = url(v.src);
      Promise.resolve().then(() => pre.decode()).then(() => {
        decoded = true;
        if (!disposed && !suspended && s.near && s.revision === revision &&
            s.desired === v && s.img.isConnected && s.img.dataset.photoOriginal === s.photo.src) {
          assign(s, v);
        }
      }).catch(() => {
        // Leave the already displayed photograph intact if decoding fails.
      }).finally(() => {
        s.pending = null;
        running--;
        if (!disposed && s.near && s.desired !== s.current && (s.desired !== v || (decoded && s.revision !== revision))) schedule();
        pump();
      });
    }
  }
  function evaluate(s, now) {
    if (!s.near || !s.img.isConnected || !s.w || !s.h) return;
    const need = demand(s);
    let next = choose(s.photo.responsive, need);
    if (next.width < s.current.width) {
      if (need > s.current.width / 1.35) {
        next = s.current;
        s.lowSince = 0;
      } else {
        s.lowSince ||= now;
        if (now - s.lowSince < 1600) {
          next = s.current;
          if (!downgradeTimer) downgradeTimer = setTimeout(() => {
            downgradeTimer = 0;
            schedule();
          }, 1650);
        }
      }
    } else s.lowSince = 0;
    if (s.desired !== next) { s.desired = next; s.revision++; }
    if (next !== s.current) queue.add(s);
    else queue.delete(s);
  }
  function run() {
    timer = 0;
    if (!started || suspended || disposed || document.hidden) return;
    const now = performance.now();
    for (const s of states) evaluate(s, now);
    pump();
  }
  function schedule() {
    if (!started || suspended || disposed || document.hidden || timer) return;
    timer = setTimeout(run, 120);
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    for (const entry of entries) {
      const s = records.get(entry.target);
      if (!s) continue;
      const {width:w, height:h} = entry.contentRect;
      if (w > 0 && h > 0) {
        if (Math.abs(s.w-w)>1 || Math.abs(s.h-h)>1) {
          s.revision++; s.lowSince=0; queue.delete(s);
        }
        s.w = w; s.h = h;
      }
    }
    schedule();
  }) : null;
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      const s = records.get(entry.target);
      if (!s) continue;
      s.near = entry.isIntersecting;
      if (s.near) {
        if (!s.w || !s.h) measure(s);
      } else {
        s.lowSince = 0;
        s.revision++;
        queue.delete(s);
      }
    }
    schedule();
  }, {rootMargin:'300px'}) : null;
  function refreshDensity() {
    const next = (window.devicePixelRatio || 1) * (window.visualViewport?.scale || 1);
    if (Math.abs(next - density) > .005) {
      density = next;
      queue.clear();
      for (const s of states) { s.lowSince = 0; s.revision++; }
      schedule();
    }
  }
  function watchDpr() {
    media?.removeEventListener?.('change', onDpr);
    media = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
    media.addEventListener?.('change', onDpr, {once:true});
  }
  function onDpr() { refreshDensity(); watchDpr(); }
  function begin() {
    if (started || disposed) return;
    started = true;
    refreshDensity();
    if (!observed) {
      observed = true;
      for (const s of states) {
        measure(s);
        ro?.observe(s.img);
        if (io) io.observe(s.img);
        else s.near = true;
      }
    }
    schedule();
  }
  on(window, 'resize', () => {
    refreshDensity();
    if (!ro) for (const s of states) measure(s);
    schedule();
  });
  on(window.visualViewport, 'resize', refreshDensity);
  on(document, 'visibilitychange', () => { if (!document.hidden) { refreshDensity(); schedule(); } });
  on(document, 'st:anchor-start', () => {
    suspended = true;
    clearTimeout(timer); timer = 0;
    for (const s of states) s.revision++;
    queue.clear();
  });
  on(document, 'st:anchor-end', () => { suspended = false; schedule(); });
  on(document, 'st:scene-visible', begin);
  watchDpr();
  if (!document.documentElement.classList.contains('booting')) begin();
  return {destroy() {
    disposed = true;
    clearTimeout(timer); clearTimeout(downgradeTimer);
    io?.disconnect(); ro?.disconnect();
    media?.removeEventListener?.('change', onDpr);
    removers.forEach(fn => fn());
    queue.clear();
  }};
}
