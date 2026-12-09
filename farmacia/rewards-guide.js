'use strict';
/*
 * «Mis recompensas»: catálogo de recompensas desbloqueables + cómo sumar puntos + robot guía.
 * Módulo independiente: usa los datos de GET /portal/puntos que ya carga la vista y los helpers globales
 * de app.js (h, icono, $). Sin librerías externas; sin estilos en línea (CSP): todo el estilo está en app.css.
 * Los umbrales y reglas reflejan PortalExtra.php (servidor): si cambian allí, cambiarlos aquí.
 */
(function () {
  // Niveles (umbral de puntos) e insignias tal y como las calcula el servidor.
  const NIVELES = [[0, 'Primeros pasos'], [50, 'Constante'], [150, 'Comprometido'], [350, 'Experto en tu salud']];
  const INSIGNIAS = [
    { texto: 'Primera toma', icono: 'patch-check', meta: 1, valor: (p) => (p.tomas_a_tiempo > 0 || p.total > 0 ? 1 : 0), unidad: 'toma marcada' },
    { texto: '10 tomas a tiempo', icono: 'clock', meta: 10, valor: (p) => p.tomas_a_tiempo, unidad: 'tomas a tiempo' },
    { texto: 'Racha de 3 días', icono: 'fire', meta: 3, valor: (p) => p.racha_dias, unidad: 'días seguidos' },
    { texto: 'Racha de 7 días', icono: 'trophy', meta: 7, valor: (p) => p.racha_dias, unidad: 'días seguidos' },
    { texto: 'Nivel Comprometido', icono: 'star-fill', meta: 150, valor: (p) => p.total, unidad: 'puntos' },
  ];

  const barra = (pct, clase) => {
    const b = h('div', { class: `progress-bar ${clase}` });
    b.style.width = `${Math.max(0, Math.min(100, pct))}%`;   // CSSOM: compatible con la CSP
    return h('div', { class: 'progress rg-barra', role: 'progressbar', 'aria-valuenow': String(Math.round(pct)), 'aria-valuemin': '0', 'aria-valuemax': '100' }, b);
  };

  /** Una tarjeta del catálogo: conseguida, siguiente (con lo que falta) o bloqueada. */
  function tarjeta({ titulo, icono: ic, estado, actual, meta, unidad, detalle }) {
    const pct = meta ? (100 * Math.min(actual, meta)) / meta : 100;
    const faltan = Math.max(0, meta - actual);
    const texto = estado === 'hecha' ? 'Conseguida' : `Te faltan ${faltan} ${unidad}`;
    return h('li', { class: `rg-item rg-${estado}` },
      h('span', { class: 'rg-icono', 'aria-hidden': 'true' }, icono(estado === 'bloqueada' ? 'lock-fill' : ic)),
      h('div', { class: 'rg-cuerpo' },
        h('div', { class: 'rg-titulo' }, titulo,
          h('span', { class: `rg-estado rg-estado-${estado}` }, estado === 'hecha' ? 'conseguida' : estado === 'siguiente' ? 'la siguiente' : 'más adelante')),
        detalle ? h('div', { class: 'rg-detalle' }, detalle) : null,
        barra(pct, estado === 'hecha' ? 'bg-success' : estado === 'siguiente' ? 'bg-warning' : 'bg-secondary'),
        h('div', { class: 'rg-falta' }, texto)));
  }

  /** Catálogo: niveles e insignias, en orden, marcando la primera pendiente de cada grupo como «la siguiente». */
  function catalogo(p) {
    const niveles = NIVELES.map(([umbral, nombre], i) => ({ titulo: `Nivel ${i + 1} · ${nombre}`, icono: 'bar-chart-steps',
      actual: p.total, meta: umbral, unidad: 'puntos', detalle: umbral ? `Desde ${umbral} puntos` : 'Al empezar' }));
    const insignias = INSIGNIAS.map((b) => ({ titulo: b.texto, icono: b.icono, actual: b.valor(p), meta: b.meta, unidad: b.unidad,
      ganada: p.insignias.some((x) => x.texto === b.texto) }));
    const marcar = (lista, hecho) => { let siguiente = false;
      return lista.map((x) => { const ok = hecho(x); const estado = ok ? 'hecha' : (siguiente ? 'bloqueada' : 'siguiente'); if (!ok) siguiente = true; return { ...x, estado }; }); };
    const nv = marcar(niveles, (x) => x.actual >= x.meta);
    const ins = marcar(insignias, (x) => x.ganada || x.actual >= x.meta);
    return h('section', { class: 'card card-body shadow-sm mb-4', id: 'rg-catalogo', 'aria-labelledby': 'rg-cat-titulo' },
      h('h2', { class: 'h5 mb-3', id: 'rg-cat-titulo' }, icono('gift'), ' Lo que puedes conseguir'),
      h('div', { class: 'row g-3' },
        h('div', { class: 'col-lg-6' }, h('h3', { class: 'rg-subtitulo' }, 'Niveles'), h('ul', { class: 'rg-lista' }, nv.map(tarjeta))),
        h('div', { class: 'col-lg-6' }, h('h3', { class: 'rg-subtitulo' }, 'Insignias'), h('ul', { class: 'rg-lista' }, ins.map(tarjeta)))));
  }

  // ---------------------------------------------------------------- puntos solidarios (simulación, solo interfaz)
  // Se desbloquean en el nivel 2 «Constante» (50 puntos). Cada nivel alcanzado desde ahí es un hito: el HOSPITAL
  // aportaría 1 € simbólico a la asociación elegida. Nunca paga el paciente. No hay API, pagos ni donaciones reales:
  // las asociaciones son ficticias y la elección se guarda solo en este navegador (datos sintéticos de demostración).
  const NIVEL_SOLIDARIO = 2;
  const EUROS_POR_HITO = 1;
  const ASOCIACIONES = [
    { id: 'renales', nombre: 'Asociación de Pacientes Renales Les Corts', icono: 'droplet-half', txt: 'Acompaña a personas en diálisis y a sus familias.' },
    { id: 'corazon', nombre: 'Fundación Corazón y Vida', icono: 'heart-pulse', txt: 'Rehabilitación cardiaca y prevención tras un infarto.' },
    { id: 'respira', nombre: 'Asociación Respira', icono: 'lungs', txt: 'Apoyo a personas con asma y EPOC.' },
    { id: 'diabetes', nombre: 'Red de Apoyo a Familias con Diabetes', icono: 'people', txt: 'Educación y acompañamiento en el día a día con diabetes.' },
    { id: 'infancia', nombre: 'Fundación Infancia Hospitalaria', icono: 'balloon-heart', txt: 'Actividades para niños y niñas ingresados.' },
  ];
  // S es el estado global de app.js (const de script, no propiedad de window).
  const claveSolidaria = () => `farm_solidario_${(typeof S !== 'undefined' && S?.yo?.paciente?.id_paciente) || 'demo'}`;
  const leerAsociacion = () => { try { return localStorage.getItem(claveSolidaria()); } catch { return null; } };
  const guardarAsociacion = (id) => { try { localStorage.setItem(claveSolidaria(), id); return true; } catch { return false; } };
  const hitosSolidarios = (p) => Math.max(0, (Number(p.nivel) || 1) - NIVEL_SOLIDARIO + 1);

  function solidario(p) {
    const umbral = NIVELES[NIVEL_SOLIDARIO - 1][0];
    const desbloqueado = (Number(p.nivel) || 1) >= NIVEL_SOLIDARIO;
    const aviso = h('p', { class: 'rg-solidario-aviso small mb-0' }, icono('info-circle'),
      ' Simulación académica con datos sintéticos: las asociaciones son ficticias y no se hace ninguna donación ni ningún pago real.');
    const seccion = (...hijos) => h('section', { class: 'card card-body shadow-sm mb-4 rg-solidario', id: 'rg-solidario', 'aria-labelledby': 'rg-sol-titulo' },
      h('h2', { class: 'h5 mb-2', id: 'rg-sol-titulo' }, icono('heart'), ' Puntos solidarios'), ...hijos, aviso);
    const quien = h('p', { class: 'mb-3' }, 'Por cada nivel que alcances desde «', NIVELES[NIVEL_SOLIDARIO - 1][1], '», ',
      h('strong', {}, `el hospital aporta una donación simbólica de ${EUROS_POR_HITO} €`), ' a la asociación de pacientes que elijas. ',
      h('strong', {}, 'Tú no pagas nada:'), ' lo financia el hospital, nunca el paciente.');

    if (!desbloqueado) {
      return seccion(quien, h('ul', { class: 'rg-lista' }, tarjeta({ titulo: `Se desbloquea en el nivel ${NIVEL_SOLIDARIO} · ${NIVELES[NIVEL_SOLIDARIO - 1][1]}`,
        icono: 'heart', estado: 'siguiente', actual: p.total, meta: umbral, unidad: 'puntos', detalle: `Desde ${umbral} puntos` })));
    }

    const hitos = hitosSolidarios(p);
    const resumen = h('div', { class: 'rg-solidario-resumen mb-3', 'aria-live': 'polite' });
    const pintarResumen = () => {
      const a = ASOCIACIONES.find((x) => x.id === leerAsociacion());
      resumen.replaceChildren(
        h('div', { class: 'rg-solidario-cifra' }, `${hitos * EUROS_POR_HITO} €`),
        h('div', {}, h('div', { class: 'fw-semibold' }, `${hitos} hito(s) alcanzado(s) × ${EUROS_POR_HITO} € simbólico que aporta el hospital`),
          h('div', { class: 'small' }, a ? ['Destino elegido: ', h('strong', {}, a.nombre)] : [icono('arrow-down'), ' Elige abajo la asociación que quieres apoyar.'])));
    };
    const elegida = leerAsociacion();
    const opciones = ASOCIACIONES.map((a) => {
      const id = `rg-asoc-${a.id}`;
      const radio = h('input', { class: 'form-check-input', type: 'radio', name: 'rg-asociacion', id, value: a.id, checked: a.id === elegida });
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        const ok = guardarAsociacion(a.id);
        pintarResumen();
        if (typeof toast === 'function') toast(ok ? `Asociación elegida: ${a.nombre}` : 'No se ha podido guardar la elección en este navegador.', ok ? 'success' : 'warning');
      });
      return h('div', { class: 'form-check rg-asociacion' }, radio,
        h('label', { class: 'form-check-label', for: id }, h('span', { class: 'fw-semibold' }, icono(a.icono), ' ', a.nombre),
          h('span', { class: 'd-block small text-body-secondary' }, a.txt)));
    });
    pintarResumen();
    return seccion(quien, resumen,
      h('fieldset', {}, h('legend', { class: 'rg-subtitulo' }, 'Asociación que quieres apoyar (puedes cambiarla cuando quieras)'), ...opciones));
  }

  /** Cómo sumar puntos y racha: las reglas reales del servidor, en tres líneas. */
  function comoSumar() {
    const fila = (ic, pts, txt) => h('li', {}, h('span', { class: 'rg-pts' }, icono(ic), ' ', pts), h('span', {}, txt));
    return h('section', { class: 'card card-body shadow-sm mb-4', id: 'rg-como', 'aria-labelledby': 'rg-como-titulo' },
      h('h2', { class: 'h6 mb-2', id: 'rg-como-titulo' }, icono('lightbulb'), ' Cómo sumar puntos'),
      h('ul', { class: 'rg-reglas' },
        fila('clock', '+10', 'Marca la toma en «Mi calendario» a su hora (hasta 1 hora antes o después).'),
        fila('calendar-check', '+5', 'Si la marcas más tarde, pero el mismo día.'),
        fila('hourglass', '+2', 'Si la marcas otro día.'),
        fila('fire', 'Racha', 'Cada día seguido con al menos una toma marcada suma 1 día a tu racha.')));
  }

  // ---------------------------------------------------------------- robot guía

  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };

  /** Robot farmacéutico en SVG (formas simples; las animaciones son clases de app.css). */
  function dibujoRobot() {
    const s = sv('svg', { viewBox: '0 0 120 140', class: 'rg-robot-svg', 'aria-hidden': 'true' });
    s.append(sv('line', { x1: 60, y1: 14, x2: 60, y2: 28, stroke: '#2b2d42', 'stroke-width': 4 }));
    s.append(sv('circle', { cx: 60, cy: 11, r: 7, fill: '#f0a202', class: 'rg-antena' }));
    s.append(sv('rect', { x: 22, y: 28, width: 76, height: 56, rx: 18, fill: '#e3f2f0', stroke: '#2b2d42', 'stroke-width': 4 }));
    s.append(sv('rect', { x: 32, y: 40, width: 56, height: 30, rx: 12, fill: '#14213d' }));
    const ojos = sv('g', { class: 'rg-ojos' });
    ojos.append(sv('circle', { cx: 48, cy: 55, r: 6, fill: '#4cc9f0' }), sv('circle', { cx: 72, cy: 55, r: 6, fill: '#4cc9f0' }));
    s.append(ojos);
    s.append(sv('path', { d: 'M50 64 Q60 70 70 64', stroke: '#4cc9f0', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }));
    s.append(sv('rect', { x: 30, y: 88, width: 60, height: 40, rx: 12, fill: '#0b7f77', stroke: '#2b2d42', 'stroke-width': 4 }));
    // cruz de farmacia en el pecho
    s.append(sv('rect', { x: 55, y: 96, width: 10, height: 24, rx: 2, fill: '#fff' }), sv('rect', { x: 48, y: 103, width: 24, height: 10, rx: 2, fill: '#fff' }));
    s.append(sv('rect', { x: 10, y: 92, width: 16, height: 30, rx: 8, fill: '#e3f2f0', stroke: '#2b2d42', 'stroke-width': 4 }));
    // Brazo derecho con mano que señala: gira alrededor del hombro (102, 94) hacia el elemento objetivo.
    const mano = sv('g', { class: 'rg-mano', transform: `translate(${HOMBRO.x} ${HOMBRO.y}) rotate(0)` });
    mano.append(sv('rect', { x: -8, y: -2, width: 16, height: 30, rx: 8, fill: '#e3f2f0', stroke: '#2b2d42', 'stroke-width': 4 }));
    mano.append(sv('circle', { cx: 0, cy: 32, r: 8, fill: '#f8d9b0', stroke: '#2b2d42', 'stroke-width': 3 }));
    mano.append(sv('rect', { x: -3, y: 34, width: 6, height: 16, rx: 3, fill: '#f8d9b0', stroke: '#2b2d42', 'stroke-width': 2.5 }));   // dedo índice
    s.append(mano);
    return s;
  }
  const HOMBRO = { x: 102, y: 94 };   // en coordenadas del viewBox (120 × 140)

  /** Paradas del recorrido: qué elemento señala y qué dice (con los datos reales del paciente). */
  function paradas(p) {
    const sig = p.siguiente_nivel;
    const pend = INSIGNIAS.find((b) => !p.insignias.some((x) => x.texto === b.texto));
    return [
      { sel: '#rg-kpis', txt: `¡Hola! Llevas ${p.total} puntos. Cada toma que marcas a tiempo suma 10.` },
      { sel: '#rg-nivel', txt: sig ? `Estás en «${p.nombre_nivel}». Con ${sig.faltan} puntos más llegas a «${sig.nombre}».` : `¡Has llegado al nivel máximo, «${p.nombre_nivel}»!` },
      { sel: '#rg-insignias', txt: p.insignias.length ? `Ya tienes ${p.insignias.length} insignia(s). ${pend ? `La próxima: «${pend.texto}».` : '¡Las tienes todas!'}` : 'Tu primera insignia llega al marcar tu primera toma.' },
      { sel: '#rg-catalogo', txt: 'Aquí ves todo lo que puedes conseguir y cuánto te falta para cada cosa.' },
      { sel: '#rg-solidario', txt: (Number(p.nivel) || 1) >= NIVEL_SOLIDARIO
        ? `Con tus ${hitosSolidarios(p)} hito(s), el hospital aporta ${hitosSolidarios(p) * EUROS_POR_HITO} € simbólicos a la asociación que elijas. Tú no pagas nada.`
        : `Al llegar a «${NIVELES[NIVEL_SOLIDARIO - 1][1]}» desbloqueas los puntos solidarios: el hospital dona por ti, sin coste para ti.` },
      { sel: '#rg-como', txt: p.racha_dias ? `Llevas ${p.racha_dias} día(s) de racha. Marca al menos una toma cada día para no perderla.` : 'Marca hoy una toma en «Mi calendario» para empezar tu racha.' },
      { sel: null, txt: 'Recuerda: los puntos no cambian tu tratamiento. Si tienes dudas sobre tu medicación, pregunta a tu farmacéutico.' },
    ];
  }

  function montarRobot(p) {
    // Si la vista se vuelve a pintar, se desmonta el robot anterior (elementos y escuchas) antes de crear otro.
    if (typeof window.desmontarRobotGuia === 'function') window.desmontarRobotGuia();
    document.querySelectorAll('.rg-robot, .rg-anillo, .rg-abrir').forEach((e) => e.remove());
    const pasos = paradas(p);
    const sinMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    let i = -1;
    let objetivo = null;        // elemento al que se refiere el consejo actual
    let marco = 0;              // requestAnimationFrame pendiente
    let tAnillo = 0;
    const bocadillo = h('div', { class: 'rg-bocadillo', role: 'status', 'aria-live': 'polite' }, 'Pulsa el robot y te enseño tus recompensas.');
    const siguiente = h('button', { type: 'button', class: 'btn btn-sm btn-success' }, 'Siguiente consejo');
    const caja = h('div', { class: 'rg-dialogo' }, bocadillo, h('div', { class: 'd-flex gap-2 mt-2' }, siguiente));
    const cuerpo = h('button', { type: 'button', class: 'rg-robot-cuerpo', 'aria-label': 'Robot guía: siguiente consejo' }, dibujoRobot());
    const cerrar = h('button', { type: 'button', class: 'btn btn-sm btn-light rg-cerrar', 'aria-label': 'Ocultar el robot guía' }, icono('x-lg'));
    const robot = h('div', { class: 'rg-robot rg-esquina', 'aria-label': 'Robot guía de recompensas' }, caja, cuerpo, cerrar);
    const abrir = h('button', { type: 'button', class: 'btn btn-sm btn-light border shadow-sm rg-abrir d-none', 'aria-label': 'Volver a llamar al robot guía' },
      icono('robot'), ' Guía');
    // Anillo de resalte: capa fija ENCIMA del elemento (no toca su layout); se atenúa a los pocos segundos.
    const anillo = h('div', { class: 'rg-anillo d-none', 'aria-hidden': 'true' });
    const svgMano = () => cuerpo.querySelector('.rg-mano');

    /** El elemento cuenta como visible si se dibuja (no display:none / hidden) y tiene tamaño. */
    const visible = (el) => !!el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0;

    /** Coloca robot, anillo y mano según la posición ACTUAL del objetivo (se llama también al hacer scroll o redimensionar). */
    const colocar = () => {
      marco = 0;
      if (robot.classList.contains('d-none')) return;
      if (!objetivo || !visible(objetivo)) {
        robot.classList.add('rg-esquina'); robot.style.left = ''; robot.style.top = '';
        anillo.classList.add('d-none'); apuntar(null); return;
      }
      const r = objetivo.getBoundingClientRect();
      const m = 8;   // separación del anillo
      anillo.style.left = `${r.left - m}px`; anillo.style.top = `${r.top - m}px`;
      anillo.style.width = `${r.width + 2 * m}px`; anillo.style.height = `${r.height + 2 * m}px`;
      anillo.classList.remove('d-none');
      // Robot junto al objetivo: debajo si cabe; si no, encima; alineado a su borde derecho y siempre dentro de la ventana.
      robot.classList.remove('rg-esquina');
      const w = robot.offsetWidth, hh = robot.offsetHeight, vw = innerWidth, vh = innerHeight, g = 14;
      let top = r.bottom + g;
      if (top + hh > vh - 8) top = r.top - hh - g;
      if (top < 8) top = Math.min(vh - hh - 8, Math.max(8, r.top + r.height / 2 - hh / 2));   // ni arriba ni abajo: a la altura del centro
      const left = Math.min(vw - w - 8, Math.max(8, r.right - w));
      robot.style.left = `${Math.round(left)}px`; robot.style.top = `${Math.round(top)}px`;
      apuntar(r);
    };
    const programar = () => { if (!marco) marco = requestAnimationFrame(colocar); };

    /** Gira el brazo para que el dedo apunte al centro del objetivo (posición final del robot, no la de la animación). */
    function apuntar(r) {
      const g = svgMano();
      if (!g) return;
      if (!r) { g.setAttribute('transform', `translate(${HOMBRO.x} ${HOMBRO.y}) rotate(0)`); return; }
      const svg = cuerpo.querySelector('svg').getBoundingClientRect();
      const esc = svg.width / 120;
      const dx = (parseFloat(robot.style.left) || 0) - robot.getBoundingClientRect().left;   // corrige si aún se está desplazando
      const dy = (parseFloat(robot.style.top) || 0) - robot.getBoundingClientRect().top;
      const hx = svg.left + dx + HOMBRO.x * esc, hy = svg.top + dy + HOMBRO.y * esc;
      const tx = Math.min(Math.max(r.left, hx), r.right), ty = Math.min(Math.max(r.top, hy), r.bottom);   // punto del objetivo más cercano
      // Si el robot está encima de un elemento muy alto (el hombro cae dentro), señala hacia abajo, al propio elemento.
      const ang = (tx === hx && ty === hy) ? 0 : Math.atan2(ty - hy, tx - hx) * 180 / Math.PI - 90;   // el brazo dibujado apunta hacia abajo (90°)
      g.setAttribute('transform', `translate(${HOMBRO.x} ${HOMBRO.y}) rotate(${Math.round(ang)})`);
    }

    /** Si el objetivo está dentro de algo plegado (<details>), lo abre; nunca pulsa botones por el paciente. */
    const mostrar = (el) => { const d = el.closest('details:not([open])'); if (d) d.open = true; };

    const avanzar = () => {
      i = (i + 1) % pasos.length;
      const paso = pasos[i];
      const el = paso.sel ? document.querySelector(paso.sel) : null;
      objetivo = el;
      if (el) mostrar(el);
      if (paso.sel && !visible(el)) {
        bocadillo.textContent = `${paso.txt} (Ahora no se ve en pantalla.)`;
      } else {
        bocadillo.textContent = paso.txt;
      }
      robot.classList.remove('rg-salta'); void robot.offsetWidth; robot.classList.add('rg-salta');
      clearTimeout(tAnillo);
      anillo.classList.remove('rg-anillo-tenue'); void anillo.offsetWidth;
      tAnillo = setTimeout(() => anillo.classList.add('rg-anillo-tenue'), 3500);
      if (visible(el)) {
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) {
          el.scrollIntoView({ behavior: sinMovimiento() ? 'auto' : 'smooth', block: 'nearest' });
        }
        // Un botón o enlace se enfoca (para teclado y lectores de pantalla) sin volver a desplazar la página.
        if (el.matches('button, a[href], input, select, textarea')) el.focus({ preventScroll: true });
      }
      colocar();
      setTimeout(programar, 450);   // tras el desplazamiento suave, se recoloca con la posición definitiva
    };
    const ocultar = (si) => {
      robot.classList.toggle('d-none', si); abrir.classList.toggle('d-none', !si);
      if (si) { anillo.classList.add('d-none'); objetivo = null; } else { programar(); }
    };
    cuerpo.addEventListener('click', avanzar);
    siguiente.addEventListener('click', avanzar);
    cerrar.addEventListener('click', () => { ocultar(true); abrir.focus(); });
    abrir.addEventListener('click', () => { ocultar(false); cuerpo.focus(); });
    window.addEventListener('scroll', programar, { passive: true, capture: true });
    window.addEventListener('resize', programar, { passive: true });
    // El robot solo vive en esta pantalla: al cambiar de pantalla se retira con su anillo y sus escuchas.
    const desmontar = () => {
      robot.remove(); abrir.remove(); anillo.remove(); clearTimeout(tAnillo); if (marco) cancelAnimationFrame(marco);
      window.removeEventListener('scroll', programar, { capture: true }); window.removeEventListener('resize', programar);
      window.removeEventListener('hashchange', salir);
      if (window.desmontarRobotGuia === desmontar) window.desmontarRobotGuia = null;
    };
    const salir = () => { if (!location.hash.includes('mis-recompensas')) desmontar(); };
    window.desmontarRobotGuia = desmontar;
    window.addEventListener('hashchange', salir);
    document.body.append(anillo, robot, abrir);
    // Siempre aparece desplegado al entrar en «Mis recompensas»; si el paciente lo cierra, queda cerrado solo
    // hasta que sale de la pantalla (no se recuerda entre visitas). Se borra la marca que guardaban versiones anteriores.
    try { localStorage.removeItem('farm_robot_oculto'); } catch { /* sin almacenamiento */ }
    ocultar(false);
  }

  /**
   * Punto de entrada que llama vistaRecompensas(): añade catálogo y «cómo sumar» al final de la vista
   * y monta el robot. Espera ids en los bloques existentes: #rg-kpis, #rg-nivel, #rg-insignias.
   */
  window.montarGuiaRecompensas = function (p, contenedor) {
    contenedor.append(catalogo(p), solidario(p), comoSumar());
    montarRobot(p);
  };
})();
