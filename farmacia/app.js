'use strict';
/*
 * Web del módulo B · Farmacia — una sola aplicación, cuatro perfiles:
 *   Operativo (técnico) · Clínico (farmacéutico) · Gestión clínica · Administración económica.
 * - Acceso con usuario y contraseña; la sesión la gestiona el servidor (cookie HttpOnly + token CSRF).
 * - La barra lateral se construye con las operaciones que el servidor dice que tienes (misma tabla de permisos).
 * - Sin lógica clínica en el navegador: alergias, función renal y dosis las decide el servidor.
 * - Nunca se inserta HTML con datos: todo se crea con createElement/textContent (sin XSS).
 */

// Con URLs amigables (.htaccess + mod_rewrite) la API está en …/api/public/v1; si el servidor no las tiene,
// api() pasa sola a …/api/public/index.php/v1, que funciona en cualquier Apache.
let API = window.FARM_API || '../api/public/v1';
const S = { yo: null, csrf: null, dicc: null, meds: null, paciente: '', dosis: null };

// Rutas internas como #inicio, #validacion… (sin barra ni parámetros en el hash).
const rutaActual = () => '/' + location.hash.replace(/^#\/?/, '').split(/[?&]/)[0];
const ir = (ruta) => { location.hash = '#' + ruta.replace(/^\//, ''); };

// ---------------------------------------------------------------- utilidades DOM

function h(tag, attrs, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const x of hijos.flat(Infinity)) {
    if (x === null || x === undefined || x === false) continue;
    el.append(x instanceof Node ? x : document.createTextNode(String(x)));
  }
  return el;
}
const $ = (sel, raiz = document) => raiz.querySelector(sel);
const icono = (n) => h('i', { class: `bi bi-${n}`, 'aria-hidden': 'true' });

// Avatar sintético: una caricatura simple y SIEMPRE la misma para un paciente (a partir de su id).
// Nunca es una foto real (el proyecto lo prohíbe): son formas y colores elegidos con el id.
function _hash(s) { let h = 2166136261; s = String(s || '?'); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function svgEl(tag, attrs) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v)); return e; }
function avatar(seed, size = 40) {
  const h = _hash(seed), pick = (arr, shift) => arr[(h >>> shift) % arr.length];
  const piel = pick(['#f8d9b0', '#f1c27d', '#e0ac69', '#c68642', '#8d5524'], 0);
  const pelo = pick(['#2b2b2b', '#5a3825', '#a55728', '#9b9b9b', '#d9a441', '#6d4c9f'], 5);
  const fondo = pick(['#cfe8e0', '#d6e4f0', '#f6e2d4', '#e7def2', '#dcefe0'], 9);
  const svg = svgEl('svg', { width: size, height: size, viewBox: '0 0 64 64', class: 'avatar-paciente', 'aria-hidden': 'true' });
  svg.append(svgEl('circle', { cx: 32, cy: 32, r: 32, fill: fondo }));
  svg.append(svgEl('rect', { x: 27, y: 42, width: 10, height: 10, rx: 3, fill: piel }));     // cuello
  svg.append(svgEl('circle', { cx: 32, cy: 30, r: 15, fill: piel }));                          // cara
  const peinado = (h >>> 13) % 4;
  if (peinado === 0) svg.append(svgEl('path', { d: 'M17 30 a15 15 0 0 1 30 0 q0 -11 -15 -11 q-15 0 -15 11 z', fill: pelo }));
  else if (peinado === 1) svg.append(svgEl('path', { d: 'M17 29 q0 -14 15 -14 q15 0 15 14 q-4 -6 -15 -6 q-11 0 -15 6 z', fill: pelo }));
  else if (peinado === 2) svg.append(svgEl('path', { d: 'M16 32 q-2 -17 16 -17 q18 0 16 17 q-3 -2 -3 -8 q-6 3 -13 3 q-7 0 -13 -3 q0 6 -3 8 z', fill: pelo }));
  // peinado 3 = sin pelo (calvo), no dibuja nada arriba
  svg.append(svgEl('circle', { cx: 26, cy: 30, r: 2, fill: '#3a3a3a' }));                       // ojos
  svg.append(svgEl('circle', { cx: 38, cy: 30, r: 2, fill: '#3a3a3a' }));
  svg.append(svgEl('path', { d: 'M27 37 q5 4 10 0', stroke: '#b5654a', fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round' }));  // boca
  if ((h >>> 18) % 3 === 0) {                                                                    // gafas (a veces)
    for (const cx of [26, 38]) svg.append(svgEl('circle', { cx, cy: 30, r: 4, fill: 'none', stroke: '#555', 'stroke-width': 1.3 }));
    svg.append(svgEl('line', { x1: 30, y1: 30, x2: 34, y2: 30, stroke: '#555', 'stroke-width': 1.3 }));
  }
  return svg;
}
const vista = () => $('#vista');

function fechaHora(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
}
const euros = (n) => Number(n ?? 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
const num = (n) => (n === null || n === undefined || n === '') ? '—' : Number(n).toLocaleString('es-ES', { maximumFractionDigits: 2 });

// ---------------------------------------------------------------- API

async function api(metodo, ruta, cuerpo) {
  const cab = { Accept: 'application/json' };
  const esForm = typeof FormData !== 'undefined' && cuerpo instanceof FormData;   // subida de imágenes
  if (cuerpo !== undefined && !esForm) cab['Content-Type'] = 'application/json';
  if (metodo !== 'GET' && S.csrf) cab['X-CSRF-Token'] = S.csrf;
  if (S.fondo) cab['X-Background'] = '1';   // refresco automático: no alarga la sesión ni llena la auditoría
  const r = await fetch(API + ruta, {
    method: metodo, headers: cab, credentials: 'same-origin',
    body: cuerpo === undefined ? undefined : (esForm ? cuerpo : JSON.stringify(cuerpo)),
  });
  let j = null;
  try { j = await r.json(); } catch { /* respuesta sin JSON */ }
  if (!j && r.status === 404 && /\/api\/public\/v1$/.test(API)) {   // sin mod_rewrite: reintento por index.php
    API = API.replace(/\/v1$/, '/index.php/v1');
    return api(metodo, ruta, cuerpo);
  }
  if (!r.ok) {
    const e = new Error(j?.error?.mensaje || `Error HTTP ${r.status}`);
    Object.assign(e, { estado: r.status, codigo: j?.error?.codigo || 'HTTP', detalles: j?.error?.detalles });
    if (r.status === 401 && ruta !== '/sesion' && ruta !== '/portal/sesion' && ruta !== '/portal/sesion/qr') { cerrarLocal(); ir('/entrar'); }
    throw e;
  }
  return j.data;
}

// ---------------------------------------------------------------- mensajes y modales

function cajaError(e) {
  const det = e.detalles && typeof e.detalles === 'object'
    ? h('ul', { class: 'mb-0 mt-1 small' }, Object.entries(e.detalles).map(([k, v]) =>
        h('li', {}, h('span', { class: 'mono' }, k), ': ', typeof v === 'string' ? v : JSON.stringify(v))))
    : null;
  return h('div', { class: 'alert alert-danger', role: 'alert' },
    icono('exclamation-octagon'), ' ', h('strong', {}, e.codigo || 'Error'), ' · ', e.message, det);
}
function mostrarError(e, destino = $('#mensajes')) {
  destino.replaceChildren(cajaError(e));
  destino.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function limpiarMensajes() { $('#mensajes').replaceChildren(); }
function toast(texto, tipo = 'success') {
  const t = h('div', { class: `toast align-items-center text-bg-${tipo} border-0`, role: 'status' },
    h('div', { class: 'd-flex' }, h('div', { class: 'toast-body' }, texto),
      h('button', { type: 'button', class: 'btn-close btn-close-white me-2 m-auto', 'data-bs-dismiss': 'toast', 'aria-label': 'Cerrar' })));
  $('#toasts').append(t);
  const bt = new bootstrap.Toast(t, { delay: 3500 });
  t.addEventListener('hidden.bs.toast', () => t.remove());
  bt.show();
}

/** Modal genérico. valido() habilita el botón; alConfirmar puede lanzar y el error se ve dentro. */
function modal({ titulo, cuerpo, boton = 'Confirmar', peligro = false, grande = false, valido = () => true, alConfirmar }) {
  const errores = h('div');
  const btn = h('button', { type: 'button', class: `btn ${peligro ? 'btn-danger' : 'btn-primary'}` }, boton);
  const el = h('div', { class: 'modal fade', tabindex: '-1', 'aria-hidden': 'true' },
    h('div', { class: `modal-dialog modal-dialog-centered${grande ? ' modal-lg modal-dialog-scrollable' : ''}` },
      h('div', { class: 'modal-content' },
        h('div', { class: 'modal-header' }, h('h5', { class: 'modal-title' }, titulo),
          h('button', { type: 'button', class: 'btn-close', 'data-bs-dismiss': 'modal', 'aria-label': 'Cerrar' })),
        h('div', { class: 'modal-body' }, cuerpo, errores),
        h('div', { class: 'modal-footer' },
          h('button', { type: 'button', class: 'btn btn-outline-secondary', 'data-bs-dismiss': 'modal' }, 'Cancelar'), btn))));
  document.body.append(el);
  const m = new bootstrap.Modal(el);
  const actualizar = () => { btn.disabled = !valido(); };
  el.addEventListener('input', actualizar);
  el.addEventListener('change', actualizar);
  el.addEventListener('hidden.bs.modal', () => el.remove());
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try { await alConfirmar(); m.hide(); }
    catch (e) { errores.replaceChildren(cajaError(e)); actualizar(); }
  });
  actualizar();
  m.show();
}

// ---------------------------------------------------------------- componentes

const COLOR_ESTADO = { pendiente: 'warning', validada: 'info', bloqueada: 'danger', dispensada: 'success', suspendida: 'secondary', cancelada: 'dark' };
const badgeEstado = (e) => h('span', { class: `badge text-bg-${COLOR_ESTADO[e] || 'light'}` }, e);
const badgeSev = (s) => h('span', { class: `badge text-bg-${s === 'bloqueo' ? 'danger' : 'warning'}` },
  icono(s === 'bloqueo' ? 'slash-circle' : 'exclamation-triangle'), ' ', s);
const badgeCaducidad = (e) => h('span', { class: `badge text-bg-${{ caducado: 'danger', proxima: 'warning', vigente: 'success' }[e]}` },
  { caducado: 'caducado', proxima: 'caduca pronto', vigente: 'vigente' }[e]);
const NOMBRE_PERFIL = { OPERATIVO: 'Técnico de Farmacia', CLINICO: 'Farmacéutico', GESTION: 'Gestión clínica', ECONOMICO: 'Administración económica' };

function campo(etiqueta, control, ayuda) {
  const id = control.id || (control.id = 'c' + Math.random().toString(36).slice(2, 9));
  return h('div', { class: 'mb-3' }, h('label', { class: 'form-label', for: id }, etiqueta), control,
    ayuda ? h('div', { class: 'form-text' }, ayuda) : null);
}
function select(nombre, opciones, valor) {
  const s = h('select', { class: 'form-select', name: nombre });
  for (const [v, t] of opciones) s.append(h('option', { value: v, selected: String(v) === String(valor) }, t));
  return s;
}
const input = (nombre, attrs = {}) => h('input', { class: 'form-control', name: nombre, ...attrs });

function tabla(columnas, filas, celda, { vacia = 'Sin datos.' } = {}) {
  if (!filas.length) return h('p', { class: 'text-body-secondary' }, vacia);
  return h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-hover tabla-compacta bg-white mb-0' },
    h('thead', {}, h('tr', {}, columnas.map((c) => h('th', {}, c)))),
    h('tbody', {}, filas.map((f) => h('tr', {}, celda(f).map((c) => (c instanceof Node && c.tagName === 'TD') ? c : h('td', {}, c)))))));
}
const tarjeta = (titulo, ...cuerpo) => h('div', { class: 'card h-100 shadow-sm' },
  h('div', { class: 'card-header fw-semibold' }, titulo), h('div', { class: 'card-body' }, cuerpo));
const kpi = (valor, etiqueta, icon, color = 'primary') => h('div', { class: 'col-6 col-xl' },
  h('div', { class: `card kpi kpi-${color} h-100 shadow-sm` }, h('div', { class: 'card-body' },
    h('div', { class: 'kpi-icono mb-2' }, icono(icon)), h('div', { class: 'valor' }, valor), h('div', { class: 'etiqueta' }, etiqueta))));

/** Alergia que bloquea y sigue activa: el cuaderno (caso 3) exige una alerta explícita, no un texto pequeño. */
const esAlergiaBloqueante = (a) => a.tipo === 'alergia' && a.severidad === 'bloqueo' && a.estado === 'activa';

function bannerAlergia(a) {
  return h('li', { class: 'alert alert-danger border-2 border-danger mb-2', role: 'alert' },
    h('div', { class: 'd-flex align-items-center gap-2 fw-bold fs-5 mb-1' }, icono('exclamation-octagon-fill'),
      ' ALERGIA · NO DISPENSAR',
      a.atc_regla ? h('span', { class: 'badge text-bg-danger mono ms-1' }, 'Grupo ATC ', a.atc_regla) : null),
    h('div', { class: 'fw-semibold' }, a.mensaje),
    h('div', { class: 'small mt-2' }, icono('info-circle'),
      ' Lo correcto es rechazarla y prescribir la alternativa. Solo si la decisión clínica es continuar: «Continuar pese a la alergia», con confirmación consciente y justificación.'));
}

/** Caso 7: potasio crítico de C relacionado con fármacos que lo elevan (marca de C o K ≥ 6,5). */
const esPotasioCritico = (a) => a.tipo === 'interaccion_lab' && a.estado === 'activa'
  && (/^VALOR CRÍTICO/.test(a.mensaje || '') || (/hiperpotasemia/i.test(a.mensaje || '') && Number(a.valor_observado) >= 6.5));

function bannerPotasioCritico(a) {
  return h('li', { class: 'alert alert-danger border-2 border-danger mb-2', role: 'alert' },
    h('div', { class: 'd-flex align-items-center gap-2 fw-bold fs-5 mb-1' }, icono('activity'), ' POTASIO CRÍTICO',
      a.valor_observado != null ? h('span', { class: 'badge text-bg-danger ms-1' }, `K ${String(a.valor_observado).replace('.', ',')} mmol/L`) : null),
    h('div', { class: 'fw-semibold' }, a.mensaje));
}

function listaAlertas(alertas) {
  if (!alertas?.length) return h('p', { class: 'text-success small mb-0' }, icono('check-circle'), ' Sin alertas');
  return h('ul', { class: 'list-unstyled mb-0' }, alertas.map((a) => esAlergiaBloqueante(a) ? bannerAlergia(a) : esPotasioCritico(a) ? bannerPotasioCritico(a) :
    h('li', { class: `alerta-item sev-${a.severidad} mb-2 ${a.estado !== 'activa' ? 'cerrada' : ''}` },
      badgeSev(a.severidad), ' ', h('span', { class: 'badge text-bg-light border' }, a.tipo),
      a.atc_regla ? h('span', { class: 'badge text-bg-light border mono ms-1' }, 'ATC ', a.atc_regla) : null,
      ' ', h('span', { class: 'badge text-bg-secondary ms-1' }, a.estado),
      h('div', { class: 'small mt-1' }, a.mensaje),
      a.estado === 'forzada' ? h('div', { class: 'small text-danger-emphasis mt-1' }, icono('pen'),
        ` Forzada por ${a.id_usuario_resolucion} (${fechaHora(a.fecha_resolucion)}): «${a.justificacion}»`) : null)));
}

/** Quién prescribió, quién validó y quién dispensó (lote y cantidad). */
function trazabilidad(p) {
  const disp = (p.dispensaciones || []).map((d) =>
    h('div', {}, icono(d.tipo === 'devolucion' ? 'arrow-return-left' : 'box-arrow-right'),
      ` ${d.tipo === 'devolucion' ? 'Devuelto' : 'Dispensado'} por ${d.id_usuario} · ${fechaHora(d.fecha)} · lote `,
      h('span', { class: 'mono' }, d.lote), ` (cad. ${d.caducidad}) · ${d.cantidad} uds`, d.destino_servicio ? ` → ${d.destino_servicio}` : ''));
  return h('div', { class: 'traza small text-body-secondary' },
    h('div', {}, icono('pencil-square'), ` Prescrito por ${p.id_prescriptor} · ${fechaHora(p.fecha_prescripcion)} · origen ${p.modulo_origen}`,
      p.fecha_inicio_dosis ? ` · inicio del tratamiento ${fechaHora(p.fecha_inicio_dosis)}` : ''),
    p.id_validador ? h('div', {}, icono('patch-check'), ` Validado por ${p.id_validador} · ${fechaHora(p.fecha_validacion)}`,
      p.comentario_validacion ? h('span', { class: 'fst-italic' }, ` · «${p.comentario_validacion}»`) : '') : null,
    p.motivo_suspension ? h('div', {}, icono('x-circle'), ` ${p.estado === 'cancelada' ? 'Cancelada' : 'Suspendida'}`,
      p.fecha_suspension ? ` · ${fechaHora(p.fecha_suspension)}` : '', ` · motivo: ${p.motivo_suspension}`) : null,
    disp);
}

function tarjetaPrescripcion(p, acciones = []) {
  const volumen = p.volumen_ml_por_toma
    ? h('span', { class: 'badge text-bg-primary ms-1' }, icono('droplet'), ` ${num(p.volumen_ml_por_toma)} mL por toma`) : null;
  return h('div', { class: `card card-presc estado-${p.estado} mb-3 shadow-sm` },
    h('div', { class: 'card-header d-flex flex-wrap gap-2 align-items-center' },
      h('span', { class: 'mono fw-semibold' }, p.id_prescripcion), badgeEstado(p.estado),
      p.restringido ? h('span', { class: 'badge text-bg-dark' }, icono('lock'), ' restringido') : null,
      h('span', { class: 'small text-body-secondary' }, `${p.id_paciente} · ${p.id_episodio}`)),
    h('div', { class: 'card-body' },
      h('div', { class: 'd-flex align-items-center gap-2 mb-1' }, S.imgMed?.[p.id_medicamento] ? imgMed(S.imgMed[p.id_medicamento], p.medicamento, 'sm') : null,
        h('h6', { class: 'card-title mb-0' }, p.medicamento, ' ', h('span', { class: 'badge text-bg-light border mono' }, p.codigo_atc))),
      h('p', { class: 'mb-2 small' },
        `${num(p.dosis)} ${p.unidad_dosis}`, volumen, ` · ${p.via} · ${p.frecuencia}`,
        p.duracion_dosis_dias ? ` · ${p.duracion_dosis_dias} d` : '',
        p.peso_kg ? ` · peso ${num(p.peso_kg)} kg` : '',
        ` · dispensar ${num(p.cantidad_dispensar)} ${p.unidad_dispensar}`,
        p.volumen_ml_por_toma && p.concentracion_mg_ml ? h('span', { class: 'text-body-secondary' }, ` (concentración ${num(p.concentracion_mg_ml)} mg/mL)`) : '',
        h('br'), h('span', { class: 'text-body-secondary' }, p.motivo)),
      listaAlertas(p.alertas),
      trazabilidad(p)),
    acciones.length ? h('div', { class: 'card-footer d-flex flex-wrap gap-2 align-items-center' }, acciones) : null);
}

// ---- imagen del medicamento (dibujo sintético subido en «Imágenes»): ayuda a reconocerlo y evitar confusiones ----

// <caja-medicamento> ------------------------------------------------------------------------------------------
// Dibujo de la CAJA del medicamento (480×360): el mismo para la web y para tools/generar_imagenes_medicamentos.mjs,
// que lee este bloque tal cual. No usa nada de fuera del bloque. m = { id, nombre, principio, atc, via, viaNombre,
// presentacion, unidad }. Tipografía Segoe UI (la de Windows, como las imágenes ya subidas).
function cajaMedicamentoSvg(m) {
  const W = 480, H = 360;
  // Color de la caja por grupo terapéutico (1.ª letra ATC). Sin rojo: es de las alertas.
  const GRUPOS = { A: '#2a7a5e', B: '#8a5a2b', C: '#2f6fd0', H: '#7a55c6', J: '#0b7f77', L: '#4a5d8f', M: '#a35f1c', N: '#1f5f99', R: '#3a7ea6' };
  const VIAS = { IV: 'Vía intravenosa', VO: 'Vía oral', SC: 'Vía subcutánea', INH: 'Vía inhalatoria' };
  const FORMAS = { vial: 'viales', comprimido: 'comprimidos', capsula: 'cápsulas', frasco: 'frasco', jeringa: 'jeringas precargadas',
    ampolla: 'ampollas', envase_unidosis: 'envases unidosis' };
  const UNIDADES_CAJA = { vial: 10, comprimido: 30, capsula: 30, frasco: 1, jeringa: 10, ampolla: 10, envase_unidosis: 20 };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const partir = (texto, max) => {   // líneas de como mucho `max` caracteres, por palabras
    const lineas = [];
    let actual = '';
    for (const p of texto.split(' ')) {
      if (actual && (actual + ' ' + p).length > max) { lineas.push(actual); actual = p; } else actual = actual ? actual + ' ' + p : p;
    }
    if (actual) lineas.push(actual);
    return lineas;
  };
  const barras = (id, x, y, alto) => {   // rayas tipo código de barras, decorativas (no es un código real)
    let semilla = [...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
    let out = '', cx = x;
    for (let i = 0; i < 34; i++) {
      semilla = (semilla * 1103515245 + 12345) >>> 0;
      const w = 1 + (semilla >>> 29) % 3;
      if (i % 2 === 0) out += `<rect x="${cx}" y="${y}" width="${w}" height="${alto}" fill="#14213d"/>`;
      cx += w + 1;
    }
    return out;
  };

  const atc = String(m.atc || '');
  const principio = String(m.principio || m.nombre || '');
  const color = GRUPOS[atc[0]] || '#5b6b82';
  // Caja en perspectiva: cara frontal (FX,FY,FW,FH) + tapa y lateral desplazados (DX,DY).
  const FX = 34, FY = 92, FW = 318, FH = 212, DX = 88, DY = -52;
  const tapa = `${FX},${FY} ${FX + DX},${FY + DY} ${FX + FW + DX},${FY + DY} ${FX + FW},${FY}`;
  const lado = `${FX + FW},${FY} ${FX + FW + DX},${FY + DY} ${FX + FW + DX},${FY + FH + DY} ${FX + FW},${FY + FH}`;
  const ladoBanda = `${FX + FW},${FY} ${FX + FW + DX},${FY + DY} ${FX + FW + DX},${FY + DY + 40} ${FX + FW},${FY + 40}`;

  const nombre = partir(principio, 17);
  const tam = nombre.length > 1 ? 25 : (principio.length > 13 ? 27 : 31);
  const y0 = FY + 76;
  const lineasNombre = nombre.slice(0, 2).map((l, i) =>
    `<text x="${FX + 18}" y="${y0 + i * (tam + 3)}" font-size="${tam}" font-weight="800" fill="#14213d">${esc(l)}</text>`).join('');
  const yDosis = y0 + (Math.min(nombre.length, 2) - 1) * (tam + 3) + 30;
  // Dosis destacada a partir del nombre del catálogo («Cefazolina 2 g IV» → «2 g»).
  // «mL» o «ml» (los de Cirugía se dieron de alta en minúsculas) y también «mcg».
  const dm = String(m.nombre || '').match(/\d[\d.,/]*\s?(?:(?:mg|mcg)\/\d+\s?ml|mcg|mg|g|%|UI\/ml)(?:\s?\/\s?\d+)?/i);
  const d = dm ? dm[0] : '';
  const lineaDosis = d ? `<text x="${FX + 18}" y="${yDosis}" font-size="22" font-weight="700" fill="${color}">${esc(d)}</text>` : '';
  const yPres = d ? yDosis + 22 : yDosis;
  const cantidad = UNIDADES_CAJA[m.unidad] ?? 1;
  const forma = FORMAS[m.unidad] || m.unidad || '';
  const lineaPres = `<text x="${FX + 18}" y="${yPres}" font-size="13.5" fill="#3d4b63">${esc(m.presentacion || '')} · ${cantidad} ${esc(forma)}</text>`;
  const via = VIAS[m.via] || (m.viaNombre ? `Vía ${String(m.viaNombre).toLowerCase()}` : (m.via || ''));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, Arial, sans-serif">
  <defs>
    <linearGradient id="fondo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6fa"/><stop offset="1" stop-color="#e6ebf2"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#fondo)"/>
  <ellipse cx="${FX + FW / 2 + 40}" cy="${FY + FH + 14}" rx="205" ry="13" fill="#14213d" opacity=".12"/>
  <!-- tapa y lateral -->
  <polygon points="${tapa}" fill="#eef1f6" stroke="#c3ccd8" stroke-width="1.2" stroke-linejoin="round"/>
  <line x1="${FX + DX * 0.5}" y1="${FY + DY * 0.5}" x2="${FX + FW + DX * 0.5}" y2="${FY + DY * 0.5}" stroke="#d3dae4" stroke-width="1"/>
  <polygon points="${lado}" fill="#dfe4ec" stroke="#c3ccd8" stroke-width="1.2" stroke-linejoin="round"/>
  <polygon points="${ladoBanda}" fill="${color}" opacity=".85"/>
  <!-- cara frontal -->
  <rect x="${FX}" y="${FY}" width="${FW}" height="${FH}" fill="#fff" stroke="#c3ccd8" stroke-width="1.2"/>
  <rect x="${FX}" y="${FY}" width="${FW}" height="40" fill="${color}"/>
  <text x="${FX + 18}" y="${FY + 26}" font-size="13" font-weight="700" fill="#fff" letter-spacing="1.5">USO HOSPITALARIO</text>
  <text x="${FX + FW - 16}" y="${FY + 26}" font-size="13" text-anchor="end" fill="#fff" font-family="Consolas, monospace">${esc(atc)}</text>
  ${lineasNombre}
  ${lineaDosis}
  ${lineaPres}
  <rect x="${FX}" y="${FY + FH - 40}" width="${FW}" height="40" fill="#f3f5f9"/>
  <line x1="${FX}" y1="${FY + FH - 40}" x2="${FX + FW}" y2="${FY + FH - 40}" stroke="${color}" stroke-width="3"/>
  <text x="${FX + 18}" y="${FY + FH - 15}" font-size="12.5" font-weight="600" fill="#14213d">${esc(via)}</text>
  ${barras(String(m.id || ''), FX + FW - 112, FY + FH - 33, 22)}
  <text x="${W - 14}" y="${H - 12}" font-size="10.5" text-anchor="end" fill="#8392a7">Imagen sintética · no es una foto real · ${esc(m.id || '')}</text>
</svg>`;
}
// </caja-medicamento> -----------------------------------------------------------------------------------------

/**
 * Datos de la caja a partir de una fila de /medicamentos. El servidor ya da la vía como abreviatura («IV»);
 * la demo da id_via, que se traduce con /diccionarios.
 */
function datosCaja(m) {
  const v = (S.dicc?.vias || []).find((x) => (typeof m.via === 'string' ? x.abreviatura === m.via : x.id_via === m.id_via));
  return { id: m.id_medicamento, nombre: m.nombre, principio: m.principio_activo || m.nombre, atc: m.codigo_atc,
    via: v?.abreviatura || (typeof m.via === 'string' ? m.via : ''), viaNombre: v?.nombre || '', presentacion: m.presentacion, unidad: m.unidad_presentacion };
}
const urlCaja = (m) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cajaMedicamentoSvg(datosCaja(m)))}`;

/** PNG 480×360 de la caja (lo que admite «Imágenes»): el navegador dibuja el SVG en un lienzo. */
async function pngCaja(m) {
  const img = new Image();
  img.src = urlCaja(m);
  await img.decode();
  const lienzo = h('canvas', { width: '480', height: '360' });
  lienzo.getContext('2d').drawImage(img, 0, 0, 480, 360);
  return new Promise((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se ha podido crear la imagen.'))), 'image/png'));
}

/**
 * Mapa id_medicamento → url de su imagen más reciente (personal). Se pide una vez por sesión.
 * Un medicamento sin imagen subida (p. ej. uno nuevo de «Administrar tablas maestras») enseña su caja dibujada.
 */
async function mapaImagenes(forzar = false) {
  if (S.imgMed && !forzar) return S.imgMed;
  S.imgMed = {};
  if (!puede('catalogo.consultar')) return S.imgMed;
  try {
    for (const i of await api('GET', '/imagenes?uso=medicamento')) if (!S.imgMed[i.id_medicamento]) S.imgMed[i.id_medicamento] = `${API}/${i.url}`;
  } catch { /* sin imágenes subidas: se dibujan todas */ }
  try {
    if (!S.dicc) S.dicc = await api('GET', '/diccionarios');
    for (const m of await api('GET', '/medicamentos')) if (!S.imgMed[m.id_medicamento]) S.imgMed[m.id_medicamento] = urlCaja(m);
  } catch { /* sin catálogo: se ve el texto */ }
  return S.imgMed;
}

/** <img> del medicamento, o un hueco neutro si no tiene imagen. tam: 'sm' (lista) | 'md' | 'lg' (portal). */
function imgMed(url, nombre, tam = 'sm') {
  if (!url) return h('span', { class: `img-med img-med-${tam} img-med-vacia`, 'aria-hidden': 'true' }, icono('capsule'));
  return h('img', { src: url, alt: `Imagen de ${nombre}`, class: `img-med img-med-${tam}`, loading: 'lazy' });
}

function cabecera(titulo, subtitulo, ...extra) {
  return h('div', { class: 'd-flex flex-wrap align-items-end gap-3 mb-4' },
    h('div', {}, h('h1', { class: 'h3 mb-0' }, titulo), subtitulo ? h('p', { class: 'text-body-secondary mb-0' }, subtitulo) : null),
    h('div', { class: 'ms-auto d-flex gap-2 align-items-end' }, extra));
}

async function cargarDiccionarios() {
  if (!S.dicc) S.dicc = await api('GET', '/diccionarios');
  if (!S.meds) S.meds = await api('GET', '/medicamentos');
}

function filtroPeriodo(alCambiar) {
  const desde = input('desde', { type: 'date' });
  const hasta = input('hasta', { type: 'date' });
  const qs = () => { const q = new URLSearchParams(); if (desde.value) q.set('desde', desde.value); if (hasta.value) q.set('hasta', hasta.value); return q.toString(); };
  return h('form', { class: 'row g-2 align-items-end mb-4', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); alCambiar(qs()); } },
    h('div', { class: 'col-auto' }, campo('Desde', desde)), h('div', { class: 'col-auto' }, campo('Hasta', hasta)),
    h('div', { class: 'col-auto' }, h('div', { class: 'mb-3' }, h('button', { class: 'btn btn-outline-primary' }, icono('funnel'), ' Aplicar'))));
}

// ================================================================ LOGIN

function vistaEntrar() {
  let modo = S.qrError ? 'paciente' : (S.modoEntrada || 'personal');   // 'personal' (Farmacia) o 'paciente' (portal)
  const usuario = input('usuario', { autocomplete: 'username', required: true, autocapitalize: 'none', spellcheck: 'false', id: 'login-usuario' });
  const pass = input('contrasena', { type: 'password', autocomplete: 'current-password', required: true, id: 'login-contrasena' });
  const err = h('div');
  const btn = h('button', { class: 'btn btn-success w-100', type: 'submit' }, icono('box-arrow-in-right'), ' Entrar');
  const ayuda = h('p', { class: 'small text-body-secondary mb-3' });
  const pestanas = h('ul', { class: 'nav nav-pills nav-fill mb-3', role: 'tablist' });
  // Personal sin contraseña (SIN_LOGIN=1 en el servidor): su pestaña no pide nada, solo «Entrar».
  const directo = () => modo === 'personal' && S.sinLogin;
  // Demo pública del portfolio (window.FARM_DEMO_RECLUTADOR, solo en la demo empaquetada): ninguna pestaña
  // pide usuario ni contraseña; solo el botón «Entrar».
  const reclutador = !!window.FARM_DEMO_RECLUTADOR;
  let campoUsuario = null, campoPass = null;
  const pintarPestanas = () => {
    pestanas.replaceChildren(...[['personal', 'capsule', 'Personal de Farmacia'], ['paciente', 'person-heart', 'Soy paciente']].map(([m, ic, t]) =>
      h('li', { class: 'nav-item', role: 'presentation' }, h('button', { type: 'button', role: 'tab', 'aria-selected': String(modo === m),
        class: `nav-link ${modo === m ? 'active' : ''}`, onclick: () => { modo = m; S.modoEntrada = m; err.replaceChildren(); pintarPestanas(); } }, icono(ic), ' ', t))));
    ayuda.textContent = reclutador
      ? (modo === 'paciente' ? 'Consulta tu medicación, tus alergias y tus dispensaciones.'
        : 'Técnico, farmacéutico, gestión clínica o administración económica. Entra y elige el perfil.')
      : modo === 'paciente'
      ? 'Consulta tu medicación, tus alergias y tus dispensaciones con el usuario que te ha dado el hospital.'
      : directo() ? 'Técnico, farmacéutico, gestión clínica o administración económica. Entra y elige el perfil; no hace falta contraseña.'
        : 'Entra una vez con tu usuario y contraseña de trabajador; dentro podrás cambiar entre los 4 perfiles (técnico, farmacéutico, gestión clínica y administración económica) sin volver a escribirla.';
    for (const c of [campoUsuario, campoPass]) if (c) c.hidden = directo() || reclutador;
    btn.replaceChildren(icono('box-arrow-in-right'), directo() && !reclutador ? ' Entrar y elegir perfil' : ' Entrar');
    if (!directo() && !reclutador) setTimeout(() => usuario.focus());
  };
  // Botón «ojo»: muestra u oculta la contraseña para comprobarla antes de entrar.
  const ojo = h('button', { type: 'button', class: 'btn btn-outline-secondary', 'aria-label': 'Mostrar contraseña', title: 'Mostrar contraseña',
    'aria-pressed': 'false', 'aria-controls': 'login-contrasena' }, icono('eye'));
  ojo.addEventListener('click', () => {
    const ver = pass.type === 'password';
    pass.type = ver ? 'text' : 'password';
    const texto = ver ? 'Ocultar contraseña' : 'Mostrar contraseña';
    ojo.setAttribute('aria-label', texto); ojo.title = texto; ojo.setAttribute('aria-pressed', String(ver));
    ojo.replaceChildren(icono(ver ? 'eye-slash' : 'eye'));
    pass.focus();
  });
  campoPass = h('div', { class: 'mb-3' }, h('label', { class: 'form-label', for: 'login-contrasena' }, 'Contraseña'),
    h('div', { class: 'input-group' }, pass, ojo));
  campoUsuario = campo('Usuario', usuario);
  pintarPestanas();
  const f = h('form', { novalidate: true }, pestanas, ayuda, campoUsuario, campoPass, err, btn);
  if (S.qrError) {   // se ha escaneado un QR caducado o anulado
    err.replaceChildren(h('div', { class: 'alert alert-warning py-2' }, icono('qr-code'), ' ', S.qrError));
    S.qrError = null;
  }
  // Al enviar, la contraseña vuelve a quedar oculta.
  f.addEventListener('submit', () => { if (pass.type !== 'password') ojo.click(); }, true);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); err.replaceChildren();
    if (reclutador && modo === 'paciente') {
      btn.disabled = true;
      try {
        const dp = await api('POST', '/portal/sesion/directa');
        S.yo = dp; S.csrf = dp.csrf; cerrarGruposMenu(); mostrarMarco(true); ir(inicioPerfil());
      } catch (e) { err.replaceChildren(cajaError(e)); }
      finally { btn.disabled = false; }
      return;
    }
    if (directo() || reclutador) {
      btn.disabled = true;
      try {
        const d = await api('POST', '/sesion/directa');
        S.yo = d; S.csrf = d.csrf; cerrarGruposMenu();
        mostrarMarco(true);
        ir('/perfil');
      } catch (e) { err.replaceChildren(cajaError(e)); }
      finally { btn.disabled = false; }
      return;
    }
    if (!usuario.value.trim() || !pass.value) { err.replaceChildren(h('div', { class: 'alert alert-warning py-2' }, 'Indica usuario y contraseña.')); return; }
    btn.disabled = true;
    try {
      if (modo === 'paciente') {
        const limpiaP = pass.value.replace(/^[\s​-‍﻿]+|[\s​-‍﻿]+$/g, '');
        const dp = await api('POST', '/portal/sesion', { usuario: usuario.value.trim().toLowerCase(), contrasena: limpiaP });
        pass.value = '';
        S.yo = dp; S.csrf = dp.csrf; cerrarGruposMenu();
        mostrarMarco(true);
        ir(inicioPerfil());
        return;
      }
      // Quita espacios o caracteres invisibles pegados al copiar (p. ej. desde WhatsApp); las contraseñas generadas no los tienen.
      const limpia = pass.value.replace(/^[\s​-‍﻿]+|[\s​-‍﻿]+$/g, '');
      const d = await api('POST', '/sesion', { usuario: usuario.value.trim().toLowerCase(), contrasena: limpia });
      pass.value = '';
      S.yo = d; S.csrf = d.csrf; cerrarGruposMenu();
      mostrarMarco(true);
      ir(inicioPerfil());
    } catch (e) {
      // Pista si se ha entrado por la pestaña equivocada (personal ↔ paciente), el fallo más habitual.
      const pista = e.codigo === 'CREDENCIALES' ? h('div', { class: 'small text-body-secondary mt-n2 mb-3' }, icono('info-circle'), ' ',
        modo === 'paciente' ? 'Si eres personal de Farmacia, usa la pestaña «Personal de Farmacia».' : 'Si eres paciente, usa la pestaña «Soy paciente».') : null;
      err.replaceChildren(...[cajaError(e), pista].filter(Boolean)); pass.value = ''; pass.focus();
    }
    finally { btn.disabled = false; }
  });
  mostrarMarco(false);
  vista().replaceChildren(h('div', { class: 'login-caja' },
    h('div', { class: 'text-center mb-4' },
      h('div', { class: 'display-6 marca' }, icono('capsule-pill')),
      h('h1', { class: 'h4 mb-0' }, 'Farmacia · Hospital Les Corts'),
      h('p', { class: 'text-body-secondary small' }, reclutador ? 'Demo del módulo de farmacia' : 'Accede con tu usuario')),
    h('div', { class: 'card shadow-sm' }, h('div', { class: 'card-body p-4' }, f))));
  if (!directo() && !reclutador) usuario.focus();
}

