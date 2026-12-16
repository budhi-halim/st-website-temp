// Measure once per layout, then animate only the prepared content layer.
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const ease = t => (1 - Math.cos(Math.PI * t)) / 2;
let navigation = null;

export function navigationScrollPosition() {
  return navigation?.scroll ?? window.scrollY;
}

// Foliage and chapter geometry use actual visual displacement, not the
// virtual scrollbar distance. Cache inherited panel offsets for each jump.
export function navigationOffset(element) {
  const state = navigation;
  if (!state || !element) return 0;
  let shift = state.resolved.get(element);
  if (shift === undefined) {
    if (!state.layer.contains(element)) {
      state.resolved.set(element, null);
      return 0;
    }
    shift = 0;
    for (let node = element; node && node !== state.layer; node = node.parentElement) {
      shift += state.offsets.get(node) || 0;
    }
    state.resolved.set(element, shift);
  }
  return shift === null ? 0 : shift + state.layerOffset;
}

function viewportUnit() {
  if (!window.CSS?.supports('height', '100svmin')) return Math.min(window.innerWidth, window.innerHeight);
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;inset:0 auto auto 0;visibility:hidden;height:100svmin;pointer-events:none';
  document.body.append(probe);
  const unit = probe.getBoundingClientRect().height;
  probe.remove();
  return unit || Math.min(window.innerWidth, window.innerHeight);
}

function focusTarget(target) {
  if (!target.isConnected || !target.focus) return;
  const temporary = !target.hasAttribute('tabindex');
  if (temporary) target.setAttribute('tabindex', '-1');
  target.focus({preventScroll: true});
  if (temporary) target.addEventListener('blur', () => target.removeAttribute('tabindex'), {once: true});
}

function destination(target) {
  const root = document.documentElement;
  const padding = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
  const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
  const top = window.scrollY + target.getBoundingClientRect().top - navigationOffset(target) - padding - margin;
  return clamp(top, 0, Math.max(0, root.scrollHeight - window.innerHeight));
}

function preparePanels(elements) {
  const saved = elements.map(el => [el, el.style.transitionProperty]);
  for (const el of elements) {
    el.style.transitionProperty = 'none';
    el.classList.add('is-visible');
  }
  return () => {
    for (const [el, property] of saved) el.style.transitionProperty = property;
  };
}

function measureLayout(layer, warm = false) {
  const unit = viewportUnit();
  const scroll = window.scrollY;
  const panels = [];
  const foliage = [];
  function measure(element) {
    if (element.matches('.section-shell:not(.reveal), .product-grid, .activity-grid, .quality-grid')) {
      for (const child of element.children) measure(child);
      return;
    }
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return;
    let top = box.top + scroll;
    if (element.matches('.reveal')) {
      top = 0;
      for (let node = element; node; node = node.offsetParent) top += node.offsetTop;
    }
    const group = element.matches('.scene-branch') ? foliage : panels;
    group.push({element, top, bottom: top + box.height});
  }
  if (layer) for (const section of layer.children) {
    for (const element of section.children) measure(element);
  }
  const rows = [];
  for (const item of panels.sort((a, b) => a.top - b.top)) {
    const last = rows.at(-1);
    if (last && item.top < last.bottom) last.bottom = Math.max(last.bottom, item.bottom);
    else rows.push({top: item.top, bottom: item.bottom});
  }
  const layout = {unit, items: panels.concat(foliage), rows, routes: new Map()};
  if (warm && layer && layer.children.length) {
    // Precompute the common menu-to-menu paths only when the browser is idle.
    // Scroll positions between chapters are still handled on demand.
    const stops = Array.from(layer.children, destination);
    const height = window.innerHeight;
    for (let i = 0; i < stops.length; ++i) {
      for (let j = i + 1; j < stops.length; ++j) {
        const low = stops[i], high = stops[j];
        if (high - low > 2.5 * unit) {
          layout.routes.set(routeKey(low, high, height), chooseShortcut(layout, low, high, height));
        }
      }
    }
  }
  return layout;
}

function routeKey(low, high, height) {
  return [Math.round(low), Math.round(high), height].join('/');
}

// Keep the join between complete rows, with a target of 225svmin.
function chooseShortcut(layout, from, to, height) {
  const {unit, rows: allRows} = layout;
  const distance = Math.abs(to - from);
  if (distance <= 2.5 * unit) return null;
  const low = Math.min(from, to), high = Math.max(from, to);
  const margin = Math.min(32, .04 * height);
  const rows = allRows.filter(row => row.bottom >= low - margin && row.top <= high + height + margin);
  const target = 2.25 * unit;
  let best;
  for (let i = 1; i < rows.length - 1; ++i) {
    if (rows[i].top < low + height + margin) continue;
    const before = Math.max(rows[i - 1].bottom, low + height);
    for (let j = i + 1; j < rows.length; ++j) {
      if (rows[j - 1].bottom > high - margin) break;
      const after = Math.min(rows[j].top, high);
      const space = clamp(after - before - (distance - target), .065 * unit, .25 * unit);
      const removed = Math.round(after - before - space);
      const travel = distance - removed;
      if (removed < .2 * unit || travel < Math.max(1.65 * unit, .65 * height)) continue;
      const center = before + space / 2 - low - height / 2;
      const score = Math.abs(travel - target) + .15 * Math.abs(center - travel / 2);
      if (!best || score < best.score) best = {start: rows[i].top, end: rows[j].top, removed, travel, center, score};
    }
  }
  return best ? {...best, low, high, height, margin} : null;
}

