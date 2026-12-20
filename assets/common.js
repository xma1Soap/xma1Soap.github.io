/* Shared, dependency-free helpers for the archive, notes and glossary. */
(function () {
  'use strict';

  const doc = document.documentElement;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const themeButton = document.getElementById('themeBtn');

  function preference() {
    try {
      const t = localStorage.getItem('soap-theme');
      if (t === 'light' || t === 'dark') return t;
    } catch (_) {}
    return null;
  }

  function showTheme(theme) {
    doc.dataset.theme = theme;
    themeButton.setAttribute('aria-pressed', String(theme === 'dark'));
    themeButton.title = '切换明暗主题 · Shift + 点击恢复跟随系统';
  }

  function followSystem() {
    showTheme(preference() || (dark.matches ? 'dark' : 'light'));
  }

  function chooseTheme(reset) {
    const next = reset ? (dark.matches ? 'dark' : 'light') :
      (doc.dataset.theme === 'dark' ? 'light' : 'dark');
    try {
      if (reset) localStorage.removeItem('soap-theme');
      else localStorage.setItem('soap-theme', next);
    } catch (_) {}
    if (next === doc.dataset.theme) return;
    if (!document.startViewTransition || reduce.matches) return showTheme(next);
    const r = themeButton.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    doc.style.setProperty('--tx', x + 'px');
    doc.style.setProperty('--ty', y + 'px');
    doc.style.setProperty('--tr', Math.ceil(far) + 'px');
    document.startViewTransition(() => showTheme(next));
  }

  if (themeButton) {
    followSystem();
    themeButton.addEventListener('click', e => chooseTheme(e.shiftKey));
    dark.addEventListener('change', followSystem);
    window.addEventListener('storage', e => {
      if (!e.key || e.key === 'soap-theme') followSystem();
    });
    window.addEventListener('pageshow', e => { if (e.persisted) followSystem(); });
  }

  function readFilters() {
    const params = new URLSearchParams(location.search);
    const game = params.get('game');
    return {
      q: (params.get('q') || '').slice(0, 100).trim(),
      game: ['sts2', 'rim'].includes(game) ? game : 'all',
      dir: params.get('dir') === 'asc' ? 'asc' : 'desc'
    };
  }

  function query(filters) {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.game !== 'all') params.set('game', filters.game);
    if (filters.dir !== 'desc') params.set('dir', filters.dir);
    return params.size ? '?' + params : '';
  }

  // Normalize in exactly the same way as the glossary parser.
  function fold(value) {
    return value.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[’‘]/g, "'");
  }

  window.soap = { reduce, readFilters, query, fold, ready: Promise.resolve() };
})();
