// Sets the colour theme before the first paint: a classic, blocking script in <head> (the Content-Security-Policy
// lets no inline script run). The setting is the one lib/theme.ts keeps: 'light', 'dark' or nothing (System).
(function () {
  var setting = null;
  try {
    setting = window.localStorage.getItem('studio.theme');
  } catch {
    // Site data blocked: follow the system.
  }
  var theme =
    setting === 'light' || setting === 'dark'
      ? setting
      : window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', theme);
})();