// ================================================================ OPERATIVO (técnico)

async function vistaInicio() {
  const d = await api('GET', '/inicio');
  const lote = (l) => [l.medicamento, l.id_almacen, h('span', { class: 'mono' }, l.lote), l.caducidad, l.cantidad];
  vista().replaceChildren(
    cabecera(`Hola, ${S.yo.usuario.nombre_mostrado}`, 'Operaciones pendientes y avisos de stock.'),
    h('div', { class: 'row g-3 mb-4' },
      kpi(d.pendientes_dispensar, 'Prescripciones validadas pendientes de dispensar', 'box-arrow-right', 'success'),
      kpi(d.stock_bajo.length, 'Avisos de stock bajo', 'graph-down-arrow', 'warning'),
      kpi(d.lotes_caducados.length, 'Lotes caducados con existencias', 'calendar-x', 'danger'),
      kpi(d.lotes_proximos.length, 'Lotes que caducan en ≤ 60 días', 'calendar-event', 'warning')),
    h('div', { class: 'd-flex flex-wrap gap-2 mb-4' },
      puede('dispensacion.ejecutar') ? h('a', { class: 'btn btn-success', href: '#dispensacion' }, icono('box-arrow-right'), ' Ir a dispensación') : null,
      puede('stock.entrada') ? h('a', { class: 'btn btn-outline-primary', href: '#reposicion' }, icono('box-arrow-in-down'), ' Registrar reposición') : null),
    h('div', { class: 'row g-3' },
      h('div', { class: 'col-lg-6' }, tarjeta([icono('graph-down-arrow'), ' Stock bajo'],
        tabla(['Medicamento', 'Aviso', 'Fecha'], d.stock_bajo, (a) => [a.medicamento, a.mensaje, fechaHora(a.fecha_generada)], { vacia: 'Ningún aviso de stock bajo.' }))),
      h('div', { class: 'col-lg-6' }, tarjeta([icono('calendar-x'), ' Lotes caducados (retirar y dar de baja en Stock)'],
        tabla(['Medicamento', 'Almacén', 'Lote', 'Caducidad', 'Uds'], d.lotes_caducados, lote, { vacia: 'Ningún lote caducado con existencias.' }))),
      h('div', { class: 'col-lg-6' }, tarjeta([icono('calendar-event'), ' Caducan pronto'],
        tabla(['Medicamento', 'Almacén', 'Lote', 'Caducidad', 'Uds'], d.lotes_proximos, lote, { vacia: 'Nada caduca en los próximos 60 días.' }))),
      h('div', { class: 'col-lg-6' }, tarjeta([icono('clock-history'), ' Mis últimas operaciones'],
        tabla(['Fecha', 'Tipo', 'Medicamento', 'Lote', 'Uds'], d.mis_ultimas_operaciones,
          (m) => [fechaHora(m.fecha), m.tipo, m.medicamento, h('span', { class: 'mono' }, m.lote), m.cantidad], { vacia: 'Aún no has registrado operaciones.' })))));
}

async function vistaDispensacion() {
  await cargarDiccionarios();
  const cont = h('div');
  const resultado = h('div');
  const almacen = select('id_almacen', S.dicc.almacenes.map((a) => [a.id_almacen, `${a.id_almacen} · ${a.nombre}`]), 'ALM-CEN');
  almacen.id = 'alm-disp';
  const recargar = async () => {
    try {
      const ps = await api('GET', '/prescripciones?estado=validada');
      cont.replaceChildren(...(ps.length ? ps.map((p) => {
        const destino = input('destino', { placeholder: 'Destino (Quirófano, Urgencias…)', maxlength: '60' });
        destino.classList.add('form-control-sm', 'w-auto');
        const btn = h('button', { class: 'btn btn-sm btn-success' }, icono('box-arrow-right'), ' Confirmar dispensación (FEFO)');
        btn.addEventListener('click', async () => {
          btn.disabled = true; limpiarMensajes();
          const cuerpo = { id_almacen: almacen.value };
          if (destino.value.trim()) cuerpo.destino_servicio = destino.value.trim();
          try { pintarDispensacion(resultado, await api('POST', `/prescripciones/${p.id_prescripcion}/dispensar`, cuerpo)); recargar(); }
          catch (e) { mostrarError(e); btn.disabled = false; }
        });
        return tarjetaPrescripcion(p, [destino, btn]);
      }) : [h('div', { class: 'alert alert-secondary' }, 'No hay prescripciones validadas pendientes de dispensar.')]));
    } catch (e) { mostrarError(e); }
  };
  vista().replaceChildren(
    cabecera('Dispensación', 'Solo prescripciones ya validadas por el farmacéutico. Se consume primero el lote que caduca antes; nunca uno caducado.',
      h('div', {}, h('label', { class: 'form-label small mb-1', for: 'alm-disp' }, 'Almacén'), almacen)),
    resultado, cont);
  await recargar();
}

/** Pedidos de reposición del botiquín de quirófano de Cirugía (E): sin paciente, se dispensan por lotes (FEFO) a «Quirófano». */
async function vistaPedidosQuirofano() {
  await cargarDiccionarios();
  const cont = h('div');
  const resultado = h('div');
  const almacen = select('id_almacen', S.dicc.almacenes.map((a) => [a.id_almacen, `${a.id_almacen} · ${a.nombre}`]), 'ALM-CEN');
  almacen.id = 'alm-repo';
  const todas = h('input', { class: 'form-check-input', type: 'checkbox', id: 'repo-todas' });
  const estadoE = { Solicitada_Farmacia: ['warning', 'Solicitada'], Dispensada_Farmacia: ['success', 'Dispensada'], Recibida_Quirofano: ['secondary', 'Recibida en quirófano'], Cancelada: ['danger', 'Cancelada'] };
  const recargar = async () => {
    try {
      const r = await api('GET', `/reposiciones${todas.checked ? '?todas=1' : ''}`);
      if (!r.disponible) { cont.replaceChildren(h('div', { class: 'alert alert-warning' }, icono('plug'), ' ', r.motivo)); return; }
      cont.replaceChildren(tabla(['Pedido', 'Fecha', 'Medicamento', 'Cantidad', 'Stock (ALM-CEN)', 'Pedido por', 'Estado', ''], r.pedidos, (p) => {
        const [color, txt] = estadoE[p.estado_origen] || ['secondary', p.estado_origen];
        const estado = p.estado_farmacia
          ? h('span', { class: `badge text-bg-${p.estado_farmacia === 'dispensada' ? 'success' : 'danger'}`, title: p.motivo_farmacia || '' },
            p.estado_farmacia === 'dispensada' ? 'Dispensada por Farmacia' : 'Rechazada por Farmacia')
          : h('span', { class: `badge text-bg-${color}` }, txt);
        const acciones = [];
        if (p.pendiente && puede('dispensacion.ejecutar')) {
          const btn = h('button', { class: 'btn btn-sm btn-success', disabled: !p.medicamento }, icono('box-arrow-right'), ' Dispensar');
          btn.addEventListener('click', async () => {
            btn.disabled = true; limpiarMensajes();
            try {
              const x = await api('POST', `/reposiciones/E/${p.id_externo}/dispensar`, { id_almacen: almacen.value });
              resultado.replaceChildren(h('div', { class: 'card border-success mb-4' },
                h('div', { class: 'card-header text-bg-success' }, icono('check-circle'), ` ${x.codigo} dispensado · ${x.cantidad} × ${x.medicamento} a Quirófano`),
                h('div', { class: 'card-body' },
                  tabla(['Movimiento', 'Lote', 'Caducidad', 'Cantidad'], x.movimientos,
                    (m) => [h('span', { class: 'mono' }, m.id_mov), h('span', { class: 'mono' }, m.lote), m.caducidad, m.cantidad]),
                  h('p', { class: 'small mt-2 mb-0' }, `Stock restante en el almacén: ${x.stock_restante}`))));
              recargar();
            } catch (e) { mostrarError(e); btn.disabled = false; }
          });
          const rech = h('button', { class: 'btn btn-sm btn-outline-danger ms-1' }, icono('x-circle'), ' Rechazar');
          rech.addEventListener('click', () => {
            const motivo = h('textarea', { class: 'form-control', rows: '3', id: 'mot-repo', maxlength: '255' });
            modal({
              titulo: `Rechazar ${p.codigo}`, boton: 'Rechazar', peligro: true,
              cuerpo: [h('p', { class: 'small' }, `${p.cantidad} × ${p.medicamento_texto}. Queda registrado en Farmacia con el motivo.`),
                h('label', { class: 'form-label', for: 'mot-repo' }, 'Motivo'), motivo],
              valido: () => motivo.value.trim().length >= 5,
              alConfirmar: async () => {
                await api('POST', `/reposiciones/E/${p.id_externo}/rechazar`, { motivo: motivo.value.trim() });
                toast(`${p.codigo} rechazado`, 'warning'); recargar();
              },
            });
          });
          acciones.push(btn, rech);
        }
        return [h('span', { class: 'mono' }, p.codigo), fechaHora(p.fecha_solicitud),
          h('div', {}, p.medicamento ? p.medicamento.nombre : h('span', { class: 'text-danger' }, p.medicamento_texto, ' (no está en el catálogo)'),
            h('div', { class: 'small text-body-secondary mono' }, [p.id_medicamento || p.medicamento?.id_medicamento, p.codigo_atc].filter(Boolean).join(' · '))),
          p.cantidad, p.stock_disponible === null ? '—' : h('span', { class: p.stock_disponible < p.cantidad ? 'text-danger fw-semibold' : '' }, p.stock_disponible),
          p.solicitado_por, estado, h('div', { class: 'text-nowrap' }, acciones)];
      }, { vacia: todas.checked ? 'Cirugía no ha hecho pedidos.' : 'No hay pedidos de quirófano pendientes.' }));
    } catch (e) { mostrarError(e); }
  };
  todas.addEventListener('change', recargar);
  vista().replaceChildren(
    cabecera('Pedidos de quirófano', 'Reposición del botiquín de quirófano que pide Cirugía. Sin paciente: se dispensa por lotes (primero el que caduca antes) con destino «Quirófano».',
      h('div', { class: 'd-flex align-items-end gap-3' },
        h('div', { class: 'form-check mb-2' }, todas, h('label', { class: 'form-check-label small', for: 'repo-todas' }, 'Ver también los atendidos')),
        h('div', {}, h('label', { class: 'form-label small mb-1', for: 'alm-repo' }, 'Almacén'), almacen))),
    resultado, cont);
  await recargar();
}

function pintarDispensacion(destino, r) {
  destino.replaceChildren(h('div', { class: 'card border-success mb-4' },
    h('div', { class: 'card-header text-bg-success' }, icono('check-circle'), ` ${r.prescripcion.id_prescripcion} dispensada · ${r.prescripcion.medicamento}`),
    h('div', { class: 'card-body' },
      r.lotes_caducados_omitidos.length ? h('div', { class: 'alert alert-warning small' }, icono('calendar-x'),
        ' FEFO ha omitido lotes caducados: ',
        r.lotes_caducados_omitidos.map((l) => `${l.lote} (cad. ${l.caducidad}, ${l.cantidad} uds)`).join(', '),
        '. Conviene darlos de baja en Stock.') : null,
      tabla(['Movimiento', 'Lote', 'Caducidad', 'Cantidad'], r.movimientos,
        (m) => [h('span', { class: 'mono' }, m.id_mov), h('span', { class: 'mono' }, m.lote), m.caducidad, m.cantidad]),
      h('div', { class: 'small text-body-secondary mt-2' }, `Stock no caducado restante en el almacén: ${r.stock_restante}`))));
}

async function vistaReposicion() {
  await cargarDiccionarios();
  const ultimas = h('div');
  const cargarUltimas = async () => {
    const movs = await api('GET', '/movimientos?tipo=entrada');
    ultimas.replaceChildren(tabla(['Fecha', 'Medicamento', 'Almacén', 'Lote', 'Caducidad', 'Cantidad', 'Usuario'], movs.slice(0, 20),
      (m) => [fechaHora(m.fecha), m.medicamento, m.id_almacen, h('span', { class: 'mono' }, m.lote), m.caducidad, `${m.cantidad} ${m.unidad_presentacion}`, m.id_usuario]));
  };
  const f = h('form', { class: 'row g-2 align-items-end', novalidate: true },
    h('div', { class: 'col-md-4' }, campo('Medicamento', select('id_medicamento', S.meds.map((m) => [m.id_medicamento, `${m.nombre} (${m.unidad_presentacion})`])))),
    h('div', { class: 'col-md-2' }, campo('Almacén', select('id_almacen', S.dicc.almacenes.map((a) => [a.id_almacen, a.id_almacen]), 'ALM-CEN'))),
    h('div', { class: 'col-md-2' }, campo('Lote', input('lote', { required: true, pattern: '[A-Za-z0-9-]+', maxlength: '30' }))),
    h('div', { class: 'col-md-2' }, campo('Caducidad', input('caducidad', { type: 'date', required: true }))),
    h('div', { class: 'col-md-1' }, campo('Cantidad', input('cantidad', { type: 'number', min: '1', required: true }))),
    h('div', { class: 'col-md-1' }, h('div', { class: 'mb-3' }, h('button', { class: 'btn btn-primary w-100' }, icono('plus-lg')))),
    h('div', { class: 'col-12' }, campo('Referencia / albarán (opcional)', input('referencia', { maxlength: '40' }))));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); limpiarMensajes();
    const d = Object.fromEntries(new FormData(f));
    const cuerpo = { id_medicamento: d.id_medicamento, id_almacen: d.id_almacen, lote: d.lote.trim(), caducidad: d.caducidad, cantidad: parseInt(d.cantidad, 10) };
    if (d.referencia.trim()) cuerpo.referencia = d.referencia.trim();
    try { await api('POST', '/stock/entradas', cuerpo); toast(`Entrada del lote ${cuerpo.lote} registrada`); f.reset(); await cargarUltimas(); }
    catch (e) { mostrarError(e); }
  });
  vista().replaceChildren(cabecera('Reposición', 'Entrada de lotes en farmacia central o botiquines. No se admiten lotes caducados.'),
    h('div', { class: 'card card-body shadow-sm mb-4' }, f),
    h('h2', { class: 'h5' }, 'Últimas entradas'), ultimas);
  await cargarUltimas();
}

async function vistaStock() {
  await cargarDiccionarios();
  const imgs = await mapaImagenes();
  const tablaStock = h('div');
  const fMed = select('id_medicamento', [['', 'Todos los medicamentos'], ...S.meds.map((m) => [m.id_medicamento, m.nombre])]);
  const fAlm = select('id_almacen', [['', 'Todos los almacenes'], ...S.dicc.almacenes.map((a) => [a.id_almacen, a.nombre])], 'ALM-CEN');
  const fCon = h('input', { class: 'form-check-input', type: 'checkbox', id: 'f-con', checked: true });
  const soloLectura = !puede('stock.ajustar');
  const cargar = async () => {
    const q = new URLSearchParams();
    if (fMed.value) q.set('id_medicamento', fMed.value);
    if (fAlm.value) q.set('id_almacen', fAlm.value);
    if (fCon.checked) q.set('con_existencias', '1');
    try {
      const filas = await api('GET', '/stock?' + q);
      tablaStock.replaceChildren(tabla(['Medicamento', 'Almacén', 'Lote', 'Caducidad', 'Estado', 'Existencias', ''], filas, (s) => [
        h('span', { class: 'd-flex align-items-center gap-2' }, imgMed(imgs[s.id_medicamento], s.medicamento, 'sm'), s.medicamento),
        s.id_almacen, h('span', { class: 'mono' }, s.lote), s.caducidad, badgeCaducidad(s.estado_caducidad),
        `${s.cantidad} ${s.unidad_presentacion}`,
        !soloLectura && s.cantidad > 0 ? h('button', { class: 'btn btn-sm btn-outline-danger', onclick: () => modalBaja(s, cargar) }, icono('trash3'), ' Baja') : ''],
      { vacia: 'Sin lotes con esos filtros.' }));
    } catch (e) { mostrarError(e); }
  };
  [fMed, fAlm, fCon].forEach((c) => c.addEventListener('change', cargar));
  vista().replaceChildren(
    cabecera('Stock por lote', soloLectura ? 'Consulta (solo lectura).' : 'Rojo = caducado, amarillo = caduca en ≤ 60 días.',
      puede('stock.entrada') ? h('a', { class: 'btn btn-outline-primary', href: '#reposicion' }, icono('box-arrow-in-down'), ' Reposición') : null),
    h('div', { class: 'row g-2 mb-3' }, h('div', { class: 'col-md-4' }, fMed), h('div', { class: 'col-md-4' }, fAlm),
      h('div', { class: 'col-md-4 d-flex align-items-center' }, h('div', { class: 'form-check' }, fCon,
        h('label', { class: 'form-check-label', for: 'f-con' }, 'Solo con existencias')))),
    tablaStock);
  await cargar();
}

function modalBaja(s, alTerminar) {
  const cant = h('input', { class: 'form-control', type: 'number', min: '1', max: String(s.cantidad), value: String(s.cantidad), id: 'baja-cant' });
  const mot = h('input', { class: 'form-control', id: 'baja-mot', maxlength: '255',
    value: s.estado_caducidad === 'caducado' ? `Retirada por caducidad (${s.caducidad})` : '' });
  modal({
    titulo: `Baja del lote ${s.lote}`, boton: 'Registrar baja', peligro: true,
    cuerpo: [h('p', { class: 'small' }, `${s.medicamento} · ${s.id_almacen} · disponibles ${s.cantidad}`), campo('Cantidad', cant), campo('Motivo', mot)],
    valido: () => Number.isInteger(Number(cant.value)) && Number(cant.value) >= 1 && Number(cant.value) <= s.cantidad && mot.value.trim().length >= 5,
    alConfirmar: async () => {
      await api('POST', `/stock/${s.id_stock}/baja`, { cantidad: parseInt(cant.value, 10), motivo: mot.value.trim() });
      toast(`Baja registrada en el lote ${s.lote}`); alTerminar();
    },
  });
}

// ================================================================ CLÍNICO (farmacéutico)

/** Forzar un bloqueo. Acepta varias alertas del mismo tipo (p. ej. dos «dosis_maxima» antiguas): una sola justificación para todas. */
function modalForzar(alertas, alTerminar) {
  const lista = Array.isArray(alertas) ? alertas : [alertas];
  const alerta = lista[0];
  const alergia = alerta.tipo === 'alergia';
  const conf = h('input', { class: 'form-check-input', type: 'checkbox', id: 'conf-forzar' });
  // Alergia (caso 3): una segunda casilla obliga a leer el grupo terapéutico concreto antes de continuar.
  const conf2 = alergia ? h('input', { class: 'form-check-input', type: 'checkbox', id: 'conf-forzar-2' }) : null;
  const just = h('textarea', { class: 'form-control', rows: '4', id: 'just-forzar', maxlength: '1000',
    placeholder: alergia
      ? 'Por qué se mantiene pese a la alergia: alergia dudosa o no confirmada, sin alternativa, beneficio vital, medidas tomadas (premedicación, vigilancia)…'
      : 'Motivo clínico por el que el beneficio supera el riesgo, alternativas valoradas, medidas tomadas…' });
  const cont = h('div', { class: 'form-text' }, '0 / 20 caracteres mínimo');
  just.addEventListener('input', () => { cont.textContent = `${just.value.trim().length} / 20 caracteres mínimo`; });
  modal({
    titulo: alergia ? 'Continuar pese a una alergia' : 'Saltar un bloqueo', boton: alergia ? 'Continuar pese a la alergia' : 'Forzar bloqueo', peligro: true,
    cuerpo: [
      h('div', { class: alergia ? 'alert alert-danger fw-semibold' : 'alert alert-danger small' }, h('strong', {}, alergia ? 'ALERGIA: ' : `${alerta.tipo}: `),
        lista.length === 1 ? alerta.mensaje : h('ul', { class: 'mb-0 mt-1' }, lista.map((a) => h('li', {}, a.mensaje)))),
      h('div', { class: 'form-check mb-2' }, conf, h('label', { class: 'form-check-label', for: 'conf-forzar' },
        'Confirmo conscientemente que salto este bloqueo y asumo la decisión clínica.')),
      alergia ? h('div', { class: 'form-check mb-3' }, conf2, h('label', { class: 'form-check-label', for: 'conf-forzar-2' },
        `He comprobado que el paciente es alérgico al grupo ${alerta.atc_regla || ''} y que el fármaco pertenece a ese grupo.`)) : null,
      h('label', { class: 'form-label', for: 'just-forzar' }, 'Justificación (quedará registrada con tu usuario y la hora)'), just, cont],
    valido: () => conf.checked && (!conf2 || conf2.checked) && just.value.trim().length >= 20,
    alConfirmar: async () => {
      let r = null;
      for (const a of lista) r = await api('POST', `/alertas/${a.id_alerta}/forzar`, { confirmacion: true, justificacion: just.value.trim() });
      toast(r.bloqueos_restantes ? `Bloqueo forzado. Quedan ${r.bloqueos_restantes}.` : 'Bloqueo forzado. La prescripción pasa a pendiente de validar.', 'warning');
      alTerminar();
    },
  });
}

/** Motivo propuesto al rechazar por alergia: «al·lèrgia a …» (editable). Penicilinas (J01C) con su nombre del caso 3. */
function motivoRechazoAlergia(p) {
  const a = (p.alertas || []).find((x) => x.tipo === 'alergia' && x.severidad === 'bloqueo' && x.estado === 'activa');
  if (!a) return '';
  return (a.atc_regla || '').startsWith('J01C') ? 'al·lèrgia a penicil·lines' : `al·lèrgia (grup ATC ${a.atc_regla || '—'})`;
}

function modalSuspender(p, alTerminar, rechazar = false) {
  const motivo = h('textarea', { class: 'form-control', rows: '3', id: 'mot-susp', maxlength: '255' });
  if (rechazar) motivo.value = motivoRechazoAlergia(p);
  modal({
    titulo: `${rechazar ? 'Rechazar' : 'Suspender'} ${p.id_prescripcion}`, boton: rechazar ? 'Rechazar' : 'Suspender', peligro: rechazar,
    cuerpo: [h('p', { class: 'small' }, rechazar
      ? 'La prescripción no se valida: quedará cancelada con este motivo en la prescripción y en la auditoría.'
      : ['pendiente', 'bloqueada'].includes(p.estado) ? 'No se ha dispensado: quedará cancelada.' : 'Ya se ha validado o dispensado: quedará suspendida.'),
      h('label', { class: 'form-label', for: 'mot-susp' }, 'Motivo (intervención farmacéutica)'), motivo],
    valido: () => motivo.value.trim().length >= 5,
    alConfirmar: async () => {
      await api('POST', `/prescripciones/${p.id_prescripcion}/suspender`, { motivo: motivo.value.trim() });
      toast(`${p.id_prescripcion} ${rechazar ? 'rechazada' : 'suspendida'}`); alTerminar();
    },
  });
}

async function vistaValidacion() {
  const cont = h('div');
  const contadores = h('div', { class: 'row g-3 mb-3' });
  const soloPac = h('input', { class: 'form-check-input', type: 'checkbox', id: 'solo-pac', checked: !!S.paciente, disabled: !S.paciente });
  const recargar = async () => {
    try {
      const filtroPac = soloPac.checked && S.paciente ? `&id_paciente=${encodeURIComponent(S.paciente)}` : '';
      const todas = await api('GET', '/prescripciones?estado=pendiente,bloqueada,validada,dispensada' + filtroPac);
      const n = (e) => todas.filter((p) => p.estado === e).length;
      contadores.replaceChildren(
        kpi(n('pendiente'), 'Pendientes de validar', 'hourglass-split', 'warning'), kpi(n('bloqueada'), 'Bloqueadas por seguridad', 'slash-circle', 'danger'),
        kpi(n('validada'), 'Validadas (por dispensar)', 'patch-check', 'info'), kpi(n('dispensada'), 'Dispensadas', 'box-arrow-right', 'success'));
      const ps = todas.filter((p) => ['bloqueada', 'pendiente'].includes(p.estado));
      if (!ps.length) { cont.replaceChildren(h('div', { class: 'alert alert-success' }, icono('check2-all'), ' No hay prescripciones pendientes de validar.')); return; }
      cont.replaceChildren(...ps.map((p) => tarjetaPrescripcion(p, accionesValidacion(p, recargar))));
    } catch (e) { mostrarError(e); }
  };
  // Órdenes de medicación que Urgencias deja para Farmacia (a_clinical_orders): se convierten en prescripciones
  // pendientes con las mismas reglas. Si no hay acceso a Urgencias, la cola sigue funcionando igual.
  const avisoOrdenes = h('div');
  const importar = async () => {
    if (!puede('prescripcion.validar')) return;
    try {
      const r = await api('POST', '/prescripciones/importar-urgencias', {});
      const NOM = { A: 'Urgencias', D: 'Hospitalización', E: 'Cirugía' };
      const porModulo = (lista) => Object.entries(lista.reduce((acc, o) => { const k = o.modulo || 'A'; acc[k] = (acc[k] || 0) + 1; return acc; }, {}))
        .map(([k, n]) => `${NOM[k] || k} ${n}`).join(' · ');
      if (r.importadas.length) toast(`Órdenes nuevas recibidas: ${porModulo(r.importadas)}`, 'info');
      if (r.canceladas.length) toast(`Órdenes canceladas por su módulo: ${porModulo(r.canceladas)}`, 'warning');
      const caidas = Object.entries(r.fuentes || {}).filter(([, f]) => f.error);
      avisoOrdenes.replaceChildren(
        r.omitidas.length ? h('div', { class: 'alert alert-warning small' }, icono('exclamation-triangle'),
          ` Órdenes recibidas que no se han podido pasar a prescripción (${r.omitidas.length}). Aclaradlas con el módulo que las envía:`,
          h('ul', { class: 'mb-0 mt-1' }, r.omitidas.map((o) => h('li', {}, h('span', { class: 'badge text-bg-secondary me-1' }, NOM[o.modulo] || o.modulo || 'A'),
            h('span', { class: 'mono' }, o.orden), ` · ${o.id_paciente} · ${o.medicamento || '—'}: ${o.motivo}`)))) : '',
        caidas.length ? h('div', { class: 'alert alert-secondary small' }, icono('plug'),
          ' No se pueden leer las órdenes de: ', caidas.map(([, f]) => f.modulo).join(', '), '.',
          h('ul', { class: 'mb-0 mt-1' }, caidas.map(([, f]) => h('li', { class: 'mono' }, f.error)))) : '');
    } catch { /* sin acceso a las órdenes de Urgencias */ }
  };
  const actualizar = async () => { await importar(); await recargar(); };
  soloPac.addEventListener('change', recargar);
  vista().replaceChildren(cabecera('Prescripciones', 'Cola de validación de todas las procedencias (A, D, E). Un bloqueo solo se salta con confirmación consciente y justificación.',
    h('div', { class: 'form-check align-self-center me-2' }, soloPac, h('label', { class: 'form-check-label small', for: 'solo-pac' },
      S.paciente ? 'Solo el paciente seleccionado' : 'Solo el paciente seleccionado (elige uno en Pacientes)')),
    h('button', { class: 'btn btn-outline-secondary', onclick: actualizar }, icono('arrow-clockwise'), ' Actualizar')), avisoOrdenes, contadores, cont);
  await actualizar();
}

function accionesValidacion(p, recargar) {
  const activas = p.alertas.filter((a) => a.estado === 'activa');
  const bloqueos = activas.filter((a) => a.severidad === 'bloqueo');
  const avisos = activas.filter((a) => a.severidad === 'aviso');
  const out = [];
  if (p.estado === 'pendiente' && puede('prescripcion.validar')) {
    const chk = h('input', { class: 'form-check-input', type: 'checkbox', id: `rev-${p.id_prescripcion}` });
    const btn = h('button', { class: 'btn btn-sm btn-success', disabled: avisos.length > 0 }, icono('check2-circle'), ' Validar');
    // Comentario opcional: se guarda con la validación y en la auditoría; vacío no impide validar.
    const coment = h('input', { class: 'form-control form-control-sm', type: 'text', maxlength: '500', style: 'max-width: 22rem',
      placeholder: 'Comentario (opcional)', 'aria-label': `Comentario de validación de ${p.id_prescripcion}` });
    chk.addEventListener('change', () => { btn.disabled = !chk.checked; });
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const cuerpo = avisos.length ? { avisos_revisados: true } : {};
        if (coment.value.trim()) cuerpo.comentario = coment.value.trim();
        await api('POST', `/prescripciones/${p.id_prescripcion}/validar`, cuerpo);
        toast(`${p.id_prescripcion} validada`); recargar();
      } catch (e) { mostrarError(e); btn.disabled = false; }
    });
    if (avisos.length) {
      out.push(h('div', { class: 'form-check me-2' }, chk,
        h('label', { class: 'form-check-label small', for: chk.id }, `He revisado ${avisos.length === 1 ? 'el aviso' : `los ${avisos.length} avisos`}`)));
    }
    out.push(coment, btn);
  }
  // Alergia (caso 3): lo indicado es rechazarla (con motivo) y prescribir la alternativa, y es el botón principal.
  // Si la decisión clínica es continuar, el cuaderno pide una confirmación consciente: «Continuar pese a la alergia»
  // (dos casillas + justificación). Nunca pasa a dispensable: vuelve a «pendiente» y aún hay que validarla.
  const hayAlergia = bloqueos.some((a) => a.tipo === 'alergia');
  if (p.estado === 'bloqueada' && hayAlergia && puede('prescripcion.suspender')) {
    out.push(h('button', { class: 'btn btn-sm btn-danger', onclick: () => modalSuspender(p, recargar, true) }, icono('x-octagon'), ' Rechazar (alergia)'));
  }
  if (puede('alerta.forzar')) {
    // Un botón por tipo de bloqueo: si hay dos del mismo tipo (prescripciones antiguas con dos «dosis_maxima»), se fuerzan juntas.
    const porTipo = new Map();
    for (const a of bloqueos) { if (!porTipo.has(a.tipo)) porTipo.set(a.tipo, []); porTipo.get(a.tipo).push(a); }
    for (const [tipo, lista] of porTipo) {
      out.push(tipo === 'alergia'
        ? h('button', { class: 'btn btn-sm btn-outline-danger', onclick: () => modalForzar(lista, recargar) }, icono('exclamation-triangle'), ' Continuar pese a la alergia')
        : h('button', { class: 'btn btn-sm btn-outline-danger', onclick: () => modalForzar(lista, recargar) }, icono('unlock'), ` Forzar ${tipo}`));
    }
  }
  if (puede('dosis.calcular')) {
    out.push(h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => { S.dosis = { med: p.id_medicamento, pac: p.id_paciente }; ir('/dosis'); } },
      icono('calculator'), ' Calcular dosis'));
  }
  if (puede('prescripcion.suspender')) {
    out.push(h('button', { class: 'btn btn-sm btn-outline-secondary ms-auto', onclick: () => modalSuspender(p, recargar) }, icono('x-circle'), ' Cancelar / suspender'));
  }
  return out;
}