function stageJourney(layer, layout, from, to) {
  if (!layer || !('translate' in layer.style)) return null;
  const height = window.innerHeight;
  const low = Math.min(from, to), high = Math.max(from, to);
  const key = routeKey(low, high, height);
  const plan = layout.routes.has(key) ? layout.routes.get(key) : chooseShortcut(layout, low, high, height);
  // Even short journeys can run as a single compositor animation. They
  // retain every panel, and their displacement is the full distance.
  const removed = plan?.removed ?? 0;
  const travel = high - low - removed;
  const center = plan ? plan.center + plan.low - low : travel / 2;
  const margin = Math.min(32, .04 * height);
  const forward = to > from;
  const upperShift = forward ? 0 : removed;
  const lowerShift = forward ? -removed : 0;
  const state = {layer, offsets: new WeakMap(), resolved: new WeakMap(), layerOffset: 0, scroll: from};
  const shifted = [], hidden = [], reveal = [];
  const viewTop = (forward ? low : high - travel) - margin;
  const viewEnd = (forward ? low + travel : high) + height + margin;
  for (const {element, top, bottom} of layout.items) {
    if (bottom < low - margin || top > high + height + margin) continue;
    if (plan) {
      const middle = (top + bottom) / 2;
      const upper = middle < plan.start || top < low + height + margin;
      const lower = !upper && (middle >= plan.end || bottom > high - margin);
      if (!upper && !lower) {
        // Only skipped panels inside the short track can enter the viewport.
        // Leave distant chapters and their observers untouched.
        if (bottom >= viewTop && top <= viewEnd) {
          hidden.push([element, element.style.translate, element.style.visibility]);
          element.style.translate = '150vw 0';
          element.style.visibility = 'hidden';
        }
        continue;
      }
      const shift = upper ? upperShift : lowerShift;
      if (shift) {
        shifted.push([element, element.style.translate]);
        element.style.translate = '0 ' + shift + 'px';
        state.offsets.set(element, shift);
      }
    }
    if (element.matches('.reveal:not(.is-visible)')) reveal.push(element);
  }
  const restorePanels = preparePanels(reveal);
  const willChange = layer.style.willChange;
  const transform = layer.style.transform;
  layer.style.willChange = 'transform';
  let animation = null, resume = from;
  const displacement = (forward ? -1 : 1) * travel;
  navigation = state;
  function notify(name) {
    document.dispatchEvent(new CustomEvent(name, {detail: {scroll: state.scroll}}));
  }
  notify('st:anchor-start');
  return {
    travel,
    prepare(duration) {
      if (!layer.animate) return;
      try {
        // Start with the browser's next paint without a two-frame hold.
        animation = layer.animate([
          {transform: 'translate3d(0,0,0)'},
          {transform: 'translate3d(0,' + displacement + 'px,0)'}
        ], {duration, easing: 'cubic-bezier(.30,.075,.47,1)', fill: 'both'});
      } catch {
        animation?.cancel();
        animation = null;
      }
    },
    position(t) {
      const timing = animation?.effect?.getComputedTiming();
      const progress = timing && typeof timing.progress === 'number' ? clamp(timing.progress, 0, 1) : ease(t);
      state.layerOffset = displacement * progress;
      if (!animation) layer.style.transform = 'translate3d(0,' + state.layerOffset + 'px,0)';
      state.scroll = from + (to - from) * progress;
      const visible = travel * (forward ? progress : 1 - progress);
      resume = low + visible + (visible >= center ? removed : 0);
      notify('st:anchor-progress');
      return animation ? animation.playState === 'finished' : t >= 1;
    },
    restore(interrupted) {
      const unchanged = Math.abs(window.scrollY - from) <= 1;
      animation?.cancel();
      layer.style.transform = transform;
      layer.style.willChange = willChange;
      for (const [el, translate] of shifted) el.style.translate = translate;
      for (const [el, translate, visibility] of hidden) {
        el.style.translate = translate;
        el.style.visibility = visibility;
      }
      restorePanels();
      navigation = null;
      // The layer and real document swap positions within the same task.
      // Manual/native movement takes precedence over an interrupted journey.
      if (!interrupted || unchanged) window.scrollTo({top: interrupted ? resume : to, behavior: 'instant'});
      state.scroll = window.scrollY;
      notify('st:anchor-end');
    },
  };
}

