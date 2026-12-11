(function () {
  'use strict';
  const data = window.ParkingData;
  const router = window.ParkingRouter.buildRouter(data.graph);
  const $ = id => document.getElementById(id);
  const svg = $('map'), title = $('map-title');
  const slots = new Map(data.slots.map(slot => [slot.slot, slot]));
  const lifts = new Map(data.lifts.map(lift => [lift.id, lift]));
  const full = [data.map.x, data.map.y, data.map.width, data.map.height];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const state = { mode: 'lift', lift: data.lifts[0].id, start: null, target: null, route: null, view: full.slice(), viewMode: 'full', focusView: null, viewTarget: full.slice(), angle: 0, angleTarget: 0, routeAngle: 0 };
  const spotIds = data.slots.map(spot => spot.slot).sort((a, b) => Number(a) - Number(b));
  const pickers = [];
  const NS = 'http://www.w3.org/2000/svg';
  let viewAnimation = 0, arrowsAnimation = 0, labelAngle = null;
  let touchClickDeadline = 0;
  const panel = $('route-panel');
  let panelSnapshot = null;
  // A list hidden on touch release can expose a button under the same finger.
  // Consume that gesture's later click before it reaches the exposed control.
  document.addEventListener('pointerdown', () => { touchClickDeadline = 0; }, true);
  document.addEventListener('click', event => {
    if (!touchClickDeadline || performance.now() > touchClickDeadline) return;
    if (event.detail === 0 && !event.pointerType) return; // Keyboard/assistive activation.
    touchClickDeadline = 0;
    event.preventDefault(); event.stopImmediatePropagation();
  }, true);

  function el(name, attributes = {}, parent = svg) {
    const element = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    parent.append(element);
    return element;
  }
  const world = el('g', { id: 'map-world' });
  const decorative = () => el('g', { 'aria-hidden': 'true' }, world);
  const background = el('image', { href: data.map.src, x: data.map.x, y: data.map.y, width: data.map.width, height: data.map.height, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, world);
  const outlines = decorative(), interiors = decorative(), dots = decorative();
  const numbers = el('g', { visibility: 'hidden', 'aria-hidden': 'true', id: 'slot-numbers' }, world);
  const routeLayer = decorative();
  const casing = el('path', { class: 'route-line route-casing', hidden: '' }, routeLayer);
  const blue = el('path', { class: 'route-line route-blue', hidden: '' }, routeLayer);
  const arrows = el('g', {}, routeLayer);
  const liftLayer = decorative();
  const vehicleLayer = decorative();
  const vehicleElements = [];
  for (const access of data.vehicleAccess || []) {
    const group = el('g', { id: `vehicle-${access.id}` }, vehicleLayer);
    const casing = el('path', { fill: 'none', stroke: 'white', 'stroke-linecap': 'round' }, group);
    const shaft = el('path', { fill: 'none', stroke: access.color, 'stroke-linecap': 'round' }, group);
    const head = el('path', { fill: access.color, stroke: 'white', 'stroke-linejoin': 'round' }, group);
    const label = el('text', {
      fill: access.color, stroke: 'white', 'paint-order': 'stroke', 'stroke-linejoin': 'round',
      'text-anchor': 'middle', 'font-weight': '700' }, group);
    label.textContent = access.label;
    vehicleElements.push({ access, casing, shaft, head, label });
  }
  const markers = decorative();
  const startPin = el('circle', { fill: '#137333', stroke: 'white', hidden: '' }, markers);
  const startNumber = el('text', { id: 'start-number', fill: '#137333', stroke: 'white', 'paint-order': 'stroke', 'stroke-linejoin': 'round', 'text-anchor': 'middle', 'font-weight': '700', hidden: '' }, markers);
  const targetPin = el('g', { hidden: '' }, markers);
  const targetCircle = el('circle', { fill: '#c5221f', stroke: 'white' }, targetPin);
  const targetText = el('text', { fill: 'white', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-weight': '700' }, targetPin);
  const liftElements = new Map();
  const pathData = points => points.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
  const point = item => [item.x, item.y];
  const normalize = value => value.trim().replace(/^0+(?=\d)/, '');
  const sameView = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 0.01);

  for (const edge of data.graph.lanes) {
    const d = pathData(edge.points);
    el('path', { d, class: 'lane lane-outline' }, outlines);
    el('path', { d, class: 'lane lane-interior' }, interiors);
  }
  for (const slot of data.slots) {
    el('circle', { cx: slot.x, cy: slot.y, r: 13, class: 'slot-dot' }, dots);
    el('text', { x: slot.label_x, y: slot.label_y, class: 'slot-number' }, numbers).textContent = slot.slot;
  }
  for (const lift of data.lifts) {
    const group = el('g', {}, liftLayer);
    const circle = el('circle', { cx: lift.x, cy: lift.y, fill: 'white', stroke: '#137333' }, group);
    const text = el('text', { x: lift.x, class: 'lift-name' }, group); text.textContent = lift.label;
    liftElements.set(lift.id, { circle, text });
    const label = document.createElement('label'); label.className = 'lift-option';
    const input = document.createElement('input'); input.type = 'radio'; input.name = 'from'; input.value = lift.id; input.checked = lift.id === state.lift;
    input.addEventListener('change', () => { state.lift = lift.id; selectionChanged(); });
    const span = document.createElement('span'); span.textContent = lift.label;
    label.append(input, span); $('lift-options').append(label);
  }

  function updateURL() {
    const url = new URL(location.href);
    ['from', 'fromSlot', 'slot'].forEach(key => url.searchParams.delete(key));
    if (state.mode === 'slot') url.searchParams.set('fromSlot', normalize($('origin').value));
    else url.searchParams.set('from', state.lift);
    const target = normalize($('destination').value);
    if (target) url.searchParams.set('slot', target);
    try { history.replaceState(null, '', url); } catch (_) { /* Some browsers restrict file URL history. */ }
  }

  function clearRoute() {
    state.route = null; state.target = null; state.focusView = null;
    casing.setAttribute('hidden', ''); blue.setAttribute('hidden', ''); targetPin.setAttribute('hidden', '');
    arrows.replaceChildren(); cancelAnimationFrame(arrowsAnimation);
    $('status').textContent = ''; $('status').classList.remove('error');
    title.textContent = 'Basement 2 parking map, Pacific 1, 2 and 3 lifts.';
    updateViewControl();
  }

  function openPanel() {
    if (panel.open) return;
    panelSnapshot = { mode: state.mode, lift: state.lift, origin: $('origin').value, destination: $('destination').value, status: $('status').textContent, error: $('status').classList.contains('error') };
    $('panel-error').textContent = '';
    panel.showModal();
    resizePanel();
    // Opening the sheet must not summon the phone keyboard automatically.
    (state.mode === 'slot' ? $('origin-toggle') : document.querySelector('input[name=from]:checked')).focus({ preventScroll: true });
  }
  function closePanel(discard = false) {
    if (!panel.open) return;
    pickers.forEach(picker => picker.close());
    if (discard && panelSnapshot) {
      state.lift = panelSnapshot.lift;
      $('origin').value = panelSnapshot.origin; $('destination').value = panelSnapshot.destination;
      setMode(panelSnapshot.mode, false);
      for (const input of document.querySelectorAll('input[name=from]')) input.checked = input.value === state.lift;
      $('status').textContent = panelSnapshot.status;
      $('status').classList.toggle('error', panelSnapshot.error);
      scale();
    }
    [$('origin'), $('destination')].forEach(input => input.removeAttribute('aria-invalid'));
    $('panel-error').textContent = ''; panelSnapshot = null;
    panel.close(); $('edit-route').focus({ preventScroll: true });
  }
  function resizePanel() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    panel.style.maxHeight = `${Math.max(120, viewport.height - 16)}px`;
    panel.style.top = `${viewport.offsetTop + 8}px`;
  }
  function error(input, message) {
    if (!panel.open) openPanel();
    input.setAttribute('aria-invalid', 'true'); input.focus();
    pickers.forEach(picker => picker.close());
    $('panel-error').textContent = message;
  }
  function getStart(validate = false) {
    if (state.mode === 'lift') return lifts.get(state.lift);
    const value = normalize($('origin').value);
    $('origin').value = value;
    if (slots.has(value)) return slots.get(value);
    if (validate) error($('origin'), value ? `Spot ${value} isn't on the map.` : "Enter the spot you're starting from.");
    return null;
  }

  function showRoute() {
    pickers.forEach(picker => picker.close());
    [$('origin'), $('destination')].forEach(input => input.removeAttribute('aria-invalid'));
    const start = getStart(true);
    if (!start) return;
    const value = normalize($('destination').value); $('destination').value = value;
    if (!slots.has(value)) {
      error($('destination'), value ? `Spot ${value} isn't on the map. Check the number painted on the floor.` : 'Enter your parking spot number.');
      return;
    }
    const target = slots.get(value);
    const route = router.route(point(start), point(target), state.mode === 'slot' ? { startRadius: 0 } : { exits: start.exits });
    if (!route) { error($('destination'), 'A walking route to this spot is unavailable.'); return; }
    state.start = start; state.route = route; state.target = target;
    const d = pathData(route.points);
    casing.setAttribute('d', d); blue.setAttribute('d', d);
    casing.removeAttribute('hidden'); blue.removeAttribute('hidden'); targetPin.removeAttribute('hidden');
    targetText.textContent = target.slot;
    const startLabel = state.mode === 'lift' ? start.label : `Spot ${start.slot}`;
    $('status').classList.remove('error');
    $('status').textContent = `From: ${startLabel}\nTo: Spot ${target.slot} · Zone ${target.zone}\nFollow the blue line.`;
    title.textContent = `Map with a route from ${startLabel} to spot ${target.slot} in zone ${target.zone}.`;
    state.routeAngle = routeHeading(route.points);
    state.focusView = routeView(route.points, state.routeAngle);
    updateURL(); animateView(state.focusView); animateArrows();
    $('edit-route').textContent = 'Edit route'; closePanel();
  }

  function selectionChanged() {
    // Selections are drafts until Show route is submitted. No edit calculates
    // a route or changes the current map framing.
    [$('origin'), $('destination')].forEach(input => input.removeAttribute('aria-invalid'));
    $('panel-error').textContent = '';
    // Drafts in the sheet leave the displayed route intact until submission.
    if (!panel.open) { state.start = null; clearRoute(); scale(); }
  }

  function setMode(mode, focus = true) {
    pickers.forEach(picker => picker.close());
    state.mode = mode;
    const isSlot = mode === 'slot';
    $('lift-picker').hidden = isSlot; $('origin-group').hidden = !isSlot;
    $('destination-label').textContent = isSlot ? 'To spot number' : 'Parking spot number';
    $('mode-toggle').textContent = isSlot ? 'Start from a lift instead' : 'Start from another spot instead';
    $('mode-toggle').setAttribute('aria-expanded', String(isSlot));
    if (focus) {
      selectionChanged();
      (isSlot ? $('origin') : document.querySelector('input[name=from]:checked')).focus();
    }
  }

  function routeHeading(points) {
    // Tiny parking connectors can face away from the actual walking aisle.
    const segments = points.slice(1).map((p, i) => [p[0] - points[i][0], p[1] - points[i][1]]);
    const direction = segments.find(([x, y]) => Math.hypot(x, y) >= 80) || segments.find(([x, y]) => Math.hypot(x, y) > 1);
    if (!direction) return 0;
    let angle = -90 - Math.atan2(direction[1], direction[0]) * 180 / Math.PI;
    while (angle < -180) angle += 360;
    while (angle > 180) angle -= 360;
    return angle;
  }
  function rotatePoint(p, pivot, angle) {
    const radians = angle * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
    const x = p[0] - pivot[0], y = p[1] - pivot[1];
    return [pivot[0] + c * x - s * y, pivot[1] + s * x + c * y];
  }
  function routeView(points, angle) {
    const start = points[0], rotated = points.map(p => rotatePoint(p, start, angle));
    const aspect = (svg.clientWidth || 936) / (svg.clientHeight || 702);
    const padding = 140, startFraction = .78;
    const minX = Math.min(...rotated.map(p => p[0])), maxX = Math.max(...rotated.map(p => p[0]));
    const minY = Math.min(...rotated.map(p => p[1])), maxY = Math.max(...rotated.map(p => p[1]));
    // Fit the actual route first. Prefer a low, centered origin only within
    // that frame; a return bend must not force a mostly empty, zoomed-out view.
    let width = Math.max(900, maxX - minX + 2 * padding);
    let height = Math.max(650, maxY - minY + 2 * padding);
    width = Math.max(width, height * aspect); height = width / aspect;
    const left = Math.max(maxX + padding - width, Math.min(minX - padding, start[0] - width / 2));
    const top = Math.max(maxY + padding - height, Math.min(minY - padding, start[1] - height * startFraction));
    return [left, top, width, height];
  }
  function resizeMap() {
    if (state.route) {
      state.focusView = routeView(state.route.points, state.routeAngle);
      if (state.viewMode === 'route') {
        cancelAnimationFrame(viewAnimation);
        state.viewTarget = state.focusView.slice(); state.angleTarget = state.routeAngle;
        setView(state.focusView.slice(), state.routeAngle); return;
      }
    }
    scale();
  }

  function updateViewControl() {
    $('whole-map').hidden = !state.route;
    $('whole-map').textContent = state.viewMode === 'full' ? 'Show route view' : 'Show whole map';
  }
  function setView(view, angle = state.angle) {
    state.angle = angle; state.view = view; svg.setAttribute('viewBox', view.join(' '));
    updateViewControl(); scale();
  }
  function animateView(to) {
    cancelAnimationFrame(viewAnimation);
    state.viewTarget = to.slice();
    state.viewMode = sameView(to, full) ? 'full' : 'route';
    const toAngle = state.viewMode === 'full' ? 0 : state.routeAngle;
    state.angleTarget = toAngle;
    updateViewControl();
    if (reduced.matches) { setView(to.slice(), toAngle); return; }
    const from = state.view.slice(), fromAngle = state.angle, began = performance.now();
    function frame(now) {
      const t = Math.min(1, (now - began) / 450);
      const eased = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      setView(t === 1 ? to.slice() : from.map((n, i) => n + (to[i] - n) * eased), fromAngle + (toAngle - fromAngle) * eased);
      if (t < 1) viewAnimation = requestAnimationFrame(frame);
    }
    viewAnimation = requestAnimationFrame(frame);
  }

  function scale() {
    const width = svg.clientWidth || 1, height = svg.clientHeight || 1;
    const upp = Math.max(state.view[2] / width, state.view[3] / height);
    const zoom = Math.max(full[2] / width, full[3] / height) / upp;
    const factor = Math.max(.5, Math.min(1, .5 + .5 * (zoom - 1) / 2));
    const size = upp * factor;
    const pivot = state.start ? point(state.start) : [0, 0];
    world.setAttribute('transform', `rotate(${state.angle} ${pivot[0]} ${pivot[1]})`);
    for (const { access, casing, shaft, head, label } of vehicleElements) {
      let [ax, ay] = access.fromPoint, [bx, by] = access.toPoint;
      const length = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / length, uy = (by - ay) / length;
      // Keep the lane connection anchored and the arrow readable when zoomed out.
      const markerScale = .72;
      const visibleLength = Math.max(length, 36 * upp) * markerScale;
      if (access.id === 'entry') { ax = bx - ux * visibleLength; ay = by - uy * visibleLength; }
      else { bx = ax + ux * visibleLength; by = ay + uy * visibleLength; }
      const tip = Math.min(Math.max(22 * upp * markerScale, visibleLength * .16), visibleLength * .45), wing = tip * .65;
      const baseX = bx - ux * tip, baseY = by - uy * tip;
      const d = `M${ax},${ay} L${baseX},${baseY}`;
      casing.setAttribute('d', d); casing.setAttribute('stroke-width', 10 * upp * markerScale);
      shaft.setAttribute('d', d); shaft.setAttribute('stroke-width', 6 * upp * markerScale);
      head.setAttribute('d', `M${bx},${by} L${baseX - uy * wing},${baseY + ux * wing} L${baseX + uy * wing},${baseY - ux * wing} Z`);
      head.setAttribute('stroke-width', 2 * upp * markerScale);
      const labelX = access.labelPlacement === 'tail' ? ax : (ax + bx) / 2;
      const labelY = (access.labelPlacement === 'tail' ? ay : (ay + by) / 2) + access.labelOffset * upp * markerScale;
      label.setAttribute('x', labelX); label.setAttribute('y', labelY);
      label.setAttribute('font-size', 10.8 * upp); label.setAttribute('stroke-width', 2.7 * upp);
      label.setAttribute('transform', `rotate(${-state.angle} ${labelX} ${labelY})`);
    }
    if (labelAngle !== state.angle) {
      for (const label of numbers.children) label.setAttribute('transform', `rotate(${-state.angle} ${label.getAttribute('x')} ${label.getAttribute('y')})`);
      labelAngle = state.angle;
    }
    for (const lift of data.lifts) {
      const { circle, text } = liftElements.get(lift.id), ls = upp * Math.max(.85, factor);
      circle.setAttribute('r', 7 * ls); circle.setAttribute('stroke-width', 3 * ls);
      text.setAttribute('transform', `rotate(${-state.angle} ${lift.x} ${lift.y})`);
      text.setAttribute('y', lift.y - 20 * ls); text.setAttribute('font-size', 16 * ls);
      text.classList.toggle('selected', state.mode === 'lift' && state.lift === lift.id);
    }
    if (state.start) {
      startPin.removeAttribute('hidden'); startPin.setAttribute('cx', state.start.x); startPin.setAttribute('cy', state.start.y);
      startPin.setAttribute('r', 12 * size); startPin.setAttribute('stroke-width', 3 * size);
    } else startPin.setAttribute('hidden', '');
    if (state.route && state.start && state.start.slot) {
      startNumber.removeAttribute('hidden'); startNumber.textContent = state.start.slot;
      startNumber.setAttribute('transform', `rotate(${-state.angle} ${state.start.x} ${state.start.y})`);
      startNumber.setAttribute('x', state.start.x); startNumber.setAttribute('y', state.start.y - 22 * upp);
      startNumber.setAttribute('font-size', 14 * upp); startNumber.setAttribute('stroke-width', 4 * upp);
    } else startNumber.setAttribute('hidden', '');
    if (state.target) {
      const tf = state.route && !sameView(state.view, full) ? Math.max(.8, factor) : factor;
      const ts = upp * tf;
      targetPin.setAttribute('transform', `translate(${state.target.x},${state.target.y}) rotate(${-state.angle})`);
      targetCircle.setAttribute('r', 19 * ts); targetCircle.setAttribute('stroke-width', 3 * ts);
      targetText.setAttribute('font-size', 14 * ts); targetText.setAttribute('visibility', tf < .6 ? 'hidden' : 'visible');
    }
    casing.setAttribute('stroke-width', 16 * size); blue.setAttribute('stroke-width', 10 * size);
    drawArrows(upp, factor);
  }

  function drawArrows(upp, factor, now = performance.now()) {
    if (!state.route) return;
    const unit = upp * factor, gap = 34 * unit;
    const total = blue.getTotalLength();
    const phase = reduced.matches ? gap / 2 : ((now / 1000) * 30 * unit) % gap;
    const count = Math.ceil(total / gap);
    while (arrows.children.length < count) el('path', { d: 'M-3,-3.5 L1.5,0 L-3,3.5', fill: 'none', stroke: 'white', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, arrows);
    while (arrows.children.length > count) arrows.lastChild.remove();
    [...arrows.children].forEach((arrow, i) => {
      const d = i * gap + phase;
      if (d > total) { arrow.setAttribute('visibility', 'hidden'); return; }
      arrow.setAttribute('visibility', 'visible');
      const p = blue.getPointAtLength(d), q = blue.getPointAtLength(Math.min(total, d + 1));
      const before = blue.getPointAtLength(Math.max(0, d - 1));
      const angle = Math.atan2(q.y - before.y, q.x - before.x) * 180 / Math.PI;
      arrow.setAttribute('transform', `translate(${p.x},${p.y}) rotate(${angle}) scale(${unit})`);
    });
  }
  function animateArrows() {
    cancelAnimationFrame(arrowsAnimation);
    if (reduced.matches) { scale(); return; }
    function frame() {
      if (!state.route) return;
      scale(); arrowsAnimation = requestAnimationFrame(frame);
    }
    arrowsAnimation = requestAnimationFrame(frame);
  }

  function createSpotPicker(id) {
    const input = $(id), toggle = $(`${id}-toggle`), popup = $(`${id}-popup`), list = $(`${id}-list`), count = $(`${id}-count`);
    let matches = spotIds.slice(), active = -1, showingAll = true;
    let press = null, selecting = false, togglePress = false, suppressClick = false, panelPress = false;
    function close() {
      popup.hidden = true; input.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant'); active = -1; press = null; togglePress = false; panelPress = false;
    }
    function select(value, restoreFocus = true) {
      selecting = true; input.value = value; close();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (restoreFocus) input.focus({ preventScroll: true });
      close(); selecting = false;
    }
    function render(all) {
      showingAll = all;
      const query = all ? '' : normalize(input.value);
      matches = spotIds.filter(value => !query || value.includes(query));
      active = -1; input.removeAttribute('aria-activedescendant'); list.replaceChildren();
      count.textContent = !query ? `All ${spotIds.length} spots` : matches.length ? `${matches.length} matching spot${matches.length === 1 ? '' : 's'}` : 'No matching spots';
      for (const value of matches) {
        const option = document.createElement('li'); option.id = `${id}-option-${value}`;
        option.setAttribute('role', 'option'); option.setAttribute('aria-selected', String(normalize(input.value) === value));
        option.textContent = value;
        option.addEventListener('pointerdown', event => {
          if (event.isPrimary === false || event.button > 0) return;
          press = { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY, scroll: list.scrollTop, moved: false };
          suppressClick = false;
          if (event.pointerType === 'mouse') event.preventDefault();
        });
        option.addEventListener('pointermove', event => {
          if (press && event.pointerId === press.id && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) press.moved = true;
        });
        option.addEventListener('pointerup', event => {
          if (!press || event.pointerId !== press.id) return;
          const tap = press, moved = tap.moved || Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 10 || Math.abs(list.scrollTop - tap.scroll) > 1;
          press = null; suppressClick = moved;
          // Touch selection must not depend on a later synthesized mouse click.
          if (!moved && (tap.type === 'touch' || tap.type === 'pen')) {
            touchClickDeadline = performance.now() + 800;
            select(value, false);
          }
        });
        option.addEventListener('pointercancel', () => { press = null; suppressClick = true; });
        option.addEventListener('click', () => {
          if (!popup.hidden && !suppressClick) select(value);
        });
        list.append(option);
      }
    }
    function open(all = true) {
      pickers.forEach(picker => picker.close()); render(all); popup.hidden = false;
      input.setAttribute('aria-expanded', 'true'); toggle.setAttribute('aria-expanded', 'true');
    }
    function highlight(index) {
      if (!matches.length) return;
      active = Math.max(0, Math.min(matches.length - 1, index));
      [...list.children].forEach((option, i) => option.classList.toggle('active', i === active));
      const option = list.children[active]; input.setAttribute('aria-activedescendant', option.id); option.scrollIntoView({ block: 'nearest' });
    }
    input.addEventListener('focus', () => { if (!selecting && popup.hidden) open(); });
    input.addEventListener('input', () => { if (!selecting) open(false); });
    input.addEventListener('blur', event => { if (event.relatedTarget !== toggle && !press && !togglePress && !panelPress) close(); });
    toggle.addEventListener('blur', event => { if (event.relatedTarget !== input && !press && !togglePress && !panelPress) close(); });
    toggle.addEventListener('pointerdown', event => {
      togglePress = true;
      if (event.pointerType === 'mouse') event.preventDefault();
    });
    toggle.addEventListener('pointercancel', () => { togglePress = false; });
    toggle.addEventListener('click', () => {
      const hide = !popup.hidden && showingAll; togglePress = false; input.focus(); hide ? close() : open();
    });
    document.addEventListener('pointerdown', event => {
      if (![input, toggle, popup, list].some(element => element === event.target || element.contains(event.target))) {
        // An inline list must not collapse and move the pressed sheet button
        // before its click arrives (notably Show route after typing).
        if (panel.open && panel.contains(event.target)) panelPress = true;
        else close();
      }
    });
    document.addEventListener('click', () => { if (panelPress) close(); });
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        if (!popup.hidden) { event.preventDefault(); close(); }
        return; // With no suggestions open, let native Escape dismiss the dialog.
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); if (popup.hidden) open();
        highlight(active < 0 ? (event.key === 'ArrowDown' ? 0 : matches.length - 1) : active + (event.key === 'ArrowDown' ? 1 : -1));
      } else if (!popup.hidden && active >= 0 && (event.key === 'Home' || event.key === 'End')) {
        event.preventDefault(); highlight(event.key === 'Home' ? 0 : matches.length - 1);
      } else if (!popup.hidden && event.key === 'Enter') {
        if (active >= 0) { event.preventDefault(); select(matches[active]); }
        else close();
      } else if (event.key === 'Tab') close();
    });
    render(true); return { close };
  }

  for (const id of ['origin', 'destination']) $(id).addEventListener('input', selectionChanged);
  for (const id of ['origin', 'destination']) pickers.push(createSpotPicker(id));
  document.addEventListener('pointerdown', event => {
    const contact = $('contact');
    if (contact.open && !contact.contains(event.target)) contact.open = false;
  });
  $('copy-email').addEventListener('click', async () => {
    const email = $('contact-email');
    try {
      await window.navigator.clipboard.writeText(email.value);
      $('contact-status').textContent = 'Email address copied.';
    } catch (_) {
      email.focus(); email.select();
      $('contact-status').textContent = 'Select and copy the email address above.';
    }
  });
  $('edit-route').addEventListener('click', openPanel);
  $('close-panel').addEventListener('click', () => closePanel(true));
  panel.addEventListener('cancel', event => { event.preventDefault(); closePanel(true); });
  panel.addEventListener('click', event => { if (event.target === panel) closePanel(true); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', resizePanel);
    window.visualViewport.addEventListener('scroll', resizePanel);
  }
  $('route-form').addEventListener('submit', event => { event.preventDefault(); showRoute(); });
  $('mode-toggle').addEventListener('click', () => setMode(state.mode === 'lift' ? 'slot' : 'lift'));
  $('show-numbers').addEventListener('change', event => numbers.setAttribute('visibility', event.target.checked ? 'visible' : 'hidden'));
  $('whole-map').addEventListener('click', () => { if (state.route) animateView(state.viewMode === 'full' ? state.focusView : full); });
  new ResizeObserver(resizeMap).observe(svg);
  reduced.addEventListener('change', () => { cancelAnimationFrame(viewAnimation); setView(state.viewTarget, state.angleTarget); animateArrows(); });

  const query = new URLSearchParams(location.search);
  if (lifts.has(query.get('from'))) state.lift = query.get('from');
  for (const input of document.querySelectorAll('input[name=from]')) input.checked = input.value === state.lift;
  if (query.has('fromSlot')) { setMode('slot', false); $('origin').value = query.get('fromSlot'); }
  if (query.has('slot')) $('destination').value = query.get('slot');
  state.start = getStart(); setView(full.slice());
  if (query.has('slot')) showRoute();
  else openPanel();
})();
