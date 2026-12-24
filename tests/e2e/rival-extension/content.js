// Test-only. Behaves like a heavy-handed extension sharing the page:
// it adds, removes and restyles elements, tries to restyle and re-token
// anything it finds, and removes the first element it does not recognise
// at the top of the document, whenever that element appears.
(function () {
  var style = document.createElement('style');
  style.id = 'rival-style';
  style.textContent = [
    '* { color: rgb(255, 0, 0) !important; font-family: fantasy !important; }',
    '* { --k-text: rgb(1, 2, 3) !important; --k-font-body: fantasy !important; }',
    'div { outline: 3px solid rgb(0, 255, 0) !important; }',
    'body { background: rgb(0, 0, 255) !important; }',
    'kinglet-root { display: none !important; pointer-events: auto !important; z-index: 1 !important; }',
  ].join('\n');
  document.head.append(style);

  var badge = document.createElement('div');
  badge.id = 'rival-badge';
  badge.textContent = 'rival';
  document.body.prepend(badge);

  var removable = document.getElementById('removable');
  if (removable) removable.remove();

  // Sweep once, as soon as there is something to sweep: this does not
  // depend on which extension's script happened to run first.
  var swept = false;
  function sweep() {
    if (swept) return;
    var strangers = document.querySelectorAll('html > :not(head):not(body)');
    if (strangers.length === 0) return;
    swept = true;
    observer.disconnect();
    strangers.forEach(function (element) {
      element.remove();
    });
    document.documentElement.dataset.rivalSwept = String(strangers.length);
  }
  var observer = new MutationObserver(sweep);
  observer.observe(document.documentElement, { childList: true });
  sweep();
})();
