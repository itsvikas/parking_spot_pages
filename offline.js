(async function () {
  'use strict';
  const status = document.getElementById('offline-status');
  if (!window.isSecureContext || !('serviceWorker' in navigator) || location.protocol === 'file:') {
    status.textContent = 'Offline setup isn’t available here. Open the HTTPS site in Safari or Chrome.';
    return;
  }

  const failed = 'Offline map not saved. Check your connection and browser storage, then reload.';
  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    function watch() {
      const worker = registration.active || registration.installing || registration.waiting;
      if (!worker) return;
      function report() {
        if (worker.state === 'activated') status.textContent = 'Ready for offline use.';
        else if (worker.state === 'redundant' && !registration.active) status.textContent = failed;
      }
      worker.addEventListener('statechange', report);
      report();
    }
    registration.addEventListener('updatefound', watch);
    watch();
  } catch (_) {
    status.textContent = failed;
  }
})();