async function vistaAlertas() {
  const cont = h('div');
  const fEstado = select('estado', [['activa', 'Activas'], ['forzada', 'Forzadas (ignoradas con justificación)'], ['resuelta', 'Resueltas']], 'activa');
  const fTipo = select('tipo', [['', 'Todos los tipos'], ...['alergia', 'reactividad_cruzada', 'ajuste_renal', 'dosis_maxima', 'interaccion_lab', 'restringido', 'stock_bajo', 'caducidad'].map((t) => [t, t])]);
  const cargar = async () => {
    const q = new URLSearchParams({ estado: fEstado.value });
    if (fTipo.value) q.set('tipo', fTipo.value);
    try {
      const filas = await api('GET', '/alertas?' + q);
      cont.replaceChildren(tabla(['Severidad', 'Tipo', 'Paciente', 'Prescripción', 'Medicamento', 'Mensaje', 'Generada'], filas, (a) => [
        badgeSev(a.severidad), a.tipo, a.id_paciente || '—', h('span', { class: 'mono' }, a.id_prescripcion || '—'), a.medicamento,
        h('span', { class: 'small' }, a.mensaje, a.justificacion ? h('div', { class: 'text-danger-emphasis' }, `Justificación: «${a.justificacion}» (${a.id_usuario_resolucion})`) : null),
        fechaHora(a.fecha_generada)], { vacia: 'No hay alertas con esos filtros.' }));
    } catch (e) { mostrarError(e); }
  };
  [fEstado, fTipo].forEach((c) => c.addEventListener('change', cargar));
  vista().replaceChildren(cabecera('Alertas de seguridad', 'Alergias por grupo ATC, reactividad cruzada, función renal, dosis, potasio y uso restringido.'),
    h('div', { class: 'row g-2 mb-3' }, h('div', { class: 'col-md-4' }, fEstado), h('div', { class: 'col-md-4' }, fTipo)), cont);
  await cargar();
}

async function vistaDosis() {
  await cargarDiccionarios();
  // Medicamento y paciente si se llega desde «Calcular dosis»; si no, el paciente seleccionado (peso de A, FG de C).
  const pre = S.dosis || (S.pac ? { pac: S.pac.id_paciente } : {});
  S.dosis = null;
  const pesoPac = S.pac && (!pre.pac || pre.pac === S.pac.id_paciente) ? S.pac.peso_kg : null;
  const params = { get: (k) => pre[k] || null };
  const res = h('div');
  const med = select('id_medicamento', S.meds.map((m) => [m.id_medicamento, `${m.nombre} · ${m.codigo_atc}`]), params.get('med') || 'MED014');
  const f = h('form', { class: 'card card-body shadow-sm', novalidate: true },
    h('div', { class: 'row' },
      h('div', { class: 'col-md-6' }, campo('Medicamento', med)),
      h('div', { class: 'col-md-3' }, campo('Frecuencia', select('id_frecuencia', S.dicc.frecuencias.map((x) => [x.id_frecuencia, x.descripcion]), 2))),
      h('div', { class: 'col-md-3' }, campo('Paciente (para el FG de C)', input('id_paciente', { placeholder: 'PAC-0003', value: params.get('pac') || '' })))),
    h('div', { class: 'row' },
      h('div', { class: 'col-md-3' }, campo('Peso (kg)', input('peso_kg', { type: 'number', step: '0.1', min: '0.3', placeholder: '16,2', value: pesoPac ?? '' }), 'Peso medido (lo aporta Urgencias).')),
      h('div', { class: 'col-md-3' }, campo('Dosis prescrita (mg, opcional)', input('dosis_mg', { type: 'number', step: 'any', min: '0' }))),
      h('div', { class: 'col-md-6 d-flex align-items-end' }, h('div', { class: 'mb-3' }, h('button', { class: 'btn btn-primary' }, icono('calculator'), ' Calcular y comprobar')))));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); limpiarMensajes();
    const d = Object.fromEntries(new FormData(f));
    const cuerpo = { id_medicamento: d.id_medicamento, id_frecuencia: parseInt(d.id_frecuencia, 10) };
    if (d.peso_kg) cuerpo.peso_kg = Number(d.peso_kg);
    if (d.dosis_mg) cuerpo.dosis_mg = Number(d.dosis_mg);
    if (d.id_paciente.trim()) cuerpo.id_paciente = d.id_paciente.trim().toUpperCase();
    try {
      const r = await api('POST', '/dosis/calcular', cuerpo);
      const okIcono = (ok) => ok === true ? h('span', { class: 'text-success' }, icono('check-circle-fill'))
        : ok === false ? h('span', { class: 'text-danger' }, icono('x-octagon-fill')) : h('span', { class: 'text-secondary' }, icono('question-circle'));
      res.replaceChildren(h('div', { class: 'row g-3 mt-1' },
        kpi(r.dosis_por_peso_mg === null ? '—' : `${num(r.dosis_por_peso_mg)} mg`, `Por peso (${num(r.medicamento.dosis_mg_kg)} mg/kg)`, 'person-arms-up'),
        kpi(r.dosis_toma_mg === null ? '—' : `${num(r.dosis_toma_mg)} mg`, 'Dosis por toma', 'capsule'),
        kpi(r.volumen_ml_por_toma === null ? '—' : `${num(r.volumen_ml_por_toma)} mL`, `Volumen por toma (${num(r.medicamento.concentracion_mg_ml)} mg/mL)`, 'droplet', 'info'),
        kpi(r.dosis_diaria_mg === null ? '—' : `${num(r.dosis_diaria_mg)} mg`, `Diaria · ${r.frecuencia}`, 'calendar-day', 'secondary')),
        h('div', { class: 'card mt-3 shadow-sm' }, h('div', { class: 'card-header fw-semibold' }, 'Comprobaciones'),
          h('ul', { class: 'list-group list-group-flush' }, r.comprobaciones.map((c) => h('li', { class: 'list-group-item' }, okIcono(c.ok), ' ', c.mensaje)),
            r.renal && !cuerpo.id_paciente ? h('li', { class: 'list-group-item text-warning-emphasis' }, icono('exclamation-triangle'),
              ` Requiere ajuste renal si FG < ${r.renal.umbral_ml_min}: indica el paciente para consultar su FG en el módulo C.`) : null)),
        h('p', { class: 'small text-body-secondary mt-2' }, 'Cálculo hecho por el servidor. Las mismas reglas se vuelven a aplicar al registrar la prescripción.'));
    } catch (e) { mostrarError(e); }
  });
  vista().replaceChildren(cabecera('Calculadora de dosis', 'Dosis por peso, volumen en mL, máximos por toma y por día y ajuste renal.'), f, res);
}

async function vistaAlergias() {
  await cargarDiccionarios();
  const lista = h('datalist', { id: 'atc-grupos' }, S.dicc.atc_grupos.map((a) => h('option', { value: a.codigo_atc }, `${a.codigo_atc} — ${a.descripcion}`)));
  const desc = input('descripcion', { required: true, maxlength: '150', placeholder: 'Penicilinas' });
  const atc = input('codigo_atc', { list: 'atc-grupos', required: true, placeholder: 'J01C', autocomplete: 'off' });
  atc.addEventListener('change', () => {
    const g = S.dicc.atc_grupos.find((a) => a.codigo_atc === atc.value.trim().toUpperCase());
    if (g && !desc.value) desc.value = g.descripcion;
  });
  const f = h('form', { class: 'card card-body shadow-sm', novalidate: true },
    h('div', { class: 'alert alert-info small' }, icono('info-circle'), ' La alergia se registra por ', h('strong', {}, 'grupo terapéutico ATC'),
      ' (p. ej. J01C = penicilinas). El servidor bloqueará cualquier fármaco cuyo ATC empiece por ese código, sin mirar nombres.'),
    lista,
    h('div', { class: 'row' },
      h('div', { class: 'col-md-3' }, campo('Paciente', input('id_paciente', { value: S.paciente, placeholder: 'PAC-0003', required: true }))),
      h('div', { class: 'col-md-3' }, campo('Grupo ATC', atc)),
      h('div', { class: 'col-md-6' }, campo('Descripción', desc))),
    h('div', { class: 'row' },
      h('div', { class: 'col-md-3' }, campo('Criticidad', select('criticidad', [['alta', 'Alta (bloquea)'], ['no_evaluable', 'No evaluable (bloquea)'], ['baja', 'Baja (aviso)']]))),
      h('div', { class: 'col-md-3' }, campo('Verificación', select('estado_verificacion', [['confirmada', 'Confirmada'], ['no_confirmada', 'No confirmada']]))),
      h('div', { class: 'col-md-3' }, campo('Tipo', select('tipo', [['alergia', 'Alergia'], ['intolerancia', 'Intolerancia']]))),
      h('div', { class: 'col-md-3' }, campo('Fecha de inicio', input('fecha_inicio', { type: 'date' })))),
    h('div', { class: 'row' },
      h('div', { class: 'col-md-8' }, campo('Reacción', input('reaccion', { placeholder: 'Anafilaxia', maxlength: '150' }))),
      h('div', { class: 'col-md-4' }, campo('SNOMED CT de la reacción', input('reaccion_snomed', { placeholder: '39579001', inputmode: 'numeric' })))),
    h('div', {}, h('button', { class: 'btn btn-danger' }, icono('plus-circle'), ' Registrar alergia')));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); limpiarMensajes();
    const d = Object.fromEntries(new FormData(f));
    const cuerpo = { id_paciente: d.id_paciente.trim().toUpperCase(), codigo_atc: d.codigo_atc.trim().toUpperCase(),
      descripcion: d.descripcion, criticidad: d.criticidad, estado_verificacion: d.estado_verificacion, tipo: d.tipo };
    if (d.reaccion.trim()) cuerpo.reaccion = d.reaccion;
    if (d.reaccion_snomed.trim()) cuerpo.reaccion_snomed = d.reaccion_snomed.trim();
    if (d.fecha_inicio) cuerpo.fecha_inicio = d.fecha_inicio;
    try {
      const r = await api('POST', '/alergias', cuerpo);
      S.paciente = cuerpo.id_paciente;
      toast(`Alergia ${cuerpo.codigo_atc} registrada para ${cuerpo.id_paciente}`);
      const exp = r.revision_retrospectiva || [];
      // Caso 8: revisión retrospectiva automática de lo ya prescrito/administrado de ese grupo (también con el id temporal).
      if (exp.length) {
        resultado.replaceChildren(h('div', { class: 'alert alert-danger' }, icono('exclamation-octagon'),
          h('strong', {}, ` Revisión retrospectiva: ${exp.length} exposición(es) previa(s) al grupo ${cuerpo.codigo_atc}.`),
          ' Se ha dejado un aviso en cada prescripción de Farmacia afectada.',
          tablaExposiciones(exp)));
      } else {
        ir('/ficha');
      }
    } catch (e) { mostrarError(e); }
  });
  const resultado = h('div', { class: 'mt-3' });
  const revisar = h('button', { type: 'button', class: 'btn btn-outline-danger' }, icono('clock-history'), ' Revisión retrospectiva del paciente seleccionado');
  revisar.addEventListener('click', async () => {
    if (!S.paciente) { mostrarError(new Error('Selecciona antes un paciente.')); return; }
    try {
      const r = await api('GET', `/pacientes/${encodeURIComponent(S.paciente)}/revision-alergias`);
      resultado.replaceChildren(h('div', { class: 'card card-body shadow-sm' },
        h('p', { class: 'small text-body-secondary' }, `Identificadores revisados: ${r.identificadores.join(', ')} (incluye registros fusionados).`),
        r.alergias.length ? r.alergias.map((a) => h('div', { class: 'mb-3' },
          h('div', { class: 'fw-semibold' }, `${a.alergia} (ATC ${a.codigo_atc}, origen ${a.origen})`),
          a.exposiciones.length ? tablaExposiciones(a.exposiciones)
            : h('p', { class: 'text-success small mb-0' }, icono('check-circle'), ' Sin exposiciones previas a este grupo.')))
          : h('p', { class: 'mb-0' }, 'El paciente no tiene alergias activas registradas.')));
    } catch (e) { mostrarError(e); }
  });
  vista().replaceChildren(cabecera('Registrar alergia', 'Por grupo terapéutico ATC.', revisar), f, resultado);
}

// ---------------------------------------------------------------- constantes (reg_constantes: Clínico y Operativo)

/** Número de un campo de formulario (admite coma decimal); vacío → null. */
const numCampo = (v) => { const t = String(v ?? '').trim().replace(',', '.'); return t === '' ? null : Number(t); };

async function vistaConstantes() {
  const titulo = 'Constantes del paciente';
  const sub = 'Peso, talla, tensión, frecuencia cardiaca, temperatura y saturación. El peso se usa en el cálculo de dosis.';
  if (!S.paciente) { vista().replaceChildren(cabecera(titulo, sub), sinPaciente('y registrar sus constantes')); return; }
  const lista = h('div');
  const cargar = async () => {
    const filas = await api('GET', `/pacientes/${encodeURIComponent(S.paciente)}/constantes`);
    lista.replaceChildren(tabla(['Fecha', 'Peso (kg)', 'Talla (cm)', 'TA (mmHg)', 'FC (lpm)', 'T.ª (°C)', 'SatO₂ (%)', 'Observaciones', 'Registrado por'], filas,
      (c) => [fechaHora(c.fecha), num(c.peso_kg), num(c.talla_cm), c.tas_mmhg === null ? '—' : `${c.tas_mmhg}/${c.tad_mmhg}`, num(c.fc_lpm),
        num(c.temperatura_c), num(c.sato2_pct), c.observaciones || '', h('span', { class: 'mono small' }, c.id_usuario)],
      { vacia: 'Todavía no hay constantes registradas en Farmacia para este paciente.' }));
  };
  const n = (nombre, attrs) => input(nombre, { inputmode: 'decimal', autocomplete: 'off', ...attrs });
  const fechaToma = input('fecha', { type: 'datetime-local', value: ahoraLocalInput() });   // sin min ni max
  const f = h('form', { class: 'card card-body shadow-sm mb-3', novalidate: true },
    h('h2', { class: 'h6 mb-3' }, icono('heart-pulse'), ` Nueva toma · ${S.paciente}`),
    h('div', { class: 'row g-2' },
      h('div', { class: 'col-6 col-md-2' }, campo('Peso (kg)', n('peso_kg', { placeholder: '70,5' }))),
      h('div', { class: 'col-6 col-md-2' }, campo('Talla (cm)', n('talla_cm', { placeholder: '170' }))),
      h('div', { class: 'col-6 col-md-2' }, campo('TA sistólica', n('tas_mmhg', { placeholder: '120', inputmode: 'numeric' }))),
      h('div', { class: 'col-6 col-md-2' }, campo('TA diastólica', n('tad_mmhg', { placeholder: '80', inputmode: 'numeric' }))),
      h('div', { class: 'col-6 col-md-2' }, campo('FC (lpm)', n('fc_lpm', { placeholder: '75', inputmode: 'numeric' }))),
      h('div', { class: 'col-6 col-md-2' }, campo('T.ª (°C)', n('temperatura_c', { placeholder: '36,8' })))),
    h('div', { class: 'row g-2' },
      h('div', { class: 'col-6 col-md-2' }, campo('SatO₂ (%)', n('sato2_pct', { placeholder: '97', inputmode: 'numeric' }))),
      h('div', { class: 'col-12 col-md-4' }, campo('Fecha y hora de la toma', fechaToma, 'Puede ser una fecha pasada.')),
      h('div', { class: 'col-12 col-md-6' }, campo('Observaciones', input('observaciones', { maxlength: '300', placeholder: 'Opcional' })))),
    h('div', {}, h('button', { class: 'btn btn-primary' }, icono('plus-circle'), ' Registrar constantes')));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); limpiarMensajes();
    const d = Object.fromEntries(new FormData(f));
    const cuerpo = { id_paciente: S.paciente };
    for (const k of ['peso_kg', 'talla_cm', 'tas_mmhg', 'tad_mmhg', 'fc_lpm', 'temperatura_c', 'sato2_pct']) {
      const v = numCampo(d[k]);
      if (v !== null) cuerpo[k] = v;
    }
    if (d.observaciones.trim()) cuerpo.observaciones = d.observaciones.trim();
    cuerpo.fecha = isoDeInputLocal(d.fecha);
    try {
      await api('POST', '/constantes', cuerpo);
      toast(`Constantes registradas para ${S.paciente}`);
      f.reset();
      fechaToma.value = ahoraLocalInput();
      await cargar();
    } catch (e) { mostrarError(e); }
  });
  vista().replaceChildren(cabecera(titulo, sub), f, h('div', { class: 'card card-body shadow-sm' }, h('h2', { class: 'h6 mb-3' }, 'Historial de constantes'), lista));
  await cargar();
}

function tablaExposiciones(exp) {
  return tabla(['Fecha', 'Módulo', 'Id usado', 'Medicamento', 'ATC', 'Estado', 'Referencia'], exp, (x) => [
    fechaHora(x.fecha), NOMBRE_MODULO[x.modulo] || x.modulo, h('span', { class: 'mono' }, x.id_paciente), x.medicamento,
    h('span', { class: 'mono' }, x.codigo_atc || '—'), x.estado, h('span', { class: 'mono small' }, x.referencia)]);
}

// ================================================================ ACCESOS DEL PORTAL (farmacéutico)

/** Enlace de entrada directa al portal (el código va tras «#», así no llega a los registros del servidor). */
function enlaceQrPortal(token) {
  return `${location.origin}${location.pathname}#qr=${token}`;
}

/** Código QR que abre «Soy paciente» con la sesión iniciada. Se dibuja en el navegador (sin enviar el código a nadie). */
function cajaQrPortal(r) {
  if (!r.qr_token) return null;
  const url = enlaceQrPortal(r.qr_token);
  let img;
  try {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    img = h('img', { src: qr.createDataURL(5, 2), alt: `Código QR de acceso al portal de ${r.nombre || r.id_paciente}`, class: 'qr-portal' });
  } catch {
    img = h('div', { class: 'alert alert-warning small mb-0' }, 'No se ha podido dibujar el QR (¿sin conexión con el CDN?). Usuario y contraseña siguen sirviendo.');
  }
  const caduca = r.qr_caduca ? new Date(r.qr_caduca.replace(' ', 'T')).toLocaleDateString('es-ES') : '';
  return h('div', { class: 'border rounded p-3 mb-2 text-center' },
    h('div', { class: 'fw-semibold mb-2' }, icono('qr-code'), ' Acceso directo con el móvil'),
    img,
    h('p', { class: 'small text-body-secondary mt-2 mb-0' },
      'Escaneándolo con la cámara se abre «Soy paciente» con la sesión iniciada, sin escribir la contraseña.',
      caduca ? ` Sirve hasta el ${caduca}; al restablecer el acceso se genera uno nuevo y este deja de funcionar.` : '',
      ' Es personal: quien lo tenga puede entrar en el portal.'));
}

/** Usuario, contraseña y PIN recién generados: se ven UNA vez (en la base solo queda el hash). */
function modalCredencialesPortal(r, titulo) {
  const tel = r.telefono_familiares || '93 694 20 28';
  const numero = r.numero_llamada || r.id_paciente;
  const texto = `Portal del paciente · Hospital Les Corts\nPaciente: ${r.nombre || ''} ${r.apellidos || ''} (${r.id_paciente})\n`
    + `Usuario: ${r.usuario}\nContraseña: ${r.contrasena}\n\n`
    + `Consultas telefónicas (teléfono ${tel})\nNº de paciente: ${numero}\nPIN: ${r.pin}\n`
    + `Con este número y este PIN puedes llamar al ${tel} para consultar información sobre tus medicamentos o resolver preguntas rápidas. `
    + 'Solo sirven para la llamada: no dan acceso a tu portal ni a tu historia clínica.';
  const fila = (et, v) => h('div', { class: 'd-flex justify-content-between align-items-center border rounded px-3 py-2 mb-2' },
    h('span', { class: 'text-body-secondary' }, et), h('strong', { class: 'mono fs-5', 'data-no-traducir': '' }, v));
  const copiar = h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm' }, icono('clipboard'), ' Copiar');
  copiar.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(texto); toast('Copiado'); } catch { toast('El navegador no deja copiar: apúntalo a mano.', 'warning'); }
  });
  modal({
    titulo, boton: 'Ya lo he entregado',
    cuerpo: [
      h('p', { class: 'mb-2' }, h('strong', {}, `${r.nombre || ''} ${r.apellidos || ''}`), ' ', h('span', { class: 'mono text-body-secondary' }, r.id_paciente)),
      h('h3', { class: 'h6 mt-2' }, icono('person-lock'), ' Portal del paciente'),
      fila('Usuario', r.usuario), fila('Contraseña', r.contrasena),
      cajaQrPortal(r),
      h('h3', { class: 'h6 mt-3' }, icono('telephone'), ` Consultas telefónicas · ${tel}`),
      fila('Nº de paciente', numero), fila('PIN', r.pin),
      h('div', { class: 'alert alert-info small mb-2' }, icono('info-circle'),
        ` Con el nº de paciente y el PIN, el paciente puede llamar al ${tel} para consultar información sobre sus medicamentos o resolver preguntas rápidas. `,
        'Solo sirven para la consulta telefónica: no abren el portal ni la historia clínica.'),
      h('div', { class: 'alert alert-warning small mt-2 mb-2' }, icono('exclamation-triangle'),
        ' Entrégaselo al paciente ahora. La contraseña no se puede volver a ver: si la pierde, usa «Restablecer».'),
      copiar],
    alConfirmar: async () => {},
  });
}

async function vistaAccesosPortal() {
  const lista = h('div');
  const resultados = h('div');
  const q = input('q', { id: 'acc-buscar', placeholder: 'Nombre, DNI, nº de historia o id del paciente', autocomplete: 'off', value: S.paciente || '' });
  let conAcceso = new Set();
  const cargarLista = async () => {
    const filas = await api('GET', '/portal/accesos');
    conAcceso = new Set(filas.map((f) => f.id_paciente));
    const revisar = filas.filter((f) => f.titular_ok === false).length;
    lista.replaceChildren(
      revisar ? h('div', { class: 'alert alert-warning small' }, icono('exclamation-triangle'),
        ` ${revisar} acceso${revisar === 1 ? '' : 's'} «a revisar»: Urgencias ha dado ese id a otra persona o el paciente ya no existe. `
        + 'No dejan entrar (ni portal, ni QR, ni teléfono). Pulsa «Restablecer» para dárselo al paciente actual con un usuario nuevo, o «Quitar» si ya no existe.') : '',
      tabla(['Paciente', 'Id', 'Usuario', 'Último acceso', 'Estado', 'Dado por', ''], filas, (f) => [
      f.nombre ? `${f.nombre} ${f.apellidos || ''}` : h('span', { class: 'text-body-secondary' }, '— (ya no existe en Urgencias)'),
      h('span', { class: 'mono' }, f.id_paciente), h('span', { class: 'mono' }, f.usuario),
      f.ultimo_acceso ? fechaHora(f.ultimo_acceso) : h('span', { class: 'text-body-secondary' }, 'nunca'),
      f.titular_ok === false ? h('span', { class: 'badge text-bg-warning', title: 'El acceso se dio a otra persona que tenía este id' }, 'a revisar')
        : f.bloqueado ? h('span', { class: 'badge text-bg-danger' }, 'bloqueado') : h('span', { class: 'badge text-bg-success' }, 'activo'),
      f.id_usuario_alta ? `${f.id_usuario_alta} · ${fechaHora(f.fecha_alta)}` : '—',
      h('div', { class: 'd-flex gap-1 justify-content-end' },
        h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => restablecer(f) }, icono('arrow-repeat'), ' Restablecer'),
        h('button', { class: 'btn btn-sm btn-outline-danger', onclick: () => quitar(f) }, icono('x-circle'), ' Quitar'))],
    { vacia: 'Ningún paciente tiene todavía acceso al portal.' }));
  };
  const buscar = async () => {
    const t = q.value.trim();
    if (t.length < 2) { resultados.replaceChildren(); return; }
    try {
      const filas = await api('GET', `/pacientes?${new URLSearchParams({ q: t, campo: 'todos' })}`);
      resultados.replaceChildren(tabla(['Paciente', 'Id', 'Nacimiento', 'NHC', ''], filas.slice(0, 20), (p) => [
        `${p.nombre} ${p.apellidos}`, h('span', { class: 'mono' }, p.id_paciente), p.fecha_nacimiento || '—', p.nhc || '—',
        conAcceso.has(p.id_paciente) ? h('span', { class: 'badge text-bg-secondary' }, 'ya tiene acceso')
          : h('button', { class: 'btn btn-sm btn-success', onclick: () => darAcceso(p) }, icono('key'), ' Dar acceso')],
      { vacia: 'Ningún paciente coincide.' }));
    } catch (e) { mostrarError(e); }
  };
  const darAcceso = async (p) => {
    limpiarMensajes();
    try {
      const r = await api('POST', '/portal/accesos', { id_paciente: p.id_paciente });
      modalCredencialesPortal(r, 'Acceso al portal creado');
      await cargarLista(); await buscar();
    } catch (e) { mostrarError(e); }
  };
  const restablecer = (f) => modal({
    titulo: `Restablecer el acceso de ${f.id_paciente}`, boton: 'Generar contraseña y PIN nuevos',
    cuerpo: h('p', { class: 'small mb-0' }, 'La contraseña y el PIN actuales dejarán de funcionar y se desbloquea el acceso. El usuario no cambia.'),
    alConfirmar: async () => {
      const r = await api('POST', `/portal/accesos/${encodeURIComponent(f.id_paciente)}/restablecer`, {});
      setTimeout(() => modalCredencialesPortal(r, 'Contraseña y PIN nuevos'), 400);
      await cargarLista();
    },
  });
  const quitar = (f) => modal({
    titulo: `Quitar el acceso de ${f.id_paciente}`, boton: 'Quitar acceso', peligro: true,
    cuerpo: h('p', { class: 'small mb-0' }, `${f.nombre || ''} ${f.apellidos || ''} ya no podrá entrar en el portal ni consultar por teléfono. Su historial no se borra; puedes volver a darle acceso cuando quieras.`),
    alConfirmar: async () => {
      await api('DELETE', `/portal/accesos/${encodeURIComponent(f.id_paciente)}`);
      toast(`Acceso de ${f.id_paciente} quitado`); await cargarLista(); await buscar();
    },
  });
  let t = null;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(buscar, 250); });
  vista().replaceChildren(
    cabecera('Accesos del portal', 'Usuario, contraseña y PIN para que el paciente consulte su medicación en el portal y por teléfono.'),
    h('div', { class: 'card card-body shadow-sm mb-4' },
      h('h2', { class: 'h6 mb-2' }, icono('person-plus'), ' Dar acceso a un paciente'),
      h('label', { class: 'visually-hidden', for: 'acc-buscar' }, 'Buscar paciente'), q,
      h('div', { class: 'mt-2' }, resultados),
      h('p', { class: 'small text-body-secondary mb-0 mt-2' }, icono('shield-lock'),
        ' La contraseña se genera al azar y solo se muestra una vez. El PIN del teléfono también es al azar, salvo en los pacientes de los casos, que tienen el PIN fijo que conoce el agente. En la base de datos solo se guarda su huella (hash).')),
    h('h2', { class: 'h5' }, 'Pacientes con acceso'), lista);
  await cargarLista();
  await buscar();
}

// ================================================================ NUEVA PRESCRIPCIÓN (crear a mano / para probar)

/** Valor «AAAA-MM-DDTHH:MM» de ahora, en hora local, para un <input type="datetime-local">. */
const ahoraLocalInput = () => { const d = new Date(); d.setSeconds(0, 0); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
/** «AAAA-MM-DDTHH:MM» (hora local) → ISO 8601 con desfase; si viene vacío o mal, ahora. */
const isoDeInputLocal = (v) => { const d = v ? new Date(v) : new Date(); return (isNaN(d) ? new Date() : d).toISOString().replace(/\.\d+Z$/, '+00:00'); };

async function vistaNuevaPrescripcion() {
  await cargarDiccionarios();
  const unidades = [['mg', 'mg'], ['g', 'g'], ['mL', 'mL'], ['[iU]', 'UI']];
  const med = select('id_medicamento', S.meds.map((m) => [m.id_medicamento, `${m.nombre} (${m.unidad_presentacion})`]));
  const f = h('form', { class: 'card card-body shadow-sm', novalidate: true },
    h('div', { class: 'alert alert-info small' }, icono('info-circle'),
      ' En un hospital la prescripción la genera la planta o Urgencias y Farmacia la valida. Esta pantalla sirve para crear una a mano y poder probar el circuito (validar → dispensar) sin esperar a otro módulo.'),
    h('div', { class: 'row g-2' },
      h('div', { class: 'col-md-4' }, campo('Paciente', input('id_paciente', { value: S.paciente || '', placeholder: 'P00001', required: true }), 'Id del paciente (botones de los casos en «Buscar paciente»).')),
      h('div', { class: 'col-md-4' }, campo('Episodio', input('id_episodio', { value: '', placeholder: 'EP-PRUEBA-1', required: true }), 'El episodio de Urgencias; si está caído, pon un identificador de prueba.')),
      h('div', { class: 'col-md-4' }, campo('Procedencia', select('modulo_origen', [['A', 'A · Urgencias'], ['D', 'D · Hospitalización'], ['E', 'E · Cirugía'], ['B', 'B · Farmacia (manual)']], 'A')))),
    h('div', { class: 'row g-2' },
      h('div', { class: 'col-md-6' }, campo('Medicamento', med)),
      h('div', { class: 'col-md-3' }, campo('Dosis', input('dosis', { type: 'number', step: 'any', min: '0.001', required: true }))),
      h('div', { class: 'col-md-3' }, campo('Unidad de dosis', select('unidad_dosis', unidades, 'mg')))),
    h('div', { class: 'row g-2' },
      h('div', { class: 'col-md-3' }, campo('Vía', select('id_via', S.dicc.vias.map((v) => [v.id_via, v.abreviatura]), 2))),
      h('div', { class: 'col-md-3' }, campo('Frecuencia', select('id_frecuencia', S.dicc.frecuencias.map((x) => [x.id_frecuencia, x.descripcion]), 2))),
      h('div', { class: 'col-md-2' }, campo('Días', input('duracion_dosis_dias', { type: 'number', min: '0', value: '5', required: true }))),
      h('div', { class: 'col-md-2' }, campo('Cantidad', input('cantidad_dispensar', { type: 'number', min: '1', value: '1', required: true }))),
      h('div', { class: 'col-md-2' }, campo('Peso (kg)', input('peso_kg', { type: 'number', step: '0.1', min: '0.3', placeholder: 'opcional' })))),
    h('div', { class: 'row g-2' },
      // Sin min ni max: se aceptan prescripciones con fecha pasada (o futura); por defecto, ahora.
      h('div', { class: 'col-md-4' }, campo('Inicio del tratamiento', input('fecha_inicio_dosis', { type: 'datetime-local', value: ahoraLocalInput(), required: true }),
        'Puede ser una fecha pasada.')),
      h('div', { class: 'col-md-8' }, campo('Motivo', input('motivo', { required: true, maxlength: '255', placeholder: 'p. ej. Infección urinaria' })))),
    h('div', {}, h('button', { class: 'btn btn-success' }, icono('plus-lg'), ' Crear prescripción')));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); limpiarMensajes();
    const d = Object.fromEntries(new FormData(f));
    const cuerpo = {
      id_paciente: d.id_paciente.trim(), id_episodio: d.id_episodio.trim(), modulo_origen: d.modulo_origen,
      id_medicamento: d.id_medicamento, dosis: Number(d.dosis), unidad_dosis: d.unidad_dosis,
      id_via: parseInt(d.id_via, 10), id_frecuencia: parseInt(d.id_frecuencia, 10),
      duracion_dosis_dias: parseInt(d.duracion_dosis_dias, 10), cantidad_dispensar: Number(d.cantidad_dispensar),
      fecha_inicio_dosis: isoDeInputLocal(d.fecha_inicio_dosis), motivo: d.motivo.trim(),
    };
    if (d.peso_kg) cuerpo.peso_kg = Number(d.peso_kg);
    try {
      const r = await api('POST', '/prescripciones', cuerpo);
      S.paciente = cuerpo.id_paciente;
      toast(`Prescripción ${r.prescripcion.id_prescripcion} creada (${r.prescripcion.estado})`);
      ir('/validacion');
    } catch (e) { mostrarError(e); }
  });
  vista().replaceChildren(cabecera('Nueva prescripción', 'Crea una prescripción a mano para probar el circuito: validar y dispensar.'), f);
}

// ================================================================ PACIENTES (técnico y farmacéutico)

async function vistaFicha() {
  const res = h('div');
  const pac = input('id_paciente', { placeholder: 'PAC-0003', value: S.paciente, required: true, id: 'fpac' });
  const form = h('form', { class: 'row g-2 mb-4', novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault(); limpiarMensajes();
    S.paciente = pac.value.trim().toUpperCase();
    try {
      // Buscar por id en la ficha también fija el paciente seleccionado (barra superior).
      if (S.pac?.id_paciente !== S.paciente) { S.pac = await api('GET', `/pacientes/${encodeURIComponent(S.paciente)}/cabecera`); pintarBarraPaciente(); }
      pintarFicha(res, await api('GET', `/pacientes/${encodeURIComponent(S.paciente)}/ficha`), () => form.requestSubmit());
    }
    catch (e) { res.replaceChildren(); mostrarError(e); }
  } }, h('div', { class: 'col-auto' }, h('label', { class: 'visually-hidden', for: 'fpac' }, 'Paciente'), pac),
     h('div', { class: 'col-auto' }, h('button', { class: 'btn btn-primary' }, icono('search'), ' Buscar')));
  vista().replaceChildren(cabecera('Ficha farmacológica', 'Alergias, medicación de todos los episodios y trazabilidad de cada dispensación.'), form, res);
  if (S.paciente) form.requestSubmit();
}

