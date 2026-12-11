'use strict';
/*
 * MODO DEMO SIN SERVIDOR (web/demo.html). Sustituye fetch() por un «servidor» dentro del navegador con datos sintéticos.
 * - Funciona como la API real: el stock de cada lote, el gasto, el inventario, los informes, los indicadores y las
 *   consultas se CALCULAN a partir de un único libro de movimientos (entradas, dispensaciones, devoluciones y bajas),
 *   igual que farm_movimientos en MySQL. Cualquier operación (reposición, dispensación, baja, devolución, validación…)
 *   cambia todas las pantallas que dependen de ella.
 * - Datos de partida: catálogo de sql/02b_catalogo.sql y casos clínicos de sql/02c_casos_demo.sql (marzo de 2026),
 *   más las prescripciones de «hoy» para practicar validación y dispensación.
 * - Los cambios se guardan en ESTE navegador (localStorage); «Reiniciar datos de la demo» vuelve al estado inicial.
 * - Acceso: usuario + contraseña de la demo, comprobados con PBKDF2-SHA256 contra window.FARM_DEMO_HASHES
 *   (web/demo-credenciales.local.js, lo genera tools/generar_credenciales_demo.mjs). Es el control de acceso de la
 *   DEMO, no una protección de datos: todo es sintético.
 * - Reglas clínicas: se reproducen las de los casos (alergia por ATC, FG, restringidos) con datos fijos de A y C.
 */
