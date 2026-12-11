// Sets the colour theme and the language of <html> before the first paint: a classic, blocking script in <head>
// (the Content-Security-Policy lets no inline script run).
// - Theme: the setting lib/theme.ts keeps: 'light', 'dark' or nothing (System).
// - Language: the setting lib/language.ts keeps: a language code, or nothing (System: the first of the browser's
//   languages that the Studio has, else English). Keep LANGUAGES in step with src/web/i18n/languages.ts.
(function () {
  var LANGUAGES = ['en', 'es'];
  var setting = null;
  var language = null;
  try {
    setting = window.localStorage.getItem('studio.theme');
    language = window.localStorage.getItem('studio.language');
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

  if (LANGUAGES.indexOf(language) < 0) {
    language = 'en';
    var preferred = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
    for (var i = 0; i < preferred.length; i++) {
      var primary = String(preferred[i] || '')
        .toLowerCase()
        .split('-')[0];
      if (LANGUAGES.indexOf(primary) >= 0) {
        language = primary;
        break;
      }
    }
  }
  document.documentElement.setAttribute('lang', language);
})();
