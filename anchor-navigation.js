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
    if (active.skip) content.style.opacity = active.opacity;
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

    // Both visible legs follow one cosine curve. Only the position offset changes at halfway.
    const travel = content ? Math.min(distance, 1.5 * smallViewportHeight()) : distance;
    const direction = Math.sign(to - from);
    const duration = Math.min(2200, 650 + 15 * Math.sqrt(travel));
    const state = {behavior, opacity: content?.style.opacity, skip: travel < distance};
    active = state;
    let start = performance.now();
    let halfway = false;
    let previous = 0;
    let crossed = false;
    dirty = false;
    observer?.observe(document.body);
    observer?.observe(target);

    function step(now) {
      if (active !== state) return;
      if (document.hidden || !target.isConnected) return cancel();
      if (dirty) {
        dirty = false;
        const next = destination(target);
        // Ignore browser chrome changes that leave the chapter in place.
        if (Math.abs(next - to) > 1 && !(state.skip && !crossed && (next - from) * direction > travel)) {
          return cancel();
        }
        to = next;
      }
      let t = Math.min(1, Math.max(0, (now - start) / duration));
      if (state.skip) {
        // Keep a partial fade on either side even when frames arrive late.
        // The two frames at t=.5 conceal the change of position behind the same sky.
        if (!halfway && previous < .36 && t >= .49) {
          t = .425;
        } else if (!halfway && t >= .5) {
          halfway = true;
          t = .5;
        } else if (!crossed && halfway) {
          crossed = true;
          t = .5;
        } else if (crossed && previous <= .52 && t > .64) {
          t = .575;
        }
        start = now - t * duration;
        previous = t;
        const alpha = ease(Math.min(1, Math.max(0, (Math.abs(t - .5) - .012) / .15)));
        if (alpha < 1 || content.style.opacity !== state.opacity) {
          content.style.opacity = alpha === 1 ? state.opacity : String(alpha);
        }
      }
      const progress = ease(t);
      const top = crossed ? to - direction * travel * (1 - progress) : from + direction * travel * progress;
      window.scrollTo({top: t === 1 ? to : top, behavior: 'auto'});
      if (t === 1) {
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
