// Runs before first paint (a plain same-origin script, since the CSP forbids inline scripts):
// applies the saved theme (light, dark or system) so the page never flashes the wrong colours.
(function () {
  var root = document.documentElement;
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function pref() {
    try {
      var v = localStorage.getItem('theme');
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch {
      return 'system';
    }
  }
  function apply() {
    var p = pref();
    var t = p === 'system' ? (mq.matches ? 'dark' : 'light') : p;
    root.setAttribute('data-theme', t);
    root.setAttribute('data-theme-pref', p);
    root.style.colorScheme = t;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      metas[i].removeAttribute('media');
      metas[i].setAttribute('content', t === 'dark' ? '#1f1f1d' : '#ffffff');
    }
  }
  window.__applyTheme = apply;
  apply();
  if (mq.addEventListener) mq.addEventListener('change', apply);
})();