function pintarFicha(destino, f, recargar) {
  const p = f.paciente;
  const activas = f.prescripciones.filter((x) => ['pendiente', 'validada', 'bloqueada', 'dispensada'].includes(x.estado));
  const acciones = (pr) => (puede('prescripcion.suspender') && ['pendiente', 'bloqueada', 'validada', 'dispensada'].includes(pr.estado))
    ? [h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => modalSuspender(pr, recargar) }, icono('pause-circle'), ' Suspender')] : [];
  destino.replaceChildren(
    h('div', { class: 'card mb-3 shadow-sm' }, h('div', { class: 'card-body d-flex flex-wrap gap-4' },
      h('div', {}, h('div', { class: 'small text-body-secondary' }, 'Paciente'), h('div', { class: 'fw-semibold' }, `${p.nombre} ${p.apellidos}`)),
      h('div', {}, h('div', { class: 'small text-body-secondary' }, 'Id'), h('div', { class: 'mono' }, p.id_paciente)),
      h('div', {}, h('div', { class: 'small text-body-secondary' }, 'Nacimiento'), h('div', {}, p.fecha_nacimiento)),
      h('div', {}, h('div', { class: 'small text-body-secondary' }, 'Episodios'),
        h('div', {}, f.episodios.map((e) => h('span', { class: `badge me-1 ${e.fecha_fin ? 'text-bg-light border' : 'text-bg-primary'}` }, e.id_episodio, e.fecha_fin ? '' : ' (abierto)')))),
      h('div', { class: 'ms-auto align-self-center d-flex flex-wrap gap-2' },
        puede('portal.gestionar') ? h('a', { class: 'btn btn-sm btn-outline-secondary', href: '#accesos' }, icono('key'), ' Acceso al portal') : null,
        puede('alergia.registrar') ? h('a', { class: 'btn btn-sm btn-outline-danger', href: '#alergias' }, icono('plus-circle'), ' Registrar alergia') : null))),
    h('div', { class: 'card mb-4 shadow-sm' }, h('div', { class: 'card-header fw-semibold' }, icono('exclamation-diamond'), ' Alergias (por grupo ATC)'),
      h('div', { class: 'card-body' }, tabla(['Grupo ATC', 'Descripción', 'Criticidad', 'Verificación', 'Reacción'], f.alergias, (a) => [
        h('span', {}, h('span', { class: 'badge text-bg-danger mono' }, a.codigo_atc), ' ', h('span', { class: 'small' }, a.grupo_atc)),
        h('span', {}, a.descripcion, a.origen === 'urgencias' ? h('span', { class: 'badge text-bg-light border ms-1', title: 'Registrada por Urgencias (módulo A)' }, 'Urgencias') : null), h('span', { class: `badge text-bg-${a.criticidad === 'baja' ? 'warning' : 'danger'}` }, a.criticidad),
        a.estado_verificacion, a.reaccion || '—'], { vacia: 'Sin alergias registradas.' }))),
    h('h2', { class: 'h5' }, `Medicación activa (${activas.length})`),
    ...(activas.length ? activas.map((pr) => tarjetaPrescripcion(pr, acciones(pr))) : [h('p', { class: 'text-body-secondary' }, 'Sin medicación activa.')]),
    h('h2', { class: 'h5 mt-4' }, 'Historial farmacológico (todos los episodios)'),
    tabla(['Prescripción', 'Episodio', 'Medicamento', 'Dosis', 'Estado', 'Prescrito', 'Validado', 'Dispensado'], f.prescripciones, (x) => [
      h('span', { class: 'mono' }, x.id_prescripcion), x.id_episodio, x.medicamento, `${num(x.dosis)} ${x.unidad_dosis}`, badgeEstado(x.estado),
      `${x.id_prescriptor} · ${fechaHora(x.fecha_prescripcion)}`, x.id_validador ? `${x.id_validador} · ${fechaHora(x.fecha_validacion)}` : '—',
      (x.dispensaciones || []).filter((d) => d.tipo === 'dispensacion').map((d) => `${d.id_usuario} (${d.lote}, ${d.cantidad})`).join(', ') || '—']));
}

async function vistaHistorial() {
  const cont = h('div');
  const fTipo = select('tipo', [['', 'Todos los movimientos'], ['dispensacion', 'Dispensaciones'], ['devolucion', 'Devoluciones'], ['entrada', 'Entradas'], ['baja', 'Bajas']], 'dispensacion');
  const fPac = input('id_paciente', { placeholder: 'Paciente (PAC-…)', value: S.paciente });
  const verCoste = puede('coste.consultar');
  const puedeDevolver = puede('devolucion.registrar');
  const cargar = async () => {
    const q = new URLSearchParams();
    if (fTipo.value) q.set('tipo', fTipo.value);
    if (fPac.value.trim()) q.set('id_paciente', fPac.value.trim().toUpperCase());
    try {
      const filas = await api('GET', '/movimientos?' + q);
      const cols = ['Fecha', 'Tipo', 'Medicamento', 'Lote', 'Cantidad', 'Paciente', 'Prescripción', 'Destino', 'Usuario'];
      if (verCoste) cols.push('Coste');
      if (puedeDevolver) cols.push('');
      cont.replaceChildren(tabla(cols, filas, (m) => {
        const c = [fechaHora(m.fecha), m.tipo, m.medicamento, h('span', { class: 'mono' }, m.lote), `${m.cantidad} ${m.unidad_presentacion}`,
          m.id_paciente || '—', h('span', { class: 'mono' }, m.id_prescripcion || '—'), m.destino_servicio || '—', m.id_usuario];
        if (verCoste) c.push(euros(m.coste_total));
        if (puedeDevolver) {
          c.push(m.tipo === 'dispensacion' && m.id_prescripcion && m.id_stock
            ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => modalDevolucion(m, cargar) }, icono('arrow-return-left'), ' Devolver') : '');
        }
        return c;
      }, { vacia: 'Sin movimientos con esos filtros.' }));
    } catch (e) { mostrarError(e); }
  };
  fTipo.addEventListener('change', cargar);
  fPac.addEventListener('change', cargar);
  vista().replaceChildren(cabecera('Historial y trazabilidad', 'Quién hizo cada operación, cuándo, de qué lote y en qué cantidad.'),
    h('div', { class: 'row g-2 mb-3' }, h('div', { class: 'col-md-4' }, fTipo), h('div', { class: 'col-md-4' }, fPac)), cont);
  await cargar();
}

/** Devolución a farmacia de unidades no administradas: vuelven al mismo lote y restan del gasto del paciente. */
function modalDevolucion(m, alTerminar) {
  const cant = h('input', { class: 'form-control', type: 'number', min: '1', max: String(m.cantidad), value: '1', id: 'dev-cant' });
  const mot = h('input', { class: 'form-control', id: 'dev-mot', maxlength: '255', placeholder: 'Dosis no administradas tras la suspensión…' });
  modal({
    titulo: `Devolución de ${m.id_prescripcion}`, boton: 'Registrar devolución',
    cuerpo: [h('p', { class: 'small' }, `${m.medicamento} · lote ${m.lote} · dispensadas ${m.cantidad} ${m.unidad_presentacion}`),
      campo('Cantidad devuelta', cant), campo('Motivo', mot)],
    valido: () => Number.isInteger(Number(cant.value)) && Number(cant.value) >= 1 && Number(cant.value) <= m.cantidad && mot.value.trim().length >= 5,
    alConfirmar: async () => {
      await api('POST', `/prescripciones/${m.id_prescripcion}/devolucion`, { id_stock: m.id_stock, cantidad: parseInt(cant.value, 10), motivo: mot.value.trim() });
      toast(`Devolución registrada en el lote ${m.lote}`); alTerminar();
    },
  });
}

// ================================================================ GESTIÓN CLÍNICA

async function vistaIndicadores() {
  const cont = h('div');
  const cargar = async (q = '') => {
    try {
      const d = await api('GET', '/indicadores' + (q ? '?' + q : ''));
      const totalPresc = d.prescripciones_por_estado.reduce((s, x) => s + x.n, 0);
      const barras = d.prescripciones_por_estado.map((x) => {
        const bar = h('div', { class: `progress-bar bg-${COLOR_ESTADO[x.estado] || 'secondary'}` });
        bar.style.width = `${totalPresc ? (100 * x.n / totalPresc) : 0}%`;   // CSSOM: compatible con la CSP
        return h('div', { class: 'mb-2' }, h('div', { class: 'd-flex justify-content-between small' }, h('span', {}, x.estado), h('span', {}, x.n)),
          h('div', { class: 'progress', role: 'progressbar', 'aria-label': x.estado, 'aria-valuenow': String(x.n), 'aria-valuemin': '0', 'aria-valuemax': String(totalPresc) }, bar));
      });
      cont.replaceChildren(
        h('p', { class: 'small text-body-secondary' }, `Periodo ${d.periodo.desde} → ${d.periodo.hasta}. Solo datos agregados, sin datos de pacientes.`),
        h('h2', { class: 'h6 text-uppercase text-body-secondary' }, 'Actividad y seguridad'),
        h('div', { class: 'row g-3 mb-4' },
          kpi(totalPresc, 'Prescripciones', 'prescription2'),
          kpi(d.bloqueos.total, 'Bloqueos generados', 'slash-circle', 'danger'),
          kpi(d.bloqueos.tasa_forzado === null ? '—' : `${num(d.bloqueos.tasa_forzado * 100)} %`, 'Bloqueos ignorados (forzados)', 'unlock', 'warning'),
          kpi(num(d.validacion.minutos_medios), 'Min. medios hasta validar', 'stopwatch', 'info'),
          kpi(d.lotes_caducados_con_stock.lotes, `Lotes caducados con stock (${d.lotes_caducados_con_stock.unidades} uds)`, 'calendar-x', 'danger')),
        h('h2', { class: 'h6 text-uppercase text-body-secondary' }, 'Antibióticos, pediatría e intervenciones'),
        h('div', { class: 'row g-3 mb-4' },
          kpi(d.antibioticos.prescripciones, 'Prescripciones de antibióticos (J01)', 'virus'),
          kpi(d.antibioticos.restringidos_validados, 'Restringidos validados', 'lock', 'dark'),
          kpi(d.antibioticos.cambiados_tras_cultivo, 'Antibióticos cambiados (sustituidos)', 'arrow-left-right', 'info'),
          kpi(d.pediatria.porcentaje_con_peso === null ? '—' : `${num(d.pediatria.porcentaje_con_peso)} %`, `Pediátricas con peso (${d.pediatria.con_peso}/${d.pediatria.prescripciones})`, 'person-arms-up', 'success'),
          kpi(d.intervenciones.suspensiones + d.intervenciones.cancelaciones, 'Intervenciones (suspensiones y cancelaciones)', 'clipboard2-pulse', 'secondary')),
        h('div', { class: 'row g-3' },
          h('div', { class: 'col-lg-4' }, tarjeta('Prescripciones por estado', barras)),
          h('div', { class: 'col-lg-3' }, tarjeta('Por módulo de origen', tabla(['Módulo', 'N'], d.prescripciones_por_modulo, (x) => [x.modulo_origen, x.n]))),
          h('div', { class: 'col-lg-5' }, tarjeta('Alertas por tipo, severidad y estado', tabla(['Tipo', 'Severidad', 'Estado', 'N'], d.alertas, (x) => [x.tipo, badgeSev(x.severidad), x.estado, x.n]))),
          h('div', { class: 'col-lg-6' }, tarjeta('Unidades de antibiótico dispensadas por servicio', tabla(['Servicio', 'Unidades'], d.antibioticos.unidades_por_servicio, (x) => [x.servicio, x.unidades])))));
    } catch (e) { mostrarError(e); }
  };
  vista().replaceChildren(cabecera('Indicadores de actividad y calidad', 'Seguridad de la prescripción, antibióticos y proceso farmacéutico.'), filtroPeriodo(cargar), cont);
  await cargar();
}

async function vistaConsultas() {
  const preguntas = await api('GET', '/consultas');
  const res = h('div');
  let q = '';
  const lanzar = async (p) => {
    limpiarMensajes();
    try {
      const r = await api('GET', `/consultas/${p.codigo}` + (q ? '?' + q : ''));
      res.replaceChildren(h('div', { class: 'card shadow-sm' }, h('div', { class: 'card-header fw-semibold' }, icono('chat-square-text'), ' ', r.pregunta),
        h('div', { class: 'card-body' }, tabla(r.columnas.map((c) => c.replaceAll('_', ' ')), r.filas, (f) => r.columnas.map((c) => f[c] ?? '—'), { vacia: 'Sin resultados en el periodo.' }))));
    } catch (e) { mostrarError(e); }
  };
  vista().replaceChildren(
    cabecera('Consultas', 'Preguntas frecuentes respondidas con consultas SQL fijas sobre los datos reales.'),
    filtroPeriodo((nuevo) => { q = nuevo; toast('Periodo aplicado: vuelve a lanzar la pregunta', 'info'); }),
    h('div', { class: 'row g-3' },
      h('div', { class: 'col-lg-5' }, h('div', { class: 'list-group shadow-sm' }, preguntas.map((p) =>
        h('button', { type: 'button', class: 'list-group-item list-group-item-action pregunta-btn', onclick: () => lanzar(p) },
          h('span', { class: `badge me-2 ${p.ambito === 'economico' ? 'perfil-ECONOMICO' : 'perfil-GESTION'}` }, p.ambito === 'economico' ? '€' : 'Q'), p.pregunta)))),
      h('div', { class: 'col-lg-7' }, res)),
    h('p', { class: 'small text-body-secondary mt-3' }, icono('info-circle'),
      ' Las preguntas en lenguaje libre con IA no están activadas: hace falta un proveedor de IA y validar el SQL que genere antes de ejecutarlo.'));
}

// ================================================================ ADMINISTRACIÓN ECONÓMICA

async function vistaGasto() {
  const cont = h('div');
  const cargar = async (q = '') => {
    try {
      const d = await api('GET', '/costes/resumen' + (q ? '?' + q : ''));
      const csv = () => descargarCsv(`gasto-farmaceutico-${sufijoPeriodo(q)}.csv`, ['Tipo', 'Concepto', 'Unidades', 'Gasto neto (€)'], [
        ['Total', 'Gasto farmacéutico neto', '', d.total_neto], ['Total', 'Antibióticos (J01)', '', d.antibioticos], ['Total', 'Uso restringido', '', d.restringidos],
        ...d.por_modulo.map((x) => ['Módulo', `${x.modulo_origen} ${NOMBRE_MODULO[x.modulo_origen] || ''}`, '', x.neto]),
        ...d.por_servicio.map((x) => ['Servicio', x.servicio, '', x.neto]),
        ...d.por_medicamento.map((x) => ['Medicamento', x.nombre, x.unidades, x.neto])]);
      cont.replaceChildren(
        h('div', { class: 'd-flex justify-content-end mb-2' }, botonCsv(csv)),
        h('div', { class: 'row g-3 mb-4' },
          kpi(euros(d.total_neto), 'Gasto farmacéutico neto', 'cash-coin', 'success'),
          kpi(euros(d.antibioticos), 'Antibióticos (J01)', 'virus', 'primary'),
          kpi(euros(d.restringidos), 'Uso restringido', 'lock', 'dark'),
          kpi(d.coste_medio_paciente === null ? '—' : euros(d.coste_medio_paciente), `Coste medio por paciente (${d.pacientes})`, 'person', 'secondary')),
        h('div', { class: 'row g-3' },
          h('div', { class: 'col-lg-4' }, tarjeta('Gasto por módulo de origen', tabla(['Módulo', 'Neto'], d.por_modulo, (x) => [x.modulo_origen, euros(x.neto)]))),
          h('div', { class: 'col-lg-4' }, tarjeta('Gasto por servicio destino', tabla(['Servicio', 'Neto'], d.por_servicio, (x) => [x.servicio, euros(x.neto)]))),
          h('div', { class: 'col-lg-4' }, tarjeta('Consumo por medicamento', tabla(['Medicamento', 'Uds', 'Neto'], d.por_medicamento, (x) => [
            h('span', {}, x.nombre, x.restringido ? h('span', { class: 'badge text-bg-dark ms-1' }, 'restr.') : null), `${x.unidades}`, euros(x.neto)])))));
    } catch (e) { mostrarError(e); }
  };
  vista().replaceChildren(cabecera('Gasto farmacéutico', 'Neto = dispensado − devuelto, al coste del momento de cada movimiento.'), filtroPeriodo(cargar), cont);
  await cargar();
}

async function vistaCostesPaciente() {
  const cont = h('div');
  const detalle = h('div');
  let q = '';
  const verDetalle = async (id) => {
    try {
      const d = await api('GET', `/costes/pacientes/${encodeURIComponent(id)}` + (q ? '?' + q : ''));
      detalle.replaceChildren(h('div', { class: 'card mt-4 shadow-sm' },
        h('div', { class: 'card-header d-flex' }, h('span', { class: 'fw-semibold' }, `Detalle ${d.id_paciente}`), h('span', { class: 'ms-auto' }, 'Total neto ', h('strong', {}, euros(d.total_neto)))),
        h('div', { class: 'card-body' }, tabla(['Episodio', 'Medicamento', 'ATC', 'Unidades netas', 'Coste neto'], d.detalle, (x) => [
          h('span', { class: 'mono' }, x.id_episodio), x.medicamento, h('span', { class: 'mono' }, x.codigo_atc), `${x.unidades_netas} ${x.unidad_presentacion}`, euros(x.coste_neto)]))));
      detalle.scrollIntoView({ behavior: 'smooth' });
    } catch (e) { mostrarError(e); }
  };
  const cargar = async (nuevoQ = '') => {
    q = nuevoQ; detalle.replaceChildren();
    try {
      const filas = await api('GET', '/costes/pacientes' + (q ? '?' + q : ''));
      const csv = () => descargarCsv(`coste-por-paciente-${sufijoPeriodo(q)}.csv`, ['Paciente', 'Episodios', 'Dispensado (€)', 'Devuelto (€)', 'Neto (€)'],
        filas.map((f) => [f.id_paciente, f.episodios, f.coste_dispensado, f.coste_devuelto, f.coste_neto]));
      cont.replaceChildren(h('div', { class: 'd-flex justify-content-end mb-2' }, botonCsv(csv)), tabla(['Paciente', 'Episodios', 'Dispensado', 'Devuelto', 'Neto', ''], filas, (f) => [
        h('span', { class: 'mono' }, f.id_paciente), f.episodios, euros(f.coste_dispensado), euros(f.coste_devuelto),
        h('strong', {}, euros(f.coste_neto)), h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => verDetalle(f.id_paciente) }, 'Detalle')]));
    } catch (e) { mostrarError(e); }
  };
  vista().replaceChildren(cabecera('Coste por paciente', 'Solo se muestra el identificador del paciente (minimización de datos).'), filtroPeriodo(cargar), cont, detalle);
  await cargar();
}

async function vistaEpisodios() {
  const cont = h('div');
  const cargar = async (q = '') => {
    try {
      const filas = await api('GET', '/costes/episodios' + (q ? '?' + q : ''));
      const csv = () => descargarCsv(`coste-por-episodio-${sufijoPeriodo(q)}.csv`, ['Paciente', 'Episodio', 'Abierto en', 'Inicio', 'Fin', 'Medicamentos', 'Coste neto (€)'],
        filas.map((e) => [e.id_paciente, e.id_episodio, e.modulo_apertura, e.fecha_inicio, e.fecha_fin, e.medicamentos, e.neto]));
      cont.replaceChildren(h('div', { class: 'd-flex justify-content-end mb-2' }, botonCsv(csv)), tabla(['Paciente', 'Episodio', 'Abierto en', 'Inicio', 'Fin', 'Medicamentos', 'Coste neto'], filas, (e) => [
        h('span', { class: 'mono' }, e.id_paciente), h('span', { class: 'mono' }, e.id_episodio), e.modulo_apertura,
        fechaHora(e.fecha_inicio), fechaHora(e.fecha_fin), e.medicamentos, h('strong', {}, euros(e.neto))]));
    } catch (e) { mostrarError(e); }
  };
  vista().replaceChildren(cabecera('Coste por episodio', 'Para comparar un ingreso con su reingreso (p. ej. caso 1 → caso 10, mismo paciente).'), filtroPeriodo(cargar), cont);
  await cargar();
}

async function vistaInventario() {
  const d = await api('GET', '/costes/inventario');
  const csv = () => descargarCsv(`valor-inventario-${new Date().toLocaleDateString('sv-SE')}.csv`, ['Almacén', 'Nombre', 'Unidades', 'Vigente (€)', 'Caducado (€)'],
    [...d.por_almacen.map((a) => [a.id_almacen, a.nombre, a.unidades, a.valor_vigente, a.valor_caducado]), ['Total', '', '', d.total_vigente, d.total_caducado]]);
  vista().replaceChildren(cabecera('Valor del inventario', 'Existencias valoradas al coste unitario actual del catálogo.', botonCsv(csv)),
    h('div', { class: 'row g-3 mb-4' },
      kpi(euros(d.total_vigente), 'Valor del stock vigente', 'boxes', 'success'),
      kpi(euros(d.total_caducado), 'Valor caducado pendiente de baja', 'calendar-x', 'danger')),
    tarjeta('Por almacén', tabla(['Almacén', 'Nombre', 'Unidades', 'Vigente', 'Caducado'], d.por_almacen, (a) => [
      a.id_almacen, a.nombre, a.unidades, euros(a.valor_vigente), euros(a.valor_caducado)])));
}

// ================================================================ PACIENTE SELECCIONADO (como en la demo del profesor)

// El paciente se busca a mano en «Pacientes» (Urgencias lo registra en vivo); no hay accesos directos a los casos.
const COLOR_ESTADO_PAC = { ingresado: 'success', urgencias: 'warning', alta: 'secondary', 'sin episodio': 'light' };

async function seleccionarPaciente(id, irA = '/ficha', { silencioso = false } = {}) {
  if (!silencioso) limpiarMensajes();
  try {
    S.pac = await api('GET', `/pacientes/${encodeURIComponent(id)}/cabecera`);
    S.paciente = S.pac.id_paciente;
    guardarSesion('farm_paciente', S.paciente);   // el paciente se recuerda mientras dure la pestaña (guía §13.10)
    if (!silencioso) toast(`Paciente seleccionado: ${S.pac.nombre} ${S.pac.apellidos}`, 'info');
    // Si ya se está en esa página, cambiar el hash no la repinta: se repinta a mano con el paciente nuevo.
    if (irA && location.hash !== '#' + irA.replace(/^\//, '')) ir(irA); else { pintarBarraPaciente(); if (!silencioso) navegar(); }
  } catch (e) { if (!silencioso) mostrarError(e); }
}

function guardarSesion(clave, valor) {
  try { if (valor) sessionStorage.setItem(clave, valor); else sessionStorage.removeItem(clave); } catch { /* sin almacenamiento */ }
}
function leerSesion(clave) { try { return sessionStorage.getItem(clave) || ''; } catch { return ''; } }

function quitarPaciente() {
  S.pac = null; S.paciente = '';
  guardarSesion('farm_paciente', '');
  pintarBarraPaciente();
}

function pintarBarraPaciente() {
  const caja = $('#barra-paciente');
  if (!caja) return;
  if (!S.pac || S.yo?.tipo === 'paciente' || !puede('paciente.consultar')) { caja.replaceChildren(); return; }
  const p = S.pac;
  const sexo = { male: 'Hombre', female: 'Mujer' }[p.sexo] || '';
  const u = p.ubicacion;
  caja.replaceChildren(h('div', { class: 'card shadow-sm mb-3 barra-paciente' }, h('div', { class: 'card-body py-2 d-flex flex-wrap align-items-center gap-3' },
    avatar(p.id_paciente, 40),
    h('div', { class: 'me-auto' },
      h('div', { class: 'fw-semibold' }, p.sin_identificar ? `Paciente sin identificar · ${p.id_paciente}` : `${p.nombre} ${p.apellidos}`),
      p.fusionado_en ? h('div', { class: 'small text-danger' }, icono('sign-merge-left'), ` Registro fusionado en ${p.fusionado_en}: usa ese identificador`) : null,
      p.registros_unidos?.length ? h('div', { class: 'small text-body-secondary' }, icono('link-45deg'), ` También: ${p.registros_unidos.join(', ')}`) : null,
      h('div', { class: 'small text-body-secondary' }, [sexo, p.edad === null ? 'edad desconocida' : `${p.edad} años`, p.peso_kg ? `${num(p.peso_kg)} kg${p.peso?.metodo === 'estimated' ? ' (estimado)' : ''}` : null,
        p.nhc ? `NHC ${p.nhc}` : null, p.dni || null].filter(Boolean).join(' · '))),
    ...p.alergias.map((a) => h('span', { class: 'badge text-bg-danger' }, icono('exclamation-triangle'), ` Alergia: ${a}`)),
    p.fg ? h('span', { class: `badge ${p.fg.valor < 60 ? 'text-bg-warning' : 'text-bg-light border'}`, title: 'Filtrado glomerular (módulo C)' }, `FG ${num(p.fg.valor)} mL/min`) : null,
    p.potasio ? h('span', { class: `badge ${p.potasio.valor >= 6.5 ? 'text-bg-danger' : p.potasio.valor > 5.1 || p.potasio.valor < 3.5 ? 'text-bg-warning' : 'text-bg-light border'}`, title: 'Potasio (módulo C)' },
      `K ${num(p.potasio.valor)} mmol/L${p.potasio.valor >= 6.5 ? ' · CRÍTICO' : ''}`) : null,
    p.embarazo ? h('span', { class: 'badge text-bg-danger', title: p.embarazo }, icono('gender-female'), ' Embarazo') : null,
    u?.cama || u?.servicio ? h('span', { class: 'badge text-bg-light border', title: 'Ubicación (módulo D)' }, icono('hospital'), ` ${[u.servicio, u.cama ? 'cama ' + u.cama : null].filter(Boolean).join(' · ')}`) : null,
    u?.aislamiento ? h('span', { class: 'badge text-bg-danger', title: 'Aislamiento activo (módulo D)' }, icono('shield-exclamation'), ` ${/^aislamiento/i.test(u.aislamiento) ? u.aislamiento : 'Aislamiento ' + u.aislamiento}${u.microorganismo ? ' · ' + u.microorganismo : ''}`) : null,
    p.interprete?.necesita ? h('span', { class: 'badge text-bg-info', title: 'Módulo A' }, icono('translate'), ` Intérprete${p.interprete.idioma ? ' · ' + p.interprete.idioma : ''}`) : null,
    p.posible_duplicado?.length ? h('span', { class: 'badge text-bg-warning' }, icono('people'), ` Posible duplicado: ${p.posible_duplicado.join(', ')}`) : null,
    p.episodio ? h('span', { class: 'small text-body-secondary' }, [p.episodio.id_episodio, p.episodio.num_ingreso].filter(Boolean).join(' · '), ' ',
      h('span', { class: `badge text-bg-${COLOR_ESTADO_PAC[p.estado] || 'light'}` }, p.estado)) : null,
    h('a', { class: 'btn btn-sm btn-outline-secondary', href: '#pacientes' }, icono('arrow-left-right'), ' Cambiar'),
    h('button', { class: 'btn btn-sm btn-outline-secondary', 'aria-label': 'Quitar paciente seleccionado',
      onclick: () => quitarPaciente() }, icono('x-lg')))));
}

async function vistaPacientes() {
  const q = input('q', { id: 'buscar-pac', placeholder: 'p. ej. oliveras carmen · 40873215 · HC-100003 · ING-2026-0102', autocomplete: 'off' });
  const campoSel = select('campo', [['todos', 'Buscar en todo'], ['nombre', 'Nombre y apellidos'], ['dni', 'DNI / documento'], ['nhc', 'Nº historia clínica'], ['ingreso', 'Nº de ingreso']]);
  const res = h('div');
  const contador = h('span', { class: 'small text-body-secondary' });
  let t = null;
  const buscar = async () => {
    try {
      const filas = await api('GET', `/pacientes?${new URLSearchParams({ q: q.value.trim(), campo: campoSel.value })}`);
      contador.textContent = `${filas.length} resultado(s)`;
      res.replaceChildren(tabla(['Paciente', 'Edad', 'NHC', 'DNI', 'Nº ingreso', 'Estado', 'Alertas', ''], filas, (p) => [
        h('span', { class: 'd-flex align-items-center gap-2' }, avatar(p.id_paciente, 28), h('span', { class: 'fw-semibold' }, `${p.apellidos}, ${p.nombre}`)),
        `${p.edad ?? '?'} · ${{ male: 'M', female: 'F' }[p.sexo] || '—'}`, p.nhc || '—', p.dni || '—', p.episodio?.num_ingreso || '—',
        h('span', { class: `badge text-bg-${COLOR_ESTADO_PAC[p.estado] || 'light'} ${p.estado === 'sin episodio' ? 'border' : ''}` }, p.estado),
        h('span', {}, ...p.alergias.map((a) => h('span', { class: 'badge text-bg-danger me-1' }, a)),
          p.posible_duplicado.length ? h('span', { class: 'badge text-bg-warning' }, icono('people'), ` posible duplicado ${p.posible_duplicado.join(', ')}`) : null),
        h('button', { class: 'btn btn-sm btn-primary', onclick: () => seleccionarPaciente(p.id_paciente) }, 'Seleccionar')],
      { vacia: 'Ningún paciente coincide.' }));
    } catch (e) { mostrarError(e); }
  };
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(buscar, 250); });
  campoSel.addEventListener('change', buscar);
  vista().replaceChildren(
    cabecera('Pacientes', 'Busca por nombre, DNI, nº de historia clínica o nº de ingreso (sin importar acentos, mayúsculas ni el orden de los apellidos).'),
    h('div', { class: 'card card-body shadow-sm mb-3' },
      h('div', { class: 'row g-2 align-items-center' },
        h('div', { class: 'col-md-7' }, h('label', { class: 'visually-hidden', for: 'buscar-pac' }, 'Buscar paciente'), q),
        h('div', { class: 'col-md-3' }, campoSel), h('div', { class: 'col-md-2 text-md-end' }, contador))),
    res);
  q.focus();
  await buscar();
}

function sinPaciente(que) {
  return h('div', { class: 'alert alert-secondary' }, icono('person-x'), ` Ningún paciente seleccionado. Busca uno en `,
    h('a', { href: '#pacientes' }, 'Pacientes'), ` para ver ${que}.`);
}

const COLOR_INTERP = { normal: 'success', alto: 'warning', bajo: 'warning', 'crítico': 'danger', 'patológico': 'danger' };

async function vistaResultados() {
  if (!S.paciente) { vista().replaceChildren(cabecera('Resultados del paciente', 'Laboratorio e imagen del módulo C.'), sinPaciente('sus resultados')); return; }
  const r = await api('GET', `/pacientes/${encodeURIComponent(S.paciente)}/resultados`);
  vista().replaceChildren(cabecera('Resultados del paciente', 'Laboratorio e imagen del módulo C. Farmacia los consulta por contrato JSON; no guarda copia.'),
    ...(r.length ? r.map((s) => h('div', { class: 'card shadow-sm mb-3' },
      h('div', { class: 'card-header d-flex flex-wrap gap-2 align-items-center' },
        h('span', { class: 'fw-semibold' }, s.nombre), h('span', { class: 'badge text-bg-light border' }, s.tipo),
        h('span', { class: 'mono small' }, s.id_solicitud), h('span', { class: 'badge text-bg-success' }, s.estado),
        h('span', { class: 'ms-auto small text-body-secondary' }, fechaHora(s.fecha_resultado))),
      h('div', { class: 'card-body' },
        s.informe ? h('p', { class: 'mb-2' }, s.informe) : null,
        s.validado_por ? h('p', { class: 'small text-body-secondary mb-2' }, `Validado por ${s.validado_por}`) : null,
        s.parametros.length ? tabla(['Parámetro', 'Resultado', 'Unidad', 'Referencia', '', 'LOINC'], s.parametros, (p) => [
          p.nombre, h('strong', {}, p.valor), p.unidad || '', p.referencia || '—',
          h('span', { class: `badge text-bg-${COLOR_INTERP[p.interpretacion] || 'light'}` }, p.interpretacion || ''), h('span', { class: 'mono' }, p.loinc || '')]) : null)))
      : [h('p', { class: 'text-body-secondary' }, 'El módulo C no tiene resultados validados para este paciente.')]));
}

// ================================================================ STOCK Y CATÁLOGO · CONSUMO Y ROTACIÓN

async function vistaCatalogo() {
  const [d, imgs] = await Promise.all([api('GET', '/stock/resumen'), mapaImagenes()]);
  const verCoste = d.medicamentos.some((m) => 'coste_unitario' in m);
  const nivel = (m) => {
    const bar = h('div', { class: `progress-bar ${m.bajo_minimo ? 'bg-danger' : 'bg-success'}` });
    bar.style.width = `${Math.min(100, m.stock_minimo ? (100 * m.stock_central) / (m.stock_minimo * 3) : 100)}%`;
    return h('div', { class: 'nivel-stock' }, h('div', { class: 'progress', role: 'progressbar', 'aria-label': `Nivel de ${m.nombre}`,
      'aria-valuenow': String(m.stock_central), 'aria-valuemin': '0', 'aria-valuemax': String(m.stock_minimo * 3) }, bar),
      h('div', { class: 'small' }, m.bajo_minimo ? h('strong', { class: 'text-danger' }, 'BAJO MÍNIMO') : `mínimo ${m.stock_minimo}`));
  };
  const cols = ['Medicamento', 'ATC', 'Vía', 'Stock (central / total)', 'Nivel', 'Caduca', ...(verCoste ? ['Coste'] : []), 'Marcas'];
  vista().replaceChildren(
    cabecera('Stock y catálogo', 'Medicamentos, nivel frente al mínimo y próxima caducidad (solo lotes no caducados).',
      puede('stock.entrada') ? h('a', { class: 'btn btn-outline-primary', href: '#reposicion' }, icono('box-arrow-in-down'), ' Reposición') : null),
    h('div', { class: 'row g-3 mb-4' },
      kpi(d.kpis.medicamentos, 'Medicamentos en catálogo', 'capsule'),
      kpi(d.kpis.bajo_minimo, 'Bajo el mínimo', 'graph-down-arrow', 'danger'),
      kpi(d.kpis.lotes_caducan_60_dias, 'Lotes caducan < 60 días', 'calendar-event', 'warning'),
      kpi(d.kpis.lotes_registrados, 'Lotes registrados', 'boxes', 'secondary')),
    tabla(cols, d.medicamentos, (m) => [
      h('span', { class: 'd-flex align-items-center gap-2' }, imgMed(imgs[m.id_medicamento], m.nombre, 'sm'),
        h('span', {}, h('span', { class: 'fw-semibold' }, m.nombre), h('div', { class: 'small text-body-secondary' }, m.presentacion))),
      h('span', { class: 'mono' }, m.codigo_atc), m.via, `${m.stock_central} / ${m.stock_total}`, nivel(m),
      m.proxima_caducidad || '—', ...(verCoste ? [euros(m.coste_unitario)] : []),
      h('span', {}, m.ajuste_renal ? h('span', { class: 'badge text-bg-warning me-1' }, 'ajuste renal') : null,
        m.restringido ? h('span', { class: 'badge text-bg-dark' }, 'restringido') : null)]));
}

