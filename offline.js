(async function () {
  'use strict';
  const status = document.getElementById('offline-status');
  const message = document.getElementById('offline-message');
  function setStatus(state, text) {
    status.dataset.state = state;
    message.textContent = text;
  }

  if (!window.isSecureContext || !('serviceWorker' in navigator) || location.protocol === 'file:') {
    setStatus('error', 'Offline setup isn’t available here. Open the HTTPS site in Safari or Chrome.');
    return;
  }

  const failed = 'Offline map not saved. Check your connection and browser storage, then reload.';
  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    function watch() {
      const worker = registration.active || registration.installing || registration.waiting;
      if (!worker) return;
      function report() {
        if (worker.state === 'activated') setStatus('ready', 'Ready for offline use.');
        else if (worker.state === 'redundant' && !registration.active) setStatus('error', failed);
      }
      worker.addEventListener('statechange', report);
      report();
    }
    registration.addEventListener('updatefound', watch);
    watch();
  } catch (_) {
    setStatus('error', failed);
  }
})();
