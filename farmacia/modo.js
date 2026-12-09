/* modo.js · Selector de modo claro / oscuro (Bootstrap 5.3: atributo data-bs-theme en <html>).
   - Se carga en <head> (sin defer) para aplicar el modo ANTES de pintar: así no hay destello blanco.
   - Preferencia guardada en este navegador (localStorage 'farm_modo'); si no hay, la del sistema.
   - El botón (sol / luna) va fijo arriba a la derecha, junto al selector de idioma. */
(function () {
  'use strict';
  var CLAVE = 'farm_modo';
  var raiz = document.documentElement;

  function guardado() { try { return localStorage.getItem(CLAVE); } catch (e) { return null; } }
  function sistema() { return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
  function actual() { return raiz.getAttribute('data-bs-theme') === 'dark' ? 'dark' : 'light'; }

  function aplicar(modo) {
    raiz.setAttribute('data-bs-theme', modo);
    var b = document.getElementById('selector-modo');
    if (!b) return;
    var oscuro = modo === 'dark';
    var t = oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
    b.setAttribute('aria-label', t); b.title = t;
    b.setAttribute('aria-pressed', String(oscuro));
    b.firstChild.className = 'bi ' + (oscuro ? 'bi-sun-fill' : 'bi-moon-stars-fill');
  }

  aplicar(guardado() || sistema());

  // Si el usuario no ha elegido, sigue los cambios del sistema.
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var seguir = function () { if (!guardado()) aplicar(sistema()); };
    if (mq.addEventListener) mq.addEventListener('change', seguir); else if (mq.addListener) mq.addListener(seguir);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var b = document.createElement('button');
    b.type = 'button';
    b.id = 'selector-modo';
    b.className = 'btn btn-sm btn-light border shadow-sm selector-modo';
    var ic = document.createElement('i'); ic.setAttribute('aria-hidden', 'true');
    b.appendChild(ic);
    b.addEventListener('click', function () {
      var nuevo = actual() === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(CLAVE, nuevo); } catch (e) { /* sin almacenamiento: solo esta visita */ }
      aplicar(nuevo);
    });
    document.body.appendChild(b);
    aplicar(actual());
  });
})();