async function vistaConsumo() {
  const hasta = input('hasta', { type: 'date', id: 'con-hasta', value: window.FARM_DEMO_FECHA || new Date().toLocaleDateString('sv-SE') });
  const semanas = select('semanas', [['4', '4 semanas'], ['8', '8 semanas'], ['12', '12 semanas']], '8');
  semanas.id = 'con-semanas';
  const cont = h('div');
  const cargar = async (ev) => {
    ev?.preventDefault(); limpiarMensajes();
    try {
      const d = await api('GET', `/costes/consumo?${new URLSearchParams({ semanas: semanas.value, hasta: hasta.value })}`);
      const max = Math.max(1, ...d.semanal.map((s) => s.neto));
      const barras = h('div', { class: 'grafico-semanas', role: 'img', 'aria-label': `Coste semanal de ${d.desde} a ${d.hasta}` },
        d.semanal.map((s) => {
          const b = h('div', { class: 'barra', title: `${s.semana}: ${euros(s.neto)}` });
          b.style.height = `${Math.max(2, (100 * s.neto) / max)}%`;
          return h('div', { class: 'columna' }, h('div', { class: 'valor-barra small' }, s.neto ? euros(s.neto) : ''), h('div', { class: 'pista' }, b),
            h('div', { class: 'etiqueta-barra small text-body-secondary' }, new Date(s.semana).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })));
        }));
      const cob = (c) => c === null ? '—' : h('span', { class: `badge text-bg-${c < 15 ? 'danger' : c < 30 ? 'warning' : 'light border'}` }, `${c} d`);
      cont.replaceChildren(
        h('div', { class: 'row g-3 mb-4' },
          kpi(euros(d.coste_total), `Coste dispensado neto (${d.semanas} sem.)`, 'cash-coin', 'success'),
          kpi(d.bloqueadas, 'Prescripciones bloqueadas', 'slash-circle', 'danger'),
          kpi(d.forzadas, 'Alertas forzadas (con motivo)', 'unlock', 'warning'),
          kpi(d.prescripciones, 'Prescripciones totales', 'prescription2', 'secondary')),
        h('div', { class: 'row g-3' },
          h('div', { class: 'col-lg-5' }, tarjeta(`Coste semanal (${d.desde} → ${d.hasta})`, barras)),
          h('div', { class: 'col-lg-7' }, tarjeta('Consumo y cobertura por medicamento',
            tabla(['Medicamento', 'Unidades', 'Coste', 'Stock', 'Cobertura'], d.por_medicamento, (m) => [
              m.nombre, `${m.unidades} ${m.unidad_presentacion}`, euros(m.neto), m.stock, cob(m.cobertura_dias)], { vacia: 'Sin dispensaciones en el periodo.' }),
            h('p', { class: 'small text-body-secondary mt-2 mb-0' }, 'Cobertura = días que dura el stock no caducado al ritmo de consumo del periodo.')))));
    } catch (e) { mostrarError(e); }
  };
  vista().replaceChildren(cabecera('Consumo y rotación', 'Gasto semanal, consumo por medicamento y cuánto dura el stock al ritmo actual.'),
    h('form', { class: 'row g-2 align-items-end mb-4', novalidate: true, onsubmit: cargar },
      h('div', { class: 'col-auto' }, campo('Hasta', hasta)), h('div', { class: 'col-auto' }, campo('Periodo', semanas)),
      h('div', { class: 'col-auto' }, h('div', { class: 'mb-3' }, h('button', { class: 'btn btn-outline-primary' }, icono('funnel'), ' Aplicar')))),
    cont);
  await cargar();
}

// ================================================================ DATOS MAESTROS

async function vistaMaestros() {
  await cargarDiccionarios();
  const cont = h('div');
  let tablaActual = 'medicamentos';
  const pestanas = h('ul', { class: 'nav nav-tabs mb-3' });
  const formas = (await api('GET', '/maestros/formas')).filas;
  const pintarPestanas = () => pestanas.replaceChildren(...[['medicamentos', 'Medicamentos'], ['vias', 'Vías'], ['formas', 'Formas'], ['frecuencias', 'Frecuencias']]
    .map(([t, txt]) => h('li', { class: 'nav-item' }, h('button', { type: 'button', class: `nav-link ${t === tablaActual ? 'active' : ''}`,
      onclick: () => { tablaActual = t; pintarPestanas(); cargar(); } }, txt))));
  const cargar = async () => {
    try {
      const d = await api('GET', `/maestros/${tablaActual}`);
      const cols = d.filas.length ? Object.keys(d.filas[0]) : [];
      const valor = (v) => v === null || v === undefined ? '—' : typeof v === 'boolean' ? (v ? 'sí' : 'no') : String(v);
      cont.replaceChildren(
        h('div', { class: 'd-flex align-items-center mb-2' },
          h('span', { class: 'small text-body-secondary' }, `${d.filas.length} registro(s) · ${d.puede_editar ? 'puedes editar' : 'solo lectura'}`),
          d.puede_editar ? h('button', { class: 'btn btn-sm btn-primary ms-auto', onclick: () => modalMedicamento(null, formas, cargar) }, icono('plus-lg'), ' Nuevo medicamento') : null),
        tabla([...cols, ...(d.puede_editar ? [''] : [])], d.filas, (f) => [
          ...cols.map((c) => c === 'activo' && f[c] === false ? h('span', { class: 'badge text-bg-secondary' }, 'de baja') : valor(f[c])),
          ...(d.puede_editar ? [h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => modalMedicamento(f, formas, cargar) }, icono('pencil'))] : [])]));
    } catch (e) { mostrarError(e); }
  };
  pintarPestanas();
  vista().replaceChildren(cabecera('Datos maestros', 'Diccionarios del módulo Farmacia. Los cambios se validan en el servidor; los medicamentos no se borran, se dan de baja.'),
    pestanas, cont);
  await cargar();
}

function modalMedicamento(m, formas, alTerminar) {
  const nuevo = !m;
  const v = m || { activo: true, ajuste_renal: false, restringido: false, eleva_potasio: false, stock_minimo: 10, coste_unitario: 0 };
  const f = h('form', { class: 'row g-2', novalidate: true });
  const txt = (n, et, attrs = {}) => h('div', { class: 'col-md-6' }, campo(et, input(n, { value: v[n] ?? '', ...attrs })));
  const numero = (n, et) => h('div', { class: 'col-md-4' }, campo(et, input(n, { type: 'number', step: 'any', min: '0', value: v[n] ?? '' })));
  const casilla = (n, et) => h('div', { class: 'col-md-3 form-check ms-2' }, h('input', { class: 'form-check-input', type: 'checkbox', name: n, id: `m-${n}`, checked: !!v[n] }),
    h('label', { class: 'form-check-label', for: `m-${n}` }, et));
  f.append(
    nuevo ? txt('id_medicamento', 'Código (MED…)', { placeholder: 'MED025' }) : h('div', { class: 'col-md-6' }, campo('Código', input('id_medicamento', { value: v.id_medicamento, disabled: true }))),
    txt('nombre', 'Nombre'), txt('principio_activo', 'Principio activo'), txt('codigo_atc', 'Código ATC (nivel 5)', { placeholder: 'J01DD04' }),
    h('div', { class: 'col-md-4' }, campo('Forma', select('id_forma', formas.map((x) => [x.id_forma, x.nombre]), v.id_forma))),
    h('div', { class: 'col-md-4' }, campo('Vía', select('id_via', S.dicc.vias.map((x) => [x.id_via, `${x.abreviatura} · ${x.nombre}`]), v.id_via))),
    h('div', { class: 'col-md-4' }, campo('Unidad de presentación', select('unidad_presentacion', S.dicc.unidades.filter((u) => u.sistema !== 'UCUM').map((u) => [u.codigo, u.nombre]), v.unidad_presentacion))),
    txt('presentacion', 'Presentación'),
    numero('concentracion_mg_ml', 'Concentración (mg/mL)'), numero('dosis_mg_kg', 'Dosis (mg/kg)'), numero('dosis_max_toma_mg', 'Máx. por toma (mg)'),
    numero('dosis_max_dia_mg', 'Máx. por día (mg)'), numero('coste_unitario', 'Coste unitario (€)'), numero('stock_minimo', 'Stock mínimo'),
    casilla('ajuste_renal', 'Requiere ajuste renal'), numero('fg_umbral_ml_min', 'Umbral FG (mL/min)'),
    h('div', { class: 'col-md-4' }, campo('Severidad renal', select('fg_severidad', [['', '—'], ['aviso', 'aviso'], ['bloqueo', 'bloqueo']], v.fg_severidad || ''))),
    casilla('restringido', 'Uso restringido'), casilla('eleva_potasio', 'Eleva el potasio'), casilla('activo', 'Activo'));
  modal({
    titulo: nuevo ? 'Nuevo medicamento' : `Editar ${v.id_medicamento}`, boton: 'Guardar', cuerpo: f, grande: true,
    alConfirmar: async () => {
      const d = new FormData(f);
      const n = (k) => (d.get(k) === '' || d.get(k) === null) ? null : Number(d.get(k));
      const cuerpo = {
        nombre: d.get('nombre'), principio_activo: d.get('principio_activo'), codigo_atc: String(d.get('codigo_atc') || '').toUpperCase(),
        id_forma: parseInt(d.get('id_forma'), 10), id_via: parseInt(d.get('id_via'), 10), presentacion: d.get('presentacion'),
        unidad_presentacion: d.get('unidad_presentacion'), concentracion_mg_ml: n('concentracion_mg_ml'), dosis_mg_kg: n('dosis_mg_kg'),
        dosis_max_toma_mg: n('dosis_max_toma_mg'), dosis_max_dia_mg: n('dosis_max_dia_mg'), coste_unitario: n('coste_unitario') ?? 0,
        stock_minimo: parseInt(d.get('stock_minimo') || '0', 10), ajuste_renal: d.get('ajuste_renal') === 'on', fg_umbral_ml_min: n('fg_umbral_ml_min'),
        fg_severidad: d.get('fg_severidad') || null, restringido: d.get('restringido') === 'on', eleva_potasio: d.get('eleva_potasio') === 'on', activo: d.get('activo') === 'on',
      };
      if (nuevo) {
        cuerpo.id_medicamento = String(d.get('id_medicamento') || '').toUpperCase();
        await api('POST', '/maestros/medicamentos', cuerpo);
      } else {
        await api('PUT', `/maestros/medicamentos/${v.id_medicamento}`, cuerpo);
      }
      S.meds = null;
      toast(nuevo ? 'Medicamento creado' : 'Medicamento actualizado');
      alTerminar();
    },
  });
}

// ================================================================ ADMINISTRAR TABLAS MAESTRAS (alta, edición y borrado)

async function vistaAdminMaestros() {
  let def;
  try { def = await api('GET', '/admin-maestros'); } catch (e) { mostrarError(e); return; }
  let actual = S.adminTabla && def.tablas.some((t) => t.clave === S.adminTabla) ? S.adminTabla : def.tablas[0].clave;
  const pestanas = h('ul', { class: 'nav nav-tabs mb-3 flex-wrap' });
  const cont = h('div');
  const buscar = input('buscar', { type: 'search', placeholder: 'Buscar en la tabla…', class: 'form-control form-control-sm', style: 'max-width: 18rem' });
  let filas = [];

  const tDef = () => def.tablas.find((t) => t.clave === actual);
  const opcionesDe = (c) => c.tipo === 'ref' ? (def.opciones[c.ref] || []) : c.tipo === 'opcion' ? c.valores.map((v) => [v, v]) : [];
  const esBool = (c) => c.tipo === 'bool';
  const mostrar = (c, v) => {
    if (v === null || v === undefined || v === '') return '—';
    if (esBool(c)) return Number(v) ? h('span', { class: 'badge text-bg-success' }, 'sí') : h('span', { class: 'badge text-bg-secondary' }, 'no');
    if (c.tipo === 'ref') { const o = opcionesDe(c).find(([k]) => String(k) === String(v)); return o ? o[1] : String(v); }
    return String(v);
  };
  const claveDe = (f) => Object.fromEntries(tDef().pk.map((k) => [k, f[k]]));
  const recargarDiccionarios = () => { S.meds = null; S.dicc = null; };

  const pintarPestanas = () => pestanas.replaceChildren(...def.tablas.map((t) => h('li', { class: 'nav-item' },
    h('button', { type: 'button', class: `nav-link ${t.clave === actual ? 'active' : ''}`,
      onclick: () => { actual = t.clave; S.adminTabla = t.clave; buscar.value = ''; pintarPestanas(); cargar(); } }, t.titulo))));

  const pintar = () => {
    const t = tDef();
    const q = buscar.value.trim().toLowerCase();
    const visibles = q ? filas.filter((f) => Object.values(f).some((v) => String(v ?? '').toLowerCase().includes(q))) : filas;
    // Columnas: la clave autonumérica (si la hay) + los campos editables + los calculados.
    const cols = [...(t.auto ? t.pk.map((k) => ({ columna: k, etiqueta: 'Id', tipo: 'entero' })) : []), ...t.campos,
      ...t.calculados.map((k) => ({ columna: k, etiqueta: k === 'nivel' ? 'Nivel' : 'Grupo padre', tipo: 'texto' }))];
    cont.replaceChildren(
      t.ayuda ? h('p', { class: 'small text-body-secondary mb-2' }, icono('info-circle'), ' ', t.ayuda) : '',
      h('div', { class: 'd-flex align-items-center gap-2 mb-2 flex-wrap' }, buscar,
        h('span', { class: 'small text-body-secondary' }, `${visibles.length} de ${filas.length} registro(s)`),
        h('button', { class: 'btn btn-sm btn-primary ms-auto', onclick: () => editar(null) }, icono('plus-lg'), ' Nuevo')),
      tabla([...cols.map((c) => c.etiqueta), ''], visibles, (f) => [
        ...cols.map((c) => mostrar(c, f[c.columna])),
        h('td', { class: 'text-nowrap text-end' },
          h('button', { class: 'btn btn-sm btn-outline-primary me-1', title: 'Editar', 'aria-label': 'Editar', onclick: () => editar(f) }, icono('pencil')),
          h('button', { class: 'btn btn-sm btn-outline-danger', title: 'Borrar', 'aria-label': 'Borrar', onclick: () => borrar(f) }, icono('trash')))],
      { vacia: q ? 'Ningún registro coincide con la búsqueda.' : 'La tabla está vacía.' }));
  };

  const cargar = async () => {
    try { filas = (await api('GET', `/admin-maestros/${actual}`)).filas; pintar(); }
    catch (e) { mostrarError(e); }
  };

  const editar = (fila) => {
    const t = tDef();
    const nuevo = !fila;
    const form = h('form', { class: 'row g-2', novalidate: true });
    for (const c of t.campos) {
      const esClave = t.pk.includes(c.columna);
      const valor = fila ? fila[c.columna] : (esBool(c) ? (c.defecto ? 1 : 0) : '');
      let control;
      if (esBool(c)) {
        const id = `am-${c.columna}`;
        form.append(h('div', { class: 'col-md-4 form-check ms-2 mt-4' },
          h('input', { class: 'form-check-input', type: 'checkbox', name: c.columna, id, checked: !!Number(valor) }),
          h('label', { class: 'form-check-label', for: id }, c.etiqueta)));
        continue;
      }
      if (c.tipo === 'ref' || c.tipo === 'opcion') {
        control = select(c.columna, [...(c.req ? [] : [['', '—']]), ...opcionesDe(c)], valor ?? '');
        if (nuevo && c.req && !valor) control.selectedIndex = -1;
      } else {
        control = input(c.columna, { value: valor ?? '', placeholder: c.ayuda || '',
          ...(c.tipo === 'entero' || c.tipo === 'decimal' ? { type: 'number', step: c.tipo === 'entero' ? '1' : 'any' } : {}),
          ...(c.max ? { maxlength: String(c.max) } : {}) });
      }
      if (!nuevo && esClave) control.disabled = true;   // la clave no se cambia: otras tablas la usan
      form.append(h('div', { class: t.campos.length > 6 ? 'col-md-6' : 'col-12' },
        campo(`${c.etiqueta}${c.req ? ' *' : ''}`, control, !nuevo && esClave ? 'La clave no se puede cambiar.' : null)));
    }
    modal({
      titulo: `${nuevo ? 'Nuevo registro' : 'Editar registro'} · ${t.titulo}`, boton: 'Guardar', cuerpo: form, grande: t.campos.length > 6,
      alConfirmar: async () => {
        const d = new FormData(form);
        const valores = Object.fromEntries(t.campos.map((c) => [c.columna, esBool(c) ? d.get(c.columna) === 'on' : (d.get(c.columna) ?? '')]));
        if (nuevo) await api('POST', `/admin-maestros/${actual}`, { valores });
        else await api('PUT', `/admin-maestros/${actual}`, { clave: claveDe(fila), valores });
        recargarDiccionarios();
        toast(nuevo ? 'Registro creado' : 'Registro actualizado');
        def = await api('GET', '/admin-maestros');   // los desplegables (ATC, vías, formas…) pueden haber cambiado
        await cargar();
      },
    });
  };

  const borrar = (fila) => {
    const t = tDef();
    const nombre = Object.values(claveDe(fila)).join(' → ');
    const desc = fila.nombre || fila.descripcion || fila.abreviatura || '';
    modal({
      titulo: `Borrar de ${t.titulo}`, boton: 'Borrar', peligro: true,
      cuerpo: h('div', {}, h('p', {}, '¿Borrar ', h('strong', { class: 'mono' }, nombre), desc ? ` (${desc})` : '', '?'),
        h('p', { class: 'small text-body-secondary mb-0' }, 'Si otra tabla lo usa no se borra y se te indicará dónde.',
          t.baja ? ' En ese caso puedes darlo de baja editándolo.' : '')),
      alConfirmar: async () => {
        await api('POST', `/admin-maestros/${actual}/borrar`, { clave: claveDe(fila) });
        recargarDiccionarios();
        toast('Registro borrado');
        def = await api('GET', '/admin-maestros');
        await cargar();
      },
    });
  };

  buscar.addEventListener('input', pintar);
  pintarPestanas();
  vista().replaceChildren(cabecera('Administrar tablas maestras',
    'Alta, edición y borrado de los diccionarios de Farmacia. Todo se valida en el servidor y queda en la auditoría; lo que está en uso no se borra.'),
  pestanas, cont);
  await cargar();
}

// ================================================================ INFORMES DE GASTO (económico)

const NOMBRE_MODULO = { A: 'Urgencias', B: 'Farmacia', C: 'Pruebas complementarias', D: 'Hospitalización', E: 'Cirugía' };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (aaaamm) => `${MESES[Number(aaaamm.slice(5, 7)) - 1]} de ${aaaamm.slice(0, 4)}`;

async function vistaInformes() {
  const hoy = new Date();
  const mesInput = input('mes', { type: 'month', id: 'inf-mes', required: true,
    value: window.FARM_DEMO_MES_INICIAL || `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}` });
  const doc = h('div');
  const generar = async (ev) => {
    ev?.preventDefault(); limpiarMensajes();
    if (!/^\d{4}-\d{2}$/.test(mesInput.value)) { mostrarError(Object.assign(new Error('Elige un mes.'), { codigo: 'VALIDACION' })); return; }
    try { pintarInforme(doc, await api('GET', `/costes/informe?mes=${mesInput.value}`)); }
    catch (e) { mostrarError(e); }
  };
  vista().replaceChildren(
    h('div', { class: 'no-imprimir' }, cabecera('Informes de gasto', 'Genera el informe mensual del gasto farmacéutico para archivarlo o enviarlo.'),
      h('form', { class: 'row g-2 align-items-end mb-4', novalidate: true, onsubmit: generar },
        h('div', { class: 'col-auto' }, campo('Mes', mesInput)),
        h('div', { class: 'col-auto' }, h('div', { class: 'mb-3' }, h('button', { class: 'btn btn-primary' }, icono('file-earmark-text'), ' Generar informe'))))),
    doc);
  await generar();
}

function pintarInforme(destino, d) {
  const titulo = `Informe de gasto farmacéutico · ${nombreMes(d.mes)}`;
  const r = d.resumen;
  const varTxt = d.mes_anterior.variacion_pct === null ? 'sin datos del mes anterior'
    : `${d.mes_anterior.variacion_pct > 0 ? '+' : ''}${num(d.mes_anterior.variacion_pct)} % respecto al mes anterior (${euros(d.mes_anterior.neto)})`;
  const seccion = (t, cols, filas, celda) => h('section', { class: 'mb-4' }, h('h3', { class: 'h6 text-uppercase seccion-doc' }, t),
    tabla(cols, filas, celda, { vacia: 'Sin movimientos en el mes.' }));

  const btnPdf = h('button', { class: 'btn btn-primary' }, icono('filetype-pdf'), ' Descargar PDF');
  btnPdf.addEventListener('click', async () => {
    btnPdf.disabled = true;
    try { await guardarFichero(`informe-gasto-farmacia-${d.mes}.pdf`, await pdfInforme(d)); }
    catch (e) { mostrarError(e); }
    finally { btnPdf.disabled = false; }
  });
  const acciones = h('div', { class: 'd-flex flex-wrap gap-2 mb-3 no-imprimir' }, btnPdf,
    h('button', { class: 'btn btn-outline-primary', onclick: () => descargarCsvInforme(d) }, icono('filetype-csv'), ' Descargar CSV'),
    // En la demo publicada el visor no deja abrir el diálogo de impresión: allí el documento se descarga en PDF.
    window.FARM_DEMO ? null : h('button', { class: 'btn btn-outline-secondary', onclick: () => window.print() }, icono('printer'), ' Imprimir'));

  destino.replaceChildren(acciones, h('article', { class: 'documento card shadow-sm' }, h('div', { class: 'card-body p-4 p-lg-5' },
    h('header', { class: 'd-flex flex-wrap justify-content-between gap-3 border-bottom pb-3 mb-4' },
      h('div', {}, h('div', { class: 'small text-uppercase text-body-secondary' }, 'Hospital Les Corts · Servicio de Farmacia'),
        h('h2', { class: 'h4 mb-1' }, titulo),
        h('div', { class: 'small text-body-secondary' }, `Periodo: ${d.desde} a ${d.hasta}`)),
      h('div', { class: 'small text-body-secondary text-lg-end' }, `Generado: ${fechaHora(d.generado)}`, h('br'), `Por: ${d.generado_por || '—'}`, h('br'), 'Datos sintéticos')),
    h('section', { class: 'mb-4' }, h('h3', { class: 'h6 text-uppercase seccion-doc' }, 'Resumen'),
      h('div', { class: 'row g-3' },
        kpi(euros(r.neto), 'Gasto neto', 'cash-coin', 'success'),
        kpi(euros(r.dispensado), 'Dispensado', 'box-arrow-right'),
        kpi(euros(r.devuelto), 'Devuelto', 'arrow-return-left', 'secondary'),
        kpi(euros(r.antibioticos), 'Antibióticos (J01)', 'virus'),
        kpi(euros(r.restringidos), 'Uso restringido', 'lock', 'dark')),
      h('p', { class: 'mt-3 mb-0' }, `${r.dispensaciones} dispensaciones a ${r.pacientes} pacientes en ${r.episodios} episodios. `,
        `Coste medio por paciente: ${r.coste_medio_paciente === null ? '—' : euros(r.coste_medio_paciente)}. `, h('strong', {}, varTxt), '.')),
    seccion('Gasto por módulo que prescribe', ['Módulo', 'Gasto neto'], d.por_modulo, (x) => [`${x.modulo_origen} · ${NOMBRE_MODULO[x.modulo_origen] || ''}`, euros(x.neto)]),
    seccion('Gasto por servicio destino', ['Servicio', 'Gasto neto'], d.por_servicio, (x) => [x.servicio, euros(x.neto)]),
    seccion('Gasto por grupo terapéutico (ATC)', ['Grupo', 'Descripción', 'Gasto neto'], d.por_grupo_atc, (x) => [h('span', { class: 'mono' }, x.grupo_atc), x.descripcion, euros(x.neto)]),
    seccion('Consumo por medicamento', ['Medicamento', 'ATC', 'Unidades', 'Gasto neto'], d.por_medicamento,
      (x) => [x.nombre, h('span', { class: 'mono' }, x.codigo_atc), `${x.unidades} ${x.unidad_presentacion}`, euros(x.neto)]),
    // Solo Administración económica recibe el desglose por paciente (Gestión clínica ve el agregado).
    d.por_paciente ? seccion('Gasto por paciente (solo identificador)', ['Paciente', 'Episodios', 'Gasto neto'], d.por_paciente, (x) => [h('span', { class: 'mono' }, x.id_paciente), x.episodios, euros(x.neto)]) : null,
    h('footer', { class: 'small text-body-secondary border-top pt-3' },
      'Gasto neto = dispensado − devuelto, valorado al coste unitario vigente en el momento de cada movimiento. ',
      'Fuente: libro de movimientos del módulo de Farmacia.'))));
}

