(function () {
  function handleAppLoadFailure(msg) {
    var sp = document.getElementById('map-spinner');
    if (sp) sp.classList.add('hidden');
    var txt = document.getElementById('map-placeholder-text');
    if (txt) txt.textContent = msg;
    var banner = document.getElementById('error-banner');
    var errText = document.getElementById('error-text');
    if (banner && errText) {
      errText.textContent = msg;
      banner.classList.remove('hidden');
    }
  }

  var appScript = document.getElementById('app-module-script');
  if (appScript) {
    appScript.addEventListener('error', function () {
      handleAppLoadFailure('Failed to load app.js module. Serve the project over HTTP and reload.');
    });
  }

  setTimeout(function () {
    if (!window.__rallyBooted) {
      handleAppLoadFailure('RallyCall failed to start cleanly. Please hard-refresh (Ctrl+Shift+R).');
    }
  }, 6000);
})();