export function createAnchorNavigator({getMotion = () => true} = {}) {
  const root = document.documentElement;
  const content = document.getElementById('main');
  const layer = content?.querySelector(':scope > [data-navigation-world]');
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const listeners = new AbortController();
  const options = {passive: true, signal: listeners.signal};
  let active = null, frame = 0, dirty = false, cache = null, idle = 0, destroyed = false;
  const requestIdle = window.requestIdleCallback?.bind(window) || (fn => window.setTimeout(fn, 80));
  const cancelIdle = window.cancelIdleCallback?.bind(window) || window.clearTimeout.bind(window);
  function schedule() {
    if (destroyed || active || idle || cache) return;
    idle = requestIdle(() => {
      idle = 0;
      if (!active && !destroyed && !document.hidden) cache = measureLayout(layer, true);
    }, {timeout: 500});
  }
  function invalidate() {
    cache = null;
    dirty = true;
    schedule();
  }
  const observer = window.ResizeObserver && new ResizeObserver(invalidate);
  for (const element of [content, ...Array.from(layer?.children || [])]) if (element) observer?.observe(element);
  const mutations = layer && window.MutationObserver && new MutationObserver(records => {
    if (records.some(record => record.type === 'attributes' ||
      [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1))) invalidate();
  });
  mutations?.observe(layer, {subtree: true, childList: true, attributes: true, attributeFilter: ['hidden']});

  function cancel() {
    if (!active) return;
    const state = active;
    active = null;
    cancelAnimationFrame(frame);
    state.restorePanels();
    state.journey?.restore(!state.finished);
    root.style.scrollBehavior = state.behavior;
    root.style.overflowAnchor = state.overflowAnchor;
    schedule();
  }
  function resize() { cancel(); invalidate(); }
  for (const name of ['wheel', 'pointerdown', 'touchstart', 'popstate', 'hashchange', 'pagehide']) {
    window.addEventListener(name, cancel, options);
  }
  window.addEventListener('resize', resize, options);
  window.addEventListener('scroll', () => {
    if (active?.journey && Math.abs(window.scrollY - active.from) > 1) cancel();
  }, options);
  window.addEventListener('keydown', event => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab', 'Escape'].includes(event.key)) cancel();
  }, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); else schedule(); }, options);
  document.addEventListener('st:language', resize, options);
  document.addEventListener('st:ready', invalidate, options);
  document.addEventListener('st:scene-visible', invalidate, options);
  reduced?.addEventListener?.('change', cancel, options);
  document.fonts?.ready?.then(() => { if (!destroyed) invalidate(); });
  schedule();

  function navigate(target, href) {
    if (!target) return false;
    const url = new URL(href, document.baseURI);
    if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search) return false;
    cancel();
    const from = window.scrollY;
    let to = destination(target);
    const distance = Math.abs(to - from);
    const behavior = root.style.scrollBehavior;
    const overflowAnchor = root.style.overflowAnchor;
    root.style.scrollBehavior = 'auto';
    if (url.href !== location.href) {
      const detail = {url: url.href};
      document.dispatchEvent(new CustomEvent('st:before-navigate', {detail}));
      try {
        history.pushState(history.state, '', url.href);
        document.dispatchEvent(new CustomEvent('st:navigate', {detail}));
      } catch { /* History restrictions do not block navigation. */ }
    }
    if (!getMotion() || reduced?.matches || distance < 48) {
      window.scrollTo({top: to, behavior: 'instant'});
      root.style.scrollBehavior = behavior;
      focusTarget(target);
      return true;
    }
    if (idle) { cancelIdle(idle); idle = 0; }
    const layout = cache || (cache = measureLayout(layer));
    root.style.overflowAnchor = 'none';
    const journey = stageJourney(layer, layout, from, to);
    const travel = journey?.travel ?? distance;
    // Shorten the old slow start. Tie duration to the visible path, including
    // the handful of routes that need extra space for tall cards.
    const duration = clamp(350 + 285 * travel / window.innerHeight, 390, 1300);
    const incoming = journey ? [] : Array.from(target.querySelectorAll?.('.reveal:not(.is-visible)') || [])
      .filter(el => {
        const box = el.getBoundingClientRect();
        return box.height && box.top + from < to + window.innerHeight + 32 && box.bottom + from > to;
      });
    const state = {from, behavior, overflowAnchor, journey, finished: false, restorePanels: preparePanels(incoming)};
    active = state;
    dirty = false;
    journey?.prepare(duration);
    const start = performance.now();
    function step(now) {
      if (active !== state) return;
      if (document.hidden || !target.isConnected) return cancel();
      const t = clamp((now - start) / duration, 0, 1);
      const finished = journey ? journey.position(t) : t >= 1;
      if (dirty) {
        dirty = false;
        // Sample the animated transform before measuring the target.
        // Otherwise a resize observer may compare two different frames.
        const next = destination(target);
        if (Math.abs(next - to) > 1) return cancel();
        to = next;
      }
      if (!journey) window.scrollTo({top: finished ? to : from + (to - from) * ease(t), behavior: 'instant'});
      if (finished) {
        state.finished = true;
        cancel();
        focusTarget(target);
      } else frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return true;
  }
  return {navigate, cancel, destroy() {
    destroyed = true;
    cancel();
    if (idle) cancelIdle(idle);
    observer?.disconnect();
    mutations?.disconnect();
    listeners.abort();
  }};
}
