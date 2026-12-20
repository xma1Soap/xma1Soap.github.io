/* Reading controls shared by patch notes and the glossary. */
(function () {
  'use strict';

  const { reduce } = window.soap;
  const bar = document.getElementById('readProgress');
  const topButton = document.getElementById('toTop');
  const doc = document.documentElement;
  let scheduled = false;
  let full = 0;

  function update() {
    scheduled = false;
    const y = Math.max(0, scrollY);
    const value = full > 0 ? Math.min(1, y / full) : 0;
    bar.style.transform = 'scaleX(' + value.toFixed(4) + ')';
    bar.classList.toggle('is-done', value > 0.995);
    topButton.classList.toggle('is-on', y > 520);
    topButton.toggleAttribute('inert', y <= 520);
  }

  function requestUpdate() {
    if (!scheduled) requestAnimationFrame(update);
    scheduled = true;
  }

  function measure() {
    full = Math.max(0, doc.scrollHeight - doc.clientHeight);
    requestUpdate();
  }

  measure();
  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', measure, { passive: true });
  window.addEventListener('pageshow', measure);
  document.addEventListener('load', measure, true);
  document.addEventListener('transitionend', e => {
    if (e.propertyName === 'grid-template-rows') measure();
  });
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(document.body);
  document.fonts?.ready.then(measure);
  topButton.addEventListener('click', () => {
    document.querySelector('.back').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: reduce.matches ? 'instant' : 'smooth' });
  });

  // One set of links at every width. Only the mobile view can be folded.
  const rail = document.getElementById('railMobile');
  if (rail) {
    const toggle = document.getElementById('railToggle');
    const body = document.getElementById('railBody');
    const mobile = matchMedia('(max-width: 1080px)');
    const setOpen = open => {
      rail.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      body.toggleAttribute('inert', mobile.matches && !open);
      measure();
    };
    setOpen(false);
    toggle.addEventListener('click', () => setOpen(!rail.classList.contains('is-open')));
    mobile.addEventListener('change', () => setOpen(false));
    body.addEventListener('click', e => {
      if (mobile.matches && e.target.closest('a.rail-link') && !e.ctrlKey && !e.metaKey) setOpen(false);
    });
    rail.addEventListener('keydown', e => {
      if (mobile.matches && e.key === 'Escape') { setOpen(false); toggle.focus(); }
    });
    const current = rail.querySelector('[aria-current="page"]');
    if (current && !mobile.matches && current.offsetTop > rail.clientHeight - 45) {
      rail.scrollTop = current.offsetTop - rail.clientHeight / 2;
    }
  }

  // Keep the URL out of img.src until an explicit click; stopping releases the animated image.
  for (const box of document.querySelectorAll('.gif')) {
    const button = box.querySelector('.gif-toggle');
    const status = box.querySelector('.gif-status');
    const original = box.querySelector('.gif-original');
    const name = box.dataset.name;
    let image;
    const stop = () => {
      if (image) {
        image.onload = image.onerror = null;
        image.removeAttribute('src');
        image.remove();
        image = null;
      }
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', '播放' + name);
      box.classList.remove('is-playing', 'is-loading');
      status.textContent = '';
    };
    button.addEventListener('click', () => {
      if (image) return stop();
      image = new Image(Number(box.dataset.width), Number(box.dataset.height));
      image.alt = name;
      image.decoding = 'async';
      box.classList.add('is-loading');
      status.textContent = '加载中 · 点击取消';
      button.setAttribute('aria-label', '取消加载' + name);
      image.onload = () => {
        box.classList.remove('is-loading');
        box.classList.add('is-playing');
        button.setAttribute('aria-pressed', 'true');
        button.setAttribute('aria-label', '停止播放' + name);
        status.textContent = '停止播放';
      };
      image.onerror = () => {
        stop();
        status.textContent = '加载失败 · 点击重试';
      };
      // Let the browser paint the first decoded frame while the rest is still streaming.
      button.prepend(image);
      image.src = original.href;
    });
    window.addEventListener('pagehide', stop);
  }
})();
