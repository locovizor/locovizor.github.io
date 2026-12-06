(() => {
  'use strict';
  const map = document.getElementById('lg-map');
  const initial = map.viewBox.baseVal;
  let base = [initial.x, initial.y, initial.width, initial.height], reference = base;
  let zoom = 1, centerX = base[0] + base[2] / 2, centerY = base[1] + base[3] / 2;
  let mouseDrag, touchGesture;
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

  function fit(box) {
    if (!map.clientWidth || !map.clientHeight) return 1;
    const widthScale = map.clientWidth / box[2];
    const heightScale = map.clientHeight / box[3];
    return Math.min(widthScale, heightScale);
  }

  function maxZoom() {
    return Math.max(3, 3 * fit(reference) / fit(base));
  }

  function apply() {
    if (!map.clientWidth || !map.clientHeight) return;
    const [x, y, width, height] = base;
    zoom = clamp(zoom, 1, maxZoom());
    const pixelsPerUnit = fit(base) * zoom;
    const halfWidth = map.clientWidth / pixelsPerUnit / 2;
    const halfHeight = map.clientHeight / pixelsPerUnit / 2;
    centerX = halfWidth * 2 >= width ? x + width / 2 : clamp(centerX, x + halfWidth, x + width - halfWidth);
    centerY = halfHeight * 2 >= height ? y + height / 2 : clamp(centerY, y + halfHeight, y + height - halfHeight);
    const view=[centerX-halfWidth,centerY-halfHeight,halfWidth*2,halfHeight*2];
    map.setAttribute('viewBox',view.join(' '));
    for(const [i,name] of ['x','y','width','height'].entries())document.getElementById('lg-land').setAttribute(name,view[i]);
  }

  function scale(value, anchor, destination = anchor) {
    const matrix = anchor && map.getScreenCTM();
    zoom = clamp(value, 1, maxZoom());
    if (matrix) {
      const inverse = matrix.inverse();
      const target = new DOMPoint(anchor.x, anchor.y).matrixTransform(inverse);
      const next = new DOMPoint(destination.x, destination.y).matrixTransform(inverse);
      const ratio = Math.hypot(matrix.a, matrix.b) / (fit(base) * zoom);
      centerX = target.x - (next.x - centerX) * ratio;
      centerY = target.y - (next.y - centerY) * ratio;
    }
    apply();
  }

  map.addEventListener('wheel', event => {
    event.preventDefault();
    scale(zoom * Math.exp(-clamp(event.deltaY, -250, 250) * .002), {x: event.clientX, y: event.clientY});
  }, {passive: false});
  map.addEventListener('pointerdown', event => {
    if (event.button !== 1) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    mouseDrag = {id: event.pointerId, x: event.clientX, y: event.clientY};
    map.setPointerCapture(event.pointerId);
    map.classList.add('lv-panning');
  }, true);
  map.addEventListener('pointermove', event => {
    if (mouseDrag?.id !== event.pointerId) return;
    event.stopImmediatePropagation();
    const destination = {x: event.clientX, y: event.clientY};
    scale(zoom, mouseDrag, destination);
    Object.assign(mouseDrag, destination);
  }, true);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    map.addEventListener(name, event => {
      if (mouseDrag?.id !== event.pointerId) return;
      mouseDrag = null;
      map.classList.remove('lv-panning');
      event.stopImmediatePropagation();
    }, true);
  }
  map.addEventListener('auxclick', event => { if (event.button === 1) event.preventDefault(); });

  function touchPosition(touches) {
    const [a, b] = touches;
    return {
      x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
      spread: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
    };
  }
  map.addEventListener('touchstart', event => {
    if (event.touches.length !== 2) return;
    touchGesture = touchPosition(event.touches);
    map.dispatchEvent(new Event('lg-camerastart'));
  });
  map.addEventListener('touchmove', event => {
    if (!touchGesture || event.touches.length !== 2) return;
    const destination = touchPosition(event.touches);
    scale(zoom * destination.spread / touchGesture.spread, touchGesture, destination);
    touchGesture = destination;
  });
  for (const name of ['touchend', 'touchcancel']) {
    map.addEventListener(name, () => { touchGesture = null; });
  }
  new ResizeObserver(apply).observe(map);

  window.LVMapZoom = {
    base(_map, box) {
      const absolute = zoom * fit(base);
      base = box;
      if (zoom > 1 + 1e-5) zoom = absolute / fit(base);
      else {
        centerX = base[0] + base[2] / 2;
        centerY = base[1] + base[3] / 2;
      }
      apply();
    },
    reset(_map, box) {
      base = reference = box;
      zoom = 1;
      centerX = base[0] + base[2] / 2;
      centerY = base[1] + base[3] / 2;
      apply();
    }
  };
})();
