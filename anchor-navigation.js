function smallViewportHeight() {
  if (!window.CSS?.supports('height', '100svh')) return window.innerHeight;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;inset:0 auto auto 0;visibility:hidden;height:100svh;pointer-events:none';
  document.body.append(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height || window.innerHeight;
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
  const top = window.scrollY + target.getBoundingClientRect().top - padding - margin;
  return Math.max(0, Math.min(root.scrollHeight - window.innerHeight, top));
}

const ease = t => (1 - Math.cos(Math.PI * t)) / 2;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

// The foliage integrator uses the same displacement as the rendered branches.
// Feeding it the full document speed would kick the leaves during long jumps.
const offsets = new WeakMap();
export function navigationOffset(element) {
  return offsets.get(element) || 0;
}

// Prepare incoming panels while they are offscreen. An observer-driven
// entrance starting after a slow frame would otherwise leave a hole in the scroll.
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

// Use whole cards, rows and text panels as the possible edges of a shortcut.
// The two ends should meet in the ordinary space between panels, away from
// both the initial and the final viewport. Nothing gets cloned or reparented.
function planShortcut(main, from, to, svh) {
  const distance = Math.abs(to - from);
  if (!main || distance <= 2.5 * svh || !('translate' in main.style)) return null;
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const height = window.innerHeight;
  const margin = Math.min(32, .04 * height);
  const panels = [];
  const foliage = [];

  function measure(element) {
    if (element.matches('.section-shell:not(.reveal), .product-grid, .activity-grid, .quality-grid')) {
      for (const child of element.children) measure(child);
      return;
    }
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return;
    // Exclude temporary entrance animations when measuring the gaps.
    let top = box.top + from;
    if (element.matches('.reveal')) {
      top = 0;
      for (let node = element; node; node = node.offsetParent) top += node.offsetTop;
    }
    const bottom = top + box.height;
    if (bottom < low - margin || top > high + height + margin) return;
    const group = element.matches('.scene-branch') ? foliage : panels;
    group.push({element, top, bottom});
  }
  for (const section of main.children) {
    for (const element of section.children) measure(element);
  }

  // Coalesce side-by-side cards. Never take out half of a grid row.
  const rows = [];
  for (const item of panels.sort((a, b) => a.top - b.top)) {
    const last = rows.at(-1);
    if (last && item.top < last.bottom) last.bottom = Math.max(last.bottom, item.bottom);
    else rows.push({top: item.top, bottom: item.bottom});
  }
  // Vary the whitespace slightly to favour a two-to-two-and-a-half screen
  // journey. Leave enough room for the panel shadows, even on narrow screens.
  const target = 2.25 * svh;
  let best;
  for (let i = 1; i < rows.length - 1; ++i) {
    if (rows[i].top < low + height + margin) continue;
    const before = Math.max(rows[i - 1].bottom, low + height);
    for (let j = i + 1; j < rows.length; ++j) {
      if (rows[j - 1].bottom > high - margin) break;
      const after = Math.min(rows[j].top, high);
      const space = clamp(after - before - (distance - target), .065 * svh, .25 * svh);
      const removed = Math.round(after - before - space);
      const travel = distance - removed;
      if (removed < .2 * svh || travel < 1.65 * svh) continue;
      const center = before + space / 2 - low - height / 2;
      const score = Math.abs(travel - target) + .15 * Math.abs(center - travel / 2);
      if (!best || score < best.score) {
        best = {start: rows[i].top, end: rows[j].top, removed, travel, center, score};
      }
    }
  }
  if (!best) return null;

  const {start, end, removed, travel, center} = best;
  const upper = [];
  const lower = [];
  const hidden = [];
  const reveal = [];
  for (const item of [...panels, ...foliage]) {
    const {element, top, bottom} = item;
    const middle = (top + bottom) / 2;
    if (middle < start || top < low + height + margin) upper.push(element);
    else if (middle >= end || bottom > high - margin) lower.push(element);
    else {
      hidden.push(element);
      continue;
    }
    if (element.matches('.reveal:not(.is-visible)')) reveal.push(element);
  }

  // Advance the real page position (including its scrollbar) smoothly. Offset
  // the two sets of panels by the same amount so only the short path is seen.
  // Their relative separation stays constant throughout the movement.
  const saved = [...upper, ...lower, ...hidden].map(el => [el, el.style.translate]);
  // Keep skipped panels out of intersection observers until normal scrolling resumes.
  for (const el of hidden) el.style.translate = '150vw 0';
  const restorePanels = preparePanels(reveal);
  let resume = from;
  let lastOffset;
  let lastScroll = from;
  function place(elements, offset) {
    const value = offset ? '0 ' + offset + 'px' : '';
    for (const element of elements) {
      element.style.translate = value;
      offsets.set(element, offset);
    }
  }
  return {
    travel,
    position(progress) {
      const visible = travel * (from < to ? progress : 1 - progress);
      // Use the same easing for the page indicator and for the apparent scroll.
      const offset = Math.round(removed * visible / travel);
      if (lastOffset !== offset) {
        place(upper, offset);
        place(lower, offset - removed);
        lastOffset = offset;
      }
      resume = low + visible + (visible >= center ? removed : 0);
      lastScroll = low + visible + offset;
      return lastScroll;
    },
    restore(interrupted) {
      restorePanels();
      for (const [el, translate] of saved) {
        el.style.translate = translate;
        offsets.delete(el);
      }
      // An interruption keeps the panel nearest the centre of the viewport
      // in place. Respect native history or manual scrolling that already moved it.
      if (interrupted && Math.abs(window.scrollY - lastScroll) <= 1 && Math.abs(lastScroll - resume) > 1) {
        window.scrollTo({top: resume, behavior: 'instant'});
      }
    },
  };
}

export function createAnchorNavigator({getMotion = () => true} = {}) {
  const root = document.documentElement;
  const content = document.getElementById('main');
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const listeners = new AbortController();
  let active = null;
  let frame = 0;
  let dirty = false;
  const resize = () => { dirty = true; };
  const observer = window.ResizeObserver && new ResizeObserver(resize);

  function cancel() {
    if (!active) return;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    root.style.scrollBehavior = active.behavior;
    active.restorePanels();
    active.shortcut?.restore(!active.finished);
    active = null;
  }

  const options = {passive: true, signal: listeners.signal};
  for (const name of ['wheel', 'pointerdown', 'touchstart', 'popstate', 'hashchange', 'pagehide']) {
    window.addEventListener(name, cancel, options);
  }
  window.addEventListener('resize', resize, options);
  window.addEventListener('keydown', event => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab', 'Escape'].includes(event.key)) cancel();
  }, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); }, options);
  reduced?.addEventListener?.('change', cancel, options);

  function navigate(target, href) {
    if (!target) return false;
    const url = new URL(href, document.baseURI);
    if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search) return false;
    cancel();
    const from = window.scrollY;
    let to = destination(target);
    const distance = Math.abs(to - from);
    const behavior = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    if (url.href !== location.href) {
      const detail = {url: url.href};
      document.dispatchEvent(new CustomEvent('st:before-navigate', {detail}));
      try {
        history.pushState(history.state, '', url.href);
        document.dispatchEvent(new CustomEvent('st:navigate', {detail}));
      } catch { /* Scrolling still works if the browser restricts history changes. */ }
    }

    if (!getMotion() || reduced?.matches || distance < 48) {
      window.scrollTo({top: to, behavior: 'auto'});
      root.style.scrollBehavior = behavior;
      focusTarget(target);
      return true;
    }

    const svh = smallViewportHeight();
    const shortcut = planShortcut(content, from, to, svh);
    const travel = shortcut?.travel ?? distance;
    // Increase duration gradually past 150svh to keep peak speed comfortable.
    const duration = Math.min(2100, 650 + 15 * Math.sqrt(travel) + 210 * Math.max(0, travel / svh - 1.5));
    const incoming = shortcut ? [] : Array.from(target.querySelectorAll?.('.reveal:not(.is-visible)') || [])
      .filter(el => {
        const box = el.getBoundingClientRect();
        return box.height && box.top + from < to + window.innerHeight + 32 && box.bottom + from > to;
      });
    const state = {behavior, shortcut, finished: false, restorePanels: preparePanels(incoming)};
    active = state;
    const start = performance.now();
    shortcut?.position(0);
    dirty = false;
    observer?.observe(document.body);
    observer?.observe(target);

    function step(now) {
      if (active !== state) return;
      if (document.hidden || !target.isConnected) return cancel();
      if (dirty) {
        dirty = false;
        const next = destination(target);
        if (Math.abs(next - to) > 1) return cancel();
        to = next;
      }
      const t = clamp((now - start) / duration, 0, 1);
      const progress = ease(t);
      const top = shortcut ? shortcut.position(progress) : from + (to - from) * progress;
      window.scrollTo({top: t === 1 ? to : top, behavior: 'instant'});
      if (t === 1) {
        state.finished = true;
        cancel();
        focusTarget(target);
      } else {
        frame = requestAnimationFrame(step);
      }
    }

    frame = requestAnimationFrame(step);
    return true;
  }

  return {navigate, cancel, destroy() { cancel(); listeners.abort(); }};
}
