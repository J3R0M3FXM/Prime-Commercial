/* Reveal PRIME's loading surface before the application bundle starts. */
(function () {
  'use strict';
  var root = document.getElementById('root');
  var loading = document.getElementById('prime-launch-status');
  if (!root || !loading) return;
  var complete = false;
  var readySent = false;
  var timeout;
  var poll;
  var observer;
  function signalReady() {
    if (readySent) return;
    var app = window.Telegram && window.Telegram.WebApp;
    if (app && typeof app.ready === 'function') {
      try { app.ready(); readySent = true; } catch (_) { /* Retry while loading. */ }
    }
  }
  function stop() {
    complete = true;
    window.clearTimeout(timeout);
    window.clearInterval(poll);
    if (observer) observer.disconnect();
    window.removeEventListener('error', failed, true);
  }
  function failed(event) {
    if (complete) return;
    if (!document.getElementById('prime-launch-status')) {
      if (root.firstElementChild) { stop(); return; }
      root.appendChild(loading);
    }
    // Only a failure preventing the application from mounting belongs here.
    if (event && event.target && event.target !== window && event.target.tagName !== 'SCRIPT') return;
    signalReady();
    document.getElementById('prime-launch-title').textContent = 'PRIME could not finish opening';
    document.getElementById('prime-launch-detail').textContent = 'Please retry. Your cart and account have been kept.';
    document.getElementById('prime-launch-retry').hidden = false;
  }
  document.getElementById('prime-launch-retry').addEventListener('click', function () { window.location.reload(); });
  window.addEventListener('error', failed, true);
  observer = new MutationObserver(function () {
    if (!document.getElementById('prime-launch-status') && root.firstElementChild) stop();
  });
  observer.observe(root, { childList: true, subtree: true });
  // Telegram's own placeholder otherwise covers the whole app until page load.
  signalReady();
  poll = window.setInterval(signalReady, 100);
  timeout = window.setTimeout(function () { failed(); }, 30000);
})();