/** CSV para Excel en castellano: separador «;», coma decimal y BOM UTF-8. */
function descargarCsvInforme(d) {
  const n = (x) => (x === null || x === undefined) ? '' : String(Math.round(x * 100) / 100).replace('.', ',');
  const c = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const lineas = [
    [c('Informe de gasto farmacéutico'), c(nombreMes(d.mes))], [c('Periodo'), c(`${d.desde} a ${d.hasta}`)],
    [c('Generado'), c(d.generado), c(d.generado_por || '')], [],
    [c('Resumen'), c('Euros')],
    ...[['Gasto neto', d.resumen.neto], ['Dispensado', d.resumen.dispensado], ['Devuelto', d.resumen.devuelto],
      ['Antibióticos (J01)', d.resumen.antibioticos], ['Uso restringido', d.resumen.restringidos],
      ['Coste medio por paciente', d.resumen.coste_medio_paciente], ['Gasto neto mes anterior', d.mes_anterior.neto]].map(([k, v]) => [c(k), n(v)]),
    [c('Variación % mes anterior'), n(d.mes_anterior.variacion_pct)], [],
    [c('Módulo'), c('Gasto neto')], ...d.por_modulo.map((x) => [c(`${x.modulo_origen} ${NOMBRE_MODULO[x.modulo_origen] || ''}`), n(x.neto)]), [],
    [c('Servicio'), c('Gasto neto')], ...d.por_servicio.map((x) => [c(x.servicio), n(x.neto)]), [],
    [c('Grupo ATC'), c('Descripción'), c('Gasto neto')], ...d.por_grupo_atc.map((x) => [c(x.grupo_atc), c(x.descripcion), n(x.neto)]), [],
    [c('Medicamento'), c('ATC'), c('Unidades'), c('Gasto neto')], ...d.por_medicamento.map((x) => [c(x.nombre), c(x.codigo_atc), x.unidades, n(x.neto)]), [],
    ...(d.por_paciente ? [[c('Paciente'), c('Episodios'), c('Gasto neto')], ...d.por_paciente.map((x) => [c(x.id_paciente), x.episodios, n(x.neto)])] : []),
  ];
  const blob = new Blob(['﻿' + lineas.map((l) => l.join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  guardarFichero(`informe-gasto-farmacia-${d.mes}.csv`, blob);
}

// ---------------------------------------------------------------- descargas (CSV y PDF)

// En la web real basta un enlace de descarga. En la demo publicada en claude.ai el visor bloquea esos enlaces
// y ofrece la capacidad «downloads» (el usuario confirma cada fichero).
const capDescargas = window.claude?.use ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : Promise.resolve(null);

async function guardarFichero(nombre, blob) {
  const dl = await capDescargas;
  if (dl) {
    try { await dl.save({ filename: nombre, data: blob }); toast(`${nombre} descargado`); }
    catch (e) { if (e?.code !== 'declined') toast(`No se ha podido descargar ${nombre} (${e?.code || 'error'})`, 'danger'); }
    return;
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: nombre });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** CSV genérico para Excel en castellano (separador «;», coma decimal, BOM UTF-8). */
function descargarCsv(nombre, columnas, filas) {
  const c = (v) => typeof v === 'number' ? String(Math.round(v * 100) / 100).replace('.', ',') : `"${String(v ?? '').replaceAll('"', '""')}"`;
  const texto = [columnas.map(c), ...filas.map((f) => f.map(c))].map((l) => l.join(';')).join('\r\n');
  guardarFichero(nombre, new Blob(['﻿' + texto], { type: 'text/csv;charset=utf-8' }));
}
// Exportar datos económicos es como generar un informe: solo con coste.informes (Gestión clínica los ve en solo lectura).
const botonCsv = (alPulsar) => !puede('coste.informes') ? null : h('button', { class: 'btn btn-outline-primary', onclick: alPulsar }, icono('filetype-csv'), ' Descargar CSV');
const sufijoPeriodo = (q) => { const p = new URLSearchParams(q || ''); return [p.get('desde'), p.get('hasta')].filter(Boolean).join('_a_') || 'todo'; };

const cargarScript = (src) => new Promise((ok, ko) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = () => ko(Object.assign(new Error('No se ha podido cargar el generador de PDF.'), { codigo: 'PDF' }));
  document.head.append(s);
});

/** Informe mensual en PDF (A4) generado en el navegador con jsPDF; mismo contenido que la pantalla. */
async function pdfInforme(d) {
  // jsDelivr: es el único CDN que admite la política de seguridad (CSP) de web/index.html.
  if (!window.jspdf) await cargarScript('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js');
  if (!window.jspdf.jsPDF.API.autoTable) await cargarScript('https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js');
  const T = (s) => (window.FARM_I18N ? window.FARM_I18N.traducir(s) : s);
  // Las fuentes estándar del PDF solo cubren Latin-1: se sustituyen los pocos símbolos que no entran.
  const L = (s) => String(s ?? '').replaceAll('−', '-').replaceAll('→', '->').replaceAll('≤', '<=').replaceAll('€', 'EUR').replace(/[  ]/g, ' ');
  const eur = (n) => L(euros(n));
  const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
  const ancho = doc.internal.pageSize.getWidth();
  const verde = [25, 135, 84];
  let y = 48;
  doc.setFontSize(9); doc.setTextColor(110); doc.text(L(T('Hospital Les Corts · Servicio de Farmacia')).toUpperCase(), 40, y);
  doc.setFontSize(16); doc.setTextColor(20); doc.text(L(`${T('Informe de gasto farmacéutico')} · ${T(nombreMes(d.mes).split(' de ')[0])} ${d.mes.slice(0, 4)}`), 40, y += 22);
  doc.setFontSize(9); doc.setTextColor(110);
  doc.text(L(`${T('Periodo')}: ${d.desde} - ${d.hasta}`), 40, y += 16);
  doc.text(L(`${T('Generado')}: ${fechaHora(d.generado)} · ${d.generado_por || '—'} · ${T('Datos sintéticos')}`), 40, y += 12);
  doc.setDrawColor(200); doc.line(40, y += 10, ancho - 40, y);
  const r = d.resumen;
  doc.autoTable({ startY: y + 12, theme: 'plain', styles: { fontSize: 10, cellPadding: 3 }, columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    body: [[T('Gasto neto'), eur(r.neto)], [T('Dispensado'), eur(r.dispensado)], [T('Devuelto'), eur(r.devuelto)], [T('Antibióticos (J01)'), eur(r.antibioticos)],
      [T('Uso restringido'), eur(r.restringidos)], [T('Coste medio por paciente'), r.coste_medio_paciente === null ? '-' : eur(r.coste_medio_paciente)],
      [T('Gasto neto mes anterior'), eur(d.mes_anterior.neto)],
      [T('Variación % mes anterior'), d.mes_anterior.variacion_pct === null ? L(T('sin datos del mes anterior')) : `${d.mes_anterior.variacion_pct > 0 ? '+' : ''}${num(d.mes_anterior.variacion_pct)} %`]].map((f) => f.map(L)),
    tableWidth: 300, margin: { left: 40 } });
  doc.setFontSize(9); doc.setTextColor(60);
  doc.text(L(`${r.dispensaciones} dispensaciones · ${r.pacientes} pacientes · ${r.episodios} episodios`), 40, doc.lastAutoTable.finalY + 14);
  const seccion = (titulo, cols, filas) => {
    let yy = doc.lastAutoTable.finalY + 30;
    if (yy > doc.internal.pageSize.getHeight() - 90) { doc.addPage(); yy = 50; }
    doc.setFontSize(11); doc.setTextColor(...verde); doc.text(L(T(titulo)).toUpperCase(), 40, yy);
    doc.autoTable({ startY: yy + 6, head: [cols.map((c) => L(T(c)))], body: filas.length ? filas.map((f) => f.map(L)) : [[L(T('Sin movimientos en el mes.'))]],
      styles: { fontSize: 9, cellPadding: 4 }, headStyles: { fillColor: verde }, columnStyles: { [cols.length - 1]: { halign: 'right' } }, margin: { left: 40, right: 40 } });
  };
  seccion('Gasto por módulo que prescribe', ['Módulo', 'Gasto neto'], d.por_modulo.map((x) => [`${x.modulo_origen} · ${T(NOMBRE_MODULO[x.modulo_origen] || '')}`, eur(x.neto)]));
  seccion('Gasto por servicio destino', ['Servicio', 'Gasto neto'], d.por_servicio.map((x) => [x.servicio, eur(x.neto)]));
  seccion('Gasto por grupo terapéutico (ATC)', ['Grupo', 'Descripción', 'Gasto neto'], d.por_grupo_atc.map((x) => [x.grupo_atc, x.descripcion, eur(x.neto)]));
  seccion('Consumo por medicamento', ['Medicamento', 'ATC', 'Unidades', 'Gasto neto'], d.por_medicamento.map((x) => [x.nombre, x.codigo_atc, `${x.unidades} ${x.unidad_presentacion}`, eur(x.neto)]));
  if (d.por_paciente) seccion('Gasto por paciente (solo identificador)', ['Paciente', 'Episodios', 'Gasto neto'], d.por_paciente.map((x) => [x.id_paciente, String(x.episodios), eur(x.neto)]));
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(130);
    doc.text(L(T('Gasto neto = dispensado − devuelto, valorado al coste unitario vigente en el momento de cada movimiento.')), 40, doc.internal.pageSize.getHeight() - 28);
    doc.text(`${i} / ${paginas}`, ancho - 40, doc.internal.pageSize.getHeight() - 28, { align: 'right' });
  }
  return doc.output('blob');
}

// ================================================================ PORTAL DEL PACIENTE

const ESTADO_PACIENTE = {
  pendiente: ['En revisión por Farmacia', 'warning'], validada: ['Preparando en Farmacia', 'info'], dispensada: ['Entregado', 'success'],
  bloqueada: ['No autorizado por seguridad', 'danger'], suspendida: ['Suspendido', 'secondary'], cancelada: ['Anulado', 'dark'],
};

async function vistaMiHistorial() {
  const d = await api('GET', '/portal/historial');
  let textos = [];
  try { textos = await api('GET', '/portal/textos'); } catch { /* sin textos aprobados */ }
  const ahora = new Date();
  const activa = d.medicacion.filter((m) => ['pendiente', 'validada', 'dispensada'].includes(m.estado) && (!m.fecha_fin_dosis || new Date(m.fecha_fin_dosis) >= ahora));
  const comoTomar = (m) => `${num(m.dosis)} ${m.unidad_dosis}${m.volumen_ml_por_toma ? ` (${num(m.volumen_ml_por_toma)} mL)` : ''} · vía ${m.via.toLowerCase()} · ${m.frecuencia.toLowerCase()}`
    + (m.duracion_dosis_dias ? ` · ${m.duracion_dosis_dias} día${m.duracion_dosis_dias === 1 ? '' : 's'}` : '');
  const estado = (e) => h('span', { class: `badge text-bg-${(ESTADO_PACIENTE[e] || [e, 'light'])[1]}` }, (ESTADO_PACIENTE[e] || [e])[0]);

  vista().replaceChildren(
    h('div', { class: 'd-flex align-items-center gap-3 mb-4' }, avatar(d.paciente.id_paciente, 56),
      h('div', {}, h('h1', { class: 'h3 mb-0' }, `Hola, ${d.paciente.nombre}`),
        h('p', { class: 'text-body-secondary mb-0' }, 'Tu historial de medicación en el Hospital Les Corts.'))),
    h('div', { class: 'alert alert-info small' }, icono('info-circle'),
      ' Aquí ves la parte de tu historia clínica que gestiona Farmacia: alergias, medicación y entregas. Para cualquier duda sobre tu tratamiento, consulta con tu médico o farmacéutico.'),
    textos.length ? h('div', { class: 'card shadow-sm mb-4 border-success' },
      h('div', { class: 'card-header fw-semibold' }, icono('chat-heart'), ' Explicación de tu tratamiento',
        h('span', { class: 'small text-body-secondary fw-normal' }, ` · revisada por tu farmacéutico el ${fechaHora(textos[0].fecha_aprobado)}`)),
      h('div', { class: 'card-body texto-paciente' }, textos[0].texto_final)) : '',   // '' y no null: replaceChildren pintaría «null»
    h('div', { class: 'row g-3 mb-4' },
      h('div', { class: 'col-lg-5' }, tarjeta([icono('exclamation-diamond'), ' Mis alergias'],
        d.alergias.length ? h('ul', { class: 'list-unstyled mb-0' }, d.alergias.map((a) => h('li', { class: 'mb-2' },
          h('strong', {}, a.descripcion), ` (${a.grupo})`, a.reaccion ? h('div', { class: 'small text-body-secondary' }, `Reacción: ${a.reaccion}`) : null,
          h('div', {}, h('span', { class: `badge text-bg-${a.criticidad === 'baja' ? 'warning' : 'danger'}` }, a.criticidad === 'baja' ? 'riesgo bajo' : 'riesgo alto')))))
          : h('p', { class: 'text-body-secondary mb-0' }, 'No tienes alergias registradas.'))),
      h('div', { class: 'col-lg-7' }, tarjeta([icono('hospital'), ' Mis episodios'],
        tabla(['Episodio', 'Servicio', 'Inicio', 'Alta'], d.episodios, (e) => [
          h('span', { class: 'mono' }, e.id_episodio), NOMBRE_MODULO[e.modulo_apertura] || e.modulo_apertura, fechaHora(e.fecha_inicio),
          e.fecha_fin ? fechaHora(e.fecha_fin) : h('span', { class: 'badge text-bg-primary' }, 'en curso')])))),
    h('h2', { class: 'h5' }, `Medicación actual (${activa.length})`),
    ...(activa.length ? activa.map((m) => h('div', { class: 'card shadow-sm mb-3' }, h('div', { class: 'card-body d-flex flex-wrap gap-3 align-items-center' },
      // Imagen del medicamento: para que el paciente reconozca lo que toma (dibujo, no foto real)
      imgMed(m.id_imagen ? `img/${m.id_imagen}` : null, m.medicamento, 'lg'),
      h('div', { class: 'flex-grow-1' },
        h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-1' }, h('h3', { class: 'h6 mb-0' }, m.medicamento), estado(m.estado)),
        m.presentacion ? h('div', { class: 'small text-body-secondary mb-1' }, `Así es: ${m.presentacion}`) : null,
        h('div', {}, icono('clock'), ' ', comoTomar(m)),
        h('div', { class: 'small text-body-secondary' }, `Desde ${fechaHora(m.fecha_inicio_dosis)}`, m.fecha_fin_dosis ? ` hasta ${fechaHora(m.fecha_fin_dosis)}` : '', ` · Motivo: ${m.motivo}`)))))
      : [h('p', { class: 'text-body-secondary' }, 'No tienes medicación activa.')]),
    h('h2', { class: 'h5 mt-4' }, 'Historial completo'),
    tabla(['Fecha', 'Episodio', 'Medicamento', 'Pauta', 'Estado', 'Entregas'], d.medicacion, (m) => [
      fechaHora(m.fecha_prescripcion), h('span', { class: 'mono' }, m.id_episodio), m.medicamento, comoTomar(m),
      h('span', {}, estado(m.estado), m.motivo_suspension ? h('div', { class: 'small text-body-secondary' }, m.motivo_suspension) : null),
      m.dispensaciones.filter((x) => x.tipo === 'dispensacion').map((x) => `${fechaHora(x.fecha)} (${x.cantidad} uds, lote ${x.lote})`).join(', ') || '—'],
    { vacia: 'Todavía no hay medicación registrada.' }));
}

// ---- calendario de tomas (el paciente marca cada toma; gana puntos) ----

/** Genera las horas teóricas de cada toma de una medicación activa, dentro de una ventana de días. */
function tomasDe(m, desde, hasta) {
  const ini = new Date(m.fecha_inicio_dosis);
  const fin = m.fecha_fin_dosis ? new Date(m.fecha_fin_dosis)
    : (m.duracion_dosis_dias ? new Date(ini.getTime() + m.duracion_dosis_dias * 864e5) : new Date(hasta.getTime() + 864e5));
  const out = [];
  if (m.intervalo_horas) {
    for (let t = ini.getTime(); t <= fin.getTime() && out.length < 200; t += m.intervalo_horas * 3600e3) {
      if (t >= desde.getTime() && t <= hasta.getTime()) out.push(new Date(t));
    }
  } else if ((m.tomas_dia === 1 || /única/i.test(m.frecuencia)) && ini >= desde && ini <= hasta) {
    out.push(ini);   // dosis única
  }
  return out;   // «si precisa» (sin intervalo ni tomas_dia) → sin horas fijas
}

async function vistaMiCalendario() {
  const [d, pts] = await Promise.all([api('GET', '/portal/historial'), api('GET', '/portal/puntos')]);
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dias = 3;
  // Ventana de días que se ve; se puede mover a días pasados o futuros (sin límite de fechas).
  let desde = new Date(hoy);
  const activa = d.medicacion.filter((m) => ['validada', 'dispensada', 'pendiente'].includes(m.estado));
  const prn = activa.filter((m) => !m.intervalo_horas && m.tomas_dia !== 1 && !/única/i.test(m.frecuencia));
  let eventos = [];
  let hechas = new Map();
  const cargarVentana = async () => {
    const hasta = new Date(desde.getTime() + dias * 864e5);
    const ultimo = new Date(desde); ultimo.setDate(ultimo.getDate() + dias - 1);
    const marcadas = await api('GET', `/portal/tomas?${new URLSearchParams({ desde: desde.toLocaleDateString('sv-SE'), hasta: ultimo.toLocaleDateString('sv-SE') })}`);
    hechas = new Map(marcadas.map((t) => [`${t.id_prescripcion}@${new Date(t.programada).getTime()}`, t]));
    // todas las tomas de la ventana, ordenadas por hora
    eventos = [];
    for (const m of activa) for (const t of tomasDe(m, desde, hasta)) eventos.push({ m, t });
    eventos.sort((a, b) => a.t - b.t);
  };
  await cargarVentana();

  const banner = h('div');
  const pintarBanner = (p) => banner.replaceChildren(h('div', { class: 'card bg-success-subtle border-success-subtle shadow-sm mb-4' },
    h('div', { class: 'card-body d-flex flex-wrap align-items-center gap-3' },
      h('div', { class: 'display-6 text-success fw-bold' }, p.total), h('div', {}, h('div', { class: 'fw-semibold' }, `${p.total} puntos · ${p.nombre_nivel}`),
        h('div', { class: 'small text-body-secondary' }, p.racha_dias ? `Racha de ${p.racha_dias} día${p.racha_dias === 1 ? '' : 's'} ` : 'Marca tus tomas para empezar una racha'),
        p.siguiente_nivel ? h('div', { class: 'small text-body-secondary' }, `A ${p.siguiente_nivel.faltan} puntos de «${p.siguiente_nivel.nombre}»`) : null),
      h('a', { class: 'btn btn-sm btn-outline-success ms-auto', href: '#mis-recompensas' }, icono('trophy'), ' Mis recompensas'))));
  pintarBanner(pts);

  const marcar = async (ev, boton) => {
    boton.disabled = true;
    try {
      const r = await api('POST', '/portal/tomas', { id_prescripcion: ev.m.id_prescripcion, programada: new Date(ev.t).toISOString().replace(/\.\d+Z$/, '+00:00') });
      hechas.set(`${ev.m.id_prescripcion}@${ev.t.getTime()}`, { a_tiempo: r.a_tiempo });
      pintarBanner(r.puntos);
      toast(`¡Toma marcada! +${r.puntos_ganados} puntos`);
      pintarDias();
    } catch (e) { mostrarError(e); boton.disabled = false; }
  };

  const lista = h('div');
  const nombreDia = (f) => { const x = new Date(f); const dif = Math.round((x - hoy) / 864e5); return dif === 0 ? 'Hoy' : dif === 1 ? 'Mañana' : dif === -1 ? 'Ayer'
    : x.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', ...(x.getFullYear() !== hoy.getFullYear() ? { year: 'numeric' } : {}) }); };
  const pintarDias = () => {
    const porDia = new Map();
    for (const ev of eventos) { const k = new Date(ev.t); k.setHours(0, 0, 0, 0); const key = k.getTime(); if (!porDia.has(key)) porDia.set(key, []); porDia.get(key).push(ev); }
    const bloques = [...porDia.entries()].sort((a, b) => a[0] - b[0]).map(([key, evs]) => h('div', { class: 'mb-4' },
      h('h2', { class: 'h6 text-uppercase text-body-secondary' }, nombreDia(key)),
      h('div', { class: 'list-group shadow-sm' }, evs.map((ev) => {
        const marca = hechas.get(`${ev.m.id_prescripcion}@${ev.t.getTime()}`);
        const pasada = ev.t <= new Date();
        const btn = h('button', { class: `btn btn-sm ${marca ? 'btn-success' : pasada ? 'btn-outline-success' : 'btn-outline-secondary'}`, disabled: !!marca },
          icono(marca ? 'check-lg' : 'circle'), marca ? ' Hecha' : ' Marcar');
        if (!marca) btn.addEventListener('click', () => marcar(ev, btn));
        return h('div', { class: 'list-group-item d-flex align-items-center gap-3' },
          h('span', { class: 'badge text-bg-light border fs-6' }, new Date(ev.t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })),
          imgMed(ev.m.id_imagen ? `img/${ev.m.id_imagen}` : null, ev.m.medicamento, 'md'),
          h('div', { class: 'flex-grow-1' }, h('div', { class: 'fw-semibold' }, ev.m.medicamento),
            h('div', { class: 'small text-body-secondary' }, `${num(ev.m.dosis)} ${ev.m.unidad_dosis}${ev.m.volumen_ml_por_toma ? ` (${num(ev.m.volumen_ml_por_toma)} mL)` : ''} · ${ev.m.via.toLowerCase()}`)),
          marca && marca.a_tiempo ? h('span', { class: 'badge text-bg-success' }, 'a tiempo') : null, btn);
      }))));
    lista.replaceChildren(...(bloques.length ? bloques : [h('p', { class: 'text-body-secondary' }, 'No tienes tomas programadas estos días.')]),
      prn.length ? h('div', { class: 'alert alert-light border' }, icono('info-circle'), ' Además, según necesidad: ',
        prn.map((m) => m.medicamento).join(', '), '. Tómalas solo si lo necesitas, según te indicaron.') : null);
  };
  pintarDias();

  // Navegación por el calendario: días anteriores, un día concreto (cualquiera) o los siguientes.
  const diaIn = input('desde', { type: 'date', value: desde.toLocaleDateString('sv-SE'), 'aria-label': 'Ver desde el día' });
  const irA = async (nuevo) => {
    if (!nuevo || isNaN(nuevo)) return;
    desde = nuevo; desde.setHours(0, 0, 0, 0);
    diaIn.value = desde.toLocaleDateString('sv-SE');
    try { await cargarVentana(); pintarDias(); } catch (e) { mostrarError(e); }
  };
  const mover = (n) => { const x = new Date(desde); x.setDate(x.getDate() + n); irA(x); };
  diaIn.addEventListener('change', () => diaIn.value && irA(new Date(diaIn.value + 'T00:00:00')));
  const navegacion = h('div', { class: 'd-flex flex-wrap align-items-center gap-2 mb-3' },
    h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => mover(-dias) }, icono('chevron-left'), ' Anteriores'),
    h('div', { style: 'max-width:11rem' }, diaIn),
    h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => irA(new Date(hoy)) }, 'Hoy'),
    h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => mover(dias) }, 'Siguientes ', icono('chevron-right')));

  vista().replaceChildren(
    cabecera('Mi calendario de medicación', 'Cuándo tomar cada medicación. Marca cada toma cuando la hagas y ganarás puntos.'),
    banner, navegacion, lista);
}

async function vistaRecompensas() {
  const p = await api('GET', '/portal/puntos');
  const NIVELES = ['Primeros pasos', 'Constante', 'Comprometido', 'Experto en tu salud'];
  vista().replaceChildren(
    cabecera('Mis recompensas', 'Ganas puntos cada vez que marcas una toma de tu medicación. Hacerlas a tiempo da más.'),
    h('div', { class: 'row g-3 mb-4', id: 'rg-kpis' },
      kpi(p.total, 'Puntos', 'star-fill', 'warning'), kpi(p.nombre_nivel, `Nivel ${p.nivel}`, 'bar-chart-steps', 'success'),
      kpi(p.racha_dias, 'Días de racha', 'fire', 'danger'), kpi(p.tomas_a_tiempo, 'Tomas a tiempo', 'clock', 'info')),
    p.siguiente_nivel ? h('div', { class: 'card card-body shadow-sm mb-4', id: 'rg-nivel' },
      h('div', { class: 'd-flex justify-content-between small mb-1' }, h('span', {}, p.nombre_nivel), h('span', {}, p.siguiente_nivel.nombre)),
      (() => { const total = p.total + p.siguiente_nivel.faltan; const bar = h('div', { class: 'progress-bar bg-success', role: 'progressbar' });
        bar.style.width = `${Math.min(100, Math.round(100 * p.total / (total || 1)))}%`;
        const pr = h('div', { class: 'progress' }, bar); pr.style.height = '1.2rem'; return pr; })(),   // CSSOM: compatible con la CSP
      h('div', { class: 'small text-body-secondary mt-1' }, `Te faltan ${p.siguiente_nivel.faltan} puntos para el siguiente nivel.`)) : null,
    h('div', { class: 'mb-4', id: 'rg-insignias' }, h('h2', { class: 'h5' }, 'Insignias'),
      p.insignias.length ? h('div', { class: 'd-flex flex-wrap gap-2' }, p.insignias.map((b) =>
        h('span', { class: 'badge text-bg-warning fs-6 p-2' }, icono(b.icono), ' ', b.texto)))
        : h('p', { class: 'text-body-secondary' }, 'Aún no tienes insignias. Marca tus tomas en «Mi calendario» para conseguirlas.')));
  // Catálogo de recompensas, «cómo sumar puntos» y robot guía (web/rewards-guide.js)
  if (window.montarGuiaRecompensas) window.montarGuiaRecompensas(p, vista());
}

// ---- pedir cita con la Farmacia ----

async function vistaPedirCita() {
  const misCitas = h('div');
  const slots = h('div');
  const cargarMisCitas = async () => {
    const c = await api('GET', '/portal/citas');
    misCitas.replaceChildren(c.length ? h('ul', { class: 'list-group shadow-sm' }, c.map((x) => h('li', { class: 'list-group-item d-flex align-items-center gap-2' },
      icono('calendar-check'), h('span', { class: 'flex-grow-1' }, fechaHora(x.inicio), x.motivo ? h('span', { class: 'text-body-secondary' }, ` · ${x.motivo}`) : null),
      h('span', { class: `badge text-bg-${x.estado === 'atendida' ? 'secondary' : 'success'}` }, x.estado),
      x.estado === 'reservada' ? h('button', { class: 'btn btn-sm btn-outline-danger', onclick: () => cancelar(x.id_cita) }, 'Cancelar') : null)))
      : h('p', { class: 'text-body-secondary' }, 'No tienes ninguna cita.'));
  };
  const cancelar = async (idc) => {
    try { await api('DELETE', `/portal/citas/${idc}`); toast('Cita cancelada'); await cargarMisCitas(); if (fecha.value) await verDia(fecha.value); }
    catch (e) { mostrarError(e); }
  };
  const reservar = async (iso, hora) => {
    limpiarMensajes();
    const motivo = (prompt(`Pedir cita a las ${hora}. Motivo (opcional):`) ?? '').trim();
    try {
      const cuerpo = { inicio: iso };
      if (motivo) cuerpo.motivo = motivo.slice(0, 255);
      await api('POST', '/portal/citas', cuerpo);
      toast('Cita reservada'); await cargarMisCitas(); await verDia(fecha.value);
    } catch (e) { mostrarError(e); await verDia(fecha.value); }
  };
  const verDia = async (dia) => {
    if (!dia) { slots.replaceChildren(); return; }
    try {
      const r = await api('GET', `/portal/citas/disponibles?fecha=${dia}`);
      if (!r.laborable) { slots.replaceChildren(h('p', { class: 'text-body-secondary' }, 'La Farmacia no atiende ese día (solo de lunes a viernes).')); return; }
      slots.replaceChildren(r.franjas.length
        ? h('div', { class: 'd-flex flex-wrap gap-2' }, r.franjas.map((s) => h('button', { class: 'btn btn-outline-success', onclick: () => reservar(s.inicio, s.hora) }, s.hora)))
        : h('p', { class: 'text-body-secondary' }, 'No quedan franjas libres ese día. Prueba otro.'));
    } catch (e) { mostrarError(e); }
  };
  // por defecto, el primer día laborable con franjas por delante (si hoy ya pasó la última, 16:30, mañana)
  const prox = new Date();
  if (prox.getHours() * 60 + prox.getMinutes() >= 16 * 60 + 30) prox.setDate(prox.getDate() + 1);
  while ([0, 6].includes(prox.getDay())) prox.setDate(prox.getDate() + 1);
  const fecha = input('fecha', { type: 'date', value: prox.toLocaleDateString('sv-SE') });   // sin «min»: también días pasados
  fecha.addEventListener('change', () => verDia(fecha.value));
  vista().replaceChildren(
    cabecera('Pedir cita con la Farmacia', 'Reserva una franja de 30 minutos, de lunes a viernes de 9:00 a 17:00.'),
    h('h2', { class: 'h5' }, 'Mis citas'), misCitas,
    h('h2', { class: 'h5 mt-4' }, 'Reservar'),
    h('div', { class: 'card card-body shadow-sm' }, campo('Día', fecha), h('div', { class: 'small text-body-secondary mb-2' }, 'Elige una hora libre:'), slots));
  await cargarMisCitas();
  await verDia(fecha.value);
}

// ---- agenda de citas (personal) ----

async function vistaCitasFarmacia() {
  const cont = h('div');
  const fecha = input('fecha', { type: 'date', value: new Date().toLocaleDateString('sv-SE') });
  const cargar = async () => {
    try {
      const r = await api('GET', `/citas?fecha=${fecha.value}`);
      cont.replaceChildren(tabla(['Hora', 'Paciente', 'Motivo', 'Estado', ''], r.citas, (c) => [
        h('span', { class: 'badge text-bg-light border fs-6' }, new Date(c.inicio).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })),
        h('span', {}, avatar(c.id_paciente, 28), ' ', `${c.paciente} `, h('span', { class: 'mono text-body-secondary small' }, c.id_paciente)),
        c.motivo || '—', h('span', { class: `badge text-bg-${c.estado === 'atendida' ? 'secondary' : 'success'}` }, c.estado),
        c.estado === 'reservada' ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: async () => { try { await api('POST', `/citas/${c.id_cita}/atendida`); toast('Marcada como atendida'); cargar(); } catch (e) { mostrarError(e); } } }, icono('check2'), ' Atendida') : ''],
        { vacia: 'No hay citas ese día.' }));
    } catch (e) { mostrarError(e); }
  };
  fecha.addEventListener('change', cargar);
  vista().replaceChildren(cabecera('Citas de la Farmacia', 'Agenda de citas de los pacientes (franjas de 30 min).',
    h('div', {}, h('label', { class: 'form-label small mb-1' }, 'Día'), fecha)), cont);
  await cargar();
}

// ================================================================ menú lateral, sesión y arranque

// ================================================================ RECORRIDO DEL PACIENTE POR LOS 5 MÓDULOS (guía SOS §8.2)

const COLOR_MODULO = { A: '#d9442f', B: '#0b7f77', C: '#7a55c6', D: '#2f6fd0', E: '#e67e22' };

async function vistaRecorrido() {
  if (!S.paciente) { vista().replaceChildren(cabecera('Recorrido del paciente', 'Urgencias, Farmacia, Pruebas, Hospitalización y Cirugía.'), sinPaciente('su recorrido')); return; }
  const d = await api('GET', `/pacientes/${encodeURIComponent(S.paciente)}/recorrido`);
  const filtro = h('select', { class: 'form-select form-select-sm ancho-filtro', 'aria-label': 'Filtrar por módulo' },
    h('option', { value: '' }, 'Todos los módulos'), Object.entries(NOMBRE_MODULO).map(([k, v]) => h('option', { value: k }, `${k} · ${v}`)));
  const lista = h('div');
  const pintar = () => {
    const ev = d.eventos.filter((e) => !filtro.value || e.modulo === filtro.value);
    lista.replaceChildren(ev.length ? h('ol', { class: 'list-unstyled recorrido' }, ev.map((e) => h('li', { class: 'd-flex gap-3 mb-2' },
      h('div', { class: 'small text-body-secondary text-nowrap fecha-recorrido' }, fechaHora(e.fecha)),
      h('span', { class: `badge align-self-start modulo-${e.modulo}` }, e.modulo),
      h('div', {}, h('div', { class: 'fw-semibold' }, e.hecho), e.detalle ? h('div', { class: 'small' }, e.detalle) : null,
        h('div', { class: 'small text-body-secondary' }, [e.episodio ? `episodio ${e.episodio}` : null, e.id_paciente && e.id_paciente !== S.paciente ? `registrado como ${e.id_paciente}` : null].filter(Boolean).join(' · '))))))
      : h('p', { class: 'text-body-secondary' }, 'No hay hechos registrados para este filtro.'));
  };
  filtro.addEventListener('change', pintar);
  pintar();
  vista().replaceChildren(cabecera('Recorrido del paciente', `Todo lo registrado en los cinco módulos para ${d.identificadores.join(', ')}. Farmacia lo lee en el momento; no guarda copia.`, filtro),
    h('div', { class: 'd-flex flex-wrap gap-2 mb-3' }, Object.entries(NOMBRE_MODULO).map(([k, v]) => {
      const n = d.modulos[k];
      return h('span', { class: `badge ${n === 'no disponible' ? 'text-bg-warning' : n ? 'text-bg-light border' : 'text-bg-light border text-body-secondary'}` },
        `${k} · ${v}: `, n === 'no disponible' ? 'no se puede leer ahora' : n ? `${n} registro(s)` : `sin datos (los registra ${v})`);
    })),
    lista);
}

// ================================================================ SERIE TEMPORAL (potasio y FG) · analítica categoría A

function graficoSerie(d) {
  const W = 640, H = 220, M = { l: 44, r: 12, t: 12, b: 28 };
  const pts = d.puntos;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'w-100', role: 'img', 'aria-label': `Evolución de ${d.parametro}` });
  if (!pts.length) return svg;
  const t0 = new Date(pts[0].fecha).getTime(), t1 = Math.max(t0 + 3600e3, new Date(pts[pts.length - 1].fecha).getTime());
  const vals = pts.map((p) => p.valor).concat(d.critico ? [d.critico] : []).concat(pts[0].ref_alta ? [pts[0].ref_alta] : []);
  const vmin = Math.min(...vals, pts[0].ref_baja ?? Infinity) * 0.9, vmax = Math.max(...vals) * 1.08;
  const x = (f) => M.l + (new Date(f).getTime() - t0) / (t1 - t0) * (W - M.l - M.r);
  const y = (v) => H - M.b - (v - vmin) / (vmax - vmin) * (H - M.t - M.b);
  const ref = pts[0];
  if (ref.ref_baja !== null || ref.ref_alta !== null) {
    const ya = y(ref.ref_alta ?? vmax), yb = y(ref.ref_baja ?? vmin);
    svg.append(svgEl('rect', { x: M.l, y: ya, width: W - M.l - M.r, height: Math.max(0, yb - ya), fill: '#d1e7dd', opacity: 0.6 }));
  }
  if (d.critico) svg.append(svgEl('line', { x1: M.l, x2: W - M.r, y1: y(d.critico), y2: y(d.critico), stroke: '#dc3545', 'stroke-dasharray': '4 3' }));
  for (const v of [vmin, (vmin + vmax) / 2, vmax]) {
    const t = svgEl('text', { x: M.l - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#5b6b82' }); t.textContent = num(v); svg.append(t);
  }
  for (const f of d.farmacos) {
    const fx = x(f.suspension || f.inicio);
    if (fx >= M.l && fx <= W - M.r) svg.append(svgEl('line', { x1: fx, x2: fx, y1: M.t, y2: H - M.b, stroke: '#0b7f77', 'stroke-dasharray': '2 3' }));
  }
  svg.append(svgEl('polyline', { points: pts.map((p) => `${x(p.fecha)},${y(p.valor)}`).join(' '), fill: 'none', stroke: '#14213d', 'stroke-width': 2 }));
  for (const p of pts) svg.append(svgEl('circle', { cx: x(p.fecha), cy: y(p.valor), r: 4, fill: d.critico && p.valor >= d.critico ? '#dc3545' : '#14213d' }));
  return svg;
}

async function vistaSerie() {
  if (!S.paciente) { vista().replaceChildren(cabecera('Evolución analítica', 'Potasio y filtrado glomerular del módulo C.'), sinPaciente('la evolución de sus resultados')); return; }
  const param = S.serie || 'potasio';
  const d = await api('GET', `/pacientes/${encodeURIComponent(S.paciente)}/serie?parametro=${param}`);
  const elegir = select('parametro', [['potasio', 'Potasio (mmol/L)'], ['fg', 'Filtrado glomerular (mL/min/1,73 m²)']], param);
  elegir.classList.add('form-select-sm');
  elegir.addEventListener('change', () => { S.serie = elegir.value; vistaSerie().catch(mostrarError); });
  const ult = d.puntos[d.puntos.length - 1];
  vista().replaceChildren(cabecera('Evolución analítica', 'Serie temporal con los resultados validados del módulo C y los fármacos de Farmacia que la afectan.', elegir),
    h('div', { class: 'row g-3 mb-3' },
      kpi(ult ? `${num(ult.valor)} ${d.unidad}` : '—', 'Último valor', 'activity', ult && d.critico && ult.valor >= d.critico ? 'danger' : 'primary'),
      kpi(d.puntos.length, 'Resultados', 'list-ol'),
      kpi(d.tendencia_por_dia === null ? '—' : `${d.tendencia_por_dia > 0 ? '+' : ''}${num(d.tendencia_por_dia)} /día`, 'Tendencia (descriptiva)', d.tendencia_por_dia > 0 ? 'arrow-up-right' : 'arrow-down-right', 'secondary')),
    d.puntos.length ? h('div', { class: 'card card-body shadow-sm mb-3' }, graficoSerie(d),
      h('div', { class: 'small text-body-secondary' }, 'Franja verde: rango de referencia · línea roja discontinua: valor crítico · líneas verdes: inicio o suspensión de un fármaco relacionado.'))
      : h('p', { class: 'text-body-secondary' }, 'El módulo C no tiene resultados validados de este parámetro para el paciente.'),
    d.farmacos.length ? tarjeta(param === 'potasio' ? 'Fármacos que elevan el potasio (caso 7)' : 'Fármacos que requieren ajuste renal',
      tabla(['Prescripción', 'Medicamento', 'Estado', 'Inicio', 'Suspensión'], d.farmacos, (f) => [h('span', { class: 'mono' }, f.id_prescripcion), f.nombre, badgeEstado(f.estado), fechaHora(f.inicio), f.suspension ? fechaHora(f.suspension) : '—'])) : null,
    h('div', { class: 'alert alert-secondary small mt-3' }, h('strong', {}, 'Limitaciones: '), h('ul', { class: 'mb-0' }, d.limitaciones.map((l) => h('li', {}, l)))),
    d.puntos.length ? tabla(['Fecha', 'Valor', 'Interpretación', 'Registro'], d.puntos.slice().reverse(), (p) => [fechaHora(p.fecha), `${num(p.valor)} ${d.unidad}`, p.interpretacion || '', h('span', { class: 'mono' }, p.id_paciente)]) : null);
}

// ================================================================ INFORMACIÓN PARA EL PACIENTE (borrador → aprobación) · categoría C

async function vistaTextos() {
  if (!S.paciente) { vista().replaceChildren(cabecera('Información al paciente', 'Textos sencillos sobre su tratamiento, revisados por un farmacéutico.'), sinPaciente('sus textos')); return; }
  const textos = await api('GET', `/pacientes/${encodeURIComponent(S.paciente)}/textos`);
  const generar = (tipo) => async () => {
    try { await api('POST', `/pacientes/${encodeURIComponent(S.paciente)}/textos`, { tipo }); toast('Borrador generado: revísalo antes de aprobarlo'); vistaTextos().catch(mostrarError); }
    catch (e) { mostrarError(e); }
  };
  const tarjetaTexto = (t) => {
    const area = h('textarea', { class: 'form-control mono small', rows: 14, 'aria-label': 'Texto para el paciente', readonly: t.estado !== 'borrador' }, t.texto_final || t.borrador);
    const acciones = t.estado === 'borrador' && puede('textos.aprobar') ? [
      h('button', { class: 'btn btn-success', onclick: async () => {
        try { await api('POST', `/textos/${t.id_texto}/aprobar`, { texto_final: area.value }); toast('Texto aprobado: ya lo ve el paciente en su portal'); vistaTextos().catch(mostrarError); }
        catch (e) { mostrarError(e); } } }, icono('patch-check'), ' Revisado: aprobar'),
      h('button', { class: 'btn btn-outline-secondary', onclick: async () => {
        try { await api('POST', `/textos/${t.id_texto}/descartar`); vistaTextos().catch(mostrarError); } catch (e) { mostrarError(e); } } }, 'Descartar')] : [];
    return h('div', { class: 'card shadow-sm mb-3' },
      h('div', { class: 'card-header d-flex flex-wrap gap-2 align-items-center' },
        h('span', { class: 'fw-semibold' }, `#${t.id_texto} · ${t.tipo}`),
        h('span', { class: `badge text-bg-${{ borrador: 'warning', aprobado: 'success', descartado: 'secondary' }[t.estado]}` }, t.estado),
        h('span', { class: 'badge ia-generado' }, icono('robot'), ` Generado automáticamente (${t.generado_por})`),
        h('span', { class: 'ms-auto small text-body-secondary' }, `Generado por ${t.id_usuario_genera} · ${fechaHora(t.fecha_generado)}`,
          t.id_usuario_aprueba ? ` · aprobado por ${t.id_usuario_aprueba} · ${fechaHora(t.fecha_aprobado)}` : '')),
      h('div', { class: 'card-body' }, area),
      acciones.length ? h('div', { class: 'card-footer d-flex gap-2' }, acciones) : null);
  };
  vista().replaceChildren(
    cabecera('Información al paciente', 'El sistema propone un borrador con las prescripciones activas; un farmacéutico lo revisa, lo corrige y lo aprueba. Solo lo aprobado llega al portal del paciente.',
      h('button', { class: 'btn btn-primary', onclick: generar('tratamiento') }, icono('magic'), ' Borrador: tratamiento actual'),
      h('button', { class: 'btn btn-outline-primary', onclick: generar('alta') }, icono('house-door'), ' Borrador: al alta')),
    h('div', { class: 'alert alert-warning small' }, icono('exclamation-triangle'),
      ' Apoyo, no decisión: el borrador no contiene diagnóstico ni pronóstico y no se entrega hasta que un profesional lo aprueba. Queda registrado quién lo generó y quién lo aprobó.'),
    ...(textos.length ? textos.map(tarjetaTexto) : [h('p', { class: 'text-body-secondary' }, 'Todavía no hay textos para este paciente.')]));
}

// ================================================================ IMÁGENES (medicamentos e incidencias de stock)

async function vistaImagenes() {
  const [imgs, meds] = await Promise.all([api('GET', '/imagenes'), api('GET', '/medicamentos')]);
  if (!S.dicc) S.dicc = await api('GET', '/diccionarios');
  // Medicamentos del catálogo sin imagen subida (los añadidos en «Administrar tablas maestras»): se les crea la caja
  // con el mismo dibujo que al resto y se sube como PNG, igual que si se subiera a mano (procedencia declarada).
  const conImagen = new Set(imgs.filter((i) => i.uso === 'medicamento').map((i) => i.id_medicamento));
  const sinImagen = meds.filter((m) => m.activo !== false && !conImagen.has(m.id_medicamento));
  let faltan = null;
  if (sinImagen.length && puede('imagenes.gestionar')) {
    const progreso = h('span', { class: 'small text-body-secondary' });
    const boton = h('button', { type: 'button', class: 'btn btn-primary' }, icono('magic'), ` Crear y subir las ${sinImagen.length} imágenes que faltan`);
    boton.addEventListener('click', async () => {
      boton.disabled = true; limpiarMensajes();
      let hechas = 0;
      try {
        for (const m of sinImagen) {
          progreso.textContent = `${hechas} / ${sinImagen.length} · ${m.nombre}…`;
          const fd = new FormData();
          fd.append('uso', 'medicamento');
          fd.append('id_medicamento', m.id_medicamento);
          fd.append('descripcion', `Caja de ${m.nombre}${m.presentacion ? ` · ${m.presentacion}` : ''}`.slice(0, 300));
          fd.append('procedencia', 'Ilustración sintética propia, generada por la web con el mismo diseño que el resto del catálogo');
          fd.append('sin_pacientes', '1');
          fd.append('archivo', await pngCaja(m), `${m.id_medicamento}.png`);
          await api('POST', '/imagenes', fd);
          hechas++;
        }
        toast(`${hechas} imágenes creadas y subidas`);
      } catch (e) { mostrarError(e); }
      S.imgMed = null;
      vistaImagenes().catch(mostrarError);
    });
    faltan = tarjeta(`Medicamentos sin imagen (${sinImagen.length})`, h('div', {},
      h('p', { class: 'small text-body-secondary' }, 'Mientras no se suban, las pantallas del personal ya enseñan esta caja dibujada; al subirlas, también las ve el paciente en su portal.'),
      h('div', { class: 'd-flex flex-wrap gap-2 mb-3' }, sinImagen.map((m) => h('figure', { class: 'mb-0 text-center', style: 'width: 9rem' },
        h('img', { src: urlCaja(m), alt: `Caja de ${m.nombre}`, class: 'img-fluid rounded border', loading: 'lazy' }),
        h('figcaption', { class: 'small text-truncate' }, `${m.id_medicamento} · ${m.nombre}`)))),
      h('div', { class: 'd-flex flex-wrap gap-2 align-items-center' }, boton, progreso)));
  }
  const galeria = (lista) => lista.length ? h('div', { class: 'row g-3' }, lista.map((i) => h('div', { class: 'col-6 col-md-4 col-xl-3' },
    h('div', { class: 'card h-100 shadow-sm' },
      h('img', { src: `${API}/${i.url}`, alt: i.descripcion || (i.medicamento ? `Presentación de ${i.medicamento}` : `Incidencia del lote ${i.id_stock}`), class: 'card-img-top img-galeria', loading: 'lazy' }),
      h('div', { class: 'card-body small' },
        h('div', { class: 'fw-semibold' }, i.medicamento || `Lote ${i.id_stock}`), i.descripcion ? h('div', {}, i.descripcion) : null,
        h('div', { class: 'text-body-secondary' }, `Procedencia: ${i.procedencia}`),
        h('div', { class: 'text-body-secondary' }, `${i.id_usuario} · ${fechaHora(i.fecha)}`)),
      puede('imagenes.gestionar') ? h('div', { class: 'card-footer' }, h('button', { class: 'btn btn-sm btn-outline-danger', onclick: async () => {
        try { await api('DELETE', `/imagenes/${i.id_imagen}`); S.imgMed = null; vistaImagenes().catch(mostrarError); } catch (e) { mostrarError(e); } } }, icono('trash'), ' Retirar')) : null))))
    : h('p', { class: 'text-body-secondary' }, 'Sin imágenes.');
  let form = null;
  if (puede('imagenes.gestionar')) {
    const uso = select('uso', [['medicamento', 'Presentación de un medicamento'], ['incidencia_stock', 'Incidencia de un lote (dañado, mal etiquetado)']]);
    const med = select('id_medicamento', meds.map((m) => [m.id_medicamento, `${m.id_medicamento} · ${m.nombre}`]));
    const lote = input('id_stock', { type: 'number', min: '1', placeholder: 'Id del lote (Stock por lote)' });
    const cajaMed = campo('Medicamento', med), cajaLote = campo('Lote (id_stock)', lote);
    const cambiar = () => { cajaMed.classList.toggle('d-none', uso.value !== 'medicamento'); cajaLote.classList.toggle('d-none', uso.value === 'medicamento'); };
    uso.addEventListener('change', cambiar);
    form = h('form', { class: 'card card-body shadow-sm mb-4', novalidate: true },
      h('div', { class: 'row' }, h('div', { class: 'col-md-4' }, campo('Uso', uso)), h('div', { class: 'col-md-4' }, cajaMed, cajaLote),
        h('div', { class: 'col-md-4' }, campo('Imagen (PNG, JPEG o WebP, máx. 2 MB)', input('archivo', { type: 'file', accept: 'image/png,image/jpeg,image/webp', required: true })))),
      h('div', { class: 'row' }, h('div', { class: 'col-md-6' }, campo('Descripción', input('descripcion', { maxlength: '300', placeholder: 'Vial de 1 g, tapón azul' }))),
        h('div', { class: 'col-md-6' }, campo('Procedencia (obligatoria)', input('procedencia', { required: true, maxlength: '200', placeholder: 'Ilustración sintética propia / CC0 (fuente)' })))),
      h('div', { class: 'form-check mb-3' }, h('input', { class: 'form-check-input', type: 'checkbox', name: 'sin_pacientes', value: '1', id: 'chk-sin-pac' }),
        h('label', { class: 'form-check-label', for: 'chk-sin-pac' }, 'Declaro que es sintética o de licencia libre y que no muestra a ningún paciente ni datos personales.')),
      h('div', {}, h('button', { class: 'btn btn-primary' }, icono('upload'), ' Subir imagen')));
    cambiar();
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault(); limpiarMensajes();
      const fd = new FormData(form);
      if (uso.value === 'medicamento') fd.delete('id_stock'); else fd.delete('id_medicamento');
      try { await api('POST', '/imagenes', fd); S.imgMed = null; toast('Imagen subida'); vistaImagenes().catch(mostrarError); } catch (e) { mostrarError(e); }
    });
  }
  vista().replaceChildren(cabecera('Imágenes', 'Solo imágenes sintéticas o de licencia libre, nunca de pacientes. Se guardan en disco con un nombre aleatorio y cada acceso queda auditado.'),
    // replaceChildren escribe «null» como texto: lo que no toca se omite, no se pasa como null.
    ...(faltan ? [h('div', { class: 'mb-4' }, faltan)] : []),
    ...(form ? [form] : []),
    h('h2', { class: 'h5' }, 'Presentaciones de medicamentos'), galeria(imgs.filter((i) => i.uso === 'medicamento')),
    h('h2', { class: 'h5 mt-4' }, 'Incidencias de stock'), galeria(imgs.filter((i) => i.uso === 'incidencia_stock')));
}

