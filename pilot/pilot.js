(() => {
  'use strict';

  const data = window.ParkingData;
  const router = window.ParkingRouter.buildRouter(data.graph);
  const $ = id => document.getElementById(id);
  const start = $('start');
  const destination = $('destination');
  const checkpoints = new Map();
  const spots = new Map(data.slots.map(spot => [spot.slot, spot]));
  const savedKey = 'b2-location-pilot:saved-spot';
  const readings = [];
  let savedSpot;
  let route;
  let wholeMap = true;
  let simulation = null;
  let watchId = null;
  let locationSession = 0;
  let fix = null;
  let compassActive = false;
  let compassTimer;
  let heading = null;

  for (const lift of data.lifts) {
    checkpoints.set(lift.id, lift);
    start.add(new Option(lift.label, lift.id));
  }
  for (const [id, spot] of spots) {
    const label = `Spot ${id} · Zone ${spot.zone}`;
    checkpoints.set(`spot-${id}`, { ...spot, label });
    start.add(new Option(label, `spot-${id}`));
    destination.add(new Option(label, id));
  }
  destination.selectedIndex = -1;
  const params = new URLSearchParams(location.search);
  const requestedStart = params.get('start');
  const requestedSpot = params.get('spot');
  if (checkpoints.has(requestedStart)) start.value = requestedStart;
  if (spots.has(requestedSpot)) destination.value = requestedSpot;

  const canvas = $('map');
  const context = canvas.getContext('2d');
  const { x, y, width, height } = data.map;
  const background = new Image();
  const point = item => [item.x, item.y];
  const colors = { checkpoint: '#167043', target: '#ac2726', route: '#0756ce' };

  function line(points, color, weight) {
    context.beginPath();
    points.forEach(([px, py], index) => {
      if (index === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    });
    context.strokeStyle = color;
    context.lineWidth = weight;
    context.stroke();
  }

  function pin([px, py], color, radius) {
    context.beginPath();
    context.arc(px, py, radius, 0, 2 * Math.PI);
    context.fillStyle = color;
    context.fill();
    context.strokeStyle = 'white';
    context.lineWidth = radius / 4;
    context.stroke();
  }

  function draw() {
    if (!context) return;
    const cssWidth = Math.max(1, canvas.clientWidth);
    const pixels = Math.max(1, Math.round(cssWidth * Math.min(devicePixelRatio || 1, 2)));
    const view = mapView(cssWidth);
    canvas.width = pixels;
    canvas.height = Math.max(1, Math.round(pixels * view.height / view.width));
    const scale = pixels / view.width;
    context.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    if (background.naturalWidth) context.drawImage(background, x, y, width, height);
    for (const lane of data.graph.lanes) {
      line(lane.points, '#a16b11', 26);
      line(lane.points, '#f3b635', 19);
    }
    const radius = 6 * view.width / cssWidth;
    for (const lift of data.lifts) pin(point(lift), colors.checkpoint, radius * .65);
    if (route) {
      line(route.points, 'white', radius * 1.12);
      line(route.points, colors.route, radius * .7);
      pin(route.points.at(-1), colors.target, radius);
    }
    pin(point(checkpoints.get(start.value)), colors.checkpoint, radius);
    if (simulation !== null) pin(route.points[simulation], colors.route, radius * .85);
  }

  function mapView(cssWidth) {
    if (!route || wholeMap) return { x, y, width, height };
    const xs = route.points.map(([px]) => px);
    const ys = route.points.map(([, py]) => py);
    const left = Math.min(...xs), right = Math.max(...xs);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    const aspect = Math.min(.86, 440 / cssWidth);
    const padding = Math.max(65, .12 * Math.max(right - left, bottom - top));
    const viewWidth = Math.max(width * .19, right - left + 2 * padding,
      (bottom - top + 2 * padding) / aspect);
    const viewHeight = viewWidth * aspect;
    return { x: (left + right - viewWidth) / 2, y: (top + bottom - viewHeight) / 2,
      width: viewWidth, height: viewHeight };
  }

  function updateMapView() {
    $('map-view').hidden = !route;
    $('map-view').textContent = wholeMap ? 'Show route view' : 'Show whole map';
    draw();
  }

  background.addEventListener('load', draw);
  background.src = '../map.png';
  window.addEventListener('resize', draw);

  function resetWalk() {
    simulation = null;
    $('simulate').hidden = false;
    $('advance').hidden = true;
    $('reset-walk').hidden = true;
    $('simulation-status').textContent = '';
  }

  function showRoute() {
    resetWalk();
    const target = spots.get(destination.value);
    const origin = checkpoints.get(start.value);
    route = target ? router.route(point(origin), point(target),
      origin.exits ? { exits: origin.exits } : { startRadius: 0 }) : null;
    wholeMap = !route;
    $('simulate').disabled = !route || route.length === 0;
    $('route-status').textContent = route
      ? `From ${origin.label} to spot ${target.slot} · Zone ${target.zone}.`
      : target ? 'No walking route found.' : 'Choose a destination spot.';
    canvas.setAttribute('aria-label', route
      ? `B2 walking route from ${origin.label} to spot ${target.slot}`
      : `B2 map with start at ${origin.label}`);
    updateMapView();
  }

  function updateCheckpoint() {
    const link = new URL('./', location.href);
    link.searchParams.set('start', start.value);
    if (destination.value) link.searchParams.set('spot', destination.value);
    $('checkpoint-link').href = link.href;
    $('checkpoint-link').textContent = `Open link for ${checkpoints.get(start.value).label}`;
    showRoute();
  }

  $('route-form').addEventListener('submit', event => {
    event.preventDefault();
    updateCheckpoint();
  });
  start.addEventListener('change', updateCheckpoint);
  destination.addEventListener('change', updateCheckpoint);
  $('map-view').addEventListener('click', () => {
    wholeMap = !wholeMap;
    updateMapView();
  });
  $('simulate').addEventListener('click', () => {
    simulation = 0;
    $('simulate').hidden = true;
    $('advance').hidden = false;
    $('reset-walk').hidden = false;
    $('simulation-status').textContent = 'Simulated walk started. Advance to the next point along the route.';
    draw();
  });
  $('advance').addEventListener('click', () => {
    simulation += 1;
    const arrived = simulation === route.points.length - 1;
    $('advance').hidden = arrived;
    $('simulation-status').textContent = arrived ? 'Simulation complete. Destination reached.'
      : `Simulated route point ${simulation + 1} of ${route.points.length}.`;
    draw();
  });
  $('reset-walk').addEventListener('click', () => {
    resetWalk();
    draw();
  });

  function showSaved() {
    const spot = spots.get(savedSpot);
    $('saved-status').textContent = spot ? `Saved spot ${spot.slot} · Zone ${spot.zone}.` : 'No spot saved in this browser.';
    $('use-saved').hidden = !spot;
    $('forget').hidden = !spot;
  }

  try { savedSpot = localStorage.getItem(savedKey); } catch { /* Storage can be disabled. */ }
  showSaved();

  $('save').addEventListener('click', () => {
    if (!spots.has(destination.value)) {
      $('saved-status').textContent = 'Choose a destination spot to save.';
      return;
    }
    try {
      localStorage.setItem(savedKey, destination.value);
      savedSpot = destination.value;
      showSaved();
    } catch {
      $('saved-status').textContent = 'This browser could not save the spot.';
    }
  });
  $('use-saved').addEventListener('click', () => {
    destination.value = savedSpot;
    updateCheckpoint();
    $('route-title').scrollIntoView();
  });
  $('forget').addEventListener('click', () => {
    try {
      localStorage.removeItem(savedKey);
      savedSpot = null;
      showSaved();
    } catch {
      $('saved-status').textContent = 'This browser could not remove the saved spot.';
    }
  });

  function updateReadingControls() {
    $('record').disabled = !fix && !heading;
    $('export').disabled = readings.length === 0;
    $('clear').disabled = readings.length === 0;
    $('reading-status').textContent = readings.length
      ? `${readings.length} recorded. Download before leaving this page.`
      : 'No readings recorded. Download before leaving this page.';
  }

  function stopLocation(message = 'Stopped') {
    locationSession += 1;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    fix = null;
    $('location').textContent = 'Start location';
    $('location-state').textContent = message;
    $('fix').textContent = '';
    updateReadingControls();
  }

  $('location').addEventListener('click', () => {
    if (watchId !== null) return stopLocation();
    $('location-help').hidden = true;
    if (!isSecureContext || !navigator.geolocation) {
      $('location-state').textContent = 'Location needs a supported browser on HTTPS or localhost.';
      return;
    }
    const session = ++locationSession;
    $('location').textContent = 'Stop location';
    $('location-state').textContent = 'Waiting for a location reading…';
    watchId = navigator.geolocation.watchPosition(({ coords, timestamp }) => {
      if (session !== locationSession) return;
      const { latitude, longitude, accuracy, altitude, altitudeAccuracy } = coords;
      fix = { latitude, longitude, accuracy, altitude, altitudeAccuracy, timestamp };
      $('location-state').textContent = 'Location received. Floor unavailable through browser location.';
      $('fix').textContent = `${latitude.toFixed(6)}, ${longitude.toFixed(6)} · reported accuracy ±${Math.round(accuracy)} m · ${new Date(timestamp).toLocaleTimeString()}`;
      updateReadingControls();
    }, error => {
      if (session !== locationSession) return;
      if (error.code === 1) {
        stopLocation('Location permission denied.');
        $('location-help').hidden = false;
        return;
      }
      fix = null;
      $('fix').textContent = '';
      $('location-state').textContent = error.code === 3
        ? 'Location timed out. Waiting for another reading…'
        : 'Location unavailable. Waiting for another reading…';
      updateReadingControls();
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
  });

  function receiveHeading(event) {
    const appleHeading = Number.isFinite(event.webkitCompassHeading) && event.webkitCompassHeading >= 0;
    const accuracy = event.webkitCompassAccuracy;
    if (appleHeading && Number.isFinite(accuracy) && accuracy < 0) return;
    if (!appleHeading && (!event.absolute || !Number.isFinite(event.alpha))) return;
    const degrees = appleHeading ? event.webkitCompassHeading : 360 - event.alpha;
    heading = {
      degrees: (degrees % 360 + 360) % 360,
      accuracy: appleHeading && Number.isFinite(accuracy) ? accuracy : null,
      source: appleHeading ? 'webkitCompassHeading' : 'absolute device orientation',
      timestamp: Date.now()
    };
    $('compass-state').textContent = 'Heading received. Hold the phone flat in portrait.';
    $('heading').textContent = `${Math.round(heading.degrees) % 360}°${heading.accuracy === null ? '' : ` ±${Math.round(heading.accuracy)}°`}`;
    updateReadingControls();
  }

  function stopCompass() {
    clearTimeout(compassTimer);
    window.removeEventListener('deviceorientation', receiveHeading);
    window.removeEventListener('deviceorientationabsolute', receiveHeading);
    compassActive = false;
    heading = null;
    $('compass').textContent = 'Start compass';
    $('compass-state').textContent = 'Stopped';
    $('heading').textContent = '';
    updateReadingControls();
  }

  $('compass').addEventListener('click', async () => {
    if (compassActive) return stopCompass();
    if (!isSecureContext || !window.DeviceOrientationEvent) {
      $('compass-state').textContent = 'Compass needs a supported phone browser on HTTPS or localhost.';
      return;
    }
    $('compass').disabled = true;
    try {
      const orientation = window.DeviceOrientationEvent;
      if (typeof orientation.requestPermission === 'function' &&
          await orientation.requestPermission(true) !== 'granted') {
        $('compass-state').textContent = 'Compass permission denied.';
        return;
      }
      compassActive = true;
      $('compass').textContent = 'Stop compass';
      $('compass-state').textContent = 'Waiting for an absolute heading…';
      window.addEventListener('deviceorientation', receiveHeading);
      window.addEventListener('deviceorientationabsolute', receiveHeading);
      compassTimer = setTimeout(() => {
        if (!heading) $('compass-state').textContent = 'No absolute heading yet. Try a phone with a compass.';
      }, 8000);
    } catch {
      $('compass-state').textContent = 'Compass permission or readings unavailable.';
    } finally {
      $('compass').disabled = false;
    }
  });

  $('record').addEventListener('click', () => {
    if (!fix && !heading) return;
    readings.push({
      checkpoint: start.value,
      checkpointLabel: checkpoints.get(start.value).label,
      observedFloor: $('floor').value,
      recordedAt: new Date().toISOString(),
      location: fix,
      heading
    });
    updateReadingControls();
  });
  $('export').addEventListener('click', () => {
    if (!readings.length) return;
    const file = new Blob([JSON.stringify({ readings }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'b2-checkpoint-readings.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
  $('clear').addEventListener('click', () => {
    readings.length = 0;
    updateReadingControls();
  });

  $('offline').addEventListener('click', async () => {
    if (!isSecureContext || !navigator.serviceWorker) {
      $('offline-status').textContent = 'Offline reopening needs a supported browser on HTTPS or localhost.';
      return;
    }
    const button = $('offline');
    button.disabled = true;
    $('offline-status').textContent = 'Saving the pilot files…';
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      const worker = registration.installing || registration.waiting || registration.active;
      if (!worker) throw new Error('Worker unavailable');
      if (worker.state !== 'activated') {
        await new Promise((resolve, reject) => {
          const check = () => {
            if (worker.state === 'activated' || worker.state === 'redundant') {
              worker.removeEventListener('statechange', check);
              if (worker.state === 'activated') resolve();
              else reject(new Error('Offline installation failed'));
            }
          };
          worker.addEventListener('statechange', check);
          check();
        });
      }
      $('offline-status').textContent = 'Pilot saved. Try reopening this page with the network off.';
    } catch {
      $('offline-status').textContent = 'Could not save the pilot. Connect to the network and try again.';
    } finally {
      button.disabled = false;
    }
  });

  window.addEventListener('pagehide', () => {
    stopLocation();
    stopCompass();
  });

  updateCheckpoint();
})();
