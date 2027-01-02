
  // ---- 4. Voyage's: the button that switches between the mouse and the controller ----
  // At the right edge of the game, for whichever cursor there is (the app's, a USB mouse's, or the game's own).
  // It tells the interface (shell.html) by the message of section 3, and is told the mode through __gxp.tr.
  var mode = null;
  var ask = function (what) { say('hover', 'voyage:' + what); say('hover', ''); };
  var ICON = {
    pad: '<path d="M7 7h10a5 5 0 0 1 4.9 4l1 5a2.6 2.6 0 0 1-4.6 2L16 15.500H8L5.700 18a2.600 2.600 0 0 1-4.600-2l1-5A5 5 0 0 1 7 7zM8 9.500v4M6 11.500h4M15.500 10.500v.1M17.500 12.500v.1"/>',
    mouse: '<path d="M12 3a6 6 0 0 1 6 6v6a6 6 0 0 1-12 0V9a6 6 0 0 1 6-6zM12 3v7M6 10h12"/>'
  };
  function draw(pad) { if (mode) mode.innerHTML = '<svg viewBox="0 0 24 24">' + (pad ? ICON.mouse : ICON.pad) + '</svg>'; }
  function addButton() {
    if (mode || !document.body) return;
    var host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;right:0;top:50%;z-index:2147483600;transform:translateY(-50%)';
    var root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = '<style>div{width:5vh;height:5vh;padding:.9vh;box-sizing:border-box;border-radius:1.2vh 0 0 1.2vh;background:#141d36;opacity:.35;cursor:pointer}' +
      'div:hover{opacity:1}svg{display:block;width:100%;height:100%;fill:none;stroke:#ffd978;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}</style><div></div>';
    mode = root.querySelector('div');
    // a press on it is not the game's
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'contextmenu'].forEach(function (t) {
      host.addEventListener(t, function (ev) { ev.stopPropagation(); if (t !== 'pointerdown') ev.preventDefault(); });
    });
    var last = -1000;
    host.addEventListener('click', function (ev) {
      ev.stopPropagation(); ev.preventDefault();
      if (performance.now() - last < 400) return;
      last = performance.now();
      ask('pad');
    });
    document.documentElement.appendChild(host);
    draw(0);
    ask('hello');
  }
  function told(text) {
    var m = JSON.parse(text);
    if ('pad' in m) draw(m.pad);
    if (m.key) ['keydown', 'keyup'].forEach(function (t) {
      (document.activeElement || document.body).dispatchEvent(new KeyboardEvent(t, { key: m.key, code: m.key, keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true }));
    });
  }
  if (isTop && /^https?:$/.test(location.protocol)) {
    if (document.body) addButton(); else document.addEventListener('DOMContentLoaded', addButton);
    // the keys a browser would take for itself (F5, Ctrl + W ...) are only the game's here
    window.addEventListener('keydown', function (ev) {
      if (/^F\d+$/.test(ev.key) || ((ev.ctrlKey || ev.altKey) && !/^[acvxz]$/i.test(ev.key))) ev.preventDefault();
    }, true);
  }