// ================================================================ AUDITORÍA (gestión clínica)

async function vistaAuditoria() {
  const q = new URLSearchParams();
  for (const k of ['usuario', 'paciente', 'resultado']) if (S.filtroAud?.[k]) q.set(k, S.filtroAud[k]);
  const d = await api('GET', `/auditoria?${q}`);
  const f = h('form', { class: 'row g-2 mb-3' },
    h('div', { class: 'col-md-3' }, input('usuario', { placeholder: 'Usuario (UB02…)', value: S.filtroAud?.usuario || '' })),
    h('div', { class: 'col-md-3' }, input('paciente', { placeholder: 'Paciente (P00003…)', value: S.filtroAud?.paciente || S.paciente || '' })),
    h('div', { class: 'col-md-3' }, select('resultado', [['', 'Todos'], ['ok', 'Permitidos'], ['denegado', 'Denegados']], S.filtroAud?.resultado || '')),
    h('div', { class: 'col-md-3' }, h('button', { class: 'btn btn-outline-primary w-100' }, icono('funnel'), ' Filtrar')));
  f.addEventListener('submit', (ev) => { ev.preventDefault(); S.filtroAud = Object.fromEntries(new FormData(f)); vistaAuditoria().catch(mostrarError); });
  const n = (r) => d.ultimas_24h.find((x) => x.resultado === r)?.n || 0;
  vista().replaceChildren(cabecera('Auditoría', 'Quién hizo qué, cuándo y desde dónde: accesos, consultas de pacientes, cambios, accesos denegados y preguntas en lenguaje natural.'),
    h('div', { class: 'row g-3 mb-3' }, kpi(n('ok'), 'Acciones (24 h)', 'check2-circle', 'success'), kpi(n('denegado'), 'Denegadas (24 h)', 'slash-circle', 'danger')),
    f,
    tabla(['Fecha', 'Usuario', 'Perfil', 'Acción', 'Paciente', 'Resultado', 'Detalle', 'IP'], d.filas, (a) => [
      fechaHora(a.fecha), a.usuario || a.id_usuario || (a.modulo ? `módulo ${a.modulo}` : '—'), a.perfil || '—',
      h('span', { class: 'mono small' }, `${a.metodo} ${a.ruta}`, a.operacion ? h('div', { class: 'text-body-secondary' }, a.operacion) : null),
      a.id_paciente || '—', h('span', { class: `badge text-bg-${a.resultado === 'ok' ? 'success' : 'danger'}` }, a.resultado),
      h('span', { class: 'small' }, a.detalle || ''), h('span', { class: 'mono small' }, a.ip || '')], { vacia: 'Sin registros con este filtro.' }));
}

// ================================================================ ASISTENTE (consulta en lenguaje natural) — widget en todas las pantallas

function montarAsistente() {
  if ($('#asistente-btn')) return;
  const cuerpo = h('div', { class: 'offcanvas-body' });
  const panel = h('div', { class: 'offcanvas offcanvas-end asistente', tabindex: '-1', id: 'asistente', 'aria-labelledby': 'asistente-titulo' },
    h('div', { class: 'offcanvas-header border-bottom' },
      h('h2', { class: 'offcanvas-title h5', id: 'asistente-titulo' }, icono('chat-square-text'), ' Pregunta a los datos'),
      h('button', { type: 'button', class: 'btn-close', 'data-bs-dismiss': 'offcanvas', 'aria-label': 'Cerrar' })),
    cuerpo);
  const btn = h('button', { type: 'button', class: 'btn btn-primary shadow asistente-btn d-none', id: 'asistente-btn', 'data-bs-toggle': 'offcanvas',
    'data-bs-target': '#asistente', 'aria-controls': 'asistente', title: 'Pregunta en lenguaje natural' }, icono('chat-square-text'), h('span', { class: 'd-none d-md-inline' }, ' Preguntar'));
  document.body.append(panel, btn);
  const pregunta = h('input', { class: 'form-control', id: 'asis-pregunta', maxlength: '300', placeholder: '¿Qué medicamentos están bajo mínimo?', autocomplete: 'off' });
  const salida = h('div', { class: 'mt-3', 'aria-live': 'polite' });
  const contexto = h('div', { class: 'small text-body-secondary mb-2' });
  const form = h('form', {}, h('label', { class: 'form-label', for: 'asis-pregunta' }, 'Tu pregunta'),
    h('div', { class: 'input-group' }, pregunta, h('button', { class: 'btn btn-primary' }, icono('send'), h('span', { class: 'visually-hidden' }, 'Preguntar'))));
  const preguntar = async (texto) => {
    pregunta.value = texto;
    salida.replaceChildren(h('div', { class: 'spinner-border spinner-border-sm text-primary' }));
    try {
      const r = await api('POST', '/ia/consulta', { pregunta: texto, ...(S.paciente ? { id_paciente: S.paciente } : {}) });
      if (!r.entendida) {
        salida.replaceChildren(h('div', { class: 'alert alert-secondary small' }, r.mensaje),
          h('div', { class: 'd-flex flex-wrap gap-1' }, r.ejemplos.map((e) => h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => preguntar(e) }, e))));
        return;
      }
      salida.replaceChildren(
        h('div', { class: 'ia-generado-caja' },
          h('div', { class: 'small mb-1' }, h('span', { class: 'badge ia-generado' }, icono('robot'), ' Generado automáticamente'), ' ', r.generado_por),
          h('p', { class: 'asistente-respuesta mb-1' }, r.respuesta || r.interpretacion),
          h('div', { class: 'small text-body-secondary' }, 'He entendido: ', r.interpretacion)),
        r.filas.length ? h('details', { class: 'mt-2' }, h('summary', { class: 'small' }, `Ver los datos (${r.filas.length} fila${r.filas.length === 1 ? '' : 's'})`),
          tabla(r.columnas, r.filas, (f) => r.columnas.map((c) => f[c] === null ? '—' : String(f[c])))) : null,
        h('div', { class: 'small text-body-secondary mt-2' }, r.aviso));
    } catch (e) { salida.replaceChildren(cajaError(e)); }
  };
  form.addEventListener('submit', (ev) => { ev.preventDefault(); if (pregunta.value.trim().length >= 3) preguntar(pregunta.value.trim()); });
  panel.addEventListener('show.bs.offcanvas', () => {
    contexto.textContent = `Perfil: ${NOMBRE_PERFIL[S.yo?.perfiles?.[0]] || '—'} · Paciente: ${S.pac ? `${S.pac.nombre} ${S.pac.apellidos} (${S.paciente})` : 'ninguno'}. Solo ves datos que tu perfil puede consultar; la pregunta queda en la auditoría.`;
  });
  cuerpo.append(contexto, form,
    h('div', { class: 'small mt-2' }, 'Ejemplos: ', h('div', { class: 'd-flex flex-wrap gap-1 mt-1' },
      ['¿Qué alergias tiene P00002?', '¿Qué medicación toma P00001?', '¿Qué medicamentos están bajo mínimo?', '¿Cuál es el medicamento más caro?', 'Movimientos de hoy']
        .map((e) => h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => preguntar(e) }, e)))),
    salida);
}

function mostrarAsistente() {
  montarAsistente();
  $('#asistente-btn').classList.toggle('d-none', !(S.yo && S.yo.tipo !== 'paciente' && puede('ia.consultar')));
}

// ================================================================ REFRESCO AUTOMÁTICO DE LAS LISTAS DE TRABAJO (cada 15 s)

const RUTAS_AUTO = ['/validacion', '/alertas', '/dispensacion', '/inicio', '/citas'];
let temporizador = null;

function programarRefresco(item) {
  clearInterval(temporizador);
  if (!RUTAS_AUTO.includes(item.ruta)) return;
  temporizador = setInterval(async () => {
    // No se refresca si el usuario está escribiendo, tiene una ventana abierta o la pestaña está oculta.
    const activo = document.activeElement;
    if (document.hidden || $('.modal.show') || $('.offcanvas.show') || (activo && vista().contains(activo) && /INPUT|TEXTAREA|SELECT/.test(activo.tagName))) return;
    if (rutaActual() !== item.ruta) { clearInterval(temporizador); return; }
    const y = window.scrollY;
    S.fondo = true;
    try { await item.vista(); window.scrollTo(0, y); } catch { /* el siguiente intento lo reintenta */ } finally { S.fondo = false; }
  }, 15000);
}

// ================================================================ CAMBIAR DE PERFIL (un solo usuario, varios perfiles)

const DESCRIPCION_PERFIL = {
  OPERATIVO: ['boxes', 'Dispensación, reposición, stock por lote, devoluciones e historial de movimientos.'],
  CLINICO: ['prescription2', 'Validación de prescripciones, alertas y bloqueos, dosis, alergias y accesos del portal.'],
  GESTION: ['clipboard-data', 'Indicadores de actividad y calidad, consultas y resultados (sin editar).'],
  ECONOMICO: ['cash-coin', 'Gasto farmacéutico, consumo, costes por paciente y episodio, inventario e informes.'],
};

async function cambiarPerfil(perfil) {
  limpiarMensajes();
  try {
    const d = await api('POST', '/sesion/perfil', { perfil });
    S.yo = d; S.csrf = d.csrf; cerrarGruposMenu();
    toast(`Perfil activo: ${NOMBRE_PERFIL[perfil]}`);
    ir(inicioPerfil());
    pintarMenu();
  } catch (e) { mostrarError(e); }
}

function vistaPerfil() {
  const activo = S.yo.perfiles[0];
  vista().replaceChildren(
    cabecera('Cambiar de perfil', 'Elige con qué perfil quieres trabajar. No hace falta otra contraseña; lo que hagas queda registrado con el usuario de ese perfil.'),
    ...(S.yo.sin_login ? [h('div', { class: 'alert alert-warning' }, icono('exclamation-triangle'), ' Acceso sin contraseña activado temporalmente: cualquiera que abra esta dirección entra directamente.')] : []),
    h('div', { class: 'row g-4' }, (S.yo.perfiles_disponibles || []).map((p) => h('div', { class: 'col-md-6' },
      // Cada perfil con su identidad: color propio (--perfil, en tema.css) e icono grande ilustrativo.
      h('button', { type: 'button', class: `card h-100 w-100 text-start tarjeta-perfil tarjeta-perfil-${p}${p === activo ? ' activa' : ''}`,
        'aria-pressed': String(p === activo), onclick: () => (p === activo ? ir(inicioPerfil()) : cambiarPerfil(p)) },
        h('div', { class: 'card-body d-flex gap-3 align-items-start' },
          h('span', { class: 'perfil-ilustracion', 'aria-hidden': 'true' }, icono(DESCRIPCION_PERFIL[p][0])),
          h('div', { class: 'flex-grow-1 min-w-0' },
            h('div', { class: 'd-flex align-items-center gap-2 mb-1 flex-wrap' },
              h('span', { class: 'h5 mb-0 perfil-nombre' }, NOMBRE_PERFIL[p]),
              p === activo ? h('span', { class: 'badge perfil-en-uso ms-auto' }, icono('check2'), ' en uso') : null),
            h('p', { class: 'small text-body-secondary mb-0' }, DESCRIPCION_PERFIL[p][1]),
            // Cada perfil actúa como su usuario (Auth::USUARIO_POR_PERFIL en el servidor).
            USUARIO_PERFIL[p] ? h('p', { class: 'small mb-0 mt-2 perfil-usuario' }, icono('person-badge'), ' Usuario: ',
              h('span', { class: 'mono' }, USUARIO_PERFIL[p])) : null)))))));
}
/** Usuario con el que actúa cada perfil al cambiar de perfil (copia de Auth::USUARIO_POR_PERFIL). */
const USUARIO_PERFIL = { OPERATIVO: 'apons', CLINICO: 'cmolina', GESTION: 'mriera', ECONOMICO: 'xtorres' };

// ---------------------------------------------------------------- matriz de permisos (solo lectura)

/**
 * Permisos de cada perfil, COPIA de la matriz real de la base (sql/08p, 09, 11 y 13 · tabla farm_permisos).
 * La API solo devuelve los permisos del perfil activo; si cambia la base, actualizar esta tabla.
 * La columna del perfil en uso se contrasta con los permisos reales de la sesión (aviso si no coinciden).
 */
const PERMISOS_PERFIL = {
  OPERATIVO: ['catalogo.consultar', 'cita.gestionar', 'constantes.registrar', 'devolucion.registrar', 'dispensacion.ejecutar', 'ia.consultar',
    'imagenes.gestionar', 'movimientos.consultar', 'paciente.consultar', 'reposicion.quirofano', 'resultados.consultar', 'stock.ajustar', 'stock.consultar', 'stock.entrada'],
  CLINICO: ['alergia.registrar', 'alerta.forzar', 'alerta.resolver', 'catalogo.consultar', 'cita.gestionar', 'constantes.registrar', 'dispensacion.ejecutar',
    'dosis.calcular', 'ia.consultar', 'imagenes.gestionar', 'maestros.editar', 'movimientos.consultar', 'paciente.consultar', 'portal.gestionar',
    'prescripcion.crear', 'prescripcion.suspender', 'prescripcion.validar', 'pruebas.solicitar', 'resultados.consultar', 'stock.ajustar', 'stock.consultar',
    'textos.aprobar', 'textos.redactar'],
  GESTION: ['auditoria.consultar', 'catalogo.consultar', 'coste.agregado', 'coste.consultar', 'ia.consultar', 'indicadores.consultar', 'paciente.consultar', 'resultados.consultar',
    'stock.consultar'],
  ECONOMICO: ['catalogo.consultar', 'coste.agregado', 'coste.consultar', 'coste.informes', 'ia.consultar', 'maestros.editar', 'movimientos.consultar', 'paciente.consultar',
    'stock.consultar'],
};

/**
 * Matriz RWE. Cada función del módulo indica qué operaciones dan cada derecho:
 *   R (Read · lectura): consultar datos.
 *   W (Write · escritura): crear, registrar o editar datos.
 *   E (Execute · ejecución): lanzar acciones con efecto clínico u operativo (validar, dispensar, calcular, aprobar).
 * Un perfil tiene el derecho si tiene alguna de sus operaciones.  [área, función, R, W, E]
 */
const FUNCIONES_FARMACIA = [
  ['Pacientes', 'Ficha farmacológica y alergias', ['paciente.consultar'], ['alergia.registrar'], []],
  ['Pacientes', 'Registrar constantes', ['paciente.consultar'], ['constantes.registrar'], []],
  ['Pacientes', 'Resultados de laboratorio e imagen (módulo C)', ['resultados.consultar'], [], []],
  ['Pacientes', 'Información al paciente (textos)', ['textos.redactar', 'textos.aprobar'], ['textos.redactar'], ['textos.aprobar']],
  ['Pacientes', 'Accesos del portal del paciente', ['portal.gestionar'], ['portal.gestionar'], []],
  ['Pacientes', 'Citas de la Farmacia', ['cita.gestionar'], ['cita.gestionar'], []],
  ['Prescripción', 'Crear prescripciones', ['paciente.consultar'], ['prescripcion.crear'], []],
  ['Prescripción', 'Validar, suspender y resolver alertas', ['paciente.consultar'], [], ['prescripcion.validar', 'prescripcion.suspender', 'alerta.resolver', 'alerta.forzar']],
  ['Prescripción', 'Verificar dosis', [], [], ['dosis.calcular']],
  ['Operaciones', 'Dispensar y registrar devoluciones', [], ['devolucion.registrar'], ['dispensacion.ejecutar']],
  ['Operaciones', 'Pedidos de reposición de quirófano (Cirugía)', ['reposicion.quirofano'], [], ['reposicion.quirofano']],
  ['Operaciones', 'Reponer stock (entradas de lotes)', ['stock.consultar'], ['stock.entrada'], []],
  ['Operaciones', 'Bajas y ajustes de stock', ['stock.consultar'], ['stock.ajustar'], []],
  ['Operaciones', 'Historial y trazabilidad', ['movimientos.consultar'], [], []],
  ['Catálogo', 'Datos maestros (catálogo de medicamentos)', ['catalogo.consultar'], ['maestros.editar'], []],
  ['Catálogo', 'Administrar tablas maestras (alta, edición y borrado)', ['maestros.editar'], ['maestros.editar'], []],
  ['Catálogo', 'Imágenes de medicamentos', ['catalogo.consultar'], ['imagenes.gestionar'], []],
  ['Gestión y economía', 'Indicadores de calidad', ['indicadores.consultar'], [], []],
  ['Gestión y economía', 'Gasto agregado y consumo', ['coste.agregado'], [], []],
  ['Gestión y economía', 'Generar informes de gasto y exportar CSV', ['coste.informes'], [], ['coste.informes']],
  ['Gestión y economía', 'Coste por paciente, episodio e inventario', ['coste.consultar'], [], []],
  ['Gestión y economía', 'Auditoría de accesos', ['auditoria.consultar'], [], []],
  ['Gestión y economía', 'Consultas en lenguaje natural', ['ia.consultar'], [], ['ia.consultar']],
];

/** Derechos RWE: letra, nombre y qué cubre (para la leyenda y el lector de pantalla). */
const DERECHOS_RWE = [
  ['R', 'Lectura', 'consultar datos'],
  ['W', 'Escritura', 'crear, registrar o editar'],
  ['E', 'Ejecución', 'validar, dispensar, calcular o aprobar'],
];
/** Derechos de un perfil sobre una función: p. ej. ['R', 'W']. */
const derechosRWE = (ops, [, , r, w, e]) => [r, w, e]
  .map((lista, i) => (lista.some((o) => ops.includes(o)) ? DERECHOS_RWE[i][0] : null)).filter(Boolean);
/** Celda: las tres letras siempre en su sitio (activa o tachada) + texto oculto para lectores de pantalla. */
function celdaPermiso(derechos) {
  if (!derechos.length) return h('span', { class: 'permiso permiso-no' }, icono('x-circle'), ' Sin acceso');
  return h('span', { class: 'rwe', title: derechos.map((d) => DERECHOS_RWE.find((x) => x[0] === d)[1]).join(', ') },
    ...DERECHOS_RWE.map(([l, nombre]) => (derechos.includes(l)
      ? h('span', { class: `rwe-letra rwe-${l}`, 'aria-hidden': 'true' }, l)
      : h('span', { class: 'rwe-letra rwe-off', 'aria-hidden': 'true' }, '–'))),
    h('span', { class: 'visually-hidden' }, derechos.map((d) => DERECHOS_RWE.find((x) => x[0] === d)[1]).join(', ')));
}

async function vistaMatrizPermisos() {
  const perfiles = Object.keys(PERMISOS_PERFIL);
  const activo = S.yo?.perfiles?.[0];
  // Contraste con los permisos reales de la sesión (solo las operaciones que aparecen en la tabla).
  let aviso = null;
  if (activo && PERMISOS_PERFIL[activo] && !window.FARM_DEMO) {
    const enTabla = new Set(FUNCIONES_FARMACIA.flatMap(([, , r, w, e]) => [...r, ...w, ...e]));
    const real = (S.yo.operaciones || []).filter((o) => enTabla.has(o)).sort();
    const copia = PERMISOS_PERFIL[activo].filter((o) => enTabla.has(o)).sort();
    aviso = JSON.stringify(real) === JSON.stringify(copia)
      ? h('div', { class: 'alert alert-success small' }, icono('check2-circle'), ` La columna «${NOMBRE_PERFIL[activo]}» coincide con los permisos reales de tu sesión.`)
      : h('div', { class: 'alert alert-warning small' }, icono('exclamation-triangle'),
        ` La columna «${NOMBRE_PERFIL[activo]}» no coincide con los permisos reales de tu sesión: avisa al responsable para actualizar esta tabla.`);
  }
  const cabezas = [h('th', { scope: 'col' }, 'Función'),
    ...perfiles.map((p) => h('th', { scope: 'col', class: `text-center${p === activo ? ' perfil-activo-col' : ''}` },
      h('span', { class: `badge perfil-${p}` }, NOMBRE_PERFIL[p]), p === activo ? h('div', { class: 'small fw-normal mt-1' }, '(tu perfil)') : null))];
  const filas = [];
  let area = null;
  for (const f of FUNCIONES_FARMACIA) {
    if (f[0] !== area) { area = f[0]; filas.push(h('tr', { class: 'matriz-area' }, h('th', { scope: 'rowgroup', colspan: String(perfiles.length + 1) }, area))); }
    filas.push(h('tr', {}, h('th', { scope: 'row', class: 'fw-normal' }, f[1]),
      ...perfiles.map((p) => h('td', { class: `text-center${p === activo ? ' perfil-activo-col' : ''}` }, celdaPermiso(derechosRWE(PERMISOS_PERFIL[p], f))))));
  }
  vista().replaceChildren(
    cabecera('Matriz de permisos (RWE)', 'Derechos de lectura (R), escritura (W) y ejecución (E) de cada perfil del módulo de Farmacia. Solo consulta: los permisos se definen en la base de datos.'),
    ...(aviso ? [aviso] : []),
    h('div', { class: 'd-flex flex-wrap gap-3 mb-3 small align-items-center', 'aria-label': 'Leyenda' },
      ...DERECHOS_RWE.map(([l, nombre, que]) => h('span', {}, h('span', { class: `rwe-letra rwe-${l}`, 'aria-hidden': 'true' }, l), ` ${nombre} (${que})`)),
      celdaPermiso([])),
    h('div', { class: 'card shadow-sm' }, h('div', { class: 'table-responsive' },
      h('table', { class: 'table table-sm align-middle mb-0 matriz-permisos' },
        h('caption', { class: 'visually-hidden' }, 'Matriz de permisos RWE: funciones del módulo de Farmacia por perfil'),
        h('thead', {}, h('tr', {}, cabezas)), h('tbody', {}, filas)))));
}

// ---------------------------------------------------------------- documentación de la entrega (web/docs/*.txt, en Markdown)

/** Documentos que se entregan dentro de la web: Markdown propio, sin datos personales.
 *  Van como .txt porque el .htaccess de la raíz no sirve ficheros .md; se descargan con nombre .md. */
const DOCUMENTOS_ENTREGA = [
  ['02_analisis_funcional.txt', 'Análisis funcional', 'diagram-3'],
  ['04_contrato_versiones.txt', 'Contrato de interfaz', 'arrow-left-right'],
  ['06_memo_decisiones.txt', 'Memo de decisiones', 'signpost-split'],
  ['08_procedencia_imagenes.txt', 'Procedencia de las imágenes', 'images'],
  ['10_registro_ia.txt', 'Registro del uso de IA', 'robot'],
];
const DOC_VERSION = '20261209a';
let docActivo = DOCUMENTOS_ENTREGA[0][0];

/** Texto en línea de Markdown: **negrita**, `código` y [texto](url). Siempre con nodos de texto (nunca innerHTML). */
function mdEnLinea(texto) {
  const out = [];
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:[^)\s]+)\))/g;
  let ult = 0, m;
  while ((m = re.exec(texto))) {
    if (m.index > ult) out.push(texto.slice(ult, m.index));
    if (m[2] !== undefined) out.push(h('strong', {}, m[2]));
    else if (m[3] !== undefined) out.push(h('code', {}, m[3]));
    else out.push(h('a', { href: m[5], target: '_blank', rel: 'noopener' }, m[4]));
    ult = re.lastIndex;
  }
  if (ult < texto.length) out.push(texto.slice(ult));
  return out;
}

