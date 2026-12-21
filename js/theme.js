// Runs before the page draws, so a dark page never flashes white. The
// choice is kept apart from the rest of the data to stay quick to read.
(function () {
  var dark = matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    var want = 'auto';
    try { want = localStorage.getItem('studyflex-theme') || 'auto'; } catch (e) { /* storage blocked */ }
    var on = want === 'dark' || (want === 'auto' && dark.matches);
    document.documentElement.dataset.theme = on ? 'dark' : 'light';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = on ? '#131614' : '#F4F6F2';
  }
  apply();
  dark.addEventListener('change', apply);
  window.applyTheme = apply;
})();
