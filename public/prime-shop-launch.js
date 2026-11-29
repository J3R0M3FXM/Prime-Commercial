/* Start a fresh Telegram Mini App launch from a web navigation. */
(function () {
  'use strict';
  var link = document.getElementById('open-prime-shop');
  if (!link) return;
  // Fixed destination: never accept redirect URLs or credentials from the caller.
  var destination = 'tg://resolve?domain=primenetworkphbot&startapp=shop';
  link.setAttribute('href', destination);
  try { window.location.replace(destination); } catch (_) {
    // Some browsers require a tap before opening Telegram; the link remains usable.
  }
})();