/** Markdown sencillo → nodos: títulos, párrafos, listas (con un nivel de anidado), tablas y separadores. */
function mdANodos(md) {
  const lineas = md.replace(/\r/g, '').split('\n');
  const nodos = [];
  let i = 0;
  const celdas = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  while (i < lineas.length) {
    const l = lineas[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) {
      const n = m[1].length;
      nodos.push(h(`h${n}`, { class: ['h3 mb-3', 'h5 mt-4 mb-2 doc-h2', 'h6 mt-3 mb-2', 'h6 mt-2'][n - 1] }, mdEnLinea(m[2])));
      i++; continue;
    }
    if (/^---+\s*$/.test(l)) { nodos.push(h('hr')); i++; continue; }
    if (l.trim().startsWith('|') && i + 1 < lineas.length && /^\s*\|?\s*:?-{3,}/.test(lineas[i + 1])) {
      const cab = celdas(l);
      const filas = [];
      i += 2;
      while (i < lineas.length && lineas[i].trim().startsWith('|')) { filas.push(celdas(lineas[i])); i++; }
      nodos.push(h('div', { class: 'table-responsive mb-3' }, h('table', { class: 'table table-sm align-top doc-tabla' },
        h('thead', {}, h('tr', {}, cab.map((c) => h('th', { scope: 'col' }, mdEnLinea(c))))),
        h('tbody', {}, filas.map((f) => h('tr', {}, f.map((c) => h('td', {}, mdEnLinea(c)))))))));
      continue;
    }
    if (/^\s*(-|\d+\.)\s+/.test(l)) {
      const ordenada = /^\s*\d+\./.test(l);
      const lista = h(ordenada ? 'ol' : 'ul', { class: 'mb-3' });
      let ultimo = null;
      while (i < lineas.length && /^\s*(-|\d+\.)\s+/.test(lineas[i])) {
        const sangria = lineas[i].match(/^\s*/)[0].length;
        const txt = lineas[i].replace(/^\s*(-|\d+\.)\s+/, '');
        if (sangria >= 2 && ultimo) {
          let sub = ultimo.querySelector(':scope > ul');
          if (!sub) { sub = h('ul', { class: 'mb-1' }); ultimo.append(sub); }
          sub.append(h('li', {}, mdEnLinea(txt)));
        } else { ultimo = h('li', {}, mdEnLinea(txt)); lista.append(ultimo); }
        i++;
      }
      nodos.push(lista); continue;
    }
    const parrafo = [];
    while (i < lineas.length && lineas[i].trim() && !/^(#{1,4}\s|\s*(-|\d+\.)\s|\s*\||---+\s*$)/.test(lineas[i])) { parrafo.push(lineas[i].trim()); i++; }
    nodos.push(h('p', {}, mdEnLinea(parrafo.join(' '))));
  }
  return nodos;
}

// ================================================================ DIAGRAMA RELACIONAL
// Tablas, columnas y claves de la base, leídas en vivo (GET /diagrama → information_schema; en la demo,
// sacadas de los CREATE TABLE de sql/). Se dibujan por módulo y se unen con líneas: continuas las claves
// foráneas, discontinuas las relaciones lógicas con Urgencias (id_paciente / id_episodio, otra base).
const MODULOS_DIAGRAMA = [['N', 'Núcleo común'], ['A', 'A · Urgencias'], ['B', 'B · Farmacia'], ['C', 'C · Pruebas complementarias'],
  ['D', 'D · Hospitalización'], ['E', 'E · Cirugía']];

async function vistaDiagrama() {
  const d = await api('GET', '/diagrama');
  const porId = new Map(d.tablas.map((t) => [t.id, t]));
  const presentes = MODULOS_DIAGRAMA.filter(([m]) => d.tablas.some((t) => t.modulo === m));
  const hayVistas = d.tablas.some((t) => t.vista);
  const st = { mods: new Set(['N', 'B']), vistas: false, zoom: 0.8 };
  try { Object.assign(st, JSON.parse(sessionStorage.getItem('farm_diagrama') || '{}'), {}); st.mods = new Set(st.mods); } catch { /* sin preferencias */ }
  const guardar = () => { try { sessionStorage.setItem('farm_diagrama', JSON.stringify({ ...st, mods: [...st.mods] })); } catch { /* sin almacenamiento */ } };

  const chips = h('div', { class: 'd-flex flex-wrap gap-2' });
  const presets = h('div', { class: 'd-flex flex-wrap gap-2 align-items-center' });
  const lienzo = h('div', { class: 'diag-lienzo' });
  const escala = h('div', { class: 'diag-escala' });
  const marco = h('div', { class: 'diag-marco' }, escala);
  lienzo.append(marco);
  const svgNS = 'http://www.w3.org/2000/svg';

  const visibles = () => d.tablas.filter((t) => st.mods.has(t.modulo) && (st.vistas || !t.vista));

  function pintarControles(nVis, nRel) {
    chips.replaceChildren(...presentes.map(([m, nombre]) => {
      const n = d.tablas.filter((t) => t.modulo === m && (st.vistas || !t.vista)).length;
      const activo = st.mods.has(m);
      return h('button', { type: 'button', class: `btn btn-sm diag-chip diag-${m} ${activo ? 'activo' : ''}`, 'aria-pressed': String(activo),
        onclick: () => { if (activo) st.mods.delete(m); else st.mods.add(m); pintar(); } }, `${nombre} (${n})`);
    }));
    const preset = (txt, ico, mods) => h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary',
      onclick: () => { st.mods = new Set(mods); pintar(); } }, icono(ico), ' ', txt);
    const zoomBtn = (z) => h('button', { type: 'button', class: `btn btn-sm ${st.zoom === z ? 'btn-secondary' : 'btn-outline-secondary'}`,
      onclick: () => { st.zoom = z; pintar(); } }, `${Math.round(z * 100)} %`);
    presets.replaceChildren(
      preset('Solo mi módulo (B)', 'person', ['B']),
      preset('Mi módulo + núcleo común', 'diagram-2', ['B', 'N']),
      preset('Todas las tablas', 'grid', presentes.map(([m]) => m)),
      ...(hayVistas ? [h('div', { class: 'form-check form-switch mb-0 ms-1' },
        h('input', { class: 'form-check-input', type: 'checkbox', id: 'diag-vistas', checked: st.vistas, onchange: (e) => { st.vistas = e.target.checked; pintar(); } }),
        h('label', { class: 'form-check-label small', for: 'diag-vistas' }, 'Incluir vistas'))] : []),   // replaceChildren escribiría «null»
      h('span', { class: 'badge rounded-pill text-bg-light border diag-contador' },
        `${nVis} de ${d.tablas.filter((t) => st.vistas || !t.vista).length} tablas visibles · ${nRel} relaciones dibujadas`),
      h('div', { class: 'btn-group ms-auto', role: 'group', 'aria-label': 'Zoom' }, [0.55, 0.8, 1].map(zoomBtn)));
  }

  /** Tarjeta de una tabla: cabecera del color del módulo y una fila por columna (clave primaria y foránea marcadas). */
  function tarjeta(t, fks) {
    return h('div', { class: `diag-tabla diag-${t.modulo}${t.vista ? ' diag-vista' : ''}`, 'data-id': t.id },
      h('div', { class: 'diag-cab' }, h('span', { class: 'text-truncate' }, t.nombre), h('span', { class: 'diag-n' }, t.vista ? 'vista' : String(t.columnas.length))),
      t.columnas.map((c) => h('div', { class: 'diag-col', 'data-col': c.nombre },
        c.pk ? icono('key-fill') : fks.has(c.nombre) ? icono('link-45deg') : h('span', { class: 'diag-sin-icono' }),
        h('span', { class: `diag-nombre${c.pk ? ' fw-semibold' : ''}` }, c.nombre), h('span', { class: 'diag-tipo' }, c.tipo))));
  }

  function pintar() {
    guardar();
    const tablas = visibles();
    const ids = new Set(tablas.map((t) => t.id));
    const rels = d.relaciones.filter((r) => ids.has(r.de) && ids.has(r.a));
    const fksDe = (id) => new Set(rels.filter((r) => r.de === id).map((r) => r.col));
    // Columnas: cada módulo en su orden, repartido en columnas de unas 46 filas como mucho.
    const columnas = [];
    for (const [m] of MODULOS_DIAGRAMA) {
      const delMod = tablas.filter((t) => t.modulo === m).sort((a, b) => a.nombre.localeCompare(b.nombre));
      let actual = null; let filas = 0;
      for (const t of delMod) {
        const alto = t.columnas.length + 2;
        if (!actual || filas + alto > 46) { actual = h('div', { class: 'diag-columna' }); columnas.push(actual); filas = 0; }
        actual.append(tarjeta(t, fksDe(t.id)));
        filas += alto;
      }
    }
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'diag-lineas');
    escala.replaceChildren(...columnas, svg);
    escala.style.transform = `scale(${st.zoom})`;
    pintarControles(tablas.length, rels.length);
    if (!tablas.length) { escala.replaceChildren(h('p', { class: 'text-body-secondary p-4 mb-0' }, 'Elige al menos un grupo de tablas.')); marco.style.width = marco.style.height = ''; return; }
    // Las líneas se calculan cuando las tarjetas ya están colocadas (medidas sin escala).
    requestAnimationFrame(() => {
      const base = escala.getBoundingClientRect();
      const z = st.zoom;
      const caja = (el) => { const r = el.getBoundingClientRect(); return { x1: (r.left - base.left) / z, x2: (r.right - base.left) / z, y: (r.top - base.top + r.height / 2) / z }; };
      const W = escala.scrollWidth; const H = escala.scrollHeight;
      svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      marco.style.width = `${W * z}px`; marco.style.height = `${H * z}px`;
      for (const r of rels) {
        const tDe = escala.querySelector(`.diag-tabla[data-id="${CSS.escape(r.de)}"]`);
        const tA = escala.querySelector(`.diag-tabla[data-id="${CSS.escape(r.a)}"]`);
        const fDe = tDe?.querySelector(`.diag-col[data-col="${CSS.escape(r.col)}"]`) || tDe;
        const fA = tA?.querySelector(`.diag-col[data-col="${CSS.escape(r.acol)}"]`) || tA;
        if (!fDe || !fA) continue;
        const a = caja(fDe); const b = caja(fA);
        let x1; let x2; let c1; let c2;
        if (Math.abs(a.x1 - b.x1) < 5) {          // misma columna (o la propia tabla): lazo por la derecha
          x1 = a.x2; x2 = b.x2; c1 = x1 + 40; c2 = x2 + 40;
        } else if (b.x1 > a.x1) { x1 = a.x2; x2 = b.x1; const k = Math.max(30, (x2 - x1) / 2); c1 = x1 + k; c2 = x2 - k; }
        else { x1 = a.x1; x2 = b.x2; const k = Math.max(30, (x1 - x2) / 2); c1 = x1 - k; c2 = x2 + k; }
        const p = document.createElementNS(svgNS, 'path');
        p.setAttribute('d', `M${x1},${a.y} C${c1},${a.y} ${c2},${b.y} ${x2},${b.y}`);
        p.setAttribute('class', `diag-linea diag-l-${porId.get(r.de)?.modulo || 'N'}${r.logica ? ' logica' : ''}`);
        p.dataset.de = r.de; p.dataset.a = r.a;
        const tit = document.createElementNS(svgNS, 'title');
        tit.textContent = `${porId.get(r.de)?.nombre}.${r.col} → ${porId.get(r.a)?.nombre}.${r.acol}${r.logica ? ' (relación lógica entre bases, sin clave foránea)' : ''}`;
        p.append(tit);
        const punto = document.createElementNS(svgNS, 'circle');
        punto.setAttribute('cx', x2); punto.setAttribute('cy', b.y); punto.setAttribute('r', 2.6);
        punto.setAttribute('class', p.getAttribute('class'));
        punto.dataset.de = r.de; punto.dataset.a = r.a;
        svg.append(p, punto);
      }
    });
  }

  // Al pasar por una tabla se resaltan sus relaciones y se atenúan las demás.
  escala.addEventListener('mouseover', (e) => {
    const t = e.target.closest('.diag-tabla');
    let alguna = false;
    escala.querySelectorAll('.diag-linea').forEach((l) => {
      const suya = !!t && (l.dataset.de === t.dataset.id || l.dataset.a === t.dataset.id);
      l.classList.toggle('activa', suya);
      alguna ||= suya;
    });
    escala.classList.toggle('resaltando', alguna);   // una tabla sin relaciones no apaga las demás líneas
  });
  escala.addEventListener('mouseleave', () => escala.classList.remove('resaltando'));

  vista().replaceChildren(
    cabecera('Diagrama relacional', 'Elige qué tablas quieres ver, por grupo. Datos en vivo de la base: solo estructura, sin datos de pacientes.'),
    h('div', { class: 'card shadow-sm diag-card' },
      h('div', { class: 'card-body' },
        h('div', { class: 'fw-semibold mb-2' }, icono('funnel'), ' Mostrar:'),
        chips, h('div', { class: 'mt-2' }, presets),
        h('div', { class: 'small text-body-secondary mt-2' }, icono('key-fill'), ' clave primaria · ', icono('link-45deg'),
          ' clave foránea · línea continua: clave foránea declarada · línea discontinua: relación lógica con Urgencias (otra base, sin clave foránea)')),
      lienzo));
  pintar();
}

async function vistaDocumentacion() {
  const cuerpo = h('div', { class: 'card-body doc-cuerpo', 'data-no-traducir': '' }, h('p', { class: 'text-body-secondary' }, 'Cargando…'));
  const url = (f) => `docs/${f}?v=${DOC_VERSION}`;
  const pestanas = h('ul', { class: 'nav nav-pills doc-pestanas mb-3 flex-wrap no-imprimir', role: 'tablist' },
    DOCUMENTOS_ENTREGA.map(([f, titulo, ic]) => h('li', { class: 'nav-item', role: 'presentation' },
      h('button', { type: 'button', role: 'tab', class: `nav-link${f === docActivo ? ' active' : ''}`, 'aria-selected': String(f === docActivo),
        onclick: () => { docActivo = f; vistaDocumentacion(); } }, icono(ic), ` ${titulo}`))));
  const [, tituloActivo] = DOCUMENTOS_ENTREGA.find(([f]) => f === docActivo);
  vista().replaceChildren(
    cabecera('Documentación', 'Documentos de la entrega que no están cubiertos por otras pantallas. Se pueden imprimir o guardar en PDF.',
      h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm no-imprimir', onclick: () => window.print() }, icono('printer'), ' Imprimir / PDF'),
      h('a', { class: 'btn btn-outline-secondary btn-sm no-imprimir', href: url(docActivo), download: docActivo.replace(/\.txt$/, '.md') }, icono('download'), ' Descargar .md')),
    pestanas,
    h('article', { class: 'card documento doc-entrega', 'aria-label': tituloActivo }, cuerpo));
  try {
    const r = await fetch(url(docActivo), { credentials: 'same-origin' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    cuerpo.replaceChildren(...mdANodos(await r.text()));
  } catch (e) {
    cuerpo.replaceChildren(h('div', { class: 'alert alert-warning mb-0' }, icono('exclamation-triangle'),
      ` No se ha podido cargar el documento (${e.message}). Comprueba que la carpeta web/docs está subida al servidor.`));
  }
}

const MENU = [
  { grupo: 'Sesión',      ruta: '/perfil',       texto: 'Cambiar de perfil',       icono: 'people',               op: 'sesion.perfil',         vista: vistaPerfil },
  { grupo: 'Mi salud',    ruta: '/mi-historial', texto: 'Mi historial',            icono: 'journal-medical',      op: 'portal.consultar',      vista: vistaMiHistorial },
  { grupo: 'Mi salud',    ruta: '/mi-calendario', texto: 'Mi calendario',          icono: 'calendar-heart',       op: 'portal.consultar',      vista: vistaMiCalendario },
  { grupo: 'Mi salud',    ruta: '/mis-recompensas', texto: 'Mis recompensas',      icono: 'trophy',               op: 'portal.consultar',      vista: vistaRecompensas },
  { grupo: 'Mi salud',    ruta: '/pedir-cita',   texto: 'Pedir cita',              icono: 'calendar-plus',        op: 'portal.consultar',      vista: vistaPedirCita },
  { grupo: 'Paciente',    ruta: '/pacientes',    texto: 'Buscar paciente',         icono: 'search',               op: 'paciente.consultar',    vista: vistaPacientes },
  { grupo: 'Paciente',    ruta: '/ficha',        texto: 'Ficha farmacológica',     icono: 'person-vcard',         op: 'paciente.consultar',    vista: vistaFicha },
  { grupo: 'Paciente',    ruta: '/resultados',   texto: 'Resultados (lab e imagen)', icono: 'clipboard2-pulse',   op: 'resultados.consultar',  vista: vistaResultados },
  { grupo: 'Paciente',    ruta: '/recorrido',    texto: 'Recorrido (5 módulos)',   icono: 'signpost-split',       op: 'paciente.consultar',    vista: vistaRecorrido },
  { grupo: 'Paciente',    ruta: '/evolucion',    texto: 'Evolución K / FG',        icono: 'activity',             op: 'resultados.consultar',  vista: vistaSerie },
  { grupo: 'Paciente',    ruta: '/constantes',   texto: 'Constantes',              icono: 'heart-pulse',          op: 'constantes.registrar',  vista: vistaConstantes },
  { grupo: 'Paciente',    ruta: '/historial',    texto: 'Historial y trazabilidad', icono: 'clock-history',       op: 'movimientos.consultar', vista: vistaHistorial },
  { grupo: 'Paciente',    ruta: '/info-paciente', texto: 'Información al paciente', icono: 'chat-heart',          op: 'textos.redactar',       vista: vistaTextos },
  { grupo: 'Paciente',    ruta: '/accesos',      texto: 'Accesos del portal',      icono: 'key',                  op: 'portal.gestionar',      vista: vistaAccesosPortal },
  { grupo: 'Paciente',    ruta: '/citas',        texto: 'Citas de la Farmacia',    icono: 'calendar-week',        op: 'cita.gestionar',        vista: vistaCitasFarmacia },
  { grupo: 'Validación clínica', ruta: '/validacion', texto: 'Prescripciones',     icono: 'clipboard-check',      op: 'prescripcion.validar',  vista: vistaValidacion },
  { grupo: 'Validación clínica', ruta: '/nueva-prescripcion', texto: 'Nueva prescripción', icono: 'file-earmark-plus', op: 'prescripcion.crear', vista: vistaNuevaPrescripcion },
  { grupo: 'Validación clínica', ruta: '/alertas',    texto: 'Alertas',            icono: 'exclamation-triangle', op: 'prescripcion.validar',  vista: vistaAlertas },
  { grupo: 'Validación clínica', ruta: '/dosis',      texto: 'Verificar dosis',    icono: 'calculator',           op: 'dosis.calcular',        vista: vistaDosis },
  { grupo: 'Validación clínica', ruta: '/alergias',   texto: 'Registrar alergia',  icono: 'exclamation-diamond',  op: 'alergia.registrar',     vista: vistaAlergias },
  { grupo: 'Operaciones', ruta: '/inicio',       texto: 'Inicio',                  icono: 'house',                op: 'stock.entrada',         vista: vistaInicio },
  { grupo: 'Operaciones', ruta: '/dispensacion', texto: 'Dispensación',            icono: 'box-arrow-right',      op: 'dispensacion.ejecutar', vista: vistaDispensacion },
  { grupo: 'Operaciones', ruta: '/quirofano',    texto: 'Pedidos de quirófano',    icono: 'hospital',             op: 'reposicion.quirofano', vista: vistaPedidosQuirofano },
  { grupo: 'Operaciones', ruta: '/reposicion',   texto: 'Reposición',              icono: 'box-arrow-in-down',    op: 'stock.entrada',         vista: vistaReposicion },
  { grupo: 'Operaciones', ruta: '/catalogo',     texto: 'Stock y catálogo',        icono: 'capsule',              op: 'stock.consultar',       vista: vistaCatalogo },
  { grupo: 'Operaciones', ruta: '/stock',        texto: 'Stock por lote',          icono: 'boxes',                op: 'stock.consultar',       vista: vistaStock },
  { grupo: 'Calidad',     ruta: '/indicadores',  texto: 'Indicadores',             icono: 'graph-up',             op: 'indicadores.consultar', vista: vistaIndicadores },
  { grupo: 'Economía',    ruta: '/gasto',        texto: 'Gasto farmacéutico',      icono: 'cash-coin',            op: 'coste.agregado',        vista: vistaGasto },
  { grupo: 'Economía',    ruta: '/consumo',      texto: 'Consumo y rotación',      icono: 'bar-chart',            op: 'coste.agregado',        vista: vistaConsumo },
  { grupo: 'Economía',    ruta: '/costes',       texto: 'Coste por paciente',      icono: 'person-lines-fill',    op: 'coste.consultar',       vista: vistaCostesPaciente },
  { grupo: 'Economía',    ruta: '/episodios',    texto: 'Coste por episodio',      icono: 'arrow-repeat',         op: 'coste.consultar',       vista: vistaEpisodios },
  { grupo: 'Economía',    ruta: '/inventario',   texto: 'Valor del inventario',    icono: 'safe',                 op: 'coste.consultar',       vista: vistaInventario },
  { grupo: 'Economía',    ruta: '/informes',     texto: 'Informes de gasto',       icono: 'file-earmark-text',    op: 'coste.informes',        vista: vistaInformes },
  { grupo: 'Catálogo',    ruta: '/maestros',     texto: 'Datos maestros',          icono: 'database',             op: 'catalogo.consultar',    vista: vistaMaestros },
  { grupo: 'Catálogo',    ruta: '/admin-maestros', texto: 'Administrar tablas maestras', icono: 'pencil-square',  op: 'maestros.editar',       vista: vistaAdminMaestros },
  { grupo: 'Catálogo',    ruta: '/imagenes',     texto: 'Imágenes',                icono: 'images',               op: 'catalogo.consultar',    vista: vistaImagenes },
  { grupo: 'Catálogo',    ruta: '/matriz',       texto: 'Matriz de permisos',      icono: 'grid-3x3-gap',         op: 'personal',              vista: vistaMatrizPermisos },
  { grupo: 'Catálogo',    ruta: '/diagrama',     texto: 'Diagrama relacional',     icono: 'diagram-3',            op: 'personal',              vista: vistaDiagrama },
  { grupo: 'Catálogo',    ruta: '/documentacion', texto: 'Documentación',          icono: 'journal-text',         op: 'personal',              vista: vistaDocumentacion },
  { grupo: 'Calidad',     ruta: '/auditoria',    texto: 'Auditoría',               icono: 'shield-check',         op: 'auditoria.consultar',   vista: vistaAuditoria },
  { grupo: 'Análisis',    ruta: '/consultas',    texto: 'Consultas',               icono: 'chat-square-text',     op: ['indicadores.consultar', 'coste.consultar'], vista: vistaConsultas },
];

const puede = (op) => op === 'sesion.perfil' ? (S.yo?.perfiles_disponibles?.length > 1)   // pestaña «Cambiar de perfil»
  : op === 'personal' ? (!!S.yo && S.yo.tipo !== 'paciente')                                // cualquier perfil del personal (p. ej. «Matriz de permisos»)
  : Array.isArray(op) ? op.some((o) => S.yo?.operaciones?.includes(o)) : !!S.yo?.operaciones?.includes(op);

/** Pantalla de inicio de cada perfil. */
function inicioPerfil() {
  if (puede('portal.consultar')) return '/mi-historial';
  if (puede('stock.entrada')) return '/inicio';
  if (puede('prescripcion.validar')) return '/validacion';
  if (puede('indicadores.consultar')) return '/indicadores';
  if (puede('coste.consultar')) return '/gasto';
  return (MENU.find((m) => m.op !== 'sesion.perfil' && puede(m.op)) || {}).ruta || '/entrar';
}

function mostrarMarco(conSesion) {
  $('#sidebar').classList.toggle('d-none', !conSesion);
  $('#topbar').classList.toggle('d-none', !conSesion);
  $('#topbar').classList.toggle('d-flex', conSesion);
}

// ---------------------------------------------------------------- barra lateral: grupos plegables por perfil

/** Grupo que se abre de entrada con cada perfil (sus tareas principales); el resto empieza plegado. */
const GRUPO_PRINCIPAL = { OPERATIVO: 'Operaciones', CLINICO: 'Validación clínica', GESTION: 'Calidad', ECONOMICO: 'Economía' };
/** Grupos que no se pliegan: «Sesión» (una sola opción) y «Mi salud» (portal del paciente). */
const GRUPOS_FIJOS = ['Sesión', 'Mi salud'];
/** Grupo que va abajo, junto a «Cerrar sesión» (datos maestros, imágenes y matriz de permisos). */
const GRUPO_PIE = 'Catálogo';

const claveMenu = () => `farm_menu_${S.yo?.tipo === 'paciente' ? 'paciente' : (S.yo?.perfiles || []).join('-')}`;
function estadoMenu() {
  try { return JSON.parse(sessionStorage.getItem(claveMenu()) || '{}') || {}; } catch { return {}; }
}
function guardarEstadoMenu(e) { try { sessionStorage.setItem(claveMenu(), JSON.stringify(e)); } catch { /* sin almacenamiento */ } }

/** Al iniciar sesión o cambiar de perfil, todos los desplegables de la barra empiezan cerrados (también el de la pantalla
 *  de inicio). Después, al ir a otra pantalla, se abre el grupo que la contiene, como siempre. */
function cerrarGruposMenu() {
  const e = {};
  for (const m of MENU) if (puede(m.op)) e[m.grupo] = false;
  guardarEstadoMenu(e);
  S.menuCerradoEn = inicioPerfil();
}

/** Barra entera plegada a solo iconos (escritorio). Preferencia del navegador; en móvil manda el menú desplegable. */
function menuPlegado() { try { return localStorage.getItem('farm_menu_plegado') === '1'; } catch { return false; } }
function aplicarMenuPlegado(si) {
  document.body.classList.toggle('menu-plegado', si);
  const b = $('#plegar-menu');
  if (b) {
    b.setAttribute('aria-expanded', String(!si));
    const t = si ? 'Desplegar el menú' : 'Plegar el menú';
    b.setAttribute('aria-label', t); b.title = t;
    b.replaceChildren(icono(si ? 'chevron-double-right' : 'chevron-double-left'));
  }
}

function pintarMenu() {
  const actual = rutaActual();
  const nav = $('#nav');
  const pie = $('#nav-pie');
  nav.replaceChildren();
  pie?.replaceChildren();
  aplicarMenuPlegado(menuPlegado());
  const enlace = (m) => h('a', { class: `nav-item-lat ${actual === m.ruta ? 'active' : ''}`, href: '#' + m.ruta.slice(1), title: m.texto,
    'aria-current': actual === m.ruta ? 'page' : null, onclick: cerrarOffcanvas }, icono(m.icono), h('span', { class: 'nav-txt' }, m.texto));
  // Grupos en el orden de su primera aparición (un grupo puede tener opciones repartidas por MENU).
  const grupos = new Map();
  for (const m of MENU.filter((x) => puede(x.op))) {
    if (!grupos.has(m.grupo)) grupos.set(m.grupo, []);
    grupos.get(m.grupo).push(m);
  }
  const estado = estadoMenu();
  const principal = GRUPO_PRINCIPAL[S.yo?.perfiles?.[0]];
  let n = 0;
  for (const [grupo, items] of grupos) {
    if (GRUPOS_FIJOS.includes(grupo)) { nav.append(h('div', { class: 'nav-grupo' }, grupo), ...items.map(enlace)); continue; }
    // El grupo de abajo (datos maestros, imágenes, matriz, diagrama…) también se pliega, y empieza plegado:
    // se usa poco y así deja más sitio a las secciones de trabajo.
    const enPie = grupo === GRUPO_PIE && !!pie;
    const contieneActual = actual !== S.menuCerradoEn && items.some((m) => m.ruta === actual);
    // Abierto si: contiene la pantalla actual, el usuario lo abrió en esta sesión o (sin preferencia) es el principal del perfil.
    const abierto = contieneActual || (grupo in estado ? estado[grupo] : !enPie && grupo === principal);
    const id = `nav-g${n++}`;
    const lista = h('div', { class: 'nav-grupo-items', id, role: 'group', 'aria-label': grupo }, items.map(enlace));
    lista.hidden = !abierto;
    const boton = h('button', { type: 'button', class: 'nav-grupo nav-grupo-btn', 'aria-expanded': String(abierto), 'aria-controls': id },
      h('span', {}, grupo), h('span', { class: 'nav-grupo-n', 'aria-hidden': 'true' }, String(items.length)), icono('chevron-down'));
    boton.addEventListener('click', () => {
      const abrir = lista.hidden;
      lista.hidden = !abrir;
      boton.setAttribute('aria-expanded', String(abrir));
      const e = estadoMenu(); e[grupo] = abrir; guardarEstadoMenu(e);
    });
    (enPie ? pie : nav).append(h('div', { class: `nav-bloque${grupo === principal ? ' nav-principal' : ''}` }, boton, lista));
  }
  if (!S.yo) { $('#perfil').replaceChildren(); return; }
  $('#perfil').replaceChildren(S.yo.tipo === 'paciente'
    ? h('div', { class: 'd-flex align-items-center gap-2' }, avatar(S.yo.paciente.id_paciente, 42),
        h('div', {}, h('div', { class: 'text-white fw-semibold small' }, `${S.yo.paciente.nombre} ${S.yo.paciente.apellidos}`),
          h('div', { class: 'small text-white-50 mb-1 mono' }, S.yo.paciente.id_paciente),
          h('span', { class: 'badge perfil-PACIENTE' }, 'Paciente')))
    : h('div', {},
        h('div', { class: 'text-white fw-semibold small' }, icono('person-circle'), ' ', S.yo.usuario.nombre_mostrado),
        h('div', { class: 'small text-white-50 mb-1 mono' }, S.yo.usuario.login || S.yo.usuario.id_usuario),
        ...S.yo.perfiles.map((p) => h('span', { class: `badge perfil-${p} me-1` }, NOMBRE_PERFIL[p] || p))));
}

function cerrarOffcanvas() {
  const oc = bootstrap.Offcanvas.getInstance($('#sidebar'));
  if (oc) oc.hide();
}

function cerrarLocal() {
  Object.assign(S, { yo: null, csrf: null, dicc: null, meds: null, paciente: '', pac: null });
  guardarSesion('farm_paciente', ''); guardarSesion('farm_caso', '');   // farm_caso: lo que quede de versiones con selector de casos
  clearInterval(temporizador);
  mostrarMarco(false);
  pintarBarraPaciente();
  if ($('#asistente-btn')) $('#asistente-btn').classList.add('d-none');
}

async function navegar() {
  if (/^#qr=/.test(location.hash)) { location.reload(); return; }   // QR abierto con la web ya cargada: se entra como al arrancar
  limpiarMensajes();
  const ruta = rutaActual();
  if (!S.yo || ruta === '/entrar') { if (S.yo) { ir(inicioPerfil()); return; } return vistaEntrar(); }
  const item = MENU.find((m) => m.ruta === ruta);
  if (!item || !puede(item.op)) { ir(inicioPerfil()); return; }
  mostrarMarco(true);
  pintarMenu();
  pintarBarraPaciente();
  mostrarAsistente();
  vista().replaceChildren(h('div', { class: 'text-center py-5' }, h('div', { class: 'spinner-border text-success', role: 'status' },
    h('span', { class: 'visually-hidden' }, 'Cargando…'))));
  if (S.yo.tipo !== 'paciente') await mapaImagenes();   // una vez por sesión: imágenes de los medicamentos en las tarjetas
  try { await item.vista(); } catch (e) { vista().replaceChildren(); mostrarError(e); }
  programarRefresco(item);
}

// ================================================================ AVISO DE TÉRMINOS Y COOKIES (demostrativo)
// Ventana típica de «aceptar términos y cookies» al abrir la web. Es solo de presentación: la web no usa cookies
// de analítica ni de publicidad (solo la de sesión, necesaria) y la elección no cambia nada. Sale cada vez que se carga o recarga la web.
const AVISO_LEGAL_VERSION = '2026-12-10';

function mostrarAvisoLegal() {
  const terminos = h('input', { class: 'form-check-input', type: 'checkbox', id: 'aviso-terminos' });
  const aceptarTodo = h('button', { type: 'button', class: 'btn btn-success', disabled: true }, icono('check2-circle'), ' Aceptar todo');
  const soloNecesarias = h('button', { type: 'button', class: 'btn btn-outline-secondary', disabled: true }, 'Solo las necesarias');
  const el = h('div', { class: 'modal fade', tabindex: '-1', 'aria-labelledby': 'aviso-legal-titulo', 'data-bs-backdrop': 'static', 'data-bs-keyboard': 'false' },
    h('div', { class: 'modal-dialog modal-dialog-centered modal-dialog-scrollable' },
      h('div', { class: 'modal-content' },
        h('div', { class: 'modal-header' }, h('h5', { class: 'modal-title', id: 'aviso-legal-titulo' }, icono('shield-lock'), ' Términos de uso y cookies')),
        h('div', { class: 'modal-body small' },
          h('p', {}, 'Bienvenido a la web de Farmacia del Hospital Les Corts. Para continuar, lee y acepta los términos de uso y elige qué cookies aceptas.'),
          h('details', { class: 'mb-3' }, h('summary', { class: 'fw-semibold' }, 'Términos y condiciones de uso'),
            h('ul', { class: 'mt-2 mb-0' },
              h('li', {}, 'El acceso es personal: no compartas tu usuario, tu contraseña ni tu código QR.'),
              h('li', {}, 'Los datos clínicos se usan solo para la atención farmacéutica del paciente y quedan registrados en la auditoría.'),
              h('li', {}, 'La información de la web no sustituye el criterio del médico ni del farmacéutico.'),
              h('li', {}, 'El hospital puede suspender el acceso si se hace un uso indebido.'))),
          h('details', { class: 'mb-3' }, h('summary', { class: 'fw-semibold' }, 'Política de cookies'),
            h('ul', { class: 'mt-2 mb-0' },
              h('li', {}, h('strong', {}, 'Necesarias: '), 'mantienen tu sesión iniciada y tus preferencias (idioma, modo oscuro). Siempre activas.'),
              h('li', {}, h('strong', {}, 'Analíticas: '), 'nos ayudan a saber qué pantallas se usan más para mejorarlas.'))),
          h('div', { class: 'form-check' }, terminos,
            h('label', { class: 'form-check-label', for: 'aviso-terminos' }, 'He leído y acepto los términos y condiciones de uso.'))),
        h('div', { class: 'modal-footer' }, soloNecesarias, aceptarTodo))));
  document.body.append(el);
  const m = new bootstrap.Modal(el);
  terminos.addEventListener('change', () => { aceptarTodo.disabled = soloNecesarias.disabled = !terminos.checked; });
  const aceptar = (cookies) => {
    try { localStorage.setItem('farm_aviso_legal', AVISO_LEGAL_VERSION); localStorage.setItem('farm_cookies', cookies); } catch { /* sin almacenamiento */ }
    m.hide();
  };
  aceptarTodo.addEventListener('click', () => aceptar('todas'));
  soloNecesarias.addEventListener('click', () => aceptar('necesarias'));
  el.addEventListener('hidden.bs.modal', () => el.remove());
  m.show();
}

async function arrancar() {
  mostrarAvisoLegal();
  // Plegar / desplegar la barra lateral entera (escritorio); se recuerda en este navegador.
  aplicarMenuPlegado(menuPlegado());
  $('#plegar-menu')?.addEventListener('click', () => {
    const si = !document.body.classList.contains('menu-plegado');
    try { localStorage.setItem('farm_menu_plegado', si ? '1' : '0'); } catch { /* sin almacenamiento */ }
    aplicarMenuPlegado(si);
  });
  $('#salir-movil')?.addEventListener('click', () => $('#salir').click());   // mismo «Cerrar sesión» en la barra superior del móvil
  $('#salir').addEventListener('click', async () => {
    try { await api('DELETE', '/sesion'); } catch { /* se sale igualmente */ }
    cerrarLocal(); ir('/entrar');
  });
  // ¿Se ha entrado escaneando el QR del paciente (#qr=…)? Se quita de la barra de direcciones y se abre su portal.
  const qr = /^#qr=([a-f0-9]{48})$/.exec(location.hash);
  if (qr) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const dp = await api('POST', '/portal/sesion/qr', { token: qr[1] });
      S.yo = dp; S.csrf = dp.csrf; cerrarGruposMenu();
      window.addEventListener('hashchange', navegar);
      mostrarMarco(true);
      ir(inicioPerfil());
      return;
    } catch (e) {
      S.qrError = e.message || 'El código QR no es válido.';
    }
  }
  // ¿Hay sesión? Primero de personal y, si no, del portal de pacientes.
  try { S.yo = await api('GET', '/sesion'); } catch (e) {
    // Error del servidor (p. ej. base preparándose, 503): NO es que falte login → aviso con «Reintentar».
    if (e.estado && e.estado !== 401) {
      mostrarMarco(false);
      vista().replaceChildren(h('div', { class: 'login-caja' },
        cajaError(e),
        h('p', { class: 'text-body-secondary small' }, 'Si acaba de subirse al servidor, la base de datos puede tardar unos segundos en prepararse.'),
        h('button', { class: 'btn btn-success', onclick: () => location.reload() }, icono('arrow-clockwise'), ' Reintentar')));
      return;
    }
    try { S.yo = await api('GET', '/portal/sesion'); } catch { S.yo = null; }
  }
  S.csrf = S.yo?.csrf || null;
  // ¿El personal entra sin contraseña (SIN_LOGIN=1)? La pantalla de inicio enseña entonces solo un botón
  // en «Personal de Farmacia»; «Soy paciente» sigue pidiendo usuario y contraseña. (La demo no lo tiene → con contraseña.)
  try { S.sinLogin = !!(await api('GET', '/sesion/modo')).sin_login; } catch { S.sinLogin = false; }
  // Paciente elegido antes en esta pestaña (sessionStorage): se recuperan al recargar.
  if (S.yo && S.yo.tipo !== 'paciente' && leerSesion('farm_paciente')) {
    await seleccionarPaciente(leerSesion('farm_paciente'), null, { silencioso: true });
  }
  window.addEventListener('hashchange', navegar);
  navegar();
}

arrancar();
