/* ==========================================================================
   xma1Soap · 交互反馈
   点击涟漪：pointerdown 时在被点元素内插入一个扩散圆
   动效只有 transform / opacity，且尊重 prefers-reduced-motion。
   ========================================================================== */
(function () {
  'use strict';

  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var HOSTS = [
    '.chip', '.sort-btn', '.theme-btn', '.back', '.pn', '.card',
    '.empty-reset', '.about-links a', '.search-clear', '.to-top',
    '.rail-link', '.rail-toggle'
  ].join(',');

  /* ---------------- 点击涟漪 ---------------- */
  document.addEventListener('pointerdown', function (e) {
    if (mqReduce.matches) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    var el = e.target && e.target.closest ? e.target.closest(HOSTS) : null;
    if (!el) return;

    var rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    var d = Math.max(rect.width, rect.height) * 1.15;
    var span = document.createElement('span');
    span.className = 'ripple';
    span.style.width = d + 'px';
    span.style.height = d + 'px';
    span.style.left = (e.clientX - rect.left - d / 2) + 'px';
    span.style.top = (e.clientY - rect.top - d / 2) + 'px';

    el.appendChild(span);

    var kill = function () {
      if (span.parentNode) span.parentNode.removeChild(span);
    };
    span.addEventListener('animationend', kill);
    setTimeout(kill, 900);
  }, { passive: true });

})();
