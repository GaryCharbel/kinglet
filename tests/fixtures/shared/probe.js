// Records what the page itself observes, so tests can prove the extension
// did not get in the way. Runs in the page, like a site's own script.
(function () {
  var probe = {
    loadId: String(Date.now()) + '-' + String(Math.random()),
    keys: [],
    clicks: 0,
  };
  window.__probe = probe;

  // Bubble phase on the document: a listener that stopped the event earlier
  // would keep it from arriving here.
  document.addEventListener('keydown', function (event) {
    probe.keys.push({ key: event.key, prevented: event.defaultPrevented });
  });

  document.addEventListener('click', function (event) {
    if (
      event.target instanceof Element &&
      event.target.closest('[data-probe-click]')
    ) {
      probe.clicks += 1;
    }
  });
})();
