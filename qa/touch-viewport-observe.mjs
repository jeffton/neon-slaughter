import assert from 'node:assert/strict';

export function observeViewport() {
  if (window.viewportQA) return;
  const events = [];
  const scales = [visualViewport.scale];
  visualViewport.addEventListener('resize', () => scales.push(visualViewport.scale));
  for (const name of ['pointerdown', 'pointerup', 'pointercancel', 'touchmove', 'click', 'selectstart']) {
    document.addEventListener(name, event => {
      if (event.isTrusted) events.push({ name, target: event.target.id || event.target.tagName, points: event.touches?.length,
        pointer: event.pointerType, at: performance.now() });
    }, { capture: true, passive: true });
  }
  const center = selector => {
    const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
    return [Math.round(x + width / 2), Math.round(y + height / 2)];
  };
  window.viewportQA = {
    read() {
      const probe = selector => {
        const css = getComputedStyle(document.querySelector(selector));
        return [css.touchAction, css.userSelect || css.webkitUserSelect, css.getPropertyValue('-webkit-touch-callout')];
      };
      const selectors = ['html', 'body', '.intro h1', '.intro h1 em', '.invert-option', '#invert-y', '#start',
        'canvas', '#stick', '#stick i', '#jump', '#score strong'];
      return {
        touchPoints: navigator.maxTouchPoints,
        iOSQuery: CSS.supports('-webkit-touch-callout', 'none'),
        meta: document.querySelector('meta[name=viewport]').content,
        css: Object.fromEntries(selectors.map(selector => [selector, probe(selector)])),
        scale: visualViewport.scale, selected: getSelection().toString(), events, scales,
        inverted: document.querySelector('#invert-y').checked,
        invert: center('.invert-option'), title: center('.intro h1 em'), start: center('#start'), stick: center('#stick'), jump: center('#jump'),
      };
    },
    gestures() {
      return ['gesturestart', 'gesturechange'].map(name => {
        const event = new Event(name, { bubbles: true, cancelable: true });
        return !document.querySelector('.intro h1 em').dispatchEvent(event) && event.defaultPrevented;
      });
    },
  };
}

export function checkCss(state) {
  const meta = Object.fromEntries(state.meta.split(',').map(part => part.trim().split('=')));
  assert.equal(meta['maximum-scale'], '1');
  assert.equal(meta['user-scalable'], 'no');
  assert.equal(state.css.html[0], state.iOSQuery ? 'manipulation' : 'pan-y');
  for (const [element, [action, select, callout]] of Object.entries(state.css)) {
    assert.equal(select, 'none', `${element} blocks selection`);
    if (state.iOSQuery) assert.equal(callout.trim(), 'none', `${element} blocks iOS callouts`);
    if (['canvas', '#stick', '#jump'].includes(element)) assert.equal(action, 'none', `${element} blocks gesture takeover`);
  }
  assert.equal(state.scale, 1);
}
