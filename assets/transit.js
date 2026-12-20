/* Preserve the list independently of animation, including back/forward and reduced motion. */
(function () {
  'use strict';
  const { reduce, query, readFilters } = window.soap;
  const doc = document.documentElement;
  const grid = document.getElementById('grid');
  const post = document.querySelector('article.post');
  const key = 'soap-vt';
  const ease = 'cubic-bezier(.16,.84,.28,1)';
  const outgoing = [];
  let busy = false;
  let preview;
  let watchdog;
  const connection = navigator.connection;
  const slow = () => connection?.saveData || /2g/.test(connection?.effectiveType || '');
  const canAnimate = () => !reduce.matches && !slow() && !!Element.prototype.animate;

  function readEntry() {
    try {
      const entry = JSON.parse(sessionStorage.getItem(key));
      sessionStorage.removeItem(key);
      if (entry && entry.to === location.pathname + location.search &&
          Date.now() - entry.t < 15000) return entry;
    } catch (_) {}
    return null;
  }

  function remember(dir, target, origin, animate) {
    const data = { t: Date.now(), dir, to: target.pathname + target.search, origin, animate };
    try { sessionStorage.setItem(key, JSON.stringify(data)); } catch (_) {}
  }

  function saveHere(origin) {
    try { history.replaceState({ ...history.state, soapOrigin: origin }, '', location.href); } catch (_) {}
  }

  const entry = readEntry();
  const filters = query(readFilters());
  const from = entry?.origin || history.state?.soapOrigin;
  if (post) {
    if (entry?.origin) saveHere(entry.origin);
    // Only use whitelisted filters, never a supplied return URL.
    document.querySelector('.back').href = 'index.html' + filters + (from ? '' : '#archive');
    if (filters) {
      for (const link of document.querySelectorAll('.rail-link, .pn:not([href^="index.html"])')) {
        link.search = filters;
      }
    }
  }

  function reveal() {
    doc.classList.add('vt-reveal');
    setTimeout(() => doc.classList.remove('vt-in', 'vt-reveal'), 300);
  }

  function returnHome(origin) {
    const card = Array.from(grid.querySelectorAll('.card')).find(c => c.dataset.file === origin?.file);
    if (card && !card.closest('.record').hidden) {
      const details = card.parentElement.querySelector('details');
      if (origin.open && details) details.open = true;
      if (origin.focus) card.focus({ preventScroll: true });
      const y = origin.width === innerWidth && Number.isFinite(origin.y)
        ? origin.y : card.getBoundingClientRect().top + scrollY - document.querySelector('.toolbar').offsetHeight - 20;
      window.scrollTo({ top: y, behavior: 'instant' });
      card.classList.add('is-return');
      setTimeout(() => card.classList.remove('is-return'), 1600);
    } else if (origin || filters) {
      document.getElementById('archive').scrollIntoView({ behavior: 'instant' });
    }
    if (entry?.animate && canAnimate()) {
      let step = 0;
      for (const el of grid.querySelectorAll('.record:not([hidden])')) {
        const r = el.getBoundingClientRect();
        if (r.top > innerHeight + 60 || r.bottom < -80) continue;
        el.animate([{ opacity: 0, transform: 'translateY(16px) scale(.96)' },
                    { opacity: 1, transform: 'none' }],
                   { duration: 330, delay: Math.min(step++, 9) * 22, easing: ease, fill: 'backwards' });
      }
    }
  }

  const backForward = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
  if (grid && (from || filters)) {
    if (from) {
      saveHere(from);
      try { history.scrollRestoration = 'manual'; } catch (_) {}
    }
    window.soap.ready.then(() => {
      // Wait for layout after loading the index, not for the entrance animation.
      requestAnimationFrame(() => {
        if (from || !backForward) returnHome(from);
        if (doc.classList.contains('vt-in')) reveal();
      });
    });
  } else if (doc.classList.contains('vt-in')) {
    reveal();
    if (post && !location.hash && canAnimate()) {
      post.querySelectorAll('.hero-tag,h1,.subtitle,.meta,.intro').forEach((el, i) =>
        el.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
          { duration: 320, delay: i * 32, easing: ease, fill: 'backwards' }));
    }
  }

  function internal(a) {
    return a && a.target !== '_blank' && !a.hasAttribute('download') &&
      a.origin === location.origin && a.pathname !== location.pathname;
  }

  // Start the actual document request while the sheet unfolds. Send no speculative
  // traffic on scroll/hover, to third parties, on metered links or for file:// use.
  function warm(a) {
    if (!internal(a) || !canAnimate() || !/^https?:$/.test(location.protocol)) return;
    if (!a.matches('.card,.more-hit,.back,.pn,.rail-link,.brand')) return;
    const url = a.href.split('#')[0];
    if (preview?.href === url) return;
    if (preview) preview.remove();
    preview = document.createElement('link');
    preview.rel = 'prefetch';
    preview.as = 'document';
    preview.href = url;
    document.head.appendChild(preview);
  }
  document.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      warm(e.target.closest('a[href]'));
    }
  }, { passive: true });

  function scatter(except, rect) {
    let cx = rect.left + rect.width / 2;
    let cy = rect.top + rect.height / 2;
    let vh = window.innerHeight;
    let cards = document.querySelectorAll('#grid .card');

    for (let i = 0; i < cards.length; i++) {
      let c = cards[i];
      if (c === except) continue;
      if (c.classList.contains('is-hidden')) continue;
      let r = c.getBoundingClientRect();
      if (!r.width || r.bottom < -100 || r.top > vh + 100) continue;

      let dx = r.left + r.width / 2 - cx;
      let dy = r.top + r.height / 2 - cy;
      let d = Math.sqrt(dx * dx + dy * dy) || 1;
      let push = 22 + Math.min(52, d / 16);

      outgoing.push(c.animate([
        { transform: 'translate3d(0,0,0) scale(1)', opacity: 1 },
        {
          transform: 'translate3d(' + (dx / d * push).toFixed(1) + 'px,' +
                     (dy / d * push).toFixed(1) + 'px,0) scale(0.86)',
          opacity: 0.18
        }
      ], {
        duration: 270,
        delay: Math.min(60, d / 20),
        easing: 'cubic-bezier(.3,.7,.35,1)',
        fill: 'both'
      }));
    }
  }

  function fadeChrome() {
    let els = document.querySelectorAll('.masthead-inner, .archive-head, .toolbar');
    for (let i = 0; i < els.length; i++) {
      outgoing.push(els[i].animate([{ opacity: 1 }, { opacity: 0.1 }], {
        duration: 230, delay: i * 12, easing: 'ease-out', fill: 'both'
      }));
    }
  }

  function leaveFromCard(card) {
    let rect = card.getBoundingClientRect();
    let vw = window.innerWidth;
    let vh = window.innerHeight;

    let maxW = Math.min(760, vw - Math.max(40, vw * 0.12));
    let s = Math.min(maxW / rect.width, (vh * 0.64) / rect.height, 2.5);
    if (!(s > 0)) s = 1;
    s = Math.max(s, 1.05);

    let top = Math.max(72, Math.min(134, vh * 0.13));
    let tx = (vw - rect.width * s) / 2 - rect.left;
    let ty = top - rect.top;

    let layer = document.createElement('div');
    layer.className = 'vt-layer';
    layer.setAttribute('aria-hidden', 'true');

    let sheet = card.cloneNode(true);
    sheet.classList.remove('reveal', 'flash', 'flipping', 'is-hidden');
    sheet.classList.add('vt-sheet');
    sheet.removeAttribute('href');
    let ripples = sheet.querySelectorAll('.ripple');
    for (let i = 0; i < ripples.length; i++) ripples[i].remove();
    sheet.style.left = rect.left + 'px';
    sheet.style.top = rect.top + 'px';
    sheet.style.width = rect.width + 'px';
    sheet.style.height = rect.height + 'px';
    sheet.style.setProperty('--vt-s', s.toFixed(4));

    layer.appendChild(sheet);
    document.body.appendChild(layer);

    /* 原卡片留位但不可见，避免和克隆重影 */
    card.style.visibility = 'hidden';

    scatter(card, rect);
    fadeChrome();

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        sheet.style.transform =
          'translate3d(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px,0) scale(' + s.toFixed(4) + ')';
      });
    });

    /* 卡片内容先淡出：标签、摘要、日期先走，标题和版本号再留一拍 */
    setTimeout(function () { sheet.classList.add('is-fading'); }, 85);
    setTimeout(function () { sheet.classList.add('is-fading-late'); }, 200);

    /* 纸块铺满整屏 */
    setTimeout(function () {
      layer.classList.add('is-fill');
      sheet.classList.add('is-fill');
      sheet.style.transform =
        'translate3d(' + (-rect.left).toFixed(2) + 'px,' + (-rect.top).toFixed(2) + 'px,0) ' +
        'scale(' + (vw / rect.width).toFixed(4) + ',' + (vh / rect.height).toFixed(4) + ')';
    }, 235);

  }

  function cleanup() {
    busy = false;
    clearTimeout(watchdog);
    document.querySelector('.vt-layer')?.remove();
    for (const motion of outgoing.splice(0)) motion.cancel();
    for (const card of document.querySelectorAll('#grid .card')) card.style.visibility = '';
    doc.classList.remove('vt-in', 'vt-reveal', 'vt-enter-home', 'vt-enter-post');
    document.body.classList.remove('is-leaving');
    preview?.remove();
    preview = null;
  }

  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!internal(a)) return;
    if (busy) { e.preventDefault(); return; }
    const card = grid && a.closest('.record')?.querySelector('.card');
    const back = post && a.matches('.back');
    const animate = canAnimate();
    if (card) {
      const origin = {
        file: card.dataset.file, y: scrollY, width: innerWidth,
        open: !!card.parentElement.querySelector('details[open]'), focus: e.detail === 0
      };
      saveHere(origin);
      remember('post', a, origin, animate);
    } else if (back) {
      remember('home', a, from, animate);
    } else if (post && from && a.matches('.rail-link,.pn:not([href^="index.html"])')) {
      remember('post', a, from, false);
    }
    if (!animate || !a.matches('.card,.more-hit,.back,.brand,.pn,.rail-link')) return;
    warm(a);
    e.preventDefault();
    busy = true;
    const url = a.href;
    let delay = 110;
    try {
      if (card && a === card) {
        leaveFromCard(card);
        delay = 410;
      } else if (back) {
        outgoing.push(post.animate(
          [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-14px) scale(.985)' }],
          { duration: 190, easing: ease, fill: 'both' }));
        delay = 200;
      } else {
        document.body.classList.add('is-leaving');
      }
    } finally {
      setTimeout(() => location.assign(url), delay);
      // A cancelled request or a user pressing Esc must not strand an invisible page.
      watchdog = setTimeout(cleanup, 2400);
    }
  }, true);

  window.addEventListener('pageshow', e => {
    if (e.persisted) cleanup();
  });
})();
