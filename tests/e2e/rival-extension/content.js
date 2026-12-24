// Test-only. Behaves like a heavy-handed extension sharing the page:
// it adds, removes and restyles elements, and once removes anything it
// does not recognise at the top of the document.
(function () {
  var style = document.createElement('style');
  style.id = 'rival-style';
  style.textContent = [
    '* { color: rgb(255, 0, 0) !important; font-family: fantasy !important; }',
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

  setTimeout(function () {
    var strangers = document.querySelectorAll('html > :not(head):not(body)');
    strangers.forEach(function (element) {
      element.remove();
    });
    document.documentElement.dataset.rivalSwept = String(strangers.length);
  }, 400);
})();