(function () {
  window.FARM_API = 'demo';
  window.FARM_DEMO = true;
  window.FARM_DEMO_MES_INICIAL = '2026-03'; // mes con los casos clínicos
  window.FARM_DEMO_FECHA = '2026-03-31';    // «hasta» por defecto en Consumo y rotación

  const HASHES = window.FARM_DEMO_HASHES || null;
  const HASHES_PAC = window.FARM_DEMO_HASHES_PACIENTES || {};
  const PORTAL = { 'miguel.serrano': 'PAC-0001', 'carmen.oliveras': 'PAC-0003', 'nil.bonet': 'PAC-0004' };
  const HASH_FICTICIO = 'pbkdf2_sha256$210000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  const fallos = {};   // usuario → { n, hasta } : 5 fallos seguidos bloquean 5 minutos
  const desdeB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function verificar(pass, hash) {
    const [alg, iter, sal, esperado] = String(hash).split('$');
    if (alg !== 'pbkdf2_sha256' || !(Number(iter) >= 100000)) return false;
    const clave = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: desdeB64(sal), iterations: Number(iter) }, clave, 256));
    const b = desdeB64(esperado);
    if (bits.length !== b.length) return false;
    let dif = 0;
    for (let i = 0; i < b.length; i++) dif |= bits[i] ^ b[i];   // comparación en tiempo constante
    return dif === 0;
  }
  /** Hash PBKDF2-SHA256 en el mismo formato que las herramientas (para los accesos del portal creados en la demo). */
  async function hashear(secreto) {
    const sal = crypto.getRandomValues(new Uint8Array(16));
    const clave = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: 210000 }, clave, 256));
    const b64 = (u) => btoa(String.fromCharCode(...u));
    return `pbkdf2_sha256$210000$${b64(sal)}$${b64(bits)}`;
  }
  const ABC = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const azar = (n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => ABC[x % ABC.length]).join('');
  const pinAzar = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');

  const OPS = {
    OPERATIVO: ['catalogo.consultar', 'cita.gestionar', 'constantes.registrar', 'devolucion.registrar', 'dispensacion.ejecutar', 'movimientos.consultar', 'paciente.consultar',
      'resultados.consultar', 'stock.ajustar', 'stock.consultar', 'stock.entrada', 'reposicion.quirofano'],
    CLINICO: ['alergia.registrar', 'alerta.forzar', 'alerta.resolver', 'catalogo.consultar', 'cita.gestionar', 'constantes.registrar', 'dispensacion.ejecutar', 'dosis.calcular',
      'maestros.editar', 'movimientos.consultar', 'paciente.consultar', 'portal.gestionar', 'prescripcion.crear', 'prescripcion.suspender', 'prescripcion.validar',
      'pruebas.solicitar', 'resultados.consultar', 'stock.ajustar', 'stock.consultar'],
    // Gestión clínica: gasto agregado (coste.agregado), sin coste por paciente, episodio, inventario ni precios.
    GESTION: ['catalogo.consultar', 'coste.agregado', 'coste.consultar', 'indicadores.consultar', 'paciente.consultar', 'resultados.consultar', 'stock.consultar'],
    ECONOMICO: ['catalogo.consultar', 'coste.agregado', 'coste.consultar', 'coste.informes', 'maestros.editar', 'movimientos.consultar', 'paciente.consultar', 'stock.consultar'],
  };
  // Un solo usuario de personal (como en el servidor con ACCESO_USUARIOS=cmolina). Dentro, la pestaña
  // «Cambiar de perfil» deja usar los cuatro perfiles sin otra contraseña (PERFIL_SELECCIONABLE=1).
  const USUARIOS = {
    'cmolina': ['Cristina Molina Vela', 'Farmacéutica de guardia', 'CLINICO'],
  };
  const PERFILES = ['OPERATIVO', 'CLINICO', 'GESTION', 'ECONOMICO'];
  let perfilActivo = null;
  // Como Auth::USUARIO_POR_PERFIL: al cambiar de perfil se actúa como el usuario de ese perfil (sin otra contraseña).
  const USUARIO_POR_PERFIL = { OPERATIVO: 'apons', CLINICO: 'cmolina', GESTION: 'mriera', ECONOMICO: 'xtorres' };
  const PERSONAL = { ...USUARIOS,
    apons: ['Anna Pons Mir', 'Técnica en farmacia', 'OPERATIVO'],
    mriera: ['Montserrat Riera Font', 'Jefa de servicio de Farmacia', 'GESTION'],
    xtorres: ['Xavier Torres Lladó', 'Economista de consumo y compras de farmacia', 'ECONOMICO'] };

  // ------------------------------------------------------------------ fechas y utilidades
  const ahora = new Date();
  const p2 = (n) => String(Math.abs(n)).padStart(2, '0');
  const iso = (d) => { const o = -d.getTimezoneOffset();
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:00${o >= 0 ? '+' : '-'}${p2(Math.trunc(o / 60))}:${p2(o % 60)}`; };
  const hace = (min) => iso(new Date(ahora - min * 60000));
  const hoy = iso(ahora).slice(0, 10);
  const fh = (s) => s ? `${s.replace(' ', 'T')}:00+01:00` : null;          // '2026-03-02 22:52' (hora de invierno)
  const r2 = (x) => Math.round(x * 100) / 100;
  const r1 = (x) => Math.round(x * 10) / 10;
  const dia = (f) => String(f).slice(0, 10);
  /** ISO 8601 recibido → mismo formato local que guarda la demo (null si no es una fecha válida). */
  const isoLocal = (s) => { const d = new Date(s); return typeof s === 'string' && !isNaN(d) ? iso(d) : null; };
  const estadoCad = (c) => c < hoy ? 'caducado' : (new Date(c) - ahora) / 864e5 <= 60 ? 'proxima' : 'vigente';
  const sumar = (filas, k) => filas.reduce((s, x) => s + (x[k] || 0), 0);
  function agrupar(filas, clave, init, acc) {
    const m = new Map();
    for (const f of filas) { const k = clave(f); if (!m.has(k)) m.set(k, init(f)); acc(m.get(k), f); }
    return [...m.values()];
  }
  const sinAcentos = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const edadEn = (nac, fecha) => Math.floor((new Date(fecha) - new Date(nac)) / 31557600000);

  // ------------------------------------------------------------------ diccionarios (02b_catalogo.sql)
  const FRECS = ['Cada 6 horas', 'Cada 8 horas', 'Cada 12 horas', 'Cada 24 horas', 'Dosis única', 'Si precisa (según necesidad)'];
  const TOMAS = [4, 3, 2, 1, 1, null];
  const FORMAS = ['Comprimido', 'Cápsula', 'Suspensión oral', 'Solución inyectable', 'Polvo para solución inyectable', 'Solución para nebulización'];
  const ALMACENES = [['ALM-CEN', 'Farmacia central', 'CENTRAL', null], ['ALM-URG', 'Botiquín Urgencias', 'BOTIQUIN', 'Urgencias'],
    ['ALM-PED', 'Botiquín Urgencias pediátricas', 'BOTIQUIN', 'Pediatría'], ['ALM-QUI', 'Botiquín Quirófano', 'BOTIQUIN', 'Quirófano'],
    ['ALM-CIR', 'Botiquín Cirugía General', 'BOTIQUIN', 'Planta Cirugía General'], ['ALM-MIN', 'Botiquín Medicina Interna', 'BOTIQUIN', 'Planta Medicina Interna'],
    ['ALM-UCI', 'Botiquín UCI', 'BOTIQUIN', 'UCI']].map(([id_almacen, nombre, tipo, servicio]) => ({ id_almacen, nombre, tipo, servicio }));
  const ATC_DESC = {
    J01: 'Antibacterianos para uso sistémico', J01C: 'Antibacterianos betalactámicos: penicilinas', J01D: 'Otros antibacterianos betalactámicos',
    J01DB: 'Cefalosporinas de primera generación', J01DD: 'Cefalosporinas de tercera generación', J01DH: 'Carbapenémicos',
    J01F: 'Macrólidos, lincosamidas y estreptograminas', J01X: 'Otros antibacterianos', H02A: 'Corticosteroides para uso sistémico, monofármacos',
    B01A: 'Agentes antitrombóticos', R03A: 'Adrenérgicos para inhalación', R03B: 'Otros agentes para inhalación', A12A: 'Calcio',
    A10A: 'Insulinas y análogos', B05B: 'Soluciones intravenosas', N02B: 'Otros analgésicos y antipiréticos', N02BB: 'Pirazolonas',
    M01A: 'Antiinflamatorios y antirreumáticos no esteroideos', C09A: 'Inhibidores de la ECA, monofármacos', C03D: 'Agentes ahorradores de potasio',
    L04A: 'Inmunosupresores',
  };
  const DICC = {
    vias: [[1, 'VO', 'Oral'], [2, 'IV', 'Intravenosa'], [4, 'SC', 'Subcutánea'], [5, 'INH', 'Inhalatoria / nebulizada']].map(([id_via, abreviatura, nombre]) => ({ id_via, abreviatura, nombre })),
    frecuencias: FRECS.map((descripcion, i) => ({ id_frecuencia: i + 1, descripcion })),
    unidades: [['mg', 'miligramo'], ['g', 'gramo'], ['mL', 'mililitro'], ['[iU]', 'unidad internacional']].map(([codigo, nombre]) => ({ codigo, nombre, sistema: 'UCUM' })),
    almacenes: ALMACENES.map(({ id_almacen, nombre, tipo }) => ({ id_almacen, nombre, tipo })),
    atc_grupos: Object.entries(ATC_DESC).map(([codigo_atc, descripcion]) => ({ codigo_atc, nivel: codigo_atc.length === 3 ? 2 : codigo_atc.length === 4 ? 3 : 4, descripcion })),
  };
  const NOMBRE_MODULO = { A: 'Urgencias', B: 'Farmacia', C: 'Pruebas complementarias', D: 'Hospitalización', E: 'Cirugía' };
  const grupoAtc = (atc) => (atc || '').slice(0, 4);

  // ------------------------------------------------------------------ estado (se guarda en localStorage)
  const CLAVE = 'farm_demo_estado_v2';
  let MEDS, STOCK, MOVS, PRESC, ALERGIAS, SEQ, ACCESOS, ORDENES_A, TOMAS_ADH, CITAS, CONSTANTES, SOLICITUDES;

  /** Órdenes de medicación que Urgencias deja para Farmacia (a_clinical_orders): una válida y otra que no se entiende. */
  const ordenesIniciales = () => [
    { order_code: 'A-ORD-000001', id_paciente: 'PAC-0001', id_episodio: 'EP-0101', medication_id: 'MED001', drug_name: 'Paracetamol 1 g IV',
      dose_value: 1000, dose_unit: 'mg', route: 'IV', frequency: 'Cada 8 horas', clinical_indication: 'Fiebre postoperatoria',
      requested_by_user_id: 'med.urg01', requested_min: 25, importada: false },
    { order_code: 'A-ORD-000002', id_paciente: 'PAC-0001', id_episodio: 'EP-0101', medication_id: 'MED021', drug_name: 'Metamizol 575 mg',
      dose_value: 575, dose_unit: 'mg', route: 'oral', frequency: 'según pauta', clinical_indication: 'Dolor abdominal',
      requested_by_user_id: 'med.urg01', requested_min: 20, importada: false },
  ];

  /** Accesos del portal de partida: los tres pacientes de la demo, con las contraseñas de demo-credenciales.local.js. */
  const accesosIniciales = () => Object.entries(PORTAL).filter(([u]) => HASHES_PAC[u]).map(([usuario, id_paciente]) => ({
    id_paciente, usuario, hash: HASHES_PAC[usuario], pin_hash: null, intentos: 0, bloqueado_hasta: 0, ultimo_acceso: null, id_usuario_alta: null, fecha_alta: null }));

  function estadoInicial() {
    ACCESOS = accesosIniciales();
    ORDENES_A = ordenesIniciales();
    TOMAS_ADH = [];   // tomas de medicación marcadas por los pacientes (adherencia / puntos)
    CITAS = [];       // citas con la Farmacia
    CONSTANTES = [];  // constantes registradas en Farmacia
    SOLICITUDES = []; // solicitudes de pruebas a C
    SEQ = { stock: 0, mov: 0, alerta: 0, alergia: 0, rx: 32, cita: 0 };
    MEDS = [
      ['MED001', 'Paracetamol 1 g IV', 'Paracetamol', 'N02BE01', 4, 2, '1 g/100 mL vial', 'vial', 10.0, 15.0, 1000, 4000, 0, null, null, 0, 0, 0.85],
      ['MED002', 'Cefazolina 2 g IV', 'Cefazolina', 'J01DB04', 5, 2, '2 g vial', 'vial', null, null, 2000, 6000, 1, 35, 'aviso', 0, 0, 2.40],
      ['MED003', 'Enoxaparina 40 mg SC', 'Enoxaparina', 'B01AB05', 4, 4, '40 mg/0,4 mL jeringa', 'jeringa', 100.0, null, 40, 40, 1, 30, 'aviso', 0, 0, 3.10],
      ['MED004', 'Salbutamol nebulizado', 'Salbutamol', 'R03AC02', 6, 5, '5 mg/mL solución', 'envase_unidosis', 5.0, null, 10, 40, 0, null, null, 0, 0, 0.55],
      ['MED005', 'Bromuro de ipratropio', 'Bromuro de ipratropio', 'R03BB01', 6, 5, '0,5 mg/2 mL', 'envase_unidosis', 0.25, null, 0.5, 2, 0, null, null, 0, 0, 0.70],
      ['MED006', 'Metilprednisolona 40 mg IV', 'Metilprednisolona', 'H02AB04', 5, 2, '40 mg vial', 'vial', null, null, 125, 500, 0, null, null, 0, 0, 1.90],
      ['MED007', 'Prednisona 10 mg', 'Prednisona', 'H02AB07', 1, 1, '10 mg comprimido', 'comprimido', null, null, 60, 60, 0, null, null, 0, 0, 0.15],
      ['MED008', 'Amoxicilina/ác. clavulánico 875/125', 'Amoxicilina + ác. clavulánico', 'J01CR02', 1, 1, '875/125 mg comprimido', 'comprimido', null, null, 875, 2625, 1, 30, 'bloqueo', 0, 0, 0.60],
      ['MED009', 'Ceftriaxona 2 g IV', 'Ceftriaxona', 'J01DD04', 5, 2, '2 g vial', 'vial', null, 50.0, 2000, 4000, 1, 30, 'aviso', 0, 0, 3.20],
      ['MED010', 'Cefixima 400 mg', 'Cefixima', 'J01DD08', 1, 1, '400 mg comprimido', 'comprimido', null, null, 400, 400, 1, 20, 'aviso', 0, 0, 1.10],
      ['MED011', 'Meropenem 1 g IV', 'Meropenem', 'J01DH02', 5, 2, '1 g vial', 'vial', null, 20.0, 1000, 3000, 1, 50, 'aviso', 1, 0, 12.40],
      ['MED012', 'Azitromicina 500 mg', 'Azitromicina', 'J01FA10', 1, 1, '500 mg comprimido', 'comprimido', null, null, 500, 500, 0, null, null, 0, 0, 2.10],
      ['MED013', 'Ibuprofeno suspensión 100 mg/5 mL', 'Ibuprofeno', 'M01AE01', 3, 1, '100 mg/5 mL frasco', 'frasco', 20.0, 10.0, 400, 1200, 0, null, null, 0, 0, 2.60],
      ['MED014', 'Amoxicilina suspensión 250 mg/5 mL', 'Amoxicilina', 'J01CA04', 3, 1, '250 mg/5 mL frasco', 'frasco', 50.0, 26.67, 1000, 3000, 1, 30, 'aviso', 0, 0, 4.10],
      ['MED015', 'Metronidazol 500 mg IV', 'Metronidazol', 'J01XD01', 4, 2, '500 mg/100 mL', 'vial', 5.0, 7.5, 500, 1500, 0, null, null, 0, 0, 1.20],
      ['MED016', 'Cloxacilina 500 mg', 'Cloxacilina', 'J01CF02', 2, 1, '500 mg cápsula', 'capsula', null, null, 1000, 4000, 0, null, null, 0, 0, 1.225],
      ['MED017', 'Gluconato cálcico 10 %', 'Gluconato cálcico', 'A12AA03', 4, 2, '10 % 10 mL ampolla', 'ampolla', 100.0, null, 1000, 3000, 0, null, null, 0, 0, 2.10],
      ['MED018', 'Insulina rápida', 'Insulina humana rápida', 'A10AB01', 4, 4, '100 UI/mL vial', 'vial', null, null, null, null, 0, null, null, 0, 0, 1.70],
      ['MED019', 'Enalapril 5 mg', 'Enalapril', 'C09AA02', 1, 1, '5 mg comprimido', 'comprimido', null, null, 40, 40, 1, 30, 'aviso', 0, 1, 0.10],
      ['MED020', 'Espironolactona 25 mg', 'Espironolactona', 'C03DA01', 1, 1, '25 mg comprimido', 'comprimido', null, null, 100, 100, 1, 30, 'bloqueo', 0, 1, 0.20],
      ['MED021', 'Metamizol 575 mg', 'Metamizol', 'N02BB02', 2, 1, '575 mg cápsula', 'capsula', null, null, 2000, 6000, 0, null, null, 0, 0, 0.30],
      ['MED022', 'Azatioprina 50 mg', 'Azatioprina', 'L04AX01', 1, 1, '50 mg comprimido', 'comprimido', null, 2.5, 150, 200, 1, 50, 'aviso', 0, 0, 0.45],
      ['MED023', 'Amoxicilina/ác. clavulánico suspensión', 'Amoxicilina + ác. clavulánico', 'J01CR02', 3, 1, 'Suspensión oral, frasco', 'frasco', null, 26.67, 1000, 3000, 1, 30, 'aviso', 0, 0, 6.80],
      ['MED024', 'Glucosa 50 %', 'Glucosa', 'B05BA03', 4, 2, '50 % 50 mL', 'frasco', 500.0, null, null, null, 0, null, null, 0, 0, 1.70],
    ].map(([id_medicamento, nombre, principio_activo, codigo_atc, id_forma, id_via, presentacion, unidad_presentacion, concentracion_mg_ml, dosis_mg_kg,
      dosis_max_toma_mg, dosis_max_dia_mg, ajuste_renal, fg_umbral_ml_min, fg_severidad, restringido, eleva_potasio, coste_unitario]) =>
      ({ id_medicamento, nombre, principio_activo, codigo_atc, id_forma, id_via, presentacion, unidad_presentacion, concentracion_mg_ml, dosis_mg_kg,
        dosis_max_toma_mg, dosis_max_dia_mg, ajuste_renal: !!ajuste_renal, fg_umbral_ml_min, fg_severidad, restringido: !!restringido,
        eleva_potasio: !!eleva_potasio, coste_unitario, stock_minimo: 10, activo: true }));
    STOCK = []; MOVS = []; PRESC = []; ALERGIAS = [];

    // Lotes de partida y su movimiento de entrada (el libro explica el 100 % del saldo).
    const lote = (id_medicamento, id_almacen, l, caducidad, cantidad) => {
      const s = nuevoLote(id_medicamento, id_almacen, l, caducidad);
      mover({ tipo: 'entrada', s, cantidad, fecha: fh('2026-02-15 08:00'), motivo: 'Carga inicial de lote (datos sintéticos)', referencia: `ALB-${l}`, usuario: 'apons' });
    };
    for (const m of MEDS) {
      const n = m.id_medicamento.slice(-3);
      lote(m.id_medicamento, 'ALM-CEN', `L26A${n}`, '2026-12-31', m.id_medicamento === 'MED009' ? 6 : 40);
      lote(m.id_medicamento, 'ALM-CEN', `L27B${n}`, '2027-09-30', 200);
      lote(m.id_medicamento, 'ALM-URG', `U27${n}`, '2027-06-30', 50);
    }
    lote('MED002', 'ALM-CEN', 'L25X002', '2026-10-31', 5);   // caducado hoy: FEFO debe saltarlo

    // Alergias (casos 3 y 7)
    nuevaAlergia({ id_paciente: 'PAC-0003', codigo_atc: 'J01C', descripcion: 'Penicilinas', tipo: 'alergia', criticidad: 'alta', estado_verificacion: 'confirmada',
      reaccion: 'Anafilaxia', reaccion_snomed: '39579001', fecha_registro: fh('2026-03-04 08:55'), id_usuario_registro: 'med.urg01' });
    nuevaAlergia({ id_paciente: 'PAC-0007', codigo_atc: 'N02BB', descripcion: 'Pirazolonas (metamizol)', tipo: 'alergia', criticidad: 'baja',
      estado_verificacion: 'no_confirmada', reaccion: 'Exantema leve', fecha_registro: fh('2026-03-07 09:20'), id_usuario_registro: 'med.urg01' });
    // Registrada por Urgencias en a_patient_allergies (la web de Farmacia la lee y la aplica igual).
    nuevaAlergia({ id_paciente: 'PAC-0001', codigo_atc: 'M01AE', descripcion: 'Ibuprofeno', tipo: 'alergia', criticidad: 'baja', estado_verificacion: 'no_confirmada',
      reaccion: 'Urticaria leve', fecha_registro: hace(120), id_usuario_registro: 'UA01', modulo_origen: 'A' });

    // Prescripciones de los casos (02c_casos_demo.sql). Episodios: 1→EP-0001, 2→EP-0002, 12→EP-0002B, 3→EP-0003, 4→EP-0004, 14→EP-0004B…
    const U = { UA01: 'med.urg01', UA02: 'ped.urg01', UE01: 'cir.puig', UD01: 'hosp.cir01', UD02: 'med.mi01', UB03: 'cmolina' };
    const H = [
      ['RX-26-0001', 'EP-0001', 'PAC-0001', 'A', 'MED001', 1000, 'mg', null, 2, 1, 1, '2026-03-02 22:52', '2026-03-03 22:52', 4, 'dispensada', 'Dolor abdominal', 'UA01', '2026-03-02 22:55'],
      ['RX-26-0002', 'EP-0001', 'PAC-0001', 'E', 'MED002', 2000, 'mg', null, 2, 5, 1, '2026-03-03 00:45', '2026-03-03 00:45', 1, 'dispensada', 'Profilaxis antibiótica quirúrgica', 'UE01', '2026-03-03 00:47'],
      ['RX-26-0006', 'EP-0001', 'PAC-0001', 'D', 'MED003', 40, 'mg', null, 4, 4, 3, '2026-03-03 08:00', '2026-03-06 08:00', 3, 'dispensada', 'Profilaxis tromboembólica postoperatoria', 'UD01', '2026-03-03 08:03'],
      ['RX-26-0007', 'EP-0002', 'PAC-0002', 'A', 'MED004', 5, 'mg', null, 5, 6, 1, '2026-03-03 10:45', '2026-03-03 11:10', 2, 'dispensada', 'Crisis asmática: disnea y sibilancias', 'UA01', '2026-03-03 10:48'],
      ['RX-26-0008', 'EP-0002', 'PAC-0002', 'A', 'MED005', 0.5, 'mg', null, 5, 6, 1, '2026-03-03 10:45', '2026-03-03 11:10', 2, 'dispensada', 'Crisis asmática: disnea y sibilancias', 'UA01', '2026-03-03 10:48'],
      ['RX-26-0009', 'EP-0002', 'PAC-0002', 'A', 'MED006', 40, 'mg', null, 2, 5, 1, '2026-03-03 11:10', '2026-03-03 11:10', 1, 'dispensada', 'Crisis asmática: disnea y sibilancias', 'UA01', '2026-03-03 11:13'],
      ['RX-26-0010', 'EP-0002B', 'PAC-0002', 'A', 'MED004', 5, 'mg', null, 5, 6, 1, '2026-03-03 19:10', '2026-03-04 19:10', 4, 'dispensada', 'Reagudización asmática: disnea persistente tras el alta', 'UA01', '2026-03-03 19:13'],
      ['RX-26-0011', 'EP-0002B', 'PAC-0002', 'A', 'MED005', 0.5, 'mg', null, 5, 6, 1, '2026-03-03 19:10', '2026-03-04 19:10', 2, 'dispensada', 'Reagudización asmática: disnea persistente tras el alta', 'UA01', '2026-03-03 19:13'],
      ['RX-26-0012', 'EP-0002B', 'PAC-0002', 'A', 'MED006', 40, 'mg', null, 2, 3, 2, '2026-03-03 19:10', '2026-03-05 19:10', 4, 'dispensada', 'Reagudización asmática: sin respuesta al tratamiento inicial', 'UA01', '2026-03-03 19:13'],
      ['RX-26-0003', 'EP-0003', 'PAC-0003', 'A', 'MED008', 875, 'mg', null, 1, 2, 7, '2026-03-04 09:05', null, 21, 'cancelada', 'Infección urinaria con criterios de sepsis', 'UA01', null, '2026-03-04 09:20', 'Sustituida por ceftriaxona: alergia a penicilinas (J01C)'],
      ['RX-26-0004', 'EP-0003', 'PAC-0003', 'A', 'MED009', 2000, 'mg', null, 2, 4, 5, '2026-03-04 09:20', '2026-03-09 09:20', 5, 'dispensada', 'Infección urinaria con criterios de sepsis', 'UA01', '2026-03-04 09:25', null, null, 'RX-26-0003'],
      ['RX-26-0013', 'EP-0003', 'PAC-0003', 'D', 'MED010', 400, 'mg', null, 1, 4, 7, '2026-03-08 11:00', '2026-03-15 11:00', 7, 'dispensada', 'Tratamiento oral al alta: pielonefritis', 'UD02', '2026-03-08 11:03'],
      ['RX-26-0005', 'EP-0004', 'PAC-0004', 'A', 'MED013', 162, 'mg', 16.2, 1, 2, 5, '2026-03-05 18:15', '2026-03-10 18:15', 1, 'dispensada', 'Fiebre y otalgia', 'UA02', '2026-03-05 18:17'],
      ['RX-26-0014', 'EP-0004', 'PAC-0004', 'A', 'MED014', 432, 'mg', 16.2, 1, 2, 5, '2026-03-05 18:40', '2026-03-10 18:40', 1, 'suspendida', 'Otitis media aguda', 'UA02', '2026-03-05 18:42', '2026-03-07 10:00', 'Fiebre persistente en la reconsulta: se añade cobertura para Haemophilus (amoxicilina/ác. clavulánico)'],
      ['RX-26-0015', 'EP-0004B', 'PAC-0004', 'A', 'MED023', 432, 'mg', 16.2, 1, 2, 5, '2026-03-07 10:00', '2026-03-12 10:00', 1, 'dispensada', 'Otitis media aguda: fiebre persistente, cobertura para Haemophilus', 'UA02', '2026-03-07 10:03', null, null, 'RX-26-0014'],
      ['RX-26-0016', 'EP-0006', 'PAC-0006', 'D', 'MED009', 2000, 'mg', null, 2, 4, 3, '2026-03-02 12:30', '2026-03-05 12:30', 3, 'suspendida', 'Neumonía adquirida en la comunidad', 'UD02', '2026-03-02 12:33', '2026-03-05 11:00', 'Cambio a meropenem por enterobacteria productora de BLEE en el cribado'],
      ['RX-26-0017', 'EP-0006', 'PAC-0006', 'D', 'MED012', 500, 'mg', null, 1, 4, 3, '2026-03-02 12:30', '2026-03-05 12:30', 3, 'dispensada', 'Neumonía adquirida en la comunidad', 'UD02', '2026-03-02 12:33'],
      ['RX-26-0018', 'EP-0006', 'PAC-0006', 'D', 'MED011', 1000, 'mg', null, 2, 2, 5, '2026-03-05 11:00', '2026-03-10 11:00', 15, 'dispensada', 'Neumonía con colonización por enterobacteria BLEE', 'UD02', '2026-03-05 11:05', null, null, 'RX-26-0016'],
      ['RX-26-0019', 'EP-0007', 'PAC-0007', 'A', 'MED017', 1000, 'mg', null, 2, 6, 1, '2026-03-07 10:52', '2026-03-08 10:52', 2, 'dispensada', 'Hiperpotasemia grave: K 7,2 mmol/L con cambios en el ECG', 'UA01', '2026-03-07 10:55'],
      ['RX-26-0020', 'EP-0007', 'PAC-0007', 'A', 'MED018', 10, '[iU]', null, 2, 6, 1, '2026-03-07 10:58', '2026-03-08 10:58', 2, 'dispensada', 'Hiperpotasemia grave: K 7,2 mmol/L con cambios en el ECG', 'UA01', '2026-03-07 11:01'],
      ['RX-26-0021', 'EP-0007', 'PAC-0007', 'A', 'MED024', 50, 'mL', null, 2, 6, 1, '2026-03-07 10:58', '2026-03-08 10:58', 2, 'dispensada', 'Hiperpotasemia grave: K 7,2 mmol/L con cambios en el ECG', 'UA01', '2026-03-07 11:01'],
      ['RX-26-0022', 'EP-0007', 'PAC-0007', 'A', 'MED004', 10, 'mg', null, 5, 6, 1, '2026-03-07 11:05', '2026-03-08 11:05', 3, 'dispensada', 'Hiperpotasemia grave: K 7,2 mmol/L con cambios en el ECG', 'UA01', '2026-03-07 11:08'],
      ['RX-26-0023', 'EP-0007', 'PAC-0007', 'A', 'MED019', 5, 'mg', null, 1, 4, 0, '2026-03-07 09:30', null, 0, 'suspendida', 'Tratamiento crónico domiciliario (conciliación): HTA, ERC estadio 4', 'UA01', null, '2026-03-07 11:10', 'Hiperpotasemia grave (K 7,2 mmol/L): fármaco que eleva el potasio'],
      ['RX-26-0024', 'EP-0007', 'PAC-0007', 'A', 'MED020', 25, 'mg', null, 1, 4, 0, '2026-03-07 09:30', null, 0, 'suspendida', 'Tratamiento crónico domiciliario (conciliación): HTA, ERC estadio 4', 'UA01', null, '2026-03-07 11:10', 'Hiperpotasemia grave (K 7,2 mmol/L): fármaco que eleva el potasio'],
      ['RX-26-0025', 'EP-0010', 'PAC-0001', 'A', 'MED009', 2000, 'mg', null, 2, 4, 4, '2026-03-11 21:30', '2026-03-15 21:30', 4, 'suspendida', 'Infección de herida quirúrgica (trocar umbilical)', 'UA01', '2026-03-11 21:33', '2026-03-13 10:00', 'Desescalada tras antibiograma: Staphylococcus aureus sensible a cloxacilina'],
      ['RX-26-0026', 'EP-0010', 'PAC-0001', 'A', 'MED015', 500, 'mg', null, 2, 2, 4, '2026-03-11 21:30', '2026-03-15 21:30', 12, 'suspendida', 'Infección de herida quirúrgica (trocar umbilical)', 'UA01', '2026-03-11 21:33', '2026-03-13 10:00', 'Desescalada tras antibiograma: Staphylococcus aureus sensible a cloxacilina'],
      ['RX-26-0027', 'EP-0010', 'PAC-0001', 'D', 'MED016', 500, 'mg', null, 1, 1, 4, '2026-03-13 10:00', '2026-03-17 10:00', 16, 'dispensada', 'Desescalada antibiótica: S. aureus sensible a cloxacilina', 'UD01', '2026-03-13 10:03', null, null, 'RX-26-0025'],
    ];
    for (const [id, ep, pac, mod, med, dosis, ud, peso, via, frec, dur, ini, fin, cant, estado, motivo, presc, fval, fsus, msus, sust] of H) {
      nuevaRx({ id_prescripcion: id, id_episodio: ep, id_paciente: pac, modulo_origen: mod, id_medicamento: med, dosis, unidad_dosis: ud, peso_kg: peso,
        id_via: via, id_frecuencia: frec, duracion_dosis_dias: dur, fecha_inicio_dosis: fh(ini), fecha_fin_dosis: fh(fin), cantidad_dispensar: cant,
        estado, motivo, id_prescriptor: U[presc], fecha_prescripcion: fh(ini), id_validador: fval ? 'cmolina' : null, fecha_validacion: fh(fval),
        fecha_suspension: fh(fsus), motivo_suspension: msus || null, id_prescripcion_sustituida: sust || null });
    }
    const rx = (id) => PRESC.find((p) => p.id_prescripcion === id);
    alerta(rx('RX-26-0003'), 'alergia', 'bloqueo', 'Alergia a penicilinas (criticidad alta, anafilaxia documentada en 2011). Amoxicilina/ác. clavulánico (J01CR02) pertenece al grupo J01C: penicilinas.',
      { atc_regla: 'J01C', id_alergia: 1, estado: 'resuelta', fecha_generada: fh('2026-03-04 09:07'), id_usuario_resolucion: 'med.urg01', fecha_resolucion: fh('2026-03-04 09:20') });
    alerta(rx('RX-26-0004'), 'reactividad_cruzada', 'aviso', 'Alergia a penicilinas: reactividad cruzada baja con cefalosporinas de 3.ª generación (ceftriaxona, J01DD04). No bloquea; decisión clínica.',
      { atc_regla: 'J01DD', id_alergia: 1, estado: 'resuelta', fecha_generada: fh('2026-03-04 09:20'), id_usuario_resolucion: 'cmolina', fecha_resolucion: fh('2026-03-04 09:25') });
    alerta(rx('RX-26-0004'), 'ajuste_renal', 'aviso', 'Filtrado glomerular estimado 29 mL/min/1,73 m² (módulo C), inferior al umbral de 30: ceftriaxona requiere revisión de dosis.',
      { valor_observado: 29, unidad: 'mL/min/{1.73_m2}', fuente_modulo: 'C', estado: 'resuelta', fecha_generada: fh('2026-03-04 10:30'), id_usuario_resolucion: 'cmolina', fecha_resolucion: fh('2026-03-04 10:40') });
    alerta(rx('RX-26-0018'), 'restringido', 'bloqueo', 'Meropenem es un antibiótico de uso restringido: requiere validación específica.',
      { estado: 'resuelta', fecha_generada: fh('2026-03-05 11:00'), id_usuario_resolucion: 'cmolina', fecha_resolucion: fh('2026-03-05 11:05') });
    for (const [id, f] of [['RX-26-0023', 'enalapril'], ['RX-26-0024', 'espironolactona']]) {
      alerta(rx(id), 'interaccion_lab', 'aviso', `Potasio crítico: ${f} eleva el potasio sérico y es una posible causa de la hiperpotasemia.`,
        { valor_observado: 7.2, unidad: 'mmol/L', fuente_modulo: 'C', estado: 'resuelta', fecha_generada: fh('2026-03-07 10:41'), id_usuario_resolucion: 'med.urg01', fecha_resolucion: fh('2026-03-07 11:10') });
    }

    // Dispensaciones y devoluciones de los casos (lote elegido por FEFO en su fecha).
    const D = [
      ['RX-26-0016', 'L26A009', 'dispensacion', 3, '2026-03-02 12:38', 'Planta Medicina Interna'], ['RX-26-0017', 'L26A012', 'dispensacion', 3, '2026-03-02 12:38', 'Planta Medicina Interna'],
      ['RX-26-0001', 'L26A001', 'dispensacion', 4, '2026-03-02 23:00', 'Urgencias'], ['RX-26-0002', 'L25X002', 'dispensacion', 1, '2026-03-03 00:50', 'Quirófano'],
      ['RX-26-0006', 'L26A003', 'dispensacion', 3, '2026-03-03 08:08', 'Planta Cirugía General'], ['RX-26-0007', 'L26A004', 'dispensacion', 2, '2026-03-03 10:53', 'Urgencias'],
      ['RX-26-0008', 'L26A005', 'dispensacion', 2, '2026-03-03 10:53', 'Urgencias'], ['RX-26-0009', 'L26A006', 'dispensacion', 1, '2026-03-03 11:18', 'Urgencias'],
      ['RX-26-0010', 'L26A004', 'dispensacion', 4, '2026-03-03 19:18', 'Urgencias'], ['RX-26-0011', 'L26A005', 'dispensacion', 2, '2026-03-03 19:18', 'Urgencias'],
      ['RX-26-0012', 'L26A006', 'dispensacion', 4, '2026-03-03 19:18', 'Urgencias'], ['RX-26-0004', 'L26A009', 'dispensacion', 3, '2026-03-04 09:28', 'Urgencias'],
      ['RX-26-0004', 'L27B009', 'dispensacion', 2, '2026-03-04 09:28', 'Urgencias'], ['RX-26-0018', 'L26A011', 'dispensacion', 15, '2026-03-05 11:08', 'Planta Medicina Interna'],
      ['RX-26-0005', 'L26A013', 'dispensacion', 1, '2026-03-05 18:23', 'Urgencias'], ['RX-26-0014', 'L26A014', 'dispensacion', 1, '2026-03-05 18:48', 'Urgencias'],
      ['RX-26-0015', 'L26A023', 'dispensacion', 1, '2026-03-07 10:08', 'Urgencias'], ['RX-26-0019', 'L26A017', 'dispensacion', 2, '2026-03-07 11:00', 'Urgencias'],
      ['RX-26-0020', 'L26A018', 'dispensacion', 2, '2026-03-07 11:06', 'Urgencias'], ['RX-26-0021', 'L26A024', 'dispensacion', 2, '2026-03-07 11:06', 'Urgencias'],
      ['RX-26-0022', 'L26A004', 'dispensacion', 3, '2026-03-07 11:13', 'Urgencias'], ['RX-26-0013', 'L26A010', 'dispensacion', 7, '2026-03-08 11:08', 'Alta hospitalaria'],
      ['RX-26-0025', 'L27B009', 'dispensacion', 4, '2026-03-11 21:38', 'Urgencias'], ['RX-26-0026', 'L26A015', 'dispensacion', 12, '2026-03-11 21:38', 'Urgencias'],
      ['RX-26-0027', 'L26A016', 'dispensacion', 16, '2026-03-13 10:08', 'Planta Cirugía General'],
      ['RX-26-0025', 'L27B009', 'devolucion', 2, '2026-03-13 12:00', null, 'Suspensión por desescalada: 2 viales sin usar'],
      ['RX-26-0026', 'L26A015', 'devolucion', 7, '2026-03-13 12:00', null, 'Suspensión por desescalada: 7 viales sin usar'],
    ];
    for (const [id, l, tipo, cantidad, f, destino, motivo] of D) {
      const p = rx(id);
      const s = STOCK.find((q) => q.id_medicamento === p.id_medicamento && q.id_almacen === 'ALM-CEN' && q.lote === l);
      mover({ tipo, s, cantidad, fecha: fh(f), rx: p, destino, motivo: motivo || `Dispensación según prescripción: ${p.motivo}`, usuario: 'apons' });
    }

    // Prescripciones de «hoy» para practicar (episodios abiertos).
    const hoyRx = (o) => nuevaRx({ fecha_inicio_dosis: o.fecha_prescripcion, fecha_fin_dosis: null, ...o });
    const p28 = hoyRx({ id_prescripcion: 'RX-26-0028', id_episodio: 'EP-0103', id_paciente: 'PAC-0003', modulo_origen: 'A', id_medicamento: 'MED008', dosis: 875, unidad_dosis: 'mg',
      id_via: 1, id_frecuencia: 2, duracion_dosis_dias: 7, cantidad_dispensar: 21, estado: 'bloqueada', motivo: 'Infección urinaria con criterios de sepsis', id_prescriptor: 'med.urg01', fecha_prescripcion: hace(35) });
    alerta(p28, 'alergia', 'bloqueo', 'Alergia a Penicilinas (grupo ATC J01C, criticidad alta). Amoxicilina/ác. clavulánico 875/125 (J01CR02) pertenece al grupo J01C.', { id_alergia: 1, atc_regla: 'J01C' });
    alerta(p28, 'ajuste_renal', 'bloqueo', 'FG estimado 29 mL/min/1,73 m² (módulo C) inferior al umbral de 30: Amoxicilina/ác. clavulánico 875/125 requiere ajuste por función renal.', { valor_observado: 29, unidad: 'mL/min/{1.73_m2}', fuente_modulo: 'C' });
    const p29 = hoyRx({ id_prescripcion: 'RX-26-0029', id_episodio: 'EP-0103', id_paciente: 'PAC-0003', modulo_origen: 'A', id_medicamento: 'MED009', dosis: 2000, unidad_dosis: 'mg',
      id_via: 2, id_frecuencia: 4, duracion_dosis_dias: 5, cantidad_dispensar: 5, estado: 'pendiente', motivo: 'Infección urinaria con criterios de sepsis', id_prescriptor: 'med.urg01', fecha_prescripcion: hace(20) });
    alerta(p29, 'reactividad_cruzada', 'aviso', 'Alergia a penicilinas: reactividad cruzada baja con cefalosporinas de 3.ª generación. No bloquea; decisión clínica. Fármaco: Ceftriaxona 2 g IV (J01DD04).', { id_alergia: 1, atc_regla: 'J01DD' });
    alerta(p29, 'ajuste_renal', 'aviso', 'FG estimado 29 mL/min/1,73 m² (módulo C) inferior al umbral de 30: Ceftriaxona 2 g IV requiere ajuste por función renal.', { valor_observado: 29, unidad: 'mL/min/{1.73_m2}', fuente_modulo: 'C' });
    hoyRx({ id_prescripcion: 'RX-26-0030', id_episodio: 'EP-0101', id_paciente: 'PAC-0001', modulo_origen: 'E', id_medicamento: 'MED002', dosis: 2000, unidad_dosis: 'mg',
      id_via: 2, id_frecuencia: 5, duracion_dosis_dias: 1, cantidad_dispensar: 1, estado: 'validada', id_validador: 'cmolina', fecha_validacion: hace(10),
      motivo: 'Profilaxis antibiótica quirúrgica (apendicectomía)', id_prescriptor: 'cir.puig', fecha_prescripcion: hace(15) });
    hoyRx({ id_prescripcion: 'RX-26-0031', id_episodio: 'EP-0104', id_paciente: 'PAC-0004', modulo_origen: 'A', id_medicamento: 'MED014', dosis: 432, unidad_dosis: 'mg', peso_kg: 16.2,
      id_via: 1, id_frecuencia: 2, duracion_dosis_dias: 5, cantidad_dispensar: 1, estado: 'validada', id_validador: 'cmolina', fecha_validacion: hace(5),
      motivo: 'Otitis media aguda (dosis por peso 16,2 kg)', id_prescriptor: 'ped.urg01', fecha_prescripcion: hace(12) });
    const p32 = hoyRx({ id_prescripcion: 'RX-26-0032', id_episodio: 'EP-0106', id_paciente: 'PAC-0006', modulo_origen: 'D', id_medicamento: 'MED011', dosis: 1000, unidad_dosis: 'mg',
      id_via: 2, id_frecuencia: 2, duracion_dosis_dias: 5, cantidad_dispensar: 15, estado: 'bloqueada', motivo: 'Neumonía con colonización por enterobacteria BLEE', id_prescriptor: 'med.mi01', fecha_prescripcion: hace(8) });
    alerta(p32, 'restringido', 'bloqueo', 'Meropenem 1 g IV es de uso restringido: requiere validación específica justificada.');
  }

  const MED = (id) => MEDS.find((m) => m.id_medicamento === id);
  const ALM = (id) => ALMACENES.find((a) => a.id_almacen === id);

  function nuevoLote(id_medicamento, id_almacen, lote, caducidad) {
    const m = MED(id_medicamento);
    const s = { id_stock: ++SEQ.stock, id_medicamento, medicamento: m.nombre, id_almacen, almacen: ALM(id_almacen)?.nombre || id_almacen,
      lote, caducidad, cantidad: 0, unidad_presentacion: m.unidad_presentacion, fecha_entrada: iso(new Date()) };
    STOCK.push(s);
    return s;
  }

  /** Único punto que cambia existencias: actualiza el lote y escribe el movimiento (como farm_movimientos). */
  function mover({ tipo, s, cantidad, fecha = iso(new Date()), rx = null, destino = null, motivo = null, referencia = null, usuario, coste = null }) {
    const m = MED(s.id_medicamento);
    s.cantidad += ['entrada', 'devolucion', 'ajuste_mas'].includes(tipo) ? cantidad : -cantidad;
    const cu = coste ?? m.coste_unitario;
    const mv = { id_mov: ++SEQ.mov, fecha, tipo, id_stock: s.id_stock, id_medicamento: m.id_medicamento, medicamento: m.nombre, codigo_atc: m.codigo_atc,
      lote: s.lote, caducidad: s.caducidad, id_almacen: s.id_almacen, cantidad, unidad_presentacion: m.unidad_presentacion,
      coste_unitario: cu, coste_total: r2(cantidad * cu), id_prescripcion: rx?.id_prescripcion ?? null, id_paciente: rx?.id_paciente ?? null,
      id_episodio: rx?.id_episodio ?? null, modulo_origen: rx?.modulo_origen ?? null, destino_servicio: destino, motivo, referencia, id_usuario: usuario };
    MOVS.push(mv);
    if (rx) rx.dispensaciones.push({ id_mov: mv.id_mov, tipo, fecha, id_usuario: usuario, id_stock: s.id_stock, lote: s.lote, caducidad: s.caducidad,
      id_almacen: s.id_almacen, cantidad, destino_servicio: destino });
    return mv;
  }

  function nuevaRx(o) {
    const m = MED(o.id_medicamento);
    const via = DICC.vias.find((v) => v.id_via === o.id_via);
    const vol = o.peso_kg && m.concentracion_mg_ml && o.unidad_dosis === 'mg' ? r2(o.dosis / m.concentracion_mg_ml) : null;
    const p = { peso_kg: null, id_validador: null, fecha_validacion: null, fecha_suspension: null, motivo_suspension: null, id_prescripcion_sustituida: null, ...o,
      medicamento: m.nombre, codigo_atc: m.codigo_atc, via: via.abreviatura, frecuencia: FRECS[o.id_frecuencia - 1], unidad_dispensar: m.unidad_presentacion,
      concentracion_mg_ml: vol ? m.concentracion_mg_ml : null, volumen_ml_por_toma: vol, restringido: m.restringido, alertas: [], dispensaciones: [] };
    PRESC.push(p);
    return p;
  }

  function alerta(p, tipo, severidad, mensaje, extra = {}) {
    const a = { id_alerta: ++SEQ.alerta, id_prescripcion: p.id_prescripcion, id_medicamento: p.id_medicamento, id_stock: null, id_alergia: null, tipo, severidad,
      atc_regla: null, mensaje, valor_observado: null, unidad: null, fuente_modulo: null, fuente_referencia: null, fecha_dato: null, estado: 'activa',
      confirmacion_consciente: false, justificacion: null, fecha_generada: p.fecha_prescripcion, id_usuario_resolucion: null, fecha_resolucion: null, ...extra };
    p.alertas.push(a);
    return a;
  }

  function nuevaAlergia(o) {
    const a = { id_alergia: ++SEQ.alergia, estado_clinico: 'activa', reaccion: null, reaccion_snomed: null, fecha_inicio: null, modulo_origen: 'B', ...o };
    ALERGIAS.push(a);
    return a;
  }

  function guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify({ MEDS, STOCK, MOVS, PRESC, ALERGIAS, SEQ, ACCESOS, ORDENES_A, TOMAS_ADH, CITAS, CONSTANTES, SOLICITUDES })); } catch { /* sin almacenamiento: solo en memoria */ }
  }
  function cargar() {
    try {
      const e = JSON.parse(localStorage.getItem(CLAVE) || 'null');
      if (e && e.MEDS && e.STOCK && e.MOVS && e.PRESC && e.ALERGIAS && e.SEQ) {
        ({ MEDS, STOCK, MOVS, PRESC, ALERGIAS, SEQ } = e);
        ACCESOS = Array.isArray(e.ACCESOS) ? e.ACCESOS : accesosIniciales();   // estados guardados antes de «Accesos del portal»
        ORDENES_A = Array.isArray(e.ORDENES_A) ? e.ORDENES_A : ordenesIniciales();
        TOMAS_ADH = Array.isArray(e.TOMAS_ADH) ? e.TOMAS_ADH : [];
        CITAS = Array.isArray(e.CITAS) ? e.CITAS : [];
        CONSTANTES = Array.isArray(e.CONSTANTES) ? e.CONSTANTES : [];
        SOLICITUDES = Array.isArray(e.SOLICITUDES) ? e.SOLICITUDES : [];
        if (!SEQ.cita) SEQ.cita = 0;
        return true;
      }
    } catch { /* estado dañado o sin almacenamiento */ }
    return false;
  }
  if (!cargar()) estadoInicial();

  // Botón «Reiniciar datos de la demo» (barra lateral de demo.html).
  document.getElementById('demo-reiniciar')?.addEventListener('click', () => {
    if (!confirm('¿Volver a los datos iniciales de la demo? Se pierden las entradas, dispensaciones y cambios hechos en este navegador.')) return;
    try { localStorage.removeItem(CLAVE); } catch { /* nada que borrar */ }
    estadoInicial();
    location.reload();
  });

  // ------------------------------------------------------------------ pacientes y episodios (módulo A, sintéticos)
  const EPISODIOS = [
    ['EP-0001', 'PAC-0001', 'A', fh('2026-03-02 22:30'), fh('2026-03-06 12:00'), 'ING-2026-0101'], ['EP-0002', 'PAC-0002', 'A', fh('2026-03-03 10:30'), fh('2026-03-03 12:00'), null],
    ['EP-0002B', 'PAC-0002', 'A', fh('2026-03-03 19:00'), fh('2026-03-05 12:00'), null], ['EP-0003', 'PAC-0003', 'A', fh('2026-03-04 08:50'), fh('2026-03-08 12:00'), 'ING-2026-0102'],
    ['EP-0004', 'PAC-0004', 'A', fh('2026-03-05 18:00'), fh('2026-03-05 20:00'), null], ['EP-0004B', 'PAC-0004', 'A', fh('2026-03-07 09:45'), fh('2026-03-07 11:00'), null],
    ['EP-0006', 'PAC-0006', 'A', fh('2026-03-02 12:00'), fh('2026-03-10 12:00'), 'ING-2026-0103'], ['EP-0007', 'PAC-0007', 'A', fh('2026-03-07 09:00'), fh('2026-03-09 12:00'), 'ING-2026-0104'],
    ['EP-0010', 'PAC-0001', 'A', fh('2026-03-11 21:00'), fh('2026-03-17 12:00'), 'ING-2026-0105'],
    ['EP-0101', 'PAC-0001', 'A', hace(60), null, 'ING-2026-0201'], ['EP-0103', 'PAC-0003', 'A', hace(60), null, 'ING-2026-0202'],
    ['EP-0104', 'PAC-0004', 'A', hace(40), null, null], ['EP-0106', 'PAC-0006', 'A', hace(600), null, 'ING-2026-0203'],
  ].map(([id_episodio, id_paciente, modulo_apertura, fecha_inicio, fecha_fin, num_ingreso]) => ({ id_episodio, id_paciente, modulo_apertura, fecha_inicio, fecha_fin, num_ingreso }));
  const EPI = (id) => EPISODIOS.find((e) => e.id_episodio === id);
  const PAC_BASE = [
    ['PAC-0001', 'Miguel Ángel', 'Serrano Puig', 'male', '1990-05-12', 'HC-100001', '38215604T'],
    ['PAC-0002', 'Laura', 'Gil Moreno', 'female', '1995-11-03', 'HC-100002', '45091377S'],
    ['PAC-0003', 'Carmen', 'Oliveras Bru', 'female', '1948-02-21', 'HC-100003', '40873215F'],
    ['PAC-0004', 'Nil', 'Bonet Camps', 'male', '2021-09-14', 'HC-100004', '52310948R'],
    ['PAC-0006', 'Antonio', 'Ferrer Blasco', 'male', '1958-07-30', 'HC-100006', '36547102X'],
    ['PAC-0007', 'Rosario', 'Delgado Núñez', 'female', '1950-01-17', 'HC-100007', '39720456P'],
    ['PAC-0012', 'Laura', 'Gil Moreno', 'female', '1995-11-03', 'HC-100012', null],
  ].map(([id_paciente, nombre, apellidos, sexo, fecha_nacimiento, nhc, dni]) => ({ id_paciente, nombre, apellidos, sexo, fecha_nacimiento, nhc, dni }));
  const PACBASE = (id) => PAC_BASE.find((p) => p.id_paciente === id);
  const alergiasDe = (id) => ALERGIAS.filter((a) => a.id_paciente === id && a.estado_clinico === 'activa');
  function paciente(id) {
    const b = PACBASE(id);
    if (!b) return null;
    const eps = EPISODIOS.filter((e) => e.id_paciente === id).sort((a, c) => c.fecha_inicio.localeCompare(a.fecha_inicio));
    const ep = eps[0] || null;
    const episodio = ep ? { id_episodio: ep.id_episodio, num_ingreso: ep.num_ingreso, fecha_fin: ep.fecha_fin } : null;
    const estado = !episodio ? 'sin episodio' : episodio.fecha_fin ? 'alta' : episodio.num_ingreso ? 'ingresado' : 'urgencias';
    const dup = PAC_BASE.filter((o) => o.id_paciente !== id && o.nombre === b.nombre && o.apellidos === b.apellidos && o.fecha_nacimiento === b.fecha_nacimiento).map((o) => o.id_paciente);
    return { ...b, edad: edadEn(b.fecha_nacimiento, ahora), episodio, estado, alergias: alergiasDe(id).map((a) => a.descripcion), posible_duplicado: dup };
  }
  const FG_DEMO = { 'PAC-0001': 95, 'PAC-0003': 29, 'PAC-0007': 18 };
  // allergy_status de Urgencias (A), como en sql/02a: «unknown» = no se sabe si tiene alergias.
  const ESTADO_ALERGIAS_DEMO = { 'PAC-0001': 'none_known', 'PAC-0002': 'unknown', 'PAC-0003': 'recorded', 'PAC-0004': 'none_known',
    'PAC-0006': 'none_known', 'PAC-0007': 'recorded', 'PAC-0012': 'unknown' };
  /** Caso 2 (como Reglas::alergiaNoComprobable): motivos por los que no se puede asegurar que no sea alérgico. */
  function motivosAlergiaNoComprobable(id, med) {
    const motivos = [];
    if (ESTADO_ALERGIAS_DEMO[id] === 'unknown' && !alergiasDe(id).length) motivos.push('Urgencias tiene sus alergias como «desconocidas» y no hay ninguna registrada');
    const dups = paciente(id)?.posible_duplicado || [];
    if (dups.length) {
      const suyas = [...new Set(dups.flatMap((d) => alergiasDe(d)).filter((a) => med.codigo_atc.startsWith(a.codigo_atc)).map((a) => a.codigo_atc))];
      motivos.push(`hay un posible registro duplicado sin fusionar (${dups.join(', ')})${suyas.length ? ` que SÍ tiene alergia al grupo ${suyas.join(', ')} de este fármaco` : ''}`);
    }
    return motivos;
  }
  /** Caso 7 (como Vigilancia::potasio): potasio alto de C sobre tratamientos en curso que elevan el potasio. */
  function vigilarPotasio() {
    const activos = PRESC.filter((p) => MED(p.id_medicamento)?.eleva_potasio && ['pendiente', 'bloqueada', 'validada', 'dispensada'].includes(p.estado));
    for (const pac of new Set(activos.map((p) => p.id_paciente))) {
      const sol = (RESULTADOS[pac] || []).filter((r) => r.estado === 'validada' && r.parametros.some((q) => q.loinc === '2823-3'))
        .sort((a, b) => a.fecha_resultado.localeCompare(b.fecha_resultado)).pop();
      if (!sol) continue;
      const k = parseFloat(sol.parametros.find((q) => q.loinc === '2823-3').valor.replace(',', '.'));
      if (!(k > 5.0)) continue;
      const lista = activos.filter((p) => p.id_paciente === pac);
      const nombres = [...new Set(lista.map((p) => `${MED(p.id_medicamento).nombre} (${MED(p.id_medicamento).codigo_atc})`))];
      const farmacos = nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
      const fecha = new Date(sol.fecha_resultado).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
      for (const p of lista) {
        if (p.alertas.some((a) => a.tipo === 'interaccion_lab' && a.fuente_referencia === sol.id_solicitud)) continue;
        alerta(p, 'interaccion_lab', 'aviso', `${k >= 6.5 ? 'VALOR CRÍTICO · Hiperpotasemia grave (critical potassium)' : 'Hiperpotasemia (elevated potassium)'} de probable origen farmacológico: potasio ${String(k).replace('.', ',')} mmol/L (módulo C, ${fecha}; normal ≤ 5,0). El paciente toma ${farmacos}, que ${nombres.length === 1 ? 'eleva' : 'elevan'} el potasio sérico. ${k >= 6.5 ? 'Avisar al médico responsable YA y valorar suspender' : 'Revisar si suspender o ajustar'} ${MED(p.id_medicamento).nombre} y controlar el potasio.`,
          { valor_observado: k, unidad: 'mmol/L', fuente_modulo: 'C', fuente_referencia: sol.id_solicitud, fecha_dato: sol.fecha_resultado, fecha_generada: iso(new Date()) });
      }
    }
  }
  const PESO_DEMO = { 'PAC-0004': 16.2 };
  const P = (nombre, valor, unidad, referencia, interpretacion, loinc) => ({ nombre, valor, unidad, referencia, interpretacion, loinc });
  const RESULTADOS = {
    'PAC-0001': [{ id_solicitud: 'SC-0101', tipo: 'laboratorio', nombre: 'Analítica preoperatoria', estado: 'validada', fecha_resultado: hace(90), parametros: [
      P('Leucocitos', '13.200', '/µL', '4000 – 11.000', 'alto', '6690-2'), P('Proteína C reactiva', '48', 'mg/L', '0 – 5', 'alto', '1988-5'),
      P('Creatinina', '0,92', 'mg/dL', '0,7 – 1,3', 'normal', '2160-0'), P('Filtrado glomerular estimado', '95', 'mL/min/1,73 m²', '> 60', 'normal', '62238-1')] },
    { id_solicitud: 'SC-0102', tipo: 'imagen', nombre: 'Ecografía abdominal', estado: 'validada', fecha_resultado: hace(70), parametros: [], validado_por: 'Radiología (sintético)',
      informe: 'Apéndice engrosado (9 mm) con trabeculación de la grasa periapendicular, compatible con apendicitis aguda. Sin líquido libre.' }],
    'PAC-0003': [{ id_solicitud: 'SC-0301', tipo: 'laboratorio', nombre: 'Analítica completa con procalcitonina', estado: 'validada', fecha_resultado: hace(95), parametros: [
      P('Leucocitos', '17.800', '/µL', '4000 – 11.000', 'alto', '6690-2'), P('Proteína C reactiva', '165', 'mg/L', '0 – 5', 'alto', '1988-5'),
      P('Procalcitonina', '4,2', 'ng/mL', '0 – 0,5', 'alto', '33959-8'), P('Creatinina', '1,68', 'mg/dL', '0,7 – 1,3', 'alto', '2160-0'),
      P('Filtrado glomerular estimado', '29', 'mL/min/1,73 m²', '> 60', 'bajo', '62238-1')] },
    { id_solicitud: 'SC-0302', tipo: 'laboratorio', nombre: 'Sedimento y urocultivo', estado: 'validada', fecha_resultado: hace(80), parametros: [
      P('Sedimento urinario', 'Leucocituria. Nitritos positivos', '', '—', 'patológico', ''),
      P('Urocultivo', 'E. coli > 10⁵ UFC/mL. Sensible a ceftriaxona y cefixima. Resistente a ampicilina', '', '—', 'patológico', '630-4')] },
    { id_solicitud: 'SC-0303', tipo: 'imagen', nombre: 'Ecografía renal', estado: 'validada', fecha_resultado: hace(60), parametros: [], validado_por: 'Radiología (sintético)',
      informe: 'Leve dilatación pielocalicial derecha sin litiasis. Riñón izquierdo y vejiga sin hallazgos.' }],
    'PAC-0007': [{ id_solicitud: 'SC-0701', tipo: 'laboratorio', nombre: 'Bioquímica urgente', estado: 'validada', fecha_resultado: hace(120), parametros: [
      P('Potasio', '7,2', 'mmol/L', '3,5 – 5,1', 'crítico', '2823-3'), P('Creatinina', '3,10', 'mg/dL', '0,6 – 1,1', 'alto', '2160-0'),
      P('Filtrado glomerular estimado', '18', 'mL/min/1,73 m²', '> 60', 'bajo', '62238-1')] }],
  };

  // ------------------------------------------------------------------ cálculos a partir del libro
  const vigente = (s) => estadoCad(s.caducidad) !== 'caducado';
  const stockCentral = (idm) => sumar(STOCK.filter((s) => s.id_medicamento === idm && s.id_almacen === 'ALM-CEN' && vigente(s)), 'cantidad');
  const stockTotal = (idm) => sumar(STOCK.filter((s) => s.id_medicamento === idm && vigente(s)), 'cantidad');

  /** Alertas de stock calculadas en el momento (stock bajo y lotes caducados con existencias). */
  function alertasStock() {
    const out = [];
    for (const m of MEDS.filter((x) => x.activo !== false)) {
      const c = stockCentral(m.id_medicamento);
      if (c < m.stock_minimo) out.push({ id_alerta: 100000 + Number(m.id_medicamento.slice(3)), id_prescripcion: null, id_medicamento: m.id_medicamento, medicamento: m.nombre,
        id_stock: null, tipo: 'stock_bajo', severidad: 'aviso', estado: 'activa', mensaje: `Stock de ${m.nombre} en ALM-CEN por debajo del mínimo (${c} < ${m.stock_minimo}).`,
        fecha_generada: iso(new Date()), id_paciente: null });
    }
    for (const s of STOCK.filter((x) => x.cantidad > 0 && !vigente(x))) {
      out.push({ id_alerta: 200000 + s.id_stock, id_prescripcion: null, id_medicamento: s.id_medicamento, medicamento: s.medicamento, id_stock: s.id_stock,
        tipo: 'caducidad', severidad: 'aviso', estado: 'activa', valor_observado: s.cantidad,
        mensaje: `Lote ${s.lote} de ${s.medicamento} caducado el ${s.caducidad} con ${s.cantidad} unidades en ${s.almacen}: retirar y registrar baja.`,
        fecha_generada: `${s.caducidad}T23:59:00+01:00`, id_paciente: null });
    }
    return out;
  }
  const todasAlertas = () => [...PRESC.flatMap((p) => p.alertas.map((a) => ({ ...a, id_paciente: p.id_paciente, medicamento: p.medicamento }))), ...alertasStock()];

  const enPeriodo = (f, desde, hasta) => (!desde || dia(f) >= desde) && (!hasta || dia(f) <= hasta);
  /** Consumo (dispensación − devolución) del periodo, con el servicio de la dispensación original en las devoluciones. */
  function consumo(desde, hasta) {
    return MOVS.filter((v) => (v.tipo === 'dispensacion' || v.tipo === 'devolucion') && enPeriodo(v.fecha, desde, hasta)).map((v) => {
      const signo = v.tipo === 'dispensacion' ? 1 : -1;
      const origen = v.destino_servicio || MOVS.find((d) => d.tipo === 'dispensacion' && d.id_prescripcion === v.id_prescripcion && d.id_stock === v.id_stock)?.destino_servicio
        || MOVS.find((d) => d.tipo === 'dispensacion' && d.id_prescripcion === v.id_prescripcion)?.destino_servicio || 'Sin indicar';
      const m = MED(v.id_medicamento);
      return { ...v, servicio: origen, signo, neto: signo * v.coste_total, uds: signo * v.cantidad, restringido: m.restringido, antibiotico: v.codigo_atc.startsWith('J01') };
    });
  }
  const porMedicamento = (c) => agrupar(c, (x) => x.id_medicamento,
    (x) => ({ id_medicamento: x.id_medicamento, nombre: x.medicamento, codigo_atc: x.codigo_atc, restringido: x.restringido, unidades: 0, unidad_presentacion: x.unidad_presentacion, neto: 0 }),
    (a, x) => { a.unidades += x.uds; a.neto += x.neto; }).map((a) => ({ ...a, neto: r2(a.neto) })).sort((a, b) => b.neto - a.neto);
  const porClave = (c, k, nombre) => agrupar(c, (x) => x[k] ?? 'Sin indicar', (x) => ({ [nombre]: x[k] ?? 'Sin indicar', neto: 0 }), (a, x) => { a.neto += x.neto; })
    .map((a) => ({ ...a, neto: r2(a.neto) })).sort((a, b) => b.neto - a.neto);
  function porPaciente(c) {
    return agrupar(c.filter((x) => x.id_paciente), (x) => x.id_paciente,
      (x) => ({ id_paciente: x.id_paciente, eps: new Set(), coste_dispensado: 0, coste_devuelto: 0 }),
      (a, x) => { a.eps.add(x.id_episodio); if (x.signo > 0) a.coste_dispensado += x.coste_total; else a.coste_devuelto += x.coste_total; })
      .map((a) => ({ id_paciente: a.id_paciente, episodios: a.eps.size, coste_dispensado: r2(a.coste_dispensado), coste_devuelto: r2(a.coste_devuelto),
        coste_neto: r2(a.coste_dispensado - a.coste_devuelto) })).sort((a, b) => b.coste_neto - a.coste_neto);
  }
  function resumenCoste(c) {
    const pacs = porPaciente(c);
    const total = r2(sumar(c, 'neto'));
    return { total_neto: total, antibioticos: r2(sumar(c.filter((x) => x.antibiotico), 'neto')), restringidos: r2(sumar(c.filter((x) => x.restringido), 'neto')),
      pacientes: pacs.length, coste_medio_paciente: pacs.length ? r2(total / pacs.length) : null, pacs };
  }

  function informe(mes) {
    const [a, m] = mes.split('-').map(Number);
    const ult = new Date(a, m, 0).getDate();
    const desde = `${mes}-01`, hasta = `${mes}-${p2(ult)}`;
    const c = consumo(desde, hasta);
    const r = resumenCoste(c);
    const ant = new Date(a, m - 2, 1);
    const mesAnt = `${ant.getFullYear()}-${p2(ant.getMonth() + 1)}`;
    const netoAnt = r2(sumar(consumo(`${mesAnt}-01`, `${mesAnt}-${p2(new Date(ant.getFullYear(), ant.getMonth() + 1, 0).getDate())}`), 'neto'));
    return { mes, desde, hasta, generado: iso(new Date()), generado_por: yo ? `${PERSONAL[yo][0]} (${yo})` : null,
      resumen: { dispensado: r2(sumar(c.filter((x) => x.signo > 0), 'coste_total')), devuelto: r2(sumar(c.filter((x) => x.signo < 0), 'coste_total')), neto: r.total_neto,
        antibioticos: r.antibioticos, restringidos: r.restringidos, pacientes: r.pacientes, episodios: new Set(c.map((x) => x.id_episodio).filter(Boolean)).size,
        dispensaciones: c.filter((x) => x.signo > 0).length, coste_medio_paciente: r.coste_medio_paciente },
      por_modulo: porClave(c, 'modulo_origen', 'modulo_origen'),
      por_servicio: porClave(c, 'servicio', 'servicio'),
      por_grupo_atc: agrupar(c, (x) => grupoAtc(x.codigo_atc), (x) => ({ grupo_atc: grupoAtc(x.codigo_atc), descripcion: ATC_DESC[grupoAtc(x.codigo_atc)] || '', neto: 0 }),
        (g, x) => { g.neto += x.neto; }).map((g) => ({ ...g, neto: r2(g.neto) })).sort((x, y) => y.neto - x.neto),
      por_medicamento: porMedicamento(c),
      por_paciente: r.pacs.map((p) => ({ id_paciente: p.id_paciente, episodios: p.episodios, neto: p.coste_neto })),
      mes_anterior: { mes: mesAnt, neto: netoAnt, variacion_pct: netoAnt > 0 ? r1(100 * (r.total_neto - netoAnt) / netoAnt) : null } };
  }

  function indicadores(desde, hasta) {
    const ps = PRESC.filter((p) => enPeriodo(p.fecha_prescripcion, desde, hasta));
    const al = todasAlertas().filter((a) => enPeriodo(a.fecha_generada, desde, hasta));
    const bloqueos = al.filter((a) => a.severidad === 'bloqueo');
    const forzados = bloqueos.filter((a) => a.estado === 'forzada').length;
    const val = ps.filter((p) => p.fecha_validacion);
    const atb = ps.filter((p) => p.codigo_atc.startsWith('J01'));
    const ped = ps.filter((p) => edadEn(PACBASE(p.id_paciente).fecha_nacimiento, p.fecha_prescripcion) < 18);
    const conPeso = ped.filter((p) => p.peso_kg).length;
    const caducados = STOCK.filter((s) => s.cantidad > 0 && !vigente(s));
    const cuenta = (filas, k) => agrupar(filas, (x) => x[k], (x) => ({ [k]: x[k], n: 0 }), (a) => { a.n += 1; }).sort((a, b) => String(a[k]).localeCompare(String(b[k])));
    return { periodo: { desde: desde || '2026-01-01', hasta: hasta || hoy },
      prescripciones_por_estado: cuenta(ps, 'estado'), prescripciones_por_modulo: cuenta(ps, 'modulo_origen'),
      alertas: agrupar(al, (a) => `${a.tipo}|${a.severidad}|${a.estado}`, (a) => ({ tipo: a.tipo, severidad: a.severidad, estado: a.estado, n: 0 }), (g) => { g.n += 1; })
        .sort((a, b) => a.tipo.localeCompare(b.tipo)),
      bloqueos: { total: bloqueos.length, forzados, tasa_forzado: bloqueos.length ? r2(forzados / bloqueos.length) : null },
      validacion: { n: val.length, minutos_medios: val.length ? r1(sumar(val.map((p) => ({ m: (new Date(p.fecha_validacion) - new Date(p.fecha_prescripcion)) / 60000 })), 'm') / val.length) : 0 },
      lotes_caducados_con_stock: { lotes: caducados.length, unidades: sumar(caducados, 'cantidad') },
      antibioticos: { prescripciones: atb.length, restringidos_validados: atb.filter((p) => p.restringido && p.id_validador).length,
        cambiados_tras_cultivo: atb.filter((p) => PRESC.some((q) => q.id_prescripcion_sustituida === p.id_prescripcion)).length,
        unidades_por_servicio: agrupar(consumo(desde, hasta).filter((x) => x.antibiotico), (x) => x.servicio, (x) => ({ servicio: x.servicio, unidades: 0 }), (g, x) => { g.unidades += x.uds; })
          .sort((a, b) => b.unidades - a.unidades) },
      pediatria: { prescripciones: ped.length, con_peso: conPeso, porcentaje_con_peso: ped.length ? r1(100 * conPeso / ped.length) : null },
      intervenciones: { forzados, suspensiones: ps.filter((p) => p.estado === 'suspendida').length, cancelaciones: ps.filter((p) => p.estado === 'cancelada').length } };
  }

  // Consultas guiadas: mismas preguntas que ConsultasGuiadas.php, calculadas sobre los datos de la demo.
  const PREGUNTAS = [
    ['bloqueos_alergia', 'gestion', '¿Cuántas prescripciones se han bloqueado por alergias (y cuántas se forzaron)?', ['prescripciones_bloqueadas', 'bloqueos_forzados', 'canceladas_o_sustituidas'], (d, h) => {
      const al = todasAlertas().filter((a) => a.tipo === 'alergia' && a.severidad === 'bloqueo' && enPeriodo(a.fecha_generada, d, h));
      const rx = [...new Set(al.map((a) => a.id_prescripcion))].map((id) => PRESC.find((p) => p.id_prescripcion === id));
      return [{ prescripciones_bloqueadas: rx.length, bloqueos_forzados: al.filter((a) => a.estado === 'forzada').length,
        canceladas_o_sustituidas: rx.filter((p) => ['cancelada', 'suspendida'].includes(p.estado) || PRESC.some((q) => q.id_prescripcion_sustituida === p.id_prescripcion)).length }]; }],
    ['cambio_antibiograma', 'gestion', '¿Qué porcentaje de antibióticos se ha cambiado (sustituido por otro antibiótico)?', ['antibioticos_prescritos', 'cambiados', 'porcentaje'], (d, h) => {
      const i = indicadores(d, h).antibioticos;
      return [{ antibioticos_prescritos: i.prescripciones, cambiados: i.cambiados_tras_cultivo, porcentaje: i.prescripciones ? r1(100 * i.cambiados_tras_cultivo / i.prescripciones) : null }]; }],
    ['pediatricas_peso', 'gestion', '¿Cuántas prescripciones pediátricas se han calculado por peso?', ['pediatricas', 'con_peso', 'porcentaje'], (d, h) => {
      const i = indicadores(d, h).pediatria;
      return [{ pediatricas: i.prescripciones, con_peso: i.con_peso, porcentaje: i.porcentaje_con_peso }]; }],
    ['restringidos_validados', 'gestion', '¿Cuántas prescripciones de antibióticos restringidos se han validado?', ['medicamento', 'validadas'], (d, h) =>
      agrupar(PRESC.filter((p) => p.restringido && p.id_validador && enPeriodo(p.fecha_prescripcion, d, h)), (p) => p.medicamento,
        (p) => ({ medicamento: p.medicamento, validadas: 0 }), (g) => { g.validadas += 1; })],
    ['interacciones', 'gestion', '¿Cuántas veces se ha detectado una posible interacción o reactividad cruzada?', ['tipo', 'severidad', 'veces'], (d, h) =>
      agrupar(todasAlertas().filter((a) => ['interaccion_lab', 'reactividad_cruzada'].includes(a.tipo) && enPeriodo(a.fecha_generada, d, h)),
        (a) => `${a.tipo}|${a.severidad}`, (a) => ({ tipo: a.tipo, severidad: a.severidad, veces: 0 }), (g) => { g.veces += 1; })],
    ['gasto_antibioticos', 'economico', '¿Cuánto hemos gastado en antibióticos en el periodo?', ['gasto_antibioticos_eur'], (d, h) =>
      [{ gasto_antibioticos_eur: resumenCoste(consumo(d, h)).antibioticos }]],
    ['meropenem_servicio', 'economico', '¿Qué servicio consume más meropenem?', ['servicio', 'viales', 'coste_eur'], (d, h) =>
      agrupar(consumo(d, h).filter((x) => x.id_medicamento === 'MED011'), (x) => x.servicio, (x) => ({ servicio: x.servicio, viales: 0, coste_eur: 0 }),
        (g, x) => { g.viales += x.uds; g.coste_eur = r2(g.coste_eur + x.neto); }).sort((a, b) => b.coste_eur - a.coste_eur)],
    ['coste_medio_paciente', 'economico', '¿Cuál es el coste medio de medicación por paciente?', ['pacientes', 'coste_medio_eur', 'coste_maximo_eur'], (d, h) => {
      const r = resumenCoste(consumo(d, h));
      return [{ pacientes: r.pacientes, coste_medio_eur: r.coste_medio_paciente, coste_maximo_eur: r.pacs.length ? r.pacs[0].coste_neto : null }]; }],
    ['gasto_pediatrico', 'economico', '¿Cuánto se ha gastado en medicamentos pediátricos (pacientes < 18 años)?', ['pacientes', 'gasto_eur'], (d, h) => {
      const c = consumo(d, h).filter((x) => x.id_paciente && edadEn(PACBASE(x.id_paciente).fecha_nacimiento, x.fecha) < 18);
      return [{ pacientes: new Set(c.map((x) => x.id_paciente)).size, gasto_eur: r2(sumar(c, 'neto')) }]; }],
    ['coste_reingresos', 'economico', '¿Qué coste farmacéutico han tenido los reingresos / reconsultas (≤ 30 días)?', ['id_paciente', 'reingreso', 'episodio_previo', 'coste_reingreso_eur'], (d, h) => {
      const c = consumo(d, h);
      const out = [];
      for (const e of EPISODIOS) {
        const previo = EPISODIOS.filter((o) => o.id_paciente === e.id_paciente && o.fecha_fin && o.fecha_fin <= e.fecha_inicio && (new Date(e.fecha_inicio) - new Date(o.fecha_fin)) / 864e5 <= 30)
          .sort((a, b) => b.fecha_fin.localeCompare(a.fecha_fin))[0];
        if (!previo) continue;
        const coste = r2(sumar(c.filter((x) => x.id_episodio === e.id_episodio), 'neto'));
        if (coste) out.push({ id_paciente: e.id_paciente, reingreso: e.id_episodio, episodio_previo: previo.id_episodio, coste_reingreso_eur: coste });
      }
      return out; }],
  ];

  // ------------------------------------------------------------------ «servidor»
  let yo = null;
  let yoPac = null;   // sesión del portal (nunca a la vez que la de personal)
  const resp = (estado, cuerpo) => Promise.resolve(new Response(JSON.stringify({ version: '1.0', ...cuerpo }), { status: estado, headers: { 'Content-Type': 'application/json' } }));
  const ok = (data, estado = 200) => resp(estado, { data });
  const err = (estado, codigo, mensaje, detalles) => resp(estado, { error: { codigo, mensaje, ...(detalles ? { detalles } : {}) } });
  const sinPermiso = (op) => err(403, 'SIN_PERMISO', `Tu perfil no permite la operación ${op}.`);
  const datosYo = () => ({ usuario: { id_usuario: yo, login: yo, nombre_mostrado: PERSONAL[yo][0], categoria: PERSONAL[yo][1], modulo: 'B' },
    perfiles: [perfilActivo], perfiles_disponibles: PERFILES, operaciones: OPS[perfilActivo], csrf: 'demo' });
  const puede = (op) => OPS[perfilActivo].includes(op);
  const bloqueosActivos = (p) => p.alertas.filter((a) => a.severidad === 'bloqueo' && a.estado === 'activa').length;
  const sinCoste = (v) => { const c = { ...v }; if (!puede('coste.consultar')) { delete c.coste_total; delete c.coste_unitario; } return c; };
  const ordenFecha = (a, b) => b.fecha.localeCompare(a.fecha) || b.id_mov - a.id_mov;
  const presentarRx = (p) => ({ ...p, dispensaciones: [...p.dispensaciones] });
  const VIAS_TXT = { VO: 'Oral', IV: 'Intravenosa', SC: 'Subcutánea', INH: 'Inhalatoria / nebulizada' };
  const finDosis = (p) => p.fecha_fin_dosis || (p.duracion_dosis_dias ? iso(new Date(new Date(p.fecha_inicio_dosis).getTime() + p.duracion_dosis_dias * 864e5)) : null);

  function fichaPaciente(id) {
    const b = PACBASE(id);
    return { paciente: { id_paciente: id, nombre: b.nombre, apellidos: b.apellidos, fecha_nacimiento: b.fecha_nacimiento, sexo: b.sexo },
      alergias: alergiasDe(id).map((a) => ({ ...a, grupo_atc: ATC_DESC[a.codigo_atc] || a.codigo_atc, origen: a.modulo_origen === 'A' ? 'urgencias' : 'farmacia' })),
      episodios: EPISODIOS.filter((e) => e.id_paciente === id).sort((a, c) => a.fecha_inicio.localeCompare(c.fecha_inicio)),
      prescripciones: PRESC.filter((p) => p.id_paciente === id).sort((a, c) => c.fecha_prescripcion.localeCompare(a.fecha_prescripcion)).map(presentarRx) };
  }
  const freqDetalle = (txt) => { const m = /Cada (\d+) h/i.exec(txt || ''); if (m) return { intervalo_horas: +m[1], tomas_dia: Math.round(24 / +m[1]) }; return /única/i.test(txt || '') ? { intervalo_horas: null, tomas_dia: 1 } : { intervalo_horas: null, tomas_dia: null }; };
  function historialPortal(id) {
    const f = fichaPaciente(id);
    return { paciente: f.paciente,
      alergias: f.alergias.map((a) => ({ codigo_atc: a.codigo_atc, grupo: a.grupo_atc, descripcion: a.descripcion, criticidad: a.criticidad, reaccion: a.reaccion, estado_clinico: a.estado_clinico })),
      episodios: f.episodios.map(({ id_episodio, modulo_apertura, fecha_inicio, fecha_fin }) => ({ id_episodio, modulo_apertura, fecha_inicio, fecha_fin })),
      medicacion: f.prescripciones.map((p) => ({ id_prescripcion: p.id_prescripcion, id_episodio: p.id_episodio, medicamento: p.medicamento, dosis: p.dosis,
        unidad_dosis: p.unidad_dosis, via: VIAS_TXT[p.via] || p.via, frecuencia: p.frecuencia, ...freqDetalle(p.frecuencia), duracion_dosis_dias: p.duracion_dosis_dias,
        fecha_inicio_dosis: p.fecha_inicio_dosis, fecha_fin_dosis: finDosis(p), fecha_prescripcion: p.fecha_prescripcion, estado: p.estado, motivo: p.motivo,
        motivo_suspension: p.motivo_suspension, concentracion_mg_ml: p.concentracion_mg_ml, volumen_ml_por_toma: p.volumen_ml_por_toma,
        dispensaciones: p.dispensaciones.map(({ tipo, fecha, cantidad, lote, caducidad }) => ({ tipo, fecha, cantidad, lote, caducidad })),
        // Portfolio demo only: drawing of the medicine (window.FARM_DEMO_IMAGENES is set by tools/demo_portfolio.mjs).
        id_imagen: (window.FARM_DEMO_IMAGENES || {})[p.id_medicamento] || null })) };
  }

  // Portfolio demo only: an approved «Explicación de tu tratamiento» for every patient, built from their current medication.
  function textosPortalDemo(id) {
    const h = historialPortal(id), ahora = new Date();
    const activa = h.medicacion.filter((m) => ['pendiente', 'validada', 'dispensada'].includes(m.estado) && (!m.fecha_fin_dosis || new Date(m.fecha_fin_dosis) >= ahora));
    const lista = [...new Set(activa.map((m) => m.medicamento))].join(', ');
    let idioma = 'es';
    try { idioma = localStorage.getItem('farm_idioma') || 'es'; } catch { /* sin almacenamiento */ }
    const T = {
      es: activa.length
        ? `Ahora mismo estás en tratamiento con: ${lista}. Tómalo tal como se indica en cada tarjeta de abajo, a las horas marcadas. Si notas picor, ronchas, hinchazón o dificultad para respirar, avisa enseguida al personal de enfermería. Antes de que te llegue cada medicamento, tu farmacéutico revisa la dosis, tus alergias y tu función renal.`
        : 'Ahora mismo no tienes medicación activa. Cuando tu médico te prescriba un tratamiento, aquí verás cómo tomarlo y qué vigilar.',
      ca: activa.length
        ? `Ara mateix estàs en tractament amb: ${lista}. Pren-lo tal com s'indica a cada targeta de sota, a les hores marcades. Si notes picor, butllofes, inflor o dificultat per respirar, avisa de seguida el personal d'infermeria. Abans que t'arribi cada medicament, el teu farmacèutic revisa la dosi, les teves al·lèrgies i la teva funció renal.`
        : 'Ara mateix no tens medicació activa. Quan el teu metge et prescrigui un tractament, aquí veuràs com prendre’l i què vigilar.',
      en: activa.length
        ? `You are currently being treated with: ${lista}. Take it as shown on each card below, at the times given. If you notice itching, hives, swelling or difficulty breathing, tell the nursing staff straight away. Before each medicine reaches you, your pharmacist checks the dose, your allergies and your kidney function.`
        : 'You have no active medication right now. When your doctor prescribes a treatment, you will see here how to take it and what to watch for.',
    };
    return [{ texto_final: T[idioma] || T.es, fecha_aprobado: iso(new Date(ahora - 3600000)) }];
  }

  const fetchReal = window.fetch.bind(window);
  window.fetch = async (url, op = {}) => {
    if (!String(url).startsWith('demo/')) return fetchReal(url, op);
    const m = (op.method || 'GET').toUpperCase();
    const r = await atender(url, op, m);
    if (m !== 'GET' && r.ok) guardar();   // toda operación que cambia datos queda guardada en este navegador
    return r;
  };

  async function atender(url, op, m) {
    const u = new URL(String(url).slice(4), 'http://demo');
    const ruta = u.pathname, qp = (k) => u.searchParams.get(k);
    let body = {};
    try { body = op.body ? JSON.parse(op.body) : {}; } catch { return err(400, 'JSON_INVALIDO', 'El cuerpo no es JSON válido.'); }
    const desde = qp('desde'), hasta = qp('hasta');
    let x;

    // ---- sesión del personal ----
    if (ruta === '/sesion' && m === 'POST') {
      if (!HASHES) return err(503, 'DEMO_SIN_CREDENCIALES', 'La demo no tiene credenciales: ejecuta tools/generar_credenciales_demo.mjs.');
      const usuario = typeof body.usuario === 'string' ? body.usuario : '';
      const pass = typeof body.contrasena === 'string' ? body.contrasena : '';
      if (!usuario || !pass) return err(400, 'VALIDACION', 'Indica usuario y contraseña.');
      const f = fallos[usuario] || (fallos[usuario] = { n: 0, hasta: 0 });
      if (f.hasta > Date.now()) return err(429, 'BLOQUEADO', 'Demasiados intentos fallidos. Espera unos minutos y vuelve a probar.');
      const correcta = await verificar(pass, (USUARIOS[usuario] && HASHES[usuario]) || HASH_FICTICIO);   // mismo coste si el usuario no existe
      if (!correcta || !USUARIOS[usuario] || !HASHES[usuario]) {
        f.n += 1;
        if (f.n >= 5) Object.assign(f, { n: 0, hasta: Date.now() + 5 * 60000 });
        return err(401, 'CREDENCIALES', 'Usuario o contraseña incorrectos.');
      }
      f.n = 0;
      yo = usuario; yoPac = null; perfilActivo = USUARIOS[usuario][2]; return ok(datosYo());
    }
    if (ruta === '/sesion' && m === 'DELETE') { yo = null; yoPac = null; perfilActivo = null; return ok({ sesion: 'cerrada' }); }
    // Entrada del personal sin contraseña, como SIN_LOGIN=1 del servidor. En la demo publicada está apagada
    // (window.FARM_DEMO_SIN_LOGIN no existe): ahí el personal sigue entrando con usuario y contraseña.
    if (ruta === '/sesion/modo' && m === 'GET') return ok({ sin_login: !!window.FARM_DEMO_SIN_LOGIN });
    if (ruta === '/sesion/directa' && m === 'POST') {
      if (!window.FARM_DEMO_SIN_LOGIN) return err(403, 'LOGIN_NECESARIO', 'En este servidor el personal entra con usuario y contraseña.');
      const u = Object.keys(USUARIOS)[0];
      yo = u; yoPac = null; perfilActivo = USUARIOS[u][2]; return ok(datosYo());
    }

    // ---- portal del paciente ----
    // Demo para reclutadores (window.FARM_DEMO_RECLUTADOR): entra como el primer paciente de la demo, sin contraseña.
    if (ruta === '/portal/sesion/directa' && m === 'POST') {
      if (!window.FARM_DEMO_RECLUTADOR) return err(403, 'LOGIN_NECESARIO', 'El portal pide usuario y contraseña.');
      yoPac = Object.values(PORTAL)[0]; yo = null;
      const b = PACBASE(yoPac);
      return ok({ tipo: 'paciente', paciente: { id_paciente: yoPac, nombre: b.nombre, apellidos: b.apellidos, fecha_nacimiento: b.fecha_nacimiento }, operaciones: ['portal.consultar'], csrf: 'demo' });
    }
    if (ruta === '/portal/sesion/qr' && m === 'POST') {
      const a = typeof body.token === 'string' ? ACCESOS.find((q) => q.qr_token && q.qr_token === body.token && q.qr_caduca > iso(new Date())) : null;
      if (!a) return err(401, 'QR_NO_VALIDO', 'Este código QR ha caducado o ya no es válido. Pide uno nuevo en Farmacia o entra con tu usuario y contraseña.');
      Object.assign(a, { ultimo_acceso: iso(new Date()) });
      guardar();
      yoPac = a.id_paciente; yo = null;
      const b = PACBASE(yoPac);
      return ok({ tipo: 'paciente', paciente: { id_paciente: yoPac, nombre: b.nombre, apellidos: b.apellidos, fecha_nacimiento: b.fecha_nacimiento }, operaciones: ['portal.consultar'], csrf: 'demo' });
    }
    if (ruta === '/portal/sesion' && m === 'POST') {
      const usuario = typeof body.usuario === 'string' ? body.usuario : '';
      const pass = typeof body.contrasena === 'string' ? body.contrasena : '';
      if (!usuario || !pass) return err(400, 'VALIDACION', 'Indica usuario y contraseña.');
      const a = ACCESOS.find((x) => x.usuario === usuario);
      if (!a) { await verificar(pass, HASH_FICTICIO); return err(401, 'CREDENCIALES', 'Usuario o contraseña incorrectos.'); }   // mismo tiempo
      if (a.bloqueado_hasta > Date.now()) return err(429, 'BLOQUEADO', 'Demasiados intentos fallidos. Espera unos minutos y vuelve a probar.');
      if (!(await verificar(pass, a.hash))) {
        a.intentos += 1;
        if (a.intentos >= 5) Object.assign(a, { intentos: 0, bloqueado_hasta: Date.now() + 15 * 60000 });
        guardar();
        return err(401, 'CREDENCIALES', 'Usuario o contraseña incorrectos.');
      }
      Object.assign(a, { intentos: 0, bloqueado_hasta: 0, ultimo_acceso: iso(new Date()) });
      yoPac = a.id_paciente; yo = null;
      const b = PACBASE(yoPac);
      return ok({ tipo: 'paciente', paciente: { id_paciente: yoPac, nombre: b.nombre, apellidos: b.apellidos, fecha_nacimiento: b.fecha_nacimiento }, operaciones: ['portal.consultar'], csrf: 'demo' });
    }
    // ---- accesos del portal (personal con portal.gestionar) ----
    if ((x = ruta.match(/^\/portal\/accesos(?:\/([A-Za-z0-9._-]{1,20})(\/restablecer)?)?$/))) {
      if (!yo) return err(401, 'NO_AUTENTICADO', 'Sesión no iniciada.');
      if (!puede('portal.gestionar')) return sinPermiso('portal.gestionar');
      const [, id, rest] = x;
      // Como PortalAccesos.php: nº de paciente corto (PAC-0001 → 1) y, en los pacientes de los casos, el PIN fijo del agente telefónico.
      const PIN_LLAMADA = { 1: '3175', 2: '5470', 3: '2664', 4: '2936', 5: '2400', 6: '5829', 7: '2580', 8: '5965', 9: '9495', 10: '4583', 11: '7953', 12: '6359' };
      const credenciales = async (p, a) => {
        const numero = (p.id_paciente.match(/^(?:PAC-|P)0*([1-9]\d*)$/) || [])[1] || p.id_paciente;
        const contrasena = azar(10), pin = PIN_LLAMADA[numero] || pinAzar();
        // Código del QR de acceso directo (30 días). En la demo se guarda tal cual: es una simulación en este navegador.
        const qr_token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
        const qr_caduca = iso(new Date(Date.now() + 30 * 86400000));
        Object.assign(a, { hash: await hashear(contrasena), pin_hash: await hashear(pin), qr_token, qr_caduca, intentos: 0, bloqueado_hasta: 0, id_usuario_alta: yo, fecha_alta: iso(new Date()) });
        return { id_paciente: p.id_paciente, nombre: p.nombre, apellidos: p.apellidos, usuario: a.usuario, contrasena, pin, qr_token, qr_caduca,
          numero_llamada: numero, telefono_familiares: '93 694 20 28 (desactivado en la demo del portfolio)' };
      };
      if (!id && m === 'GET') {
        return ok(ACCESOS.map((a) => { const p = PACBASE(a.id_paciente) || {};
          return { id_paciente: a.id_paciente, usuario: a.usuario, nombre: p.nombre || null, apellidos: p.apellidos || null, fecha_nacimiento: p.fecha_nacimiento || null,
            ultimo_acceso: a.ultimo_acceso, tiene_pin: !!a.pin_hash, bloqueado: a.bloqueado_hasta > Date.now(), id_usuario_alta: a.id_usuario_alta, fecha_alta: a.fecha_alta }; })
          .sort((a, b) => String(a.apellidos).localeCompare(String(b.apellidos))));
      }
      if (!id && m === 'POST') {
        const p = PACBASE(body.id_paciente);
        if (!p) return err(404, 'NO_ENCONTRADO', 'Paciente inexistente.');
        if (ACCESOS.some((a) => a.id_paciente === p.id_paciente)) return err(409, 'YA_TIENE_ACCESO', 'Este paciente ya tiene acceso al portal: usa «Restablecer» para darle una contraseña nueva.');
        const limpio = (s) => sinAcentos(s).split(' ')[0].replace(/[^a-z0-9]/g, '');
        let usuario = `${limpio(p.nombre)}.${limpio(p.apellidos)}`;
        for (let i = 2; ACCESOS.some((a) => a.usuario === usuario); i++) usuario = `${limpio(p.nombre)}.${limpio(p.apellidos)}${i}`;
        const a = { id_paciente: p.id_paciente, usuario, ultimo_acceso: null };
        const r = await credenciales(p, a);
        ACCESOS.push(a);
        return ok(r, 201);
      }
      const a = ACCESOS.find((q) => q.id_paciente === id);
      if (!a) return err(404, 'NO_ENCONTRADO', 'Este paciente no tiene acceso al portal.');
      if (rest && m === 'POST') return ok(await credenciales(PACBASE(id), a));
      if (!rest && m === 'DELETE') { ACCESOS.splice(ACCESOS.indexOf(a), 1); return ok({ id_paciente: id, acceso: 'quitado' }); }
      return err(405, 'METODO_NO_PERMITIDO', 'Método no permitido en esta ruta.');
    }
    if (ruta.startsWith('/portal/')) {
      if (!yoPac) return err(401, 'NO_AUTENTICADO', 'Sesión de paciente no iniciada.');
      const b = PACBASE(yoPac);
      if (ruta === '/portal/sesion') return ok({ tipo: 'paciente', paciente: { id_paciente: yoPac, nombre: b.nombre, apellidos: b.apellidos, fecha_nacimiento: b.fecha_nacimiento }, operaciones: ['portal.consultar'], csrf: 'demo' });
      if (ruta === '/portal/historial') return ok(historialPortal(yoPac));
      if (ruta === '/portal/textos' && window.FARM_DEMO_RECLUTADOR) return ok(textosPortalDemo(yoPac));
      // ---- calendario de tomas (adherencia / puntos) ----
      const resumenPuntos = () => {
        const mias = TOMAS_ADH.filter((t) => t.id_paciente === yoPac);
        const total = mias.reduce((s, t) => s + t.puntos, 0);
        const niveles = [[0, 'Primeros pasos'], [50, 'Constante'], [150, 'Comprometido'], [350, 'Experto en tu salud']];
        let nivel = 1, nombre = niveles[0][1], sig = null;
        niveles.forEach(([u, n], i) => { if (total >= u) { nivel = i + 1; nombre = n; } });
        if (niveles[nivel]) sig = { nombre: niveles[nivel][1], faltan: niveles[nivel][0] - total };
        const dias = [...new Set(mias.map((t) => dia(t.programada)))].sort().reverse();
        let racha = 0; const hoy0 = new Date(); hoy0.setHours(0, 0, 0, 0);
        for (let k = 0; k < dias.length; k++) {
          let esp = new Date(hoy0.getTime() - racha * 864e5).toLocaleDateString('sv-SE');
          if (k === 0 && dias[0] === new Date(hoy0.getTime() - 864e5).toLocaleDateString('sv-SE')) esp = dias[0];
          if (dias[k] === esp) racha++; else break;
        }
        const aTiempo = mias.filter((t) => t.a_tiempo).length;
        const ins = [mias.length >= 1 && { icono: 'patch-check', texto: 'Primera toma' }, aTiempo >= 10 && { icono: 'clock', texto: '10 tomas a tiempo' },
          racha >= 3 && { icono: 'fire', texto: 'Racha de 3 días' }, racha >= 7 && { icono: 'trophy', texto: 'Racha de 7 días' },
          total >= 150 && { icono: 'star-fill', texto: 'Nivel Comprometido' }].filter(Boolean);
        return { total, nivel, nombre_nivel: nombre, racha_dias: racha, tomas: mias.length, tomas_a_tiempo: aTiempo, siguiente_nivel: sig, insignias: ins };
      };
      if (ruta === '/portal/tomas' && m === 'GET') {
        const d0 = qp('desde'), h0 = qp('hasta');
        return ok(TOMAS_ADH.filter((t) => t.id_paciente === yoPac && (!d0 || dia(t.programada) >= d0) && (!h0 || dia(t.programada) <= h0))
          .map((t) => ({ id_prescripcion: t.id_prescripcion, programada: t.programada, marcada_en: t.marcada_en, a_tiempo: t.a_tiempo, puntos: t.puntos })));
      }
      if (ruta === '/portal/tomas' && m === 'POST') {
        if (!PRESC.some((p) => p.id_prescripcion === body.id_prescripcion && p.id_paciente === yoPac)) return err(404, 'NO_ENCONTRADO', 'Esa prescripción no es tuya o no existe.');
        const prog = isoLocal(body.programada);
        if (!prog) return err(400, 'VALIDACION', 'Hay campos no válidos.', { programada: 'fecha ISO 8601' });
        if (TOMAS_ADH.some((t) => t.id_paciente === yoPac && t.id_prescripcion === body.id_prescripcion && t.programada === prog)) return err(409, 'YA_MARCADA', 'Esa toma ya estaba marcada.');
        const dif = Math.abs(new Date(prog) - ahora) / 60000; const mismoDia = dia(prog) === hoy;
        const [at, pts] = dif <= 60 ? [1, 10] : (mismoDia ? [0, 5] : [0, 2]);
        TOMAS_ADH.push({ id_paciente: yoPac, id_prescripcion: body.id_prescripcion, programada: prog, marcada_en: iso(new Date()), a_tiempo: at, puntos: pts });
        return ok({ a_tiempo: !!at, puntos_ganados: pts, puntos: resumenPuntos() }, 201);
      }
      if (ruta === '/portal/tomas' && m === 'DELETE') {
        const prog = isoLocal(body.programada);
        TOMAS_ADH = TOMAS_ADH.filter((t) => !(t.id_paciente === yoPac && t.id_prescripcion === body.id_prescripcion && t.programada === prog));
        return ok({ puntos: resumenPuntos() });
      }
      if (ruta === '/portal/puntos') return ok(resumenPuntos());
      // ---- citas ----
      if (ruta === '/portal/citas' && m === 'GET') {
        return ok(CITAS.filter((c) => c.id_paciente === yoPac && c.estado !== 'cancelada').sort((a, b) => b.inicio.localeCompare(a.inicio))
          .map((c) => ({ id_cita: c.id_cita, inicio: c.inicio, estado: c.estado, motivo: c.motivo })));
      }
      if (ruta === '/portal/citas/disponibles') {
        const fch = qp('fecha') || '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fch)) return err(400, 'VALIDACION', 'Indica la fecha (AAAA-MM-DD).', { fecha: 'AAAA-MM-DD' });
        const dd = new Date(fch + 'T00:00:00');
        if ([0, 6].includes(dd.getDay())) return ok({ fecha: fch, laborable: false, franjas: [] });
        const ocup = new Set(CITAS.filter((c) => c.estado === 'reservada' && dia(c.inicio) === fch).map((c) => c.inicio.slice(11, 16)));
        const fr = [];
        for (let min = 9 * 60; min < 17 * 60; min += 30) {
          const hhmm = `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
          const ini = new Date(`${fch}T${hhmm}:00`);
          if (ocup.has(hhmm)) continue;   // sin límite por la fecha actual: también franjas pasadas
          fr.push({ hora: hhmm, inicio: iso(ini) });
        }
        return ok({ fecha: fch, laborable: true, franjas: fr });
      }
      if (ruta === '/portal/citas' && m === 'POST') {
        const ini = isoLocal(body.inicio);
        if (!ini) return err(400, 'VALIDACION', 'Hay campos no válidos.', { inicio: 'fecha ISO 8601' });
        const d = new Date(ini);
        const min = d.getHours() * 60 + d.getMinutes();
        const malo = [0, 6].includes(d.getDay()) ? 'solo de lunes a viernes' : ![0, 30].includes(d.getMinutes()) ? 'franjas en punto o y media'
          : (d.getHours() < 9 || min > 17 * 60 - 30) ? 'horario de 9:00 a 17:00' : null;
        if (malo) return err(400, 'VALIDACION', 'Franja no válida: ' + malo + '.', { inicio: malo });
        if (CITAS.some((c) => c.id_paciente === yoPac && c.estado === 'reservada' && new Date(c.inicio) >= ahora)) return err(409, 'YA_TIENES_CITA', 'Ya tienes una cita reservada. Cancélala antes de pedir otra.');
        if (CITAS.some((c) => c.estado === 'reservada' && c.inicio === ini)) return err(409, 'FRANJA_OCUPADA', 'Esa franja la acaba de reservar otra persona. Elige otra.');
        const c = { id_cita: ++SEQ.cita, id_paciente: yoPac, inicio: ini, estado: 'reservada', motivo: body.motivo || null, creada_en: iso(new Date()) };
        CITAS.push(c);
        return ok({ id_cita: c.id_cita, inicio: c.inicio, estado: c.estado, motivo: c.motivo }, 201);
      }
      if ((x = ruta.match(/^\/portal\/citas\/(\d+)$/)) && m === 'DELETE') {
        const c = CITAS.find((q) => q.id_cita === +x[1] && q.id_paciente === yoPac && q.estado === 'reservada');
        if (!c) return err(404, 'NO_ENCONTRADO', 'No tienes una cita reservada con ese número.');
        c.estado = 'cancelada';
        return ok({ id_cita: c.id_cita, estado: 'cancelada' });
      }
      return err(404, 'NO_ENCONTRADO', 'Ruta inexistente.');
    }
    if (!yo) return err(401, 'NO_AUTENTICADO', 'Sesión no iniciada.');
    // ---- agenda de citas de la Farmacia (personal) ----
    if (ruta === '/citas' && m === 'GET') {
      if (!puede('cita.gestionar')) return sinPermiso('cita.gestionar');
      const fch = qp('fecha') || hoy;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fch)) return err(400, 'VALIDACION', 'Fecha AAAA-MM-DD.', { fecha: 'AAAA-MM-DD' });
      return ok({ fecha: fch, citas: CITAS.filter((c) => dia(c.inicio) === fch && c.estado !== 'cancelada').sort((a, b) => a.inicio.localeCompare(b.inicio))
        .map((c) => { const b = PACBASE(c.id_paciente); return { id_cita: c.id_cita, id_paciente: c.id_paciente,
          paciente: b ? `${b.nombre} ${b.apellidos}` : c.id_paciente, inicio: c.inicio, estado: c.estado, motivo: c.motivo }; }) });
    }
    if ((x = ruta.match(/^\/citas\/(\d+)\/atendida$/)) && m === 'POST') {
      if (!puede('cita.gestionar')) return sinPermiso('cita.gestionar');
      const c = CITAS.find((q) => q.id_cita === +x[1] && q.estado === 'reservada');
      if (!c) return err(404, 'NO_ENCONTRADO', 'No hay una cita reservada con ese número.');
      c.estado = 'atendida';
      return ok({ id_cita: c.id_cita, estado: 'atendida' });
    }
    if (ruta === '/sesion/perfil' && m === 'POST') {
      if (!PERFILES.includes(body.perfil)) return err(400, 'VALIDACION', 'Hay campos no válidos.', { perfil: 'valores permitidos: ' + PERFILES.join(', ') });
      perfilActivo = body.perfil;
      if (PERSONAL[USUARIO_POR_PERFIL[perfilActivo]]) yo = USUARIO_POR_PERFIL[perfilActivo];
      return ok(datosYo());
    }
    if (ruta === '/sesion') return ok(datosYo());
    if (ruta === '/diccionarios') return ok(DICC);
    // Diagrama relacional: generado de los CREATE TABLE de sql/ (tools/generar_diagrama_demo.mjs → diagrama-demo.js).
    if (ruta === '/diagrama') return ok(window.FARM_DEMO_DIAGRAMA || { bases: {}, tablas: [], relaciones: [] });
    // Pedidos de quirófano (Cirugía, E): en la demo no hay módulo de Cirugía conectado.
    if (ruta === '/reposiciones' && !puede('reposicion.quirofano')) return sinPermiso('reposicion.quirofano');
    if (ruta === '/reposiciones') return ok({ disponible: false, pedidos: [], motivo: 'En la demo no hay módulo de Cirugía conectado: aquí salen sus pedidos de reposición del botiquín de quirófano.' });
    if (ruta.startsWith('/reposiciones/')) return err(503, 'NO_DISPONIBLE', 'En la demo no hay módulo de Cirugía conectado.');
    // Portfolio demo only: the medicine drawings as an image catalogue (read-only).
    if (window.FARM_DEMO_IMAGENES && (ruta === '/imagenes' || ruta.startsWith('/imagenes/'))) {
      if (m !== 'GET') return err(403, 'DEMO_SOLO_LECTURA', 'En la demo del portfolio no se pueden subir ni retirar imágenes.');
      if (qp('uso') && qp('uso') !== 'medicamento') return ok([]);
      return ok(Object.entries(window.FARM_DEMO_IMAGENES).filter(([id]) => MED(id)).map(([id, f]) => ({ id_imagen: id, uso: 'medicamento',
        id_medicamento: id, medicamento: MED(id).nombre, id_stock: null, url: `../img/${f}`, descripcion: null,
        procedencia: 'Ilustración sintética propia', id_usuario: 'mriera', fecha: '2026-11-30 19:00' })));
    }
    if (ruta === '/medicamentos') return ok(MEDS.filter((md) => md.activo !== false).map((md) => { const c = { ...md }; if (!(puede('coste.consultar') || puede('maestros.editar'))) delete c.coste_unitario; return c; }));

    // ---- pacientes ----
    if (ruta === '/pacientes') {
      const campo = qp('campo') || 'todos';
      const palabras = sinAcentos(qp('q') || '').split(/\s+/).filter(Boolean);
      const campos = (p) => ({ nombre: [p.nombre, p.apellidos], dni: [p.dni], nhc: [p.nhc], ingreso: [p.episodio?.num_ingreso],
        todos: [p.nombre, p.apellidos, p.dni, p.nhc, p.id_paciente, p.episodio?.num_ingreso] })[campo] || [];
      return ok(PAC_BASE.map((b) => paciente(b.id_paciente)).filter((p) => palabras.every((w) => campos(p).some((c) => sinAcentos(c).includes(w))))
        .sort((a, b) => a.apellidos.localeCompare(b.apellidos)));
    }
    if ((x = ruta.match(/^\/pacientes\/([A-Za-z0-9._-]{1,20})\/(cabecera|resultados|ficha)$/))) {
      const pac = paciente(x[1]);
      if (!pac) return err(404, 'NO_ENCONTRADO', 'Paciente inexistente.');
      if (x[2] === 'cabecera') return ok({ ...pac, peso_kg: PESO_DEMO[pac.id_paciente] ?? null,
        fg: FG_DEMO[pac.id_paciente] ? { valor: FG_DEMO[pac.id_paciente], unidad: 'mL/min/{1.73_m2}', fecha: hace(60) } : null });
      if (x[2] === 'resultados') return puede('resultados.consultar') ? ok(RESULTADOS[pac.id_paciente] || []) : sinPermiso('resultados.consultar');
      return ok(fichaPaciente(pac.id_paciente));
    }
    if (ruta === '/alergias' && m === 'POST') {
      if (!puede('alergia.registrar')) return sinPermiso('alergia.registrar');
      const e = {};
      if (!PACBASE(body.id_paciente)) return err(404, 'NO_ENCONTRADO', 'Paciente inexistente.');
      if (!ATC_DESC[body.codigo_atc] && !MEDS.some((md) => md.codigo_atc === body.codigo_atc)) e.codigo_atc = 'no está en el diccionario ATC';
      if (!String(body.descripcion || '').trim()) e.descripcion = 'obligatorio';
      if (!['alta', 'baja', 'no_evaluable'].includes(body.criticidad)) e.criticidad = 'alta, baja o no_evaluable';
      if (!['confirmada', 'no_confirmada'].includes(body.estado_verificacion)) e.estado_verificacion = 'confirmada o no_confirmada';
      if (!['alergia', 'intolerancia'].includes(body.tipo)) e.tipo = 'alergia o intolerancia';
      if (body.reaccion_snomed && !/^[0-9]{6,18}$/.test(body.reaccion_snomed)) e.reaccion_snomed = 'código SNOMED CT numérico';
      if (Object.keys(e).length) return err(400, 'VALIDACION', 'Hay campos no válidos.', e);
      if (alergiasDe(body.id_paciente).some((a) => a.codigo_atc === body.codigo_atc)) return err(409, 'ALERGIA_DUPLICADA', 'El paciente ya tiene registrada una alergia a ese grupo ATC.');
      return ok(nuevaAlergia({ id_paciente: body.id_paciente, codigo_atc: body.codigo_atc, descripcion: body.descripcion.trim(), tipo: body.tipo, criticidad: body.criticidad,
        estado_verificacion: body.estado_verificacion, reaccion: body.reaccion || null, reaccion_snomed: body.reaccion_snomed || null, fecha_inicio: body.fecha_inicio || null,
        fecha_registro: iso(new Date()), id_usuario_registro: yo }), 201);
    }

    // ---- constantes (constantes.registrar) y solicitudes de pruebas a C (pruebas.solicitar) ----
    if ((x = ruta.match(/^\/pacientes\/([A-Za-z0-9._-]{1,20})\/constantes$/)) && m === 'GET') {
      if (!puede('paciente.consultar')) return sinPermiso('paciente.consultar');
      return ok(CONSTANTES.filter((c) => c.id_paciente === x[1]).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id_constante - a.id_constante));
    }
    if (ruta === '/constantes' && m === 'POST') {
      if (!puede('constantes.registrar')) return sinPermiso('constantes.registrar');
      if (!PACBASE(body.id_paciente)) return err(404, 'NO_ENCONTRADO', 'Paciente inexistente.');
      const LIM = { peso_kg: [0.3, 350], talla_cm: [30, 250], tas_mmhg: [40, 300], tad_mmhg: [20, 200], fc_lpm: [20, 250], temperatura_c: [30, 44], sato2_pct: [50, 100] };
      const e = {};
      const c = { id_constante: (SEQ.constante = (SEQ.constante || 0) + 1), id_paciente: body.id_paciente };
      for (const [k, [mn, mx]] of Object.entries(LIM)) {
        const v = body[k];
        if (v === undefined || v === null) { c[k] = null; continue; }
        if (typeof v !== 'number' || !isFinite(v) || v < mn || v > mx) e[k] = `entre ${mn} y ${mx}`; else c[k] = v;
      }
      if ((c.tas_mmhg === null) !== (c.tad_mmhg === null) && !e.tas_mmhg && !e.tad_mmhg) e[c.tas_mmhg === null ? 'tas_mmhg' : 'tad_mmhg'] = 'la tensión necesita sistólica y diastólica';
      else if (c.tas_mmhg !== null && c.tad_mmhg >= c.tas_mmhg) e.tad_mmhg = 'la diastólica debe ser menor que la sistólica';
      if (Object.keys(LIM).every((k) => c[k] === null || c[k] === undefined) && !Object.keys(e).length) e.peso_kg = 'indica al menos una constante';
      if (Object.keys(e).length) { SEQ.constante--; return err(400, 'VALIDACION', 'Hay campos no válidos.', e); }
      Object.assign(c, { fecha: isoLocal(body.fecha) || iso(new Date()), observaciones: body.observaciones || null, id_usuario: yo, perfil: perfilActivo, fecha_registro: iso(new Date()) });
      CONSTANTES.push(c);
      return ok(c, 201);
    }
    if ((x = ruta.match(/^\/pacientes\/([A-Za-z0-9._-]{1,20})\/solicitudes$/)) && m === 'GET') {
      if (!puede('resultados.consultar')) return sinPermiso('resultados.consultar');
      return ok(SOLICITUDES.filter((s) => s.id_paciente === x[1]).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id_solicitud - a.id_solicitud));
    }
    if (ruta === '/solicitudes' && m === 'POST') {
      if (!puede('pruebas.solicitar')) return sinPermiso('pruebas.solicitar');
      if (!PACBASE(body.id_paciente)) return err(404, 'NO_ENCONTRADO', 'Paciente inexistente.');
      const e = {};
      if (!['laboratorio', 'imagen'].includes(body.tipo)) e.tipo = 'laboratorio o imagen';
      if (String(body.prueba || '').trim().length < 3) e.prueba = 'obligatoria (mínimo 3 caracteres)';
      if (String(body.motivo || '').trim().length < 5) e.motivo = 'obligatorio (mínimo 5 caracteres)';
      if (body.prioridad && !['rutina', 'urgente'].includes(body.prioridad)) e.prioridad = 'rutina o urgente';
      if (Object.keys(e).length) return err(400, 'VALIDACION', 'Hay campos no válidos.', e);
      const hace24 = Date.now() - 24 * 3600e3;
      if (SOLICITUDES.some((s) => s.id_paciente === body.id_paciente && s.tipo === body.tipo && s.prueba === body.prueba.trim() && s.estado === 'solicitada' && new Date(s.fecha) >= hace24)) {
        return err(409, 'SOLICITUD_DUPLICADA', 'Esa prueba ya está solicitada para este paciente en las últimas 24 horas.');
      }
      const s = { id_solicitud: (SEQ.solicitud = (SEQ.solicitud || 0) + 1), id_paciente: body.id_paciente, tipo: body.tipo, prueba: body.prueba.trim(),
        codigo: body.codigo || null, prioridad: body.prioridad || 'rutina', motivo: body.motivo.trim(), estado: 'solicitada', id_usuario: yo, fecha: iso(new Date()),
        id_usuario_anula: null, fecha_anula: null };
      SOLICITUDES.push(s);
      return ok(s, 201);
    }
    if ((x = ruta.match(/^\/solicitudes\/(\d+)\/anular$/)) && m === 'POST') {
      if (!puede('pruebas.solicitar')) return sinPermiso('pruebas.solicitar');
      const s = SOLICITUDES.find((y) => y.id_solicitud === Number(x[1]));
      if (!s) return err(404, 'NO_ENCONTRADO', 'Solicitud inexistente.');
      if (s.estado !== 'solicitada') return err(409, 'ESTADO_INVALIDO', 'La solicitud ya estaba anulada.');
      Object.assign(s, { estado: 'anulada', id_usuario_anula: yo, fecha_anula: iso(new Date()) });
      return ok(s);
    }

    // ---- prescripciones ----
    if (ruta === '/prescripciones' && m === 'GET') {
      const est = (qp('estado') || '').split(',').filter(Boolean);
      return ok(PRESC.filter((p) => (!est.length || est.includes(p.estado)) && (!qp('id_paciente') || p.id_paciente === qp('id_paciente')))
        .sort((a, b) => b.fecha_prescripcion.localeCompare(a.fecha_prescripcion)).map(presentarRx));
    }
    if (ruta === '/prescripciones' && m === 'POST') {
      if (!puede('prescripcion.crear')) return sinPermiso('prescripcion.crear');
      const med = MED(body.id_medicamento);
      const e = {};
      if (!PACBASE(body.id_paciente)) return err(404, 'NO_ENCONTRADO', 'Paciente inexistente.', { campo: 'id_paciente' });
      if (!med) return err(404, 'NO_ENCONTRADO', 'Medicamento inexistente.', { campo: 'id_medicamento' });
      if (!(body.dosis > 0)) e.dosis = 'mayor que 0';
      if (!DICC.vias.some((v) => v.id_via === body.id_via)) e.id_via = 'no existe';
      if (!(body.id_frecuencia >= 1 && body.id_frecuencia <= FRECS.length)) e.id_frecuencia = 'no existe';
      if (!Number.isInteger(body.cantidad_dispensar) && !(body.cantidad_dispensar > 0)) e.cantidad_dispensar = 'mayor que 0';
      if (!String(body.motivo || '').trim()) e.motivo = 'obligatorio';
      // La fecha de inicio puede ser cualquiera (también pasada); sin ella, ahora.
      const inicioRx = body.fecha_inicio_dosis === undefined ? iso(new Date()) : isoLocal(body.fecha_inicio_dosis);
      if (!inicioRx) e.fecha_inicio_dosis = 'fecha ISO 8601';
      if (Object.keys(e).length) return err(400, 'VALIDACION', 'Hay campos no válidos.', e);
      const p = nuevaRx({ id_prescripcion: `RX-26-${String(++SEQ.rx).padStart(4, '0')}`, id_episodio: body.id_episodio || 'EP-PRUEBA',
        id_paciente: body.id_paciente, modulo_origen: body.modulo_origen || 'A', id_externo: null, id_medicamento: body.id_medicamento,
        dosis: body.dosis, unidad_dosis: body.unidad_dosis || 'mg', peso_kg: body.peso_kg ?? null, id_via: body.id_via, id_frecuencia: body.id_frecuencia,
        duracion_dosis_dias: body.duracion_dosis_dias ?? 1, cantidad_dispensar: body.cantidad_dispensar, estado: 'pendiente',
        motivo: body.motivo.trim(), id_prescriptor: yo, fecha_prescripcion: iso(new Date()), fecha_inicio_dosis: inicioRx, fecha_fin_dosis: null });
      // Reglas (como el servidor): alergia por prefijo ATC, uso restringido y ajuste renal con el FG de la demo.
      let bloqueos = 0;
      for (const a of alergiasDe(body.id_paciente).filter((q) => med.codigo_atc.startsWith(q.codigo_atc))) {
        const sev = a.criticidad === 'baja' ? 'aviso' : 'bloqueo';
        const grupo = ATC_DESC[a.codigo_atc] ? ` (${ATC_DESC[a.codigo_atc]})` : '';
        alerta(p, 'alergia', sev, `Grupo terapéutico implicado: ${a.codigo_atc}${grupo}. Alergia: ${a.descripcion} · criticidad ${String(a.criticidad).toUpperCase()}. ${med.nombre} (${med.codigo_atc}) pertenece a ese grupo${sev === 'bloqueo' ? '. No se puede dispensar sin una confirmación consciente y justificada' : ''}.`, { id_alergia: a.id_alergia, atc_regla: a.codigo_atc });
        if (sev === 'bloqueo') bloqueos++;
      }
      if (!p.alertas.some((a) => a.tipo === 'alergia')) {   // caso 2
        const motivos = motivosAlergiaNoComprobable(body.id_paciente, med);
        if (motivos.length) alerta(p, 'alergia', 'aviso', `No se puede comprobar la alergia a ${med.nombre} (${med.codigo_atc}): ${motivos.join('; ')}. Confirmar las alergias (paciente, familia, historia previa o Urgencias) antes de validar.`);
      }
      if (med.restringido) { alerta(p, 'restringido', 'bloqueo', `${med.nombre} es de uso restringido: requiere validación específica justificada.`); bloqueos++; }
      const fg = FG_DEMO[body.id_paciente] ?? null;
      if (med.ajuste_renal && fg !== null && fg < (med.fg_umbral_ml_min ?? 30)) {
        alerta(p, 'ajuste_renal', med.fg_severidad === 'bloqueo' ? 'bloqueo' : 'aviso', `FG estimado ${fg} mL/min/1,73 m² (módulo C) inferior al umbral de ${med.fg_umbral_ml_min ?? 30}: ${med.nombre} requiere ajuste por función renal.`, { valor_observado: fg, unidad: 'mL/min/{1.73_m2}', fuente_modulo: 'C' });
        if (med.fg_severidad === 'bloqueo') bloqueos++;
      }
      if (bloqueos) p.estado = 'bloqueada';
      return ok({ prescripcion: presentarRx(p), duplicada: false }, 201);
    }
    if (ruta === '/prescripciones/importar-urgencias' && m === 'POST') {
      if (!puede('prescripcion.validar')) return sinPermiso('prescripcion.validar');
      vigilarPotasio();   // caso 7
      const importadas = [], omitidas = [];
      for (const o of ORDENES_A.filter((q) => !q.importada)) {
        const frec = FRECS.findIndex((fr) => fr.toLowerCase() === o.frequency.toLowerCase());
        if (frec < 0) { omitidas.push({ orden: o.order_code, id_paciente: o.id_paciente, medicamento: o.drug_name, motivo: `Frecuencia no reconocida: «${o.frequency}».` }); continue; }
        const via = DICC.vias.find((v) => v.abreviatura === o.route.toUpperCase()) || DICC.vias.find((v) => v.id_via === MED(o.medication_id).id_via);
        const id = `RX-26-${String(++SEQ.rx).padStart(4, '0')}`;
        nuevaRx({ id_prescripcion: id, id_episodio: o.id_episodio, id_paciente: o.id_paciente, modulo_origen: 'A', id_externo: o.order_code,
          id_medicamento: o.medication_id, dosis: o.dose_value, unidad_dosis: o.dose_unit, id_via: via.id_via, id_frecuencia: frec + 1,
          duracion_dosis_dias: TOMAS[frec] ? 1 : 0, fecha_inicio_dosis: hace(o.requested_min), fecha_fin_dosis: null, cantidad_dispensar: TOMAS[frec] || 1,
          estado: 'pendiente', motivo: o.clinical_indication, id_prescriptor: o.requested_by_user_id, fecha_prescripcion: hace(o.requested_min) });
        o.importada = true;
        importadas.push({ orden: o.order_code, id_prescripcion: id });
      }
      return ok({ importadas, canceladas: [], omitidas });
    }
    if ((x = ruta.match(/^\/prescripciones\/(RX-[0-9]{2}-[0-9]{4,})$/)) && m === 'GET') {
      const p = PRESC.find((q) => q.id_prescripcion === x[1]);
      return p ? ok(presentarRx(p)) : err(404, 'NO_ENCONTRADO', 'Prescripción inexistente.');
    }
    if ((x = ruta.match(/^\/prescripciones\/(RX-[0-9]{2}-[0-9]{4,})\/(validar|dispensar|suspender|devolucion)$/)) && m === 'POST') {
      const p = PRESC.find((q) => q.id_prescripcion === x[1]);
      if (!p) return err(404, 'NO_ENCONTRADO', 'Prescripción inexistente.');
      const accion = x[2];

      if (accion === 'validar') {
        if (!puede('prescripcion.validar')) return sinPermiso('prescripcion.validar');
        if (p.estado !== 'pendiente') return err(409, 'ESTADO', `No se puede validar una prescripción ${p.estado}.`);
        if (bloqueosActivos(p)) return err(409, 'BLOQUEO_ACTIVO', 'Hay bloqueos activos: deben resolverse o forzarse con justificación.');
        const avisos = p.alertas.filter((a) => a.severidad === 'aviso' && a.estado === 'activa');
        if (avisos.length && body.avisos_revisados !== true) return err(409, 'AVISOS_PENDIENTES', 'Hay avisos sin revisar.');
        avisos.forEach((a) => Object.assign(a, { estado: 'resuelta', id_usuario_resolucion: yo, fecha_resolucion: iso(new Date()) }));
        const comentario = typeof body.comentario === 'string' && body.comentario.trim() ? body.comentario.trim().slice(0, 500) : null;
        Object.assign(p, { estado: 'validada', id_validador: yo, fecha_validacion: iso(new Date()), comentario_validacion: comentario });
        return ok(presentarRx(p));
      }

      if (accion === 'suspender') {
        if (!puede('prescripcion.suspender')) return sinPermiso('prescripcion.suspender');
        const motivo = String(body.motivo || '').trim();
        if (motivo.length < 5) return err(400, 'VALIDACION', 'Hay campos no válidos.', { motivo: 'longitud entre 5 y 255' });
        if (!['pendiente', 'bloqueada', 'validada', 'dispensada'].includes(p.estado)) return err(409, 'ESTADO', `La prescripción ya está ${p.estado}.`);
        Object.assign(p, { estado: ['pendiente', 'bloqueada'].includes(p.estado) ? 'cancelada' : 'suspendida', fecha_suspension: iso(new Date()), motivo_suspension: motivo, id_usuario_suspension: yo });
        p.alertas.filter((a) => a.estado === 'activa').forEach((a) => Object.assign(a, { estado: 'resuelta', id_usuario_resolucion: yo, fecha_resolucion: iso(new Date()) }));
        return ok(presentarRx(p));
      }

      if (accion === 'devolucion') {
        if (!puede('devolucion.registrar')) return sinPermiso('devolucion.registrar');
        const e = {};
        if (!Number.isInteger(body.id_stock) || body.id_stock < 1) e.id_stock = 'entero mayor que 0';
        if (!Number.isInteger(body.cantidad) || body.cantidad < 1) e.cantidad = 'entero mayor que 0';
        if (String(body.motivo || '').trim().length < 5) e.motivo = 'longitud entre 5 y 255';
        if (Object.keys(e).length) return err(400, 'VALIDACION', 'Hay campos no válidos.', e);
        if (!['dispensada', 'suspendida'].includes(p.estado)) return err(409, 'ESTADO', `No se admite devolución en una prescripción ${p.estado}.`);
        const movs = MOVS.filter((v) => v.id_prescripcion === p.id_prescripcion && v.id_stock === body.id_stock);
        const neto = sumar(movs.filter((v) => v.tipo === 'dispensacion'), 'cantidad') - sumar(movs.filter((v) => v.tipo === 'devolucion'), 'cantidad');
        if (neto < body.cantidad) return err(422, 'DEVOLUCION_EXCESIVA', 'Se devuelve más de lo dispensado desde ese lote.', { neto_dispensado: neto });
        const s = STOCK.find((q) => q.id_stock === body.id_stock);
        const coste = movs.find((v) => v.tipo === 'dispensacion').coste_unitario;   // vuelve al coste con que salió
        const mv = mover({ tipo: 'devolucion', s, cantidad: body.cantidad, rx: p, motivo: body.motivo.trim(), referencia: p.id_episodio, usuario: yo, coste });
        return ok({ devolucion: { id_mov: mv.id_mov, id_stock: s.id_stock, cantidad: body.cantidad }, prescripcion: presentarRx(p) }, 201);
      }

      // dispensar: FEFO sobre lotes no caducados del almacén, repartiendo entre lotes si hace falta
      if (!puede('dispensacion.ejecutar')) return sinPermiso('dispensacion.ejecutar');
      if (p.estado !== 'validada') return err(409, 'ESTADO', `Solo se dispensa una prescripción validada (esta está ${p.estado}).`);
      const idAlm = body.id_almacen || 'ALM-CEN';
      if (!ALM(idAlm)) return err(404, 'NO_ENCONTRADO', 'Almacén inexistente.');
      const lotes = STOCK.filter((s) => s.id_medicamento === p.id_medicamento && s.id_almacen === idAlm && s.cantidad > 0);
      const validos = lotes.filter(vigente).sort((a, b) => a.caducidad.localeCompare(b.caducidad) || a.id_stock - b.id_stock);
      const disponible = sumar(validos, 'cantidad');
      if (disponible < p.cantidad_dispensar) return err(422, 'STOCK_INSUFICIENTE', 'No hay stock no caducado suficiente en el almacén.', { disponible, necesario: p.cantidad_dispensar });
      const destino = String(body.destino_servicio || '').trim() || ALM(idAlm).servicio || NOMBRE_MODULO[p.modulo_origen] || null;
      let falta = p.cantidad_dispensar;
      const hechos = [];
      for (const s of validos) {
        if (!falta) break;
        const n = Math.min(falta, s.cantidad);
        const mv = mover({ tipo: 'dispensacion', s, cantidad: n, rx: p, destino, motivo: `Dispensación según prescripción: ${p.motivo}`, referencia: p.id_episodio, usuario: yo });
        hechos.push({ id_mov: mv.id_mov, id_stock: s.id_stock, lote: s.lote, caducidad: s.caducidad, cantidad: n, coste_total: mv.coste_total });
        falta -= n;
      }
      p.estado = 'dispensada';
      return ok({ prescripcion: presentarRx(p), movimientos: hechos,
        lotes_caducados_omitidos: lotes.filter((s) => !vigente(s)).map(({ lote, caducidad, cantidad }) => ({ lote, caducidad, cantidad })),
        stock_restante: sumar(STOCK.filter((s) => s.id_medicamento === p.id_medicamento && s.id_almacen === idAlm && vigente(s)), 'cantidad') }, 201);
    }

    // ---- alertas ----
    if (ruta === '/alertas' && m === 'GET') {
      if ((qp('estado') || 'activa') === 'activa') vigilarPotasio();   // caso 7
      return ok(todasAlertas().filter((a) => a.estado === (qp('estado') || 'activa') && (!qp('tipo') || a.tipo === qp('tipo')) && (!qp('id_paciente') || a.id_paciente === qp('id_paciente')))
        .sort((a, b) => b.fecha_generada.localeCompare(a.fecha_generada)));
    }
    if ((x = ruta.match(/^\/alertas\/([0-9]+)\/forzar$/)) && m === 'POST') {
      if (!puede('alerta.forzar')) return sinPermiso('alerta.forzar');
      const p = PRESC.find((q) => q.alertas.some((a) => a.id_alerta === Number(x[1])));
      if (!p) return err(404, 'NO_ENCONTRADO', 'Alerta inexistente.');
      const a = p.alertas.find((q) => q.id_alerta === Number(x[1]));
      if (a.severidad !== 'bloqueo' || a.estado !== 'activa') return err(409, 'ESTADO', 'Solo se fuerza un bloqueo activo.');
      if (body.confirmacion !== true) return err(400, 'CONFIRMACION_REQUERIDA', 'Hay que confirmar expresamente.');
      if (String(body.justificacion || '').trim().length < 20) return err(400, 'VALIDACION', 'Hay campos no válidos.', { justificacion: 'longitud entre 20 y 1000' });
      Object.assign(a, { estado: 'forzada', confirmacion_consciente: true, justificacion: body.justificacion.trim(), id_usuario_resolucion: yo, fecha_resolucion: iso(new Date()) });
      const restantes = bloqueosActivos(p);
      if (!restantes && p.estado === 'bloqueada') p.estado = 'pendiente';
      return ok({ alerta: a, bloqueos_restantes: restantes, prescripcion: presentarRx(p) });
    }

    // ---- dosis ----
    if (ruta === '/dosis/calcular' && m === 'POST') {
      if (!puede('dosis.calcular')) return sinPermiso('dosis.calcular');
      const med = MED(body.id_medicamento);
      if (!med) return err(404, 'NO_ENCONTRADO', 'Medicamento inexistente.');
      if (!(body.id_frecuencia >= 1 && body.id_frecuencia <= FRECS.length)) return err(400, 'VALIDACION', 'Hay campos no válidos.', { id_frecuencia: 'no existe' });
      if (body.peso_kg !== undefined && !(body.peso_kg >= 0.3 && body.peso_kg <= 300)) return err(400, 'VALIDACION', 'Hay campos no válidos.', { peso_kg: 'entre 0,3 y 300' });
      if (body.id_paciente && !PACBASE(body.id_paciente)) return err(404, 'NO_ENCONTRADO', 'Paciente inexistente.');
      const tomas = TOMAS[body.id_frecuencia - 1];
      const porPeso = body.peso_kg && med.dosis_mg_kg ? r2(med.dosis_mg_kg * body.peso_kg) : null;
      const toma = body.dosis_mg ?? porPeso;
      const comp = [];
      if (toma !== null) {
        if (med.dosis_max_toma_mg) comp.push({ regla: 'max_toma', ok: toma <= med.dosis_max_toma_mg, mensaje: `Por toma: ${toma} mg (máximo ${med.dosis_max_toma_mg} mg)` });
        if (tomas && med.dosis_max_dia_mg) comp.push({ regla: 'max_dia', ok: toma * tomas <= med.dosis_max_dia_mg, mensaje: `Diaria: ${r2(toma * tomas)} mg (máximo ${med.dosis_max_dia_mg} mg)` });
      }
      const fg = body.id_paciente ? FG_DEMO[body.id_paciente] ?? null : null;
      if (med.ajuste_renal && body.id_paciente) {
        comp.push(fg === null
          ? { regla: 'renal', ok: null, mensaje: 'El módulo C no tiene un FG validado de este paciente: no se puede evaluar el ajuste renal.' }
          : { regla: 'renal', ok: fg >= med.fg_umbral_ml_min, mensaje: `FG ${fg} mL/min/1,73 m² (umbral ${med.fg_umbral_ml_min}, ${med.fg_severidad})` });
      }
      if (body.id_paciente) {
        for (const a of alergiasDe(body.id_paciente).filter((q) => med.codigo_atc.startsWith(q.codigo_atc))) {
          comp.push({ regla: 'alergia', ok: false, mensaje: `Alergia a ${a.descripcion} (${a.codigo_atc}, criticidad ${a.criticidad}): ${med.nombre} pertenece a ese grupo.` });
        }
      }
      return ok({ medicamento: med, frecuencia: FRECS[body.id_frecuencia - 1], dosis_por_peso_mg: porPeso, dosis_toma_mg: toma,
        dosis_diaria_mg: toma !== null && tomas ? r2(toma * tomas) : null,
        volumen_ml_por_toma: toma !== null && med.concentracion_mg_ml ? r2(toma / med.concentracion_mg_ml) : null,
        comprobaciones: comp, renal: med.ajuste_renal ? { requiere_ajuste: fg !== null && fg < med.fg_umbral_ml_min, umbral_ml_min: med.fg_umbral_ml_min, severidad: med.fg_severidad, fg } : null });
    }

    // ---- operaciones, movimientos y stock ----
    if (ruta === '/inicio') {
      const al = alertasStock();
      return ok({ pendientes_dispensar: PRESC.filter((p) => p.estado === 'validada').length,
        stock_bajo: al.filter((a) => a.tipo === 'stock_bajo'),
        lotes_caducados: STOCK.filter((s) => s.cantidad > 0 && !vigente(s)),
        lotes_proximos: STOCK.filter((s) => s.cantidad > 0 && estadoCad(s.caducidad) === 'proxima'),
        mis_ultimas_operaciones: MOVS.filter((v) => v.id_usuario === yo).sort(ordenFecha).slice(0, 5).map(sinCoste) });
    }
    if (ruta === '/movimientos') {
      if (!puede('movimientos.consultar')) return sinPermiso('movimientos.consultar');
      return ok(MOVS.filter((v) => (!qp('tipo') || v.tipo === qp('tipo')) && (!qp('id_paciente') || v.id_paciente === qp('id_paciente'))
        && (!qp('id_medicamento') || v.id_medicamento === qp('id_medicamento')) && enPeriodo(v.fecha, desde, hasta)).sort(ordenFecha).map(sinCoste));
    }
    if (ruta === '/stock' && m === 'GET') {
      const med = qp('id_medicamento'), alm = qp('id_almacen'), con = qp('con_existencias') === '1';
      return ok(STOCK.filter((s) => (!med || s.id_medicamento === med) && (!alm || s.id_almacen === alm) && (!con || s.cantidad > 0))
        .sort((a, b) => a.medicamento.localeCompare(b.medicamento) || a.id_almacen.localeCompare(b.id_almacen) || a.caducidad.localeCompare(b.caducidad))
        .map((s) => ({ ...s, estado_caducidad: estadoCad(s.caducidad) })));
    }
    if (ruta === '/stock/resumen') {
      const verCoste = puede('coste.consultar') || puede('maestros.editar');
      const filas = MEDS.filter((md) => md.activo !== false).map((md) => {
        const lotes = STOCK.filter((s) => s.id_medicamento === md.id_medicamento && vigente(s));
        const f = { id_medicamento: md.id_medicamento, nombre: md.nombre, presentacion: md.presentacion, codigo_atc: md.codigo_atc,
          via: DICC.vias.find((v) => v.id_via === md.id_via)?.abreviatura || '', stock_minimo: md.stock_minimo,
          stock_central: stockCentral(md.id_medicamento), stock_total: sumar(lotes, 'cantidad'),
          proxima_caducidad: lotes.filter((l) => l.cantidad > 0).map((l) => l.caducidad).sort()[0] || null, ajuste_renal: md.ajuste_renal, restringido: md.restringido };
        f.bajo_minimo = f.stock_central < f.stock_minimo;
        if (verCoste) f.coste_unitario = md.coste_unitario;
        return f;
      });
      return ok({ kpis: { medicamentos: filas.length, bajo_minimo: filas.filter((f) => f.bajo_minimo).length,
        lotes_caducan_60_dias: STOCK.filter((s) => s.cantidad > 0 && estadoCad(s.caducidad) === 'proxima').length, lotes_registrados: STOCK.length }, medicamentos: filas });
    }
    if (ruta === '/stock/entradas' && m === 'POST') {
      if (!puede('stock.entrada')) return sinPermiso('stock.entrada');
      const med = MED(body.id_medicamento);
      const e = {};
      if (!/^[A-Za-z0-9-]{1,30}$/.test(body.lote || '')) e.lote = 'formato no válido';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body.caducidad || '')) e.caducidad = 'fecha AAAA-MM-DD';
      else if (body.caducidad < hoy) e.caducidad = 'no se da entrada a un lote caducado';
      if (!Number.isInteger(body.cantidad) || body.cantidad < 1 || body.cantidad > 100000) e.cantidad = 'entero entre 1 y 100000';
      if (body.referencia && String(body.referencia).length > 40) e.referencia = 'máximo 40 caracteres';
      if (Object.keys(e).length) return err(400, 'VALIDACION', 'Hay campos no válidos.', e);
      if (!med || med.activo === false) return err(404, 'NO_ENCONTRADO', 'Medicamento inexistente o inactivo.');
      if (!ALM(body.id_almacen)) return err(404, 'NO_ENCONTRADO', 'Almacén inexistente.');
      // Mismo lote en el mismo almacén → se suma (como el servidor); con otra caducidad → conflicto.
      let s = STOCK.find((q) => q.id_medicamento === med.id_medicamento && q.id_almacen === body.id_almacen && q.lote === body.lote);
      if (s && s.caducidad !== body.caducidad) return err(409, 'LOTE_INCOHERENTE', 'Ese lote ya existe con otra caducidad.');
      if (!s) s = nuevoLote(med.id_medicamento, body.id_almacen, body.lote, body.caducidad);
      mover({ tipo: 'entrada', s, cantidad: body.cantidad, motivo: 'Reposición', referencia: body.referencia || null, usuario: yo });
      return ok({ ...s }, 201);
    }
    if ((x = ruta.match(/^\/stock\/([0-9]+)\/baja$/)) && m === 'POST') {
      if (!puede('stock.ajustar')) return sinPermiso('stock.ajustar');
      const e = {};
      if (!Number.isInteger(body.cantidad) || body.cantidad < 1) e.cantidad = 'entero mayor que 0';
      if (String(body.motivo || '').trim().length < 5) e.motivo = 'longitud entre 5 y 255';
      if (Object.keys(e).length) return err(400, 'VALIDACION', 'Hay campos no válidos.', e);
      const s = STOCK.find((q) => q.id_stock === Number(x[1]));
      if (!s) return err(404, 'NO_ENCONTRADO', 'Lote inexistente.');
      if (body.cantidad > s.cantidad) return err(422, 'STOCK_INSUFICIENTE', 'La baja supera las existencias del lote.', { disponible: s.cantidad });
      mover({ tipo: 'baja', s, cantidad: body.cantidad, motivo: body.motivo.trim(), usuario: yo });
      return ok({ ...s });
    }

    // ---- administrar tablas maestras (demo: vías, unidades y almacenes, en memoria) ----
    if (ruta.startsWith('/admin-maestros')) {
      if (!puede('maestros.editar')) return sinPermiso('maestros.editar');
      const DEF = [
        { clave: 'vias', titulo: 'Vías', ayuda: 'Demo: los cambios se guardan solo en este navegador.', pk: ['id_via'], auto: true, baja: null, calculados: [],
          campos: [{ columna: 'abreviatura', etiqueta: 'Abreviatura', tipo: 'texto', req: true, max: 10, ayuda: 'IV' },
            { columna: 'nombre', etiqueta: 'Nombre', tipo: 'texto', req: true, max: 60 }], lista: DICC.vias },
        { clave: 'unidades', titulo: 'Unidades', ayuda: 'Demo: los cambios se guardan solo en este navegador.', pk: ['codigo'], auto: false, baja: null, calculados: [],
          campos: [{ columna: 'codigo', etiqueta: 'Código', tipo: 'texto', req: true, max: 30 }, { columna: 'nombre', etiqueta: 'Nombre', tipo: 'texto', req: true, max: 60 },
            { columna: 'sistema', etiqueta: 'Sistema', tipo: 'opcion', req: true, valores: ['UCUM', 'EDQM', 'LOCAL'] }], lista: DICC.unidades },
        { clave: 'almacenes', titulo: 'Almacenes', ayuda: 'Demo: los cambios se guardan solo en este navegador.', pk: ['id_almacen'], auto: false, baja: null, calculados: [],
          campos: [{ columna: 'id_almacen', etiqueta: 'Código', tipo: 'texto', req: true, max: 10, ayuda: 'ALM-TRA' }, { columna: 'nombre', etiqueta: 'Nombre', tipo: 'texto', req: true, max: 80 },
            { columna: 'tipo', etiqueta: 'Tipo', tipo: 'opcion', req: true, valores: ['CENTRAL', 'BOTIQUIN'] }], lista: DICC.almacenes },
      ];
      if (ruta === '/admin-maestros' && m === 'GET') return ok({ tablas: DEF.map(({ lista, ...t }) => t), opciones: {} });
      const y = ruta.match(/^\/admin-maestros\/(vias|unidades|almacenes)(\/borrar)?$/);
      const t = y && DEF.find((d) => d.clave === y[1]);
      if (!t) return err(404, 'NO_ENCONTRADO', 'En la demo solo se administran vías, unidades y almacenes.');
      const mismaClave = (f, c) => t.pk.every((k) => String(f[k]) === String(c?.[k]));
      if (m === 'GET') return ok({ tabla: t.clave, filas: t.lista });
      if (y[2] && m === 'POST') {
        const i = t.lista.findIndex((f) => mismaClave(f, body.clave));
        if (i < 0) return err(404, 'NO_ENCONTRADO', 'El registro ya no existe.');
        if (t.clave === 'vias' && MEDS.some((md) => md.id_via === t.lista[i].id_via)) return err(409, 'EN_USO', 'No se puede borrar: se usa en medicamentos.');
        t.lista.splice(i, 1);
        return ok({ borrado: true });
      }
      const v = body.valores || {};
      const e = {};
      for (const c of t.campos) if (c.req && !(m === 'PUT' && t.pk.includes(c.columna)) && !String(v[c.columna] ?? '').trim()) e[c.columna] = 'obligatorio';
      if (Object.keys(e).length) return err(400, 'VALIDACION', 'Hay campos no válidos.', e);
      if (m === 'POST') {
        const fila = Object.fromEntries(t.campos.map((c) => [c.columna, String(v[c.columna]).trim()]));
        if (t.auto) fila[t.pk[0]] = Math.max(0, ...t.lista.map((f) => f[t.pk[0]])) + 1;
        else if (t.lista.some((f) => mismaClave(f, fila))) return err(409, 'DUPLICADO', 'Ya existe un registro con ese valor.');
        t.lista.push(fila);
        return ok({ creado: true }, 201);
      }
      if (m === 'PUT') {
        const f = t.lista.find((q) => mismaClave(q, body.clave));
        if (!f) return err(404, 'NO_ENCONTRADO', 'El registro ya no existe.');
        for (const c of t.campos) if (!t.pk.includes(c.columna)) f[c.columna] = String(v[c.columna]).trim();
        return ok({ actualizado: true });
      }
    }

    // ---- datos maestros ----
    if ((x = ruta.match(/^\/maestros\/(medicamentos|vias|formas|frecuencias)$/)) && m === 'GET') {
      if (!puede('catalogo.consultar')) return sinPermiso('catalogo.consultar');
      const verCoste = puede('coste.consultar') || puede('maestros.editar');
      const filas = {
        medicamentos: () => MEDS.map((md) => { const f = { id_medicamento: md.id_medicamento, nombre: md.nombre, principio_activo: md.principio_activo,
          codigo_atc: md.codigo_atc, id_forma: md.id_forma, id_via: md.id_via, presentacion: md.presentacion, unidad_presentacion: md.unidad_presentacion,
          concentracion_mg_ml: md.concentracion_mg_ml, dosis_mg_kg: md.dosis_mg_kg, dosis_max_toma_mg: md.dosis_max_toma_mg, dosis_max_dia_mg: md.dosis_max_dia_mg,
          ajuste_renal: md.ajuste_renal, fg_umbral_ml_min: md.fg_umbral_ml_min, fg_severidad: md.fg_severidad, restringido: md.restringido,
          eleva_potasio: md.eleva_potasio, coste_unitario: md.coste_unitario, stock_minimo: md.stock_minimo, activo: md.activo !== false };
          if (!verCoste) delete f.coste_unitario; return f; }),
        vias: () => DICC.vias.map((v) => ({ ...v, codigo_snomed: { VO: '26643006', IV: '47625008', SC: '34206005', INH: '18679011000001101' }[v.abreviatura], activa: true })),
        formas: () => FORMAS.map((nombre, i) => ({ id_forma: i + 1, nombre, codigo_edqm: null })),
        frecuencias: () => DICC.frecuencias.map((f, i) => ({ ...f, tipo_frecuencia: i < 4 ? 'fija' : i === 4 ? 'dosis_unica' : 'segun_necesidad', tomas_dia: TOMAS[i] })),
      }[x[1]]();
      return ok({ tabla: x[1], puede_editar: x[1] === 'medicamentos' && puede('maestros.editar'), filas });
    }
    if (ruta.startsWith('/maestros/medicamentos') && (m === 'POST' || m === 'PUT')) {
      if (!puede('maestros.editar')) return sinPermiso('maestros.editar');
      const e = {};
      if (!String(body.nombre || '').trim()) e.nombre = 'obligatorio';
      if (!/^[A-Z][0-9]{2}[A-Z]{2}[0-9]{2}$/.test(body.codigo_atc || '')) e.codigo_atc = 'formato no válido (nivel 5, p. ej. J01DD04)';
      if (!(body.id_forma >= 1 && body.id_forma <= FORMAS.length)) e.id_forma = 'no existe';
      if (!DICC.vias.some((v) => v.id_via === body.id_via)) e.id_via = 'no existe';
      if (!String(body.unidad_presentacion || '').trim()) e.unidad_presentacion = 'obligatorio';
      if (!(body.coste_unitario >= 0)) e.coste_unitario = 'número ≥ 0';
      if (!(Number.isInteger(body.stock_minimo) && body.stock_minimo >= 0)) e.stock_minimo = 'entero ≥ 0';
      if (body.ajuste_renal && (!body.fg_umbral_ml_min || !body.fg_severidad)) e.fg_umbral_ml_min = 'obligatorio si requiere ajuste renal (con su severidad)';
      if (m === 'POST' && !/^MED[0-9]{3,}$/.test(body.id_medicamento || '')) e.id_medicamento = 'formato no válido';
      if (Object.keys(e).length) return err(400, 'VALIDACION', 'Hay campos no válidos.', e);
      const campos = ['nombre', 'principio_activo', 'codigo_atc', 'id_forma', 'id_via', 'presentacion', 'unidad_presentacion', 'concentracion_mg_ml', 'dosis_mg_kg',
        'dosis_max_toma_mg', 'dosis_max_dia_mg', 'ajuste_renal', 'fg_umbral_ml_min', 'fg_severidad', 'restringido', 'eleva_potasio', 'coste_unitario', 'stock_minimo', 'activo'];
      const datos = Object.fromEntries(campos.map((k) => [k, body[k] ?? null]));
      if (!datos.ajuste_renal) { datos.fg_umbral_ml_min = null; datos.fg_severidad = null; }
      if (m === 'POST') {
        if (MED(body.id_medicamento)) return err(409, 'DUPLICADO', 'Ya existe un medicamento con ese código.');
        const nuevo = { id_medicamento: body.id_medicamento, ...datos, activo: datos.activo !== false };
        MEDS.push(nuevo);
        return ok(nuevo, 201);
      }
      const md = MED(ruta.split('/').pop());
      if (!md) return err(404, 'NO_ENCONTRADO', 'Medicamento inexistente.');
      Object.assign(md, datos, { activo: datos.activo !== false });
      // El nombre nuevo se ve en los lotes; los movimientos ya hechos conservan el nombre y el coste del momento.
      STOCK.filter((s) => s.id_medicamento === md.id_medicamento).forEach((s) => { s.medicamento = md.nombre; s.unidad_presentacion = md.unidad_presentacion; });
      return ok(md);
    }

    // ---- gestión clínica ----
    if (ruta === '/indicadores') return puede('indicadores.consultar') ? ok(indicadores(desde, hasta)) : sinPermiso('indicadores.consultar');
    if (ruta === '/consultas') {
      return ok(PREGUNTAS.filter(([, amb]) => puede(amb === 'economico' ? 'coste.consultar' : 'indicadores.consultar'))
        .map(([codigo, ambito, pregunta]) => ({ codigo, ambito, pregunta })));
    }
    if ((x = ruta.match(/^\/consultas\/([a-z_]+)$/))) {
      const q = PREGUNTAS.find(([c]) => c === x[1]);
      if (!q) return err(404, 'NO_ENCONTRADO', 'Consulta inexistente.');
      if (!puede(q[1] === 'economico' ? 'coste.consultar' : 'indicadores.consultar')) return err(403, 'SIN_PERMISO', 'Tu perfil no permite esta consulta.');
      return ok({ codigo: q[0], pregunta: q[2], columnas: q[3], filas: q[4](desde, hasta) });
    }

    // ---- economía ----
    // Gasto agregado (resumen, consumo, informe): coste.agregado. Detalle (pacientes, episodios, inventario): coste.consultar.
    const opCoste = ruta === '/costes/informe' ? 'coste.informes' : ['/costes/resumen', '/costes/consumo'].includes(ruta) ? 'coste.agregado' : 'coste.consultar';
    if (ruta.startsWith('/costes/') && !puede(opCoste)) return sinPermiso(opCoste);
    if (ruta === '/costes/resumen') {
      const c = consumo(desde, hasta);
      const r = resumenCoste(c);
      return ok({ desde, hasta, total_neto: r.total_neto, antibioticos: r.antibioticos, restringidos: r.restringidos, pacientes: r.pacientes,
        coste_medio_paciente: r.coste_medio_paciente, por_modulo: porClave(c, 'modulo_origen', 'modulo_origen'), por_servicio: porClave(c, 'servicio', 'servicio'),
        por_medicamento: porMedicamento(c) });
    }
    if (ruta === '/costes/pacientes') return ok(porPaciente(consumo(desde, hasta)));
    if ((x = ruta.match(/^\/costes\/pacientes\/([A-Za-z0-9._-]{1,20})$/))) {
      if (!PACBASE(x[1])) return err(404, 'NO_ENCONTRADO', 'Paciente inexistente.');
      const c = consumo(desde, hasta).filter((v) => v.id_paciente === x[1]);
      const detalle = agrupar(c, (v) => `${v.id_episodio}|${v.id_medicamento}`,
        (v) => ({ id_episodio: v.id_episodio, medicamento: v.medicamento, codigo_atc: v.codigo_atc, unidad_presentacion: v.unidad_presentacion, unidades_netas: 0, coste_neto: 0 }),
        (g, v) => { g.unidades_netas += v.uds; g.coste_neto = r2(g.coste_neto + v.neto); }).sort((a, b) => a.id_episodio.localeCompare(b.id_episodio) || b.coste_neto - a.coste_neto);
      return ok({ id_paciente: x[1], total_neto: r2(sumar(c, 'neto')), detalle });
    }
    if (ruta === '/costes/episodios') {
      const c = consumo(desde, hasta);
      return ok(agrupar(c.filter((v) => v.id_episodio), (v) => v.id_episodio, (v) => ({ id_episodio: v.id_episodio, id_paciente: v.id_paciente, meds: new Set(), neto: 0 }),
        (g, v) => { g.meds.add(v.id_medicamento); g.neto += v.neto; })
        .map((g) => { const e = EPI(g.id_episodio) || {};
          return { id_episodio: g.id_episodio, id_paciente: g.id_paciente, modulo_apertura: e.modulo_apertura || null, fecha_inicio: e.fecha_inicio || null,
            fecha_fin: e.fecha_fin || null, medicamentos: g.meds.size, neto: r2(g.neto) }; })
        .sort((a, b) => a.id_paciente.localeCompare(b.id_paciente) || String(a.fecha_inicio).localeCompare(String(b.fecha_inicio))));
    }
    if (ruta === '/costes/inventario') {
      const por = agrupar(STOCK.filter((s) => s.cantidad > 0), (s) => s.id_almacen, (s) => ({ id_almacen: s.id_almacen, nombre: s.almacen, unidades: 0, valor_vigente: 0, valor_caducado: 0 }),
        (g, s) => { const v = s.cantidad * MED(s.id_medicamento).coste_unitario; g.unidades += s.cantidad; if (vigente(s)) g.valor_vigente += v; else g.valor_caducado += v; })
        .map((g) => ({ ...g, valor_vigente: r2(g.valor_vigente), valor_caducado: r2(g.valor_caducado) })).sort((a, b) => a.id_almacen.localeCompare(b.id_almacen));
      return ok({ total_vigente: r2(sumar(por, 'valor_vigente')), total_caducado: r2(sumar(por, 'valor_caducado')), por_almacen: por });
    }
    if (ruta === '/costes/consumo') {
      const semanas = Math.min(52, Math.max(1, Number(qp('semanas') || 8)));
      const hastaD = new Date((qp('hasta') || window.FARM_DEMO_FECHA) + 'T12:00:00');
      if (isNaN(hastaD)) return err(400, 'VALIDACION', 'Parámetros no válidos.', { hasta: 'fecha AAAA-MM-DD' });
      const lunes = new Date(hastaD); lunes.setDate(hastaD.getDate() - ((hastaD.getDay() + 6) % 7));
      const lista = Array.from({ length: semanas }, (_, i) => { const d = new Date(lunes); d.setDate(lunes.getDate() - 7 * (semanas - 1 - i)); return d.toLocaleDateString('sv-SE'); });
      const fin = new Date(lunes); fin.setDate(lunes.getDate() + 6);
      const d0 = lista[0], d1 = fin.toLocaleDateString('sv-SE');
      const c = consumo(d0, d1);
      const semanaDe = (f) => { const d = new Date(dia(f) + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toLocaleDateString('sv-SE'); };
      const semanal = lista.map((s) => ({ semana: s, neto: r2(sumar(c.filter((v) => semanaDe(v.fecha) === s), 'neto')) }));
      const dias = semanas * 7;
      const meds = porMedicamento(c).map((md) => { const stock = stockTotal(md.id_medicamento);
        return { ...md, stock, cobertura_dias: md.unidades > 0 ? Math.floor(stock / (md.unidades / dias)) : null }; });
      const ps = PRESC.filter((p) => enPeriodo(p.fecha_prescripcion, d0, d1));
      const al = todasAlertas().filter((a) => enPeriodo(a.fecha_generada, d0, d1));
      return ok({ desde: d0, hasta: d1, semanas, coste_total: r2(sumar(c, 'neto')), prescripciones: ps.length,
        bloqueadas: new Set(al.filter((a) => a.severidad === 'bloqueo').map((a) => a.id_prescripcion)).size, forzadas: al.filter((a) => a.estado === 'forzada').length,
        semanal, por_medicamento: meds });
    }
    if (ruta === '/costes/informe') {
      const mes = qp('mes') || window.FARM_DEMO_MES_INICIAL;
      if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(mes)) return err(400, 'VALIDACION', 'Parámetros no válidos.', { mes: 'formato AAAA-MM' });
      const inf = informe(mes);
      return ok(puede('coste.consultar') ? inf : { ...inf, por_paciente: null });   // Gestión clínica: sin desglose por paciente
    }

    if (m !== 'GET') return err(405, 'METODO', `La API no admite ${m} ${ruta}.`);
    return err(404, 'NO_ENCONTRADO', `Ruta inexistente: ${ruta}.`);
  }
})();
