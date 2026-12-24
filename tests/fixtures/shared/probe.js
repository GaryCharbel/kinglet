// Records what the page itself observes, so tests can prove the extension
// did not get in the way. Runs in the page, like a site's own script.
(function () {
  var probe = {
    loadId: String(Date.now()) + '-' + String(Math.random()),
    // One entry per keydown and keyup that reached the page.
    keys: [],
    clicks: 0,
    // Every message posted to the page's window, from anywhere.
    messages: [],
  };
  window.__probe = probe;

  // Bubble phase on the document: a listener that stopped the event earlier
  // would keep it from arriving here. `preventedLater` is read after every
  // other listener has run.
  function recordKey(event) {
    var entry = {
      type: event.type,
      key: event.key,
      prevented: event.defaultPrevented,
      preventedLater: null,
    };
    probe.keys.push(entry);
    setTimeout(function () {
      entry.preventedLater = event.defaultPrevented;
    }, 0);
  }
  document.addEventListener('keydown', recordKey);
  document.addEventListener('keyup', recordKey);

  document.addEventListener('click', function (event) {
    if (
      event.target instanceof Element &&
      event.target.closest('[data-probe-click]')
    ) {
      probe.clicks += 1;
    }
  });

  window.addEventListener('message', function (event) {
    var data = event.data;
    probe.messages.push(
      typeof data === 'string' ? data : JSON.stringify(data),
    );
  });
})();
