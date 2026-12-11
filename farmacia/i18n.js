'use strict';
/*
 * Idioma de la web: Català · Español · English.
 * - La aplicación se escribe en castellano; este fichero traduce lo que se ve en pantalla
 *   (textos, placeholder, aria-label y title) con un diccionario castellano → {ca, en}.
 * - Un MutationObserver traduce también lo que app.js pinta después; el texto original se guarda
 *   para poder volver a cambiar de idioma sin recargar.
 * - Solo se traduce la interfaz: nombres de medicamentos, pacientes y mensajes que envía el servidor
 *   se muestran tal como vienen.
 * - La elección se recuerda en este navegador (localStorage, si está disponible).
 */
(() => {
  const IDIOMAS = [['ca', 'Català'], ['es', 'Español'], ['en', 'English']];
  const CLAVE = 'farm_idioma';

  // castellano: [català, english]
  const D = {
    // marco, menú y login
    'Farmacia': ['Farmàcia', 'Pharmacy'],
    'Hospital Les Corts': ['Hospital Les Corts', 'Hospital Les Corts'],
    'Farmacia · Hospital Les Corts': ['Farmàcia · Hospital Les Corts', 'Pharmacy · Hospital Les Corts'],
    'Hospital Les Corts · Servicio de Farmacia': ['Hospital Les Corts · Servei de Farmàcia', 'Hospital Les Corts · Pharmacy Service'],
    'DEMO sin servidor · datos sintéticos · los cambios se guardan en este navegador': ['DEMO sense servidor · dades sintètiques · els canvis es desen en aquest navegador', 'DEMO without server · synthetic data · changes are saved in this browser'],
    'Reiniciar datos de la demo': ['Reinicia les dades de la demo', 'Reset demo data'],
    'Descargar PDF': ['Descarrega PDF', 'Download PDF'], 'Imprimir': ['Imprimeix', 'Print'],
    'Devolver': ['Retorna', 'Return'], 'Registrar devolución': ['Registra la devolució', 'Record return'], 'Cantidad devuelta': ['Quantitat retornada', 'Quantity returned'],
    'Motivo': ['Motiu', 'Reason'], 'Dosis no administradas tras la suspensión…': ['Dosis no administrades després de la suspensió…', 'Doses not given after suspension…'],
    'Datos sintéticos': ['Dades sintètiques', 'Synthetic data'], 'Periodo: ': ['Període: ', 'Period: '],
    'Alertas por tipo, severidad y estado': ['Alertes per tipus, gravetat i estat', 'Alerts by type, severity and status'],
    'Cola de validación de todas las procedencias (A, D, E). Un bloqueo solo se salta con confirmación consciente y justificación.': ['Cua de validació de totes les procedències (A, D, E). Un bloqueig només se salta amb confirmació conscient i justificació.', 'Validation queue from all sources (A, D, E). A block can only be overridden with explicit confirmation and justification.'],
    'Peso medido (lo aporta Urgencias).': ['Pes mesurat (l’aporta Urgències).', 'Measured weight (provided by the ER).'],
    'Todos los medicamentos': ['Tots els medicaments', 'All medicines'], 'Todos los almacenes': ['Tots els magatzems', 'All stores'],
    'Gasto por paciente': ['Despesa per pacient', 'Spending by patient'],
    'Sesión': ['Sessió', 'Session'], 'Cambiar de perfil': ['Canvia de perfil', 'Switch profile'], 'en uso': ['en ús', 'in use'],
    'Acceso sin contraseña activado temporalmente: cualquiera que abra esta dirección entra directamente.': ['Accés sense contrasenya activat temporalment: qualsevol que obri aquesta adreça hi entra directament.', 'Password-free access temporarily enabled: anyone who opens this address gets straight in.'],
    'Elige con qué perfil quieres trabajar. No hace falta otra contraseña; lo que hagas queda registrado con el usuario de ese perfil.': ['Tria amb quin perfil vols treballar. No cal cap altra contrasenya; el que facis queda registrat amb l\'usuari d\'aquest perfil.', 'Choose which profile to work with. No other password is needed; what you do is recorded under that profile\'s user.'],
    'Elige con qué perfil quieres trabajar. No hace falta otra contraseña; lo que hagas queda registrado con tu usuario.': ['Tria amb quin perfil vols treballar. No cal cap altra contrasenya; el que facis queda registrat amb el teu usuari.', 'Choose which profile to work with. No other password is needed; what you do is recorded under your user.'],
    'Dispensación, reposición, stock por lote, devoluciones e historial de movimientos.': ['Dispensació, reposició, estoc per lot, devolucions i historial de moviments.', 'Dispensing, restocking, stock by batch, returns and movement history.'],
    'Validación de prescripciones, alertas y bloqueos, dosis, alergias y accesos del portal.': ['Validació de prescripcions, alertes i bloquejos, dosi, al·lèrgies i accessos del portal.', 'Prescription validation, alerts and blocks, dosing, allergies and portal access.'],
    'Indicadores de actividad y calidad, consultas y resultados (sin editar).': ['Indicadors d’activitat i qualitat, consultes i resultats (sense editar).', 'Activity and quality indicators, queries and results (read only).'],
    'Gasto farmacéutico, consumo, costes por paciente y episodio, inventario e informes.': ['Despesa farmacèutica, consum, costos per pacient i episodi, inventari i informes.', 'Pharmaceutical spending, consumption, costs per patient and episode, inventory and reports.'],
    'Accesos del portal': ['Accessos del portal', 'Portal access'], 'Acceso al portal': ['Accés al portal', 'Portal access'],
    'Usuario, contraseña y PIN para que el paciente consulte su medicación en el portal y por teléfono.': ['Usuari, contrasenya i PIN perquè el pacient consulti la seva medicació al portal i per telèfon.', 'Username, password and PIN so the patient can check their medication on the portal and by phone.'],
    'Dar acceso a un paciente': ['Donar accés a un pacient', 'Give a patient access'], 'Dar acceso': ['Dona accés', 'Give access'],
    'Nombre, DNI, nº de historia o id del paciente': ['Nom, DNI, núm. d’història o id del pacient', 'Name, ID, record no. or patient id'],
    'La contraseña y el PIN se generan al azar y solo se muestran una vez. En la base de datos solo se guarda su huella (hash).': ['La contrasenya i el PIN es generen a l’atzar i només es mostren una vegada. A la base de dades només se’n guarda l’empremta (hash).', 'The password and PIN are generated at random and shown only once. Only their fingerprint (hash) is stored in the database.'],
    'Pacientes con acceso': ['Pacients amb accés', 'Patients with access'], 'Ningún paciente tiene todavía acceso al portal.': ['Cap pacient no té encara accés al portal.', 'No patient has portal access yet.'],
    'Último acceso': ['Últim accés', 'Last sign-in'], 'Dado por': ['Donat per', 'Given by'], 'nunca': ['mai', 'never'], 'bloqueado': ['bloquejat', 'locked'], 'activo': ['actiu', 'active'],
    'Restablecer': ['Restableix', 'Reset'], 'Quitar': ['Treu', 'Remove'], 'Quitar acceso': ['Treu l’accés', 'Remove access'], 'ya tiene acceso': ['ja té accés', 'already has access'],
    'Acceso al portal creado': ['Accés al portal creat', 'Portal access created'], 'Contraseña y PIN nuevos': ['Contrasenya i PIN nous', 'New password and PIN'],
    'Generar contraseña y PIN nuevos': ['Genera contrasenya i PIN nous', 'Generate new password and PIN'], 'Ya lo he entregado': ['Ja l’he lliurat', 'I have handed it over'],
    'PIN (teléfono)': ['PIN (telèfon)', 'PIN (phone)'], 'Copiar': ['Copia', 'Copy'], 'Copiado': ['Copiat', 'Copied'],
    'Entrégaselo al paciente ahora. No se puede volver a ver: si lo pierde, usa «Restablecer» y se generan otros.': ['Lliura-ho al pacient ara. No es pot tornar a veure: si el perd, fes servir «Restableix» i se’n generen uns altres.', 'Give it to the patient now. It cannot be shown again: if lost, use «Reset» to generate new ones.'],
    'La contraseña y el PIN actuales dejarán de funcionar y se desbloquea el acceso. El usuario no cambia.': ['La contrasenya i el PIN actuals deixaran de funcionar i es desbloqueja l’accés. L’usuari no canvia.', 'The current password and PIN will stop working and access is unlocked. The username stays the same.'],
    'El navegador no deja copiar: apúntalo a mano.': ['El navegador no deixa copiar: apunta-ho a mà.', 'The browser does not allow copying: write it down.'],
    'Cerrar sesión': ['Tanca la sessió', 'Sign out'],
    'Cambiar a modo claro': ['Canvia al mode clar', 'Switch to light mode'], 'Cambiar a modo oscuro': ['Canvia al mode fosc', 'Switch to dark mode'],
    'Plegar el menú': ['Plega el menú', 'Collapse menu'], 'Desplegar el menú': ['Desplega el menú', 'Expand menu'], 'en uso': ['en ús', 'in use'],
    'Cerrar menú': ['Tanca el menú', 'Close menu'],
    'Abrir menú': ['Obre el menú', 'Open menu'],
    'Menú principal': ['Menú principal', 'Main menu'],
    'Cerrar': ['Tanca', 'Close'],
    'Accede con tu usuario': ['Accedeix amb el teu usuari', 'Sign in with your user'],
    'Demo del módulo de farmacia': ['Demo del mòdul de farmàcia', 'Pharmacy module demo'],
    'En la demo del portfolio este teléfono está desactivado.': ['A la demo del portfoli aquest telèfon està desactivat.', 'This phone line is disabled in the portfolio demo.'],
    'Personal de Farmacia': ['Personal de Farmàcia', 'Pharmacy staff'],
    'Soy paciente': ['Soc pacient', 'I am a patient'],
    'Entra una vez con tu usuario y contraseña de trabajador; dentro podrás cambiar entre los 4 perfiles (técnico, farmacéutico, gestión clínica y administración económica) sin volver a escribirla.': ['Entra una vegada amb el teu usuari i contrasenya de treballador; a dins podràs canviar entre els 4 perfils (tècnic, farmacèutic, gestió clínica i administració econòmica) sense tornar a escriure-la.', 'Sign in once with your staff username and password; inside you can switch between the 4 profiles (technician, pharmacist, clinical management and financial administration) without typing it again.'],
    'Técnico, farmacéutico, gestión clínica o administración económica.': ['Tècnic, farmacèutic, gestió clínica o administració econòmica.', 'Technician, pharmacist, clinical management or financial administration.'],
    'Consulta tu medicación, tus alergias y tus dispensaciones con el usuario que te ha dado el hospital.': ['Consulta la teva medicació, les teves al·lèrgies i les dispensacions amb l’usuari que t’ha donat l’hospital.', 'Check your medication, allergies and dispensations with the user the hospital gave you.'],
    'Usuario': ['Usuari', 'Username'],
    'Contraseña': ['Contrasenya', 'Password'],
    'Entrar': ['Entra', 'Sign in'],
    'Consulta tu medicación, tus alergias y tus dispensaciones.': ['Consulta la teva medicació, les teves al·lèrgies i les teves dispensacions.', 'See your medication, your allergies and your dispensing history.'],
    'Técnico, farmacéutico, gestión clínica o administración económica. Entra y elige el perfil.': ['Tècnic, farmacèutic, gestió clínica o administració econòmica. Entra i tria el perfil.', 'Technician, pharmacist, clinical management or financial administration. Sign in and choose the profile.'],
    'Indica usuario y contraseña.': ['Indica usuari i contrasenya.', 'Enter username and password.'],
    'Usuario o contraseña incorrectos.': ['Usuari o contrasenya incorrectes.', 'Wrong username or password.'],
    'Si eres personal de Farmacia, usa la pestaña «Personal de Farmacia».': ['Si ets personal de Farmàcia, fes servir la pestanya «Personal de Farmàcia».', 'If you are pharmacy staff, use the «Pharmacy staff» tab.'],
    'Si eres paciente, usa la pestaña «Soy paciente».': ['Si ets pacient, fes servir la pestanya «Soc pacient».', 'If you are a patient, use the «I am a patient» tab.'],
    'Mostrar contraseña':['Mostra la contrasenya', 'Show password'],
    'Ocultar contraseña': ['Amaga la contrasenya', 'Hide password'],
    'Idioma': ['Idioma', 'Language'],
    'Cargando…': ['Carregant…', 'Loading…'],
    'Técnico de Farmacia': ['Tècnic de Farmàcia', 'Pharmacy technician'],
    'Farmacéutico': ['Farmacèutic', 'Pharmacist'],
    'Gestión clínica': ['Gestió clínica', 'Clinical management'],
    'Administración económica': ['Administració econòmica', 'Financial administration'],
    'Paciente': ['Pacient', 'Patient'],
    'Mi salud': ['La meva salut', 'My health'],
    'Mi historial': ['El meu historial', 'My record'],
    'Buscar paciente': ['Cerca pacient', 'Find patient'],
    'Ficha farmacológica': ['Fitxa farmacològica', 'Medication profile'],
    'Resultados (lab e imagen)': ['Resultats (lab i imatge)', 'Results (lab and imaging)'],
    'Historial y trazabilidad': ['Historial i traçabilitat', 'History and traceability'],
    'Validación clínica': ['Validació clínica', 'Clinical validation'],
    'Prescripciones': ['Prescripcions', 'Prescriptions'],
    'Nueva prescripción': ['Nova prescripció', 'New prescription'],
    'Entrar y elegir perfil': ['Entra i tria el perfil', 'Enter and choose a profile'],
    'Técnico, farmacéutico, gestión clínica o administración económica. Entra y elige el perfil; no hace falta contraseña.': ['Tècnic, farmacèutic, gestió clínica o administració econòmica. Entra i tria el perfil; no cal contrasenya.', 'Technician, pharmacist, clinical management or finance. Enter and choose a profile; no password needed.'],
    // portal del paciente: calendario, recompensas y citas
    'Mi calendario': ['El meu calendari', 'My calendar'], 'Mis recompensas': ['Les meves recompenses', 'My rewards'], 'Pedir cita': ['Demana cita', 'Book an appointment'],
    'Citas de la Farmacia': ['Cites de la Farmàcia', 'Pharmacy appointments'],
    'Mi calendario de medicación': ['El meu calendari de medicació', 'My medication calendar'],
    'Cuándo tomar cada medicación. Marca cada toma cuando la hagas y ganarás puntos.': ['Quan has de prendre cada medicació. Marca cada presa quan la facis i guanyaràs punts.', 'When to take each medicine. Tick each dose when you take it and earn points.'],
    'Hoy': ['Avui', 'Today'], 'Mañana': ['Demà', 'Tomorrow'], 'Marcar': ['Marca', 'Tick'], 'Hecha': ['Feta', 'Done'], 'a tiempo': ['a temps', 'on time'],
    'No tienes tomas programadas estos días.': ['No tens preses programades aquests dies.', 'You have no doses scheduled for these days.'],
    'Marca tus tomas para empezar una racha': ['Marca les teves preses per començar una ratxa', 'Tick your doses to start a streak'],
    'Además, según necesidad:': ['A més, segons necessitat:', 'Also, as needed:'],
    'Tómalas solo si lo necesitas, según te indicaron.': ['Pren-les només si ho necessites, tal com et van indicar.', 'Take them only if you need them, as instructed.'],
    'Ganas puntos cada vez que marcas una toma de tu medicación. Hacerlas a tiempo da más.': ['Guanyes punts cada vegada que marques una presa de la teva medicació. Fer-les a temps en dona més.', 'You earn points every time you tick a dose. Taking it on time earns more.'],
    'Puntos': ['Punts', 'Points'], 'Días de racha': ['Dies de ratxa', 'Streak days'], 'Tomas a tiempo': ['Preses a temps', 'Doses on time'], 'Insignias': ['Insígnies', 'Badges'],
    'Aún no tienes insignias. Marca tus tomas en «Mi calendario» para conseguirlas.': ['Encara no tens insígnies. Marca les preses a «El meu calendari» per aconseguir-les.', 'No badges yet. Tick your doses in «My calendar» to earn them.'],
    'Primeros pasos': ['Primers passos', 'First steps'], 'Constante': ['Constant', 'Steady'], 'Comprometido': ['Compromès', 'Committed'], 'Experto en tu salud': ['Expert en la teva salut', 'Health expert'],
    'Primera toma': ['Primera presa', 'First dose'], '10 tomas a tiempo': ['10 preses a temps', '10 doses on time'], 'Nivel Comprometido': ['Nivell Compromès', 'Committed level'],
    'Pedir cita con la Farmacia': ['Demana cita amb la Farmàcia', 'Book a pharmacy appointment'],
    'Reserva una franja de 30 minutos, de lunes a viernes de 9:00 a 17:00.': ['Reserva una franja de 30 minuts, de dilluns a divendres de 9:00 a 17:00.', 'Book a 30-minute slot, Monday to Friday, 9:00 to 17:00.'],
    'Mis citas': ['Les meves cites', 'My appointments'], 'Reservar': ['Reserva', 'Book'], 'Día': ['Dia', 'Day'], 'Elige una hora libre:': ['Tria una hora lliure:', 'Pick a free time:'],
    'No tienes ninguna cita.': ['No tens cap cita.', 'You have no appointments.'], 'reservada': ['reservada', 'booked'], 'atendida': ['atesa', 'attended'],
    'La Farmacia no atiende ese día (solo de lunes a viernes).': ['La Farmàcia no atén aquest dia (només de dilluns a divendres).', 'The pharmacy is closed that day (Monday to Friday only).'],
    'No quedan franjas libres ese día. Prueba otro.': ['No queden franges lliures aquest dia. Prova’n un altre.', 'No free slots that day. Try another.'],
    'Cita reservada': ['Cita reservada', 'Appointment booked'], 'Cita cancelada': ['Cita cancel·lada', 'Appointment cancelled'],
    'Agenda de citas de los pacientes (franjas de 30 min).': ['Agenda de cites dels pacients (franges de 30 min).', 'Patient appointment schedule (30-min slots).'],
    'Hora': ['Hora', 'Time'], 'Atendida': ['Atesa', 'Attended'], 'Marcada como atendida': ['Marcada com a atesa', 'Marked as attended'], 'No hay citas ese día.': ['No hi ha cites aquest dia.', 'No appointments that day.'],
    'Crear una prescripción a mano para probar el circuito: validar y dispensar.': ['Crea una prescripció a mà per provar el circuit: validar i dispensar.', 'Create a prescription by hand to test the flow: validate and dispense.'],
    'Crear prescripción': ['Crea la prescripció', 'Create prescription'],
    'En un hospital la prescripción la genera la planta o Urgencias y Farmacia la valida. Esta pantalla sirve para crear una a mano y poder probar el circuito (validar → dispensar) sin esperar a otro módulo.': ['En un hospital la prescripció la genera la planta o Urgències i Farmàcia la valida. Aquesta pantalla serveix per crear-ne una a mà i poder provar el circuit (validar → dispensar) sense esperar un altre mòdul.', 'In a hospital the prescription is generated on the ward or in the ER and Pharmacy validates it. This screen lets you create one by hand to test the flow (validate → dispense) without waiting for another module.'],
    'Episodio': ['Episodi', 'Episode'], 'Procedencia': ['Procedència', 'Source'], 'Unidad de dosis': ['Unitat de dosi', 'Dose unit'], 'Días': ['Dies', 'Days'],
    'Id del paciente (botones de los casos en «Buscar paciente»).': ['Id del pacient (botons dels casos a «Cerca pacient»).', 'Patient id (case buttons in «Find patient»).'],
    'El episodio de Urgencias; si está caído, pon un identificador de prueba.': ['L’episodi d’Urgències; si està caigut, posa un identificador de prova.', 'The ER episode; if it is down, use a test identifier.'],
    'Alertas': ['Alertes', 'Alerts'],
    'Verificar dosis': ['Verifica la dosi', 'Check dose'],
    'Registrar alergia': ['Registra al·lèrgia', 'Record allergy'],
    'Operaciones': ['Operacions', 'Operations'],
    'Inicio': ['Inici', 'Home'],
    'Dispensación': ['Dispensació', 'Dispensing'],
    'Pedidos de quirófano': ['Comandes de quiròfan', 'Operating room orders'], 'Ver también los atendidos': ['Veure també els atesos', 'Also show handled ones'],
    'Dispensar': ['Dispensar', 'Dispense'], 'Rechazar': ['Rebutjar', 'Reject'], 'Pedido': ['Comanda', 'Order'], 'Pedido por': ['Demanat per', 'Requested by'],
    'Stock (ALM-CEN)': ['Estoc (ALM-CEN)', 'Stock (ALM-CEN)'], 'Dispensada por Farmacia': ['Dispensada per Farmàcia', 'Dispensed by Pharmacy'],
    'Rechazada por Farmacia': ['Rebutjada per Farmàcia', 'Rejected by Pharmacy'], 'Recibida en quirófano': ['Rebuda a quiròfan', 'Received in OR'],
    'No hay pedidos de quirófano pendientes.': ['No hi ha comandes de quiròfan pendents.', 'No pending operating room orders.'],
    'Cirugía no ha hecho pedidos.': ['Cirurgia no ha fet comandes.', 'Surgery has not placed any orders.'],
    'Reposición del botiquín de quirófano que pide Cirugía. Sin paciente: se dispensa por lotes (primero el que caduca antes) con destino «Quirófano».': ['Reposició de la farmaciola de quiròfan que demana Cirurgia. Sense pacient: es dispensa per lots (primer el que caduca abans) amb destinació «Quiròfan».', 'Operating room kit restocking requested by Surgery. No patient: dispensed by batch (earliest expiry first) to «Operating room».'],
    'Reposición': ['Reposició', 'Restocking'],
    'Stock y catálogo': ['Estoc i catàleg', 'Stock and catalogue'],
    'Stock por lote': ['Estoc per lot', 'Stock by batch'],
    'Calidad': ['Qualitat', 'Quality'],
    'Indicadores': ['Indicadors', 'Indicators'],
    'Economía': ['Economia', 'Finance'],
    'Gasto farmacéutico': ['Despesa farmacèutica', 'Pharmaceutical spending'],
    'Consumo y rotación': ['Consum i rotació', 'Consumption and turnover'],
    'Coste por paciente': ['Cost per pacient', 'Cost per patient'],
    'Coste por episodio': ['Cost per episodi', 'Cost per episode'],
    'Valor del inventario': ['Valor de l’inventari', 'Inventory value'],
    'Informes de gasto': ['Informes de despesa', 'Spending reports'],
    'Catálogo': ['Catàleg', 'Catalogue'],
    'Datos maestros': ['Dades mestres', 'Master data'],
    'Administrar tablas maestras': ['Administrar taules mestres', 'Manage master tables'],
    'Análisis': ['Anàlisi', 'Analysis'],
    'Consultas': ['Consultes', 'Queries'],

    // botones y acciones
    'Aplicar': ['Aplica', 'Apply'], 'Actualizar': ['Actualitza', 'Refresh'], 'Buscar': ['Cerca', 'Search'],
    'Validar': ['Valida', 'Validate'], 'Suspender': ['Suspèn', 'Suspend'], 'Cancelar': ['Cancel·la', 'Cancel'],
    'Confirmar': ['Confirma', 'Confirm'], 'Guardar': ['Desa', 'Save'], 'Seleccionar': ['Selecciona', 'Select'],
    'Cambiar': ['Canvia', 'Change'], 'Detalle': ['Detall', 'Details'], 'Baja': ['Baixa', 'Write-off'],
    'Registrar baja': ['Registra la baixa', 'Record write-off'], 'Calcular dosis': ['Calcula la dosi', 'Calculate dose'],
    'Calcular y comprobar': ['Calcula i comprova', 'Calculate and check'], 'Cancelar / suspender': ['Cancel·la / suspèn', 'Cancel / suspend'],
    'Confirmar dispensación (FEFO)': ['Confirma la dispensació (FEFO)', 'Confirm dispensing (FEFO)'],
    'Descargar CSV': ['Descarrega CSV', 'Download CSV'], 'Generar informe': ['Genera l’informe', 'Generate report'],
    'Imprimir / guardar PDF': ['Imprimeix / desa PDF', 'Print / save PDF'], 'Nuevo medicamento': ['Nou medicament', 'New medicine'],
    'Forzar bloqueo': ['Força el bloqueig', 'Override block'], 'Saltar un bloqueo': ['Saltar un bloqueig', 'Override a block'],
    'Ir a dispensación': ['Ves a dispensació', 'Go to dispensing'], 'Registrar reposición': ['Registra reposició', 'Record restocking'],
    'Quitar paciente seleccionado': ['Treu el pacient seleccionat', 'Clear selected patient'],
    'Medicamento creado': ['Medicament creat', 'Medicine created'], 'Medicamento actualizado': ['Medicament actualitzat', 'Medicine updated'],
    'Periodo aplicado: vuelve a lanzar la pregunta': ['Període aplicat: torna a llançar la pregunta', 'Period applied: run the question again'],

    // columnas y campos
    'Medicamento': ['Medicament', 'Medicine'], 'Medicamentos': ['Medicaments', 'Medicines'], 'Almacén': ['Magatzem', 'Store'],
    'Lote': ['Lot', 'Batch'], 'Caducidad': ['Caducitat', 'Expiry'], 'Caduca': ['Caduca', 'Expires'], 'Cantidad': ['Quantitat', 'Quantity'],
    'Uds': ['Uts', 'Units'], 'Unidades': ['Unitats', 'Units'], 'Unidad': ['Unitat', 'Unit'], 'Fecha': ['Data', 'Date'],
    'Tipo': ['Tipus', 'Type'], 'Estado': ['Estat', 'Status'], 'Mensaje': ['Missatge', 'Message'], 'Aviso': ['Avís', 'Warning'],
    'Severidad': ['Gravetat', 'Severity'], 'Prescripción': ['Prescripció', 'Prescription'], 'Generada': ['Generada', 'Generated'],
    'Generado': ['Generat', 'Generated'], 'Destino': ['Destinació', 'Destination'], 'Coste': ['Cost', 'Cost'], 'Nivel': ['Nivell', 'Level'],
    'Marcas': ['Marques', 'Flags'], 'Vía': ['Via', 'Route'], 'Vías': ['Vies', 'Routes'], 'Formas': ['Formes', 'Forms'], 'Forma': ['Forma', 'Form'],
    'Frecuencia': ['Freqüència', 'Frequency'], 'Frecuencias': ['Freqüències', 'Frequencies'], 'Dosis': ['Dosi', 'Dose'],
    'Episodio': ['Episodi', 'Episode'], 'Episodios': ['Episodis', 'Episodes'], 'Servicio': ['Servei', 'Department'],
    'Pacientes': ['Pacients', 'Patients'], 'Nacimiento': ['Naixement', 'Date of birth'], 'Edad': ['Edat', 'Age'],
    'Hombre': ['Home', 'Male'], 'Mujer': ['Dona', 'Female'], 'edad desconocida': ['edat desconeguda', 'age unknown'],
    'Nombre': ['Nom', 'Name'], 'Nombre y apellidos': ['Nom i cognoms', 'Full name'], 'DNI / documento': ['DNI / document', 'ID / document'],
    'Nº historia clínica': ['Núm. història clínica', 'Medical record no.'], 'Nº de ingreso': ['Núm. d’ingrés', 'Admission no.'],
    'Nº ingreso': ['Núm. ingrés', 'Admission no.'], 'Buscar en todo': ['Cerca a tot arreu', 'Search everything'],
    'Código': ['Codi', 'Code'], 'Código (MED…)': ['Codi (MED…)', 'Code (MED…)'], 'Código ATC (nivel 5)': ['Codi ATC (nivell 5)', 'ATC code (level 5)'],
    'Principio activo': ['Principi actiu', 'Active ingredient'], 'Presentación': ['Presentació', 'Presentation'],
    'Unidad de presentación': ['Unitat de presentació', 'Presentation unit'], 'Concentración (mg/mL)': ['Concentració (mg/mL)', 'Concentration (mg/mL)'],
    'Dosis (mg/kg)': ['Dosi (mg/kg)', 'Dose (mg/kg)'], 'Máx. por toma (mg)': ['Màx. per presa (mg)', 'Max per dose (mg)'],
    'Máx. por día (mg)': ['Màx. per dia (mg)', 'Max per day (mg)'], 'Coste unitario (€)': ['Cost unitari (€)', 'Unit cost (€)'],
    'Stock mínimo': ['Estoc mínim', 'Minimum stock'], 'Umbral FG (mL/min)': ['Llindar FG (mL/min)', 'eGFR threshold (mL/min)'],
    'Severidad renal': ['Gravetat renal', 'Renal severity'], 'Requiere ajuste renal': ['Requereix ajust renal', 'Requires renal adjustment'],
    'Uso restringido': ['Ús restringit', 'Restricted use'], 'Eleva el potasio': ['Eleva el potassi', 'Raises potassium'],
    'Peso (kg)': ['Pes (kg)', 'Weight (kg)'], 'Dosis prescrita (mg, opcional)': ['Dosi prescrita (mg, opcional)', 'Prescribed dose (mg, optional)'],
    'Paciente (para el FG de C)': ['Pacient (per al FG de C)', 'Patient (for eGFR from C)'], 'Paciente (PAC-…)': ['Pacient (PAC-…)', 'Patient (PAC-…)'],
    'Grupo ATC': ['Grup ATC', 'ATC group'], 'Grupo': ['Grup', 'Group'], 'Descripción': ['Descripció', 'Description'],
    'Criticidad': ['Criticitat', 'Criticality'], 'Verificación': ['Verificació', 'Verification'], 'Reacción': ['Reacció', 'Reaction'],
    'Fecha de inicio': ['Data d’inici', 'Start date'], 'SNOMED CT de la reacción': ['SNOMED CT de la reacció', 'Reaction SNOMED CT'],
    'Alergia': ['Al·lèrgia', 'Allergy'], 'Intolerancia': ['Intolerància', 'Intolerance'], 'Confirmada': ['Confirmada', 'Confirmed'],
    'No confirmada': ['No confirmada', 'Unconfirmed'], 'Alta (bloquea)': ['Alta (bloqueja)', 'High (blocks)'],
    'No evaluable (bloquea)': ['No avaluable (bloqueja)', 'Not assessable (blocks)'], 'Baja (aviso)': ['Baixa (avís)', 'Low (warning)'],
    'Anafilaxia': ['Anafilaxi', 'Anaphylaxis'], 'Penicilinas': ['Penicil·lines', 'Penicillins'],
    'Referencia / albarán (opcional)': ['Referència / albarà (opcional)', 'Reference / delivery note (optional)'],
    'Destino (Quirófano, Urgencias…)': ['Destinació (Quiròfan, Urgències…)', 'Destination (Theatre, ER…)'],
    'Motivo (intervención farmacéutica)': ['Motiu (intervenció farmacèutica)', 'Reason (pharmacist intervention)'],
    'Justificación (quedará registrada con tu usuario y la hora)': ['Justificació (quedarà registrada amb el teu usuari i l’hora)', 'Justification (recorded with your user and time)'],
    'Confirmo conscientemente que salto este bloqueo y asumo la decisión clínica.': ['Confirmo conscientment que salto aquest bloqueig i assumeixo la decisió clínica.', 'I knowingly confirm that I override this block and take the clinical decision.'],
    'Motivo clínico por el que el beneficio supera el riesgo, alternativas valoradas, medidas tomadas…': ['Motiu clínic pel qual el benefici supera el risc, alternatives valorades, mesures preses…', 'Clinical reason why benefit outweighs risk, alternatives considered, measures taken…'],
    'Parámetro': ['Paràmetre', 'Parameter'], 'Resultado': ['Resultat', 'Result'], 'Referencia': ['Referència', 'Reference'],
    'Usuario ': ['Usuari ', 'User '], 'Desde': ['Des de', 'From'], 'Hasta': ['Fins a', 'To'], 'Periodo': ['Període', 'Period'],
    'Mes': ['Mes', 'Month'], 'Semanas': ['Setmanes', 'Weeks'], 'semanas': ['setmanes', 'weeks'], 'Movimiento': ['Moviment', 'Movement'],
    'Existencias': ['Existències', 'Stock on hand'], 'Stock': ['Estoc', 'Stock'], 'Stock (central / total)': ['Estoc (central / total)', 'Stock (central / total)'],
    'Cobertura': ['Cobertura', 'Coverage'], 'Neto': ['Net', 'Net'], 'Coste neto': ['Cost net', 'Net cost'], 'Unidades netas': ['Unitats netes', 'Net units'],
    'Gasto neto': ['Despesa neta', 'Net spending'], 'Dispensado': ['Dispensat', 'Dispensed'], 'Devuelto': ['Retornat', 'Returned'],
    'Abierto en': ['Obert a', 'Opened at'], 'Fin': ['Fi', 'End'], 'Alta': ['Alta', 'Discharge'], 'Vigente': ['Vigent', 'Current'],
    'Caducado': ['Caducat', 'Expired'], 'Nombre ': ['Nom ', 'Name '], 'Módulo': ['Mòdul', 'Module'], 'Resumen': ['Resum', 'Summary'],
    'Euros': ['Euros', 'Euros'], 'Pauta': ['Pauta', 'Regimen'], 'Entregas': ['Lliuraments', 'Deliveries'], 'Prescrito': ['Prescrit', 'Prescribed'],
    'Validado': ['Validat', 'Validated'], 'Id': ['Id', 'Id'], 'Comprobaciones': ['Comprovacions', 'Checks'],
    'Solo con existencias': ['Només amb existències', 'Only with stock'], 'Solo el paciente seleccionado': ['Només el pacient seleccionat', 'Only the selected patient'],
    'Solo el paciente seleccionado (elige uno en Pacientes)': ['Només el pacient seleccionat (tria’n un a Pacients)', 'Only the selected patient (pick one in Patients)'],
    'Todos los tipos': ['Tots els tipus', 'All types'], 'Todos los movimientos': ['Tots els moviments', 'All movements'],
    'Dispensaciones': ['Dispensacions', 'Dispensations'], 'Devoluciones': ['Devolucions', 'Returns'], 'Entradas': ['Entrades', 'Receipts'],
    'Bajas': ['Baixes', 'Write-offs'], 'Activas': ['Actives', 'Active'], 'Resueltas': ['Resoltes', 'Resolved'],
    'Forzadas (ignoradas con justificación)': ['Forçades (ignorades amb justificació)', 'Overridden (with justification)'],
    'Por almacén': ['Per magatzem', 'By store'], 'Mes ': ['Mes ', 'Month '],

    // estados y etiquetas
    'pendiente': ['pendent', 'pending'], 'validada': ['validada', 'validated'], 'bloqueada': ['bloquejada', 'blocked'],
    'dispensada': ['dispensada', 'dispensed'], 'suspendida': ['suspesa', 'suspended'], 'cancelada': ['cancel·lada', 'cancelled'],
    'bloqueo': ['bloqueig', 'block'], 'aviso': ['avís', 'warning'], 'activa': ['activa', 'active'], 'forzada': ['forçada', 'overridden'],
    'resuelta': ['resolta', 'resolved'], 'caducado': ['caducat', 'expired'], 'caduca pronto': ['caduca aviat', 'expires soon'],
    'vigente': ['vigent', 'current'], 'restringido': ['restringit', 'restricted'], 'restr.': ['restr.', 'restr.'],
    'ajuste renal': ['ajust renal', 'renal adj.'], 'en curso': ['en curs', 'ongoing'], 'sin episodio': ['sense episodi', 'no episode'],
    'ingresado': ['ingressat', 'admitted'], 'urgencias': ['urgències', 'emergency'], 'alta': ['alta', 'discharged'],
    'riesgo bajo': ['risc baix', 'low risk'], 'riesgo alto': ['risc alt', 'high risk'], 'de baja': ['de baixa', 'inactive'],
    'BAJO MÍNIMO': ['SOTA MÍNIM', 'BELOW MINIMUM'], 'solo lectura': ['només lectura', 'read only'], 'puedes editar': ['pots editar', 'you can edit'],
    'Consulta (solo lectura).': ['Consulta (només lectura).', 'View (read only).'], 'sí': ['sí', 'yes'], 'no': ['no', 'no'],
    'entrada': ['entrada', 'receipt'], 'dispensacion': ['dispensació', 'dispensing'], 'devolucion': ['devolució', 'return'], 'baja': ['baixa', 'write-off'],
    'Paciente ': ['Pacient ', 'Patient '], 'Urgencias': ['Urgències', 'Emergency'], 'Pruebas complementarias': ['Proves complementàries', 'Diagnostic tests'],
    'Hospitalización': ['Hospitalització', 'Inpatient care'], 'Cirugía': ['Cirurgia', 'Surgery'],
    'En revisión por Farmacia': ['En revisió per Farmàcia', 'Under pharmacy review'], 'Preparando en Farmacia': ['Preparant-se a Farmàcia', 'Being prepared by pharmacy'],
    'Entregado': ['Lliurat', 'Delivered'], 'No autorizado por seguridad': ['No autoritzat per seguretat', 'Not authorised for safety'],
    'Suspendido': ['Suspès', 'Suspended'], 'Anulado': ['Anul·lat', 'Cancelled'], 'Sin alertas': ['Sense alertes', 'No alerts'],
    'enero': ['gener', 'January'], 'febrero': ['febrer', 'February'], 'marzo': ['març', 'March'], 'abril': ['abril', 'April'],
    'mayo': ['maig', 'May'], 'junio': ['juny', 'June'], 'julio': ['juliol', 'July'], 'agosto': ['agost', 'August'],
    'septiembre': ['setembre', 'September'], 'octubre': ['octubre', 'October'], 'noviembre': ['novembre', 'November'], 'diciembre': ['desembre', 'December'],

    // cabeceras y textos de las pantallas
    'Operaciones pendientes y avisos de stock.': ['Operacions pendents i avisos d’estoc.', 'Pending operations and stock warnings.'],
    'Prescripciones validadas pendientes de dispensar': ['Prescripcions validades pendents de dispensar', 'Validated prescriptions pending dispensing'],
    'Avisos de stock bajo': ['Avisos d’estoc baix', 'Low stock warnings'], 'Lotes caducados con existencias': ['Lots caducats amb existències', 'Expired batches with stock'],
    'Lotes que caducan en ≤ 60 días': ['Lots que caduquen en ≤ 60 dies', 'Batches expiring in ≤ 60 days'], 'Stock bajo': ['Estoc baix', 'Low stock'],
    'Lotes caducados (retirar y dar de baja en Stock)': ['Lots caducats (retirar i donar de baixa a Estoc)', 'Expired batches (remove and write off in Stock)'],
    'Caducan pronto': ['Caduquen aviat', 'Expiring soon'], 'Mis últimas operaciones': ['Les meves últimes operacions', 'My latest operations'],
    'Ningún aviso de stock bajo.': ['Cap avís d’estoc baix.', 'No low stock warnings.'], 'Ningún lote caducado con existencias.': ['Cap lot caducat amb existències.', 'No expired batches with stock.'],
    'Nada caduca en los próximos 60 días.': ['Res no caduca en els propers 60 dies.', 'Nothing expires in the next 60 days.'],
    'Aún no has registrado operaciones.': ['Encara no has registrat operacions.', 'You have not recorded any operations yet.'],
    'Entrada de lotes en farmacia central o botiquines. No se admiten lotes caducados.': ['Entrada de lots a la farmàcia central o farmacioles. No s’admeten lots caducats.', 'Receive batches into the central pharmacy or ward stores. Expired batches are not accepted.'],
    'Últimas entradas': ['Últimes entrades', 'Latest receipts'],
    'Solo prescripciones ya validadas por el farmacéutico. Se consume primero el lote que caduca antes; nunca uno caducado.': ['Només prescripcions ja validades pel farmacèutic. Es consumeix primer el lot que caduca abans; mai un de caducat.', 'Only prescriptions already validated by the pharmacist. The batch expiring first is used first; never an expired one.'],
    'No hay prescripciones validadas pendientes de dispensar.': ['No hi ha prescripcions validades pendents de dispensar.', 'No validated prescriptions pending dispensing.'],
    'No hay prescripciones pendientes de validar.': ['No hi ha prescripcions pendents de validar.', 'No prescriptions pending validation.'],
    'Medicamentos, nivel frente al mínimo y próxima caducidad (solo lotes no caducados).': ['Medicaments, nivell davant del mínim i propera caducitat (només lots no caducats).', 'Medicines, level against minimum and next expiry (non-expired batches only).'],
    'Medicamentos en catálogo': ['Medicaments al catàleg', 'Medicines in catalogue'], 'Bajo el mínimo': ['Sota el mínim', 'Below minimum'],
    'Lotes caducan < 60 días': ['Lots caduquen < 60 dies', 'Batches expire < 60 days'], 'Lotes registrados': ['Lots registrats', 'Registered batches'],
    'Rojo = caducado, amarillo = caduca en ≤ 60 días.': ['Vermell = caducat, groc = caduca en ≤ 60 dies.', 'Red = expired, yellow = expires in ≤ 60 days.'],
    'Sin lotes con esos filtros.': ['Cap lot amb aquests filtres.', 'No batches match these filters.'],
    'Sin movimientos con esos filtros.': ['Cap moviment amb aquests filtres.', 'No movements match these filters.'],
    'Quién hizo cada operación, cuándo, de qué lote y en qué cantidad.': ['Qui ha fet cada operació, quan, de quin lot i en quina quantitat.', 'Who did each operation, when, from which batch and how much.'],
    'Pendientes de validar': ['Pendents de validar', 'Pending validation'], 'Bloqueadas por seguridad': ['Bloquejades per seguretat', 'Blocked for safety'],
    'Validadas (por dispensar)': ['Validades (per dispensar)', 'Validated (to dispense)'], 'Dispensadas': ['Dispensades', 'Dispensed'],
    'Alertas de seguridad': ['Alertes de seguretat', 'Safety alerts'],
    'Alergias por grupo ATC, reactividad cruzada, función renal, dosis, potasio y uso restringido.': ['Al·lèrgies per grup ATC, reactivitat creuada, funció renal, dosi, potassi i ús restringit.', 'Allergies by ATC group, cross-reactivity, renal function, dose, potassium and restricted use.'],
    'No hay alertas con esos filtros.': ['No hi ha alertes amb aquests filtres.', 'No alerts match these filters.'],
    'Calculadora de dosis': ['Calculadora de dosi', 'Dose calculator'],
    'Dosis por peso, volumen en mL, máximos por toma y por día y ajuste renal.': ['Dosi per pes, volum en mL, màxims per presa i per dia i ajust renal.', 'Weight-based dose, volume in mL, per-dose and daily maximums and renal adjustment.'],
    'Cálculo hecho por el servidor. Las mismas reglas se vuelven a aplicar al registrar la prescripción.': ['Càlcul fet pel servidor. Les mateixes regles es tornen a aplicar en registrar la prescripció.', 'Calculated by the server. The same rules are applied again when the prescription is recorded.'],
    'Dosis por toma': ['Dosi per presa', 'Dose per administration'],
    'Por grupo terapéutico ATC.': ['Per grup terapèutic ATC.', 'By ATC therapeutic group.'],
    'La alergia se registra por': ['L’al·lèrgia es registra per', 'Allergies are recorded by'], 'grupo terapéutico ATC': ['grup terapèutic ATC', 'ATC therapeutic group'],
    '(p. ej. J01C = penicilinas). El servidor bloqueará cualquier fármaco cuyo ATC empiece por ese código, sin mirar nombres.': ['(p. ex. J01C = penicil·lines). El servidor bloquejarà qualsevol fàrmac amb un ATC que comenci per aquest codi, sense mirar noms.', '(e.g. J01C = penicillins). The server will block any drug whose ATC starts with that code, regardless of names.'],
    'Busca por nombre, DNI, nº de historia clínica o nº de ingreso (sin importar acentos, mayúsculas ni el orden de los apellidos).': ['Cerca per nom, DNI, núm. d’història clínica o núm. d’ingrés (sense importar accents, majúscules ni l’ordre dels cognoms).', 'Search by name, ID, medical record no. or admission no. (accents, case and surname order do not matter).'],
    'Ningún paciente coincide.': ['Cap pacient coincideix.', 'No patient matches.'],
    'Alergias, medicación de todos los episodios y trazabilidad de cada dispensación.': ['Al·lèrgies, medicació de tots els episodis i traçabilitat de cada dispensació.', 'Allergies, medication across all episodes and traceability of each dispensation.'],
    'Alergias (por grupo ATC)': ['Al·lèrgies (per grup ATC)', 'Allergies (by ATC group)'], 'Sin alergias registradas.': ['Sense al·lèrgies registrades.', 'No allergies recorded.'],
    'Sin medicación activa.': ['Sense medicació activa.', 'No active medication.'],
    'Historial farmacológico (todos los episodios)': ['Historial farmacològic (tots els episodis)', 'Medication history (all episodes)'],
    'Resultados del paciente': ['Resultats del pacient', 'Patient results'], 'Laboratorio e imagen del módulo C.': ['Laboratori i imatge del mòdul C.', 'Laboratory and imaging from module C.'],
    'Laboratorio e imagen del módulo C. Farmacia los consulta por contrato JSON; no guarda copia.': ['Laboratori i imatge del mòdul C. Farmàcia els consulta per contracte JSON; no en guarda còpia.', 'Laboratory and imaging from module C. Pharmacy reads them via the JSON contract and keeps no copy.'],
    'El módulo C no tiene resultados validados para este paciente.': ['El mòdul C no té resultats validats per a aquest pacient.', 'Module C has no validated results for this patient.'],
    'Indicadores de actividad y calidad': ['Indicadors d’activitat i qualitat', 'Activity and quality indicators'],
    'Seguridad de la prescripción, antibióticos y proceso farmacéutico.': ['Seguretat de la prescripció, antibiòtics i procés farmacèutic.', 'Prescription safety, antibiotics and pharmacy process.'],
    'Actividad y seguridad': ['Activitat i seguretat', 'Activity and safety'], 'Bloqueos generados': ['Bloquejos generats', 'Blocks generated'],
    'Bloqueos ignorados (forzados)': ['Bloquejos ignorats (forçats)', 'Blocks overridden'], 'Min. medios hasta validar': ['Min. mitjans fins a validar', 'Avg. minutes to validate'],
    'Antibióticos, pediatría e intervenciones': ['Antibiòtics, pediatria i intervencions', 'Antibiotics, paediatrics and interventions'],
    'Prescripciones de antibióticos (J01)': ['Prescripcions d’antibiòtics (J01)', 'Antibiotic prescriptions (J01)'], 'Restringidos validados': ['Restringits validats', 'Restricted validated'],
    'Antibióticos cambiados (sustituidos)': ['Antibiòtics canviats (substituïts)', 'Antibiotics switched'], 'Prescripciones por estado': ['Prescripcions per estat', 'Prescriptions by status'],
    'Intervenciones (suspensiones y cancelaciones)': ['Intervencions (suspensions i cancel·lacions)', 'Interventions (suspensions and cancellations)'],
    'Unidades de antibiótico dispensadas por servicio': ['Unitats d’antibiòtic dispensades per servei', 'Antibiotic units dispensed by department'],
    'Neto = dispensado − devuelto, al coste del momento de cada movimiento.': ['Net = dispensat − retornat, al cost del moment de cada moviment.', 'Net = dispensed − returned, at the cost at the time of each movement.'],
    'Gasto farmacéutico neto': ['Despesa farmacèutica neta', 'Net pharmaceutical spending'], 'Antibióticos (J01)': ['Antibiòtics (J01)', 'Antibiotics (J01)'],
    'Coste medio por paciente': ['Cost mitjà per pacient', 'Average cost per patient'], 'Prescripciones bloqueadas': ['Prescripcions bloquejades', 'Blocked prescriptions'],
    'Alertas forzadas (con motivo)': ['Alertes forçades (amb motiu)', 'Overridden alerts (with reason)'], 'Prescripciones totales': ['Prescripcions totals', 'Total prescriptions'],
    'Gasto por servicio destino': ['Despesa per servei de destinació', 'Spending by destination department'], 'Gasto por grupo terapéutico (ATC)': ['Despesa per grup terapèutic (ATC)', 'Spending by therapeutic group (ATC)'],
    'Gasto por módulo de origen': ['Despesa per mòdul d’origen', 'Spending by source module'], 'Gasto por módulo que prescribe': ['Despesa per mòdul que prescriu', 'Spending by prescribing module'],
    'Consumo por medicamento': ['Consum per medicament', 'Consumption by medicine'], 'Por módulo de origen': ['Per mòdul d’origen', 'By source module'],
    'Gasto semanal, consumo por medicamento y cuánto dura el stock al ritmo actual.': ['Despesa setmanal, consum per medicament i quant dura l’estoc al ritme actual.', 'Weekly spending, consumption by medicine and how long stock lasts at the current rate.'],
    'Consumo y cobertura por medicamento': ['Consum i cobertura per medicament', 'Consumption and coverage by medicine'],
    'Sin dispensaciones en el periodo.': ['Sense dispensacions en el període.', 'No dispensations in the period.'],
    'Cobertura = días que dura el stock no caducado al ritmo de consumo del periodo.': ['Cobertura = dies que dura l’estoc no caducat al ritme de consum del període.', 'Coverage = days the non-expired stock lasts at the period’s consumption rate.'],
    'Solo se muestra el identificador del paciente (minimización de datos).': ['Només es mostra l’identificador del pacient (minimització de dades).', 'Only the patient identifier is shown (data minimisation).'],
    'Para comparar un ingreso con su reingreso (p. ej. caso 1 → caso 10, mismo paciente).': ['Per comparar un ingrés amb el seu reingrés (p. ex. cas 1 → cas 10, mateix pacient).', 'To compare an admission with its readmission (e.g. case 1 → case 10, same patient).'],
    'Existencias valoradas al coste unitario actual del catálogo.': ['Existències valorades al cost unitari actual del catàleg.', 'Stock valued at the current catalogue unit cost.'],
    'Valor del stock vigente': ['Valor de l’estoc vigent', 'Current stock value'], 'Valor caducado pendiente de baja': ['Valor caducat pendent de baixa', 'Expired value pending write-off'],
    'Genera el informe mensual del gasto farmacéutico para archivarlo o enviarlo.': ['Genera l’informe mensual de la despesa farmacèutica per arxivar-lo o enviar-lo.', 'Generate the monthly pharmaceutical spending report to file or send it.'],
    'Informe de gasto farmacéutico': ['Informe de despesa farmacèutica', 'Pharmaceutical spending report'], 'Elige un mes.': ['Tria un mes.', 'Choose a month.'],
    'Gasto neto mes anterior': ['Despesa neta mes anterior', 'Net spending previous month'], 'Variación % mes anterior': ['Variació % mes anterior', 'Change % vs previous month'],
    'sin datos del mes anterior': ['sense dades del mes anterior', 'no data for previous month'], 'Sin movimientos en el mes.': ['Sense moviments en el mes.', 'No movements in the month.'],
    'Gasto por paciente (solo identificador)': ['Despesa per pacient (només identificador)', 'Spending by patient (identifier only)'],
    'Gasto neto = dispensado − devuelto, valorado al coste unitario vigente en el momento de cada movimiento.': ['Despesa neta = dispensat − retornat, valorat al cost unitari vigent en el moment de cada moviment.', 'Net spending = dispensed − returned, valued at the unit cost in force at each movement.'],
    'Fuente: libro de movimientos del módulo de Farmacia.': ['Font: llibre de moviments del mòdul de Farmàcia.', 'Source: movement ledger of the Pharmacy module.'],
    'En la demo publicada el navegador no deja descargar ni imprimir; en la web real sí.': ['A la demo publicada el navegador no deixa descarregar ni imprimir; a la web real sí.', 'In the published demo the browser cannot download or print; the real site can.'],
    'Diccionarios del módulo Farmacia. Los cambios se validan en el servidor; los medicamentos no se borran, se dan de baja.': ['Diccionaris del mòdul Farmàcia. Els canvis es validen al servidor; els medicaments no s’esborren, es donen de baixa.', 'Pharmacy module dictionaries. Changes are validated by the server; medicines are deactivated, not deleted.'],
    'Preguntas frecuentes respondidas con consultas SQL fijas sobre los datos reales.': ['Preguntes freqüents respostes amb consultes SQL fixes sobre les dades reals.', 'Frequent questions answered with fixed SQL queries on the real data.'],
    'Las preguntas en lenguaje libre con IA no están activadas: hace falta un proveedor de IA y validar el SQL que genere antes de ejecutarlo.': ['Les preguntes en llenguatge lliure amb IA no estan activades: cal un proveïdor d’IA i validar l’SQL que generi abans d’executar-lo.', 'Free-text AI questions are not enabled: they need an AI provider and validation of the generated SQL before running it.'],
    'Sin resultados en el periodo.': ['Sense resultats en el període.', 'No results in the period.'],
    'Tu historial de medicación en el Hospital Les Corts.': ['El teu historial de medicació a l’Hospital Les Corts.', 'Your medication record at Hospital Les Corts.'],
    'Aquí ves la parte de tu historia clínica que gestiona Farmacia: alergias, medicación y entregas. Para cualquier duda sobre tu tratamiento, consulta con tu médico o farmacéutico.': ['Aquí veus la part de la teva història clínica que gestiona Farmàcia: al·lèrgies, medicació i lliuraments. Per a qualsevol dubte sobre el tractament, consulta el teu metge o farmacèutic.', 'Here you see the part of your medical record managed by Pharmacy: allergies, medication and deliveries. For any question about your treatment, ask your doctor or pharmacist.'],
    'Mis alergias': ['Les meves al·lèrgies', 'My allergies'], 'Mis episodios': ['Els meus episodis', 'My episodes'],
    'Medicación activa': ['Medicació activa', 'Active medication'], 'No tienes medicación activa.': ['No tens medicació activa.', 'You have no active medication.'],
    'No tienes alergias registradas.': ['No tens al·lèrgies registrades.', 'You have no recorded allergies.'], 'Historial completo': ['Historial complet', 'Full history'],
    'Todavía no hay medicación registrada.': ['Encara no hi ha medicació registrada.', 'No medication recorded yet.'],
    'Bloqueo forzado. La prescripción pasa a pendiente de validar.': ['Bloqueig forçat. La prescripció passa a pendent de validar.', 'Block overridden. The prescription goes back to pending validation.'],
    'Ya se ha validado o dispensado: quedará suspendida.': ['Ja s’ha validat o dispensat: quedarà suspesa.', 'Already validated or dispensed: it will be suspended.'],
    'No se ha dispensado: quedará cancelada.': ['No s’ha dispensat: quedarà cancel·lada.', 'Not dispensed: it will be cancelled.'],
    'Sin datos.': ['Sense dades.', 'No data.'], 'Conviene darlos de baja en Stock.': ['Convé donar-los de baixa a Estoc.', 'They should be written off in Stock.'],
  };

  // Textos con datos: patrón sobre el texto en castellano → [català, english] con $1, $2…
  const P = [
    [/^Hola, (.+)$/, ['Hola, $1', 'Hello, $1']],
    [/^(\d+) puntos · (.+)$/, ['$1 punts · $2', '$1 points · $2']],
    [/^Racha de (\d+) días?$/, ['Ratxa de $1 dies', '$1-day streak']],
    [/^A (\d+) puntos de «(.+)»$/, ['A $1 punts de «$2»', '$1 points to «$2»']],
    [/^¡Toma marcada! \+(\d+) puntos$/, ['Presa marcada! +$1 punts', 'Dose ticked! +$1 points']],
    [/^Nivel (\d+)$/, ['Nivell $1', 'Level $1']],
    [/^Te faltan (\d+) puntos para el siguiente nivel\.$/, ['Et falten $1 punts per al nivell següent.', '$1 more points to the next level.']],
    [/^Entrada del lote (.+) registrada$/, ['Entrada del lot $1 registrada', 'Batch $1 received']],
    [/^(RX-\S+) validada$/, ['$1 validada', '$1 validated']],
    [/^(RX-\S+) suspendida$/, ['$1 suspesa', '$1 suspended']],
    [/^(RX-\S+) dispensada · (.+)$/, ['$1 dispensada · $2', '$1 dispensed · $2']],
    [/^Prescrito por (\S+) · (.+) · origen (\S+)$/, ['Prescrit per $1 · $2 · origen $3', 'Prescribed by $1 · $2 · source $3']],
    [/^Validado por (\S+) · (.+)$/, ['Validat per $1 · $2', 'Validated by $1 · $2']],
    [/^Dispensado por (\S+) · (.+) · lote$/, ['Dispensat per $1 · $2 · lot', 'Dispensed by $1 · $2 · batch']],
    [/^Devuelto por (\S+) · (.+) · lote$/, ['Retornat per $1 · $2 · lot', 'Returned by $1 · $2 · batch']],
    [/^\(cad\. (.+)\) · (.+) uds$/, ['(cad. $1) · $2 uts', '(exp. $1) · $2 units']],
    [/^(.+) mL por toma$/, ['$1 mL per presa', '$1 mL per dose']],
    [/^· dispensar (.+)$/, ['· dispensar $1', '· dispense $1']],
    [/^· peso (.+)$/, ['· pes $1', '· weight $1']],
    [/^(\d+) \/ 20 caracteres mínimo$/, ['$1 / 20 caràcters mínim', '$1 / 20 characters minimum']],
    [/^(.+) · disponibles (\d+)$/, ['$1 · disponibles $2', '$1 · available $2']],
    [/^Total neto$/, ['Total net', 'Net total']],
    [/^(\d+) pacientes?$/, ['$1 pacients', '$1 patients']],
    [/^Coste medio por paciente \((\d+)\)$/, ['Cost mitjà per pacient ($1)', 'Average cost per patient ($1)']],
    [/^Pediátricas con peso \((.+)\)$/, ['Pediàtriques amb pes ($1)', 'Paediatric with weight ($1)']],
    [/^Por peso \((.+)\)$/, ['Per pes ($1)', 'By weight ($1)']],
    [/^Volumen por toma \((.+)\)$/, ['Volum per presa ($1)', 'Volume per dose ($1)']],
    [/^Diaria · (.+)$/, ['Diària · $1', 'Daily · $1']],
    [/^Forzada por (\S+) \((.+)\): «(.*)»$/, ['Forçada per $1 ($2): «$3»', 'Overridden by $1 ($2): «$3»']],
    [/^Devolución registrada en el lote (.+)$/, ['Devolució registrada al lot $1', 'Return recorded in batch $1']],
    [/^Baja registrada en el lote (.+)$/, ['Baixa registrada al lot $1', 'Write-off recorded in batch $1']],
    [/^Devolución de (RX-\S+)$/, ['Devolució de $1', 'Return of $1']],
    [/^Baja del lote (.+)$/, ['Baixa del lot $1', 'Write-off of batch $1']],
    [/^(.+) descargado$/, ['$1 descarregat', '$1 downloaded']],
    [/^Medicación activa \((\d+)\)$/, ['Medicació activa ($1)', 'Active medication ($1)']],
    [/^Medicación actual \((\d+)\)$/, ['Medicació actual ($1)', 'Current medication ($1)']],
    [/^Stock no caducado restante en el almacén: (\d+)$/, ['Estoc no caducat restant al magatzem: $1', 'Non-expired stock left in store: $1']],
    [/^Informe de gasto farmacéutico · (.+)$/, ['Informe de despesa farmacèutica · $1', 'Pharmaceutical spending report · $1']],
    [/^Alergia (\S+) registrada para (\S+)$/, ['Al·lèrgia $1 registrada per a $2', 'Allergy $1 recorded for $2']],
    [/^Forzar (\S+)$/, ['Força $1', 'Override $1']],
    [/^Lotes caducados con stock \((\d+) uds\)$/, ['Lots caducats amb estoc ($1 uts)', 'Expired batches with stock ($1 units)']],
    [/^Periodo (\S+) → (\S+)\. Solo datos agregados, sin datos de pacientes\.$/, ['Període $1 → $2. Només dades agregades, sense dades de pacients.', 'Period $1 → $2. Aggregated data only, no patient data.']],
    [/^Detalle (\S+)$/, ['Detall $1', 'Details $1']],
    [/^Perfil activo: Técnico de Farmacia$/, ['Perfil actiu: Tècnic de Farmàcia', 'Active profile: Pharmacy technician']],
    [/^Perfil activo: Farmacéutico$/, ['Perfil actiu: Farmacèutic', 'Active profile: Pharmacist']],
    [/^Perfil activo: Gestión clínica$/, ['Perfil actiu: Gestió clínica', 'Active profile: Clinical management']],
    [/^Perfil activo: Administración económica$/, ['Perfil actiu: Administració econòmica', 'Active profile: Financial administration']],
    [/^Órdenes nuevas de Urgencias: (\d+)$/, ['Ordres noves d’Urgències: $1', 'New orders from the ER: $1']],
    [/^Órdenes canceladas por Urgencias: (\d+)$/, ['Ordres cancel·lades per Urgències: $1', 'Orders cancelled by the ER: $1']],
    [/^Órdenes de Urgencias que no se han podido pasar a prescripción \((\d+)\)\. Aclaradlas con Urgencias:$/, ['Ordres d’Urgències que no s’han pogut passar a prescripció ($1). Aclariu-les amb Urgències:', 'ER orders that could not be turned into prescriptions ($1). Check them with the ER:']],
    [/^Restablecer el acceso de (\S+)$/, ['Restableix l’accés de $1', 'Reset access for $1']],
    [/^Quitar el acceso de (\S+)$/, ['Treu l’accés de $1', 'Remove access for $1']],
    [/^Acceso de (\S+) quitado$/, ['Accés de $1 tret', 'Access for $1 removed']],
    [/^(.+) ya no podrá entrar en el portal ni consultar por teléfono\. Su historial no se borra; puedes volver a darle acceso cuando quieras\.$/,
      ['$1 ja no podrà entrar al portal ni consultar per telèfon. El seu historial no s’esborra; li pots tornar a donar accés quan vulguis.', '$1 will no longer be able to use the portal or the phone service. Their record is kept; you can give access again at any time.']],
  ];

  let idioma = 'es';
  try { const g = localStorage.getItem(CLAVE); if (IDIOMAS.some(([c]) => c === g)) idioma = g; } catch { /* sin almacenamiento */ }
  const indice = () => (idioma === 'ca' ? 0 : 1);

  function traducir(s) {
    if (idioma === 'es') return s;
    const t = s.trim();
    if (!t) return s;
    let r = D[t]?.[indice()];
    if (r === undefined) {
      for (const [re, v] of P) { if (re.test(t)) { r = t.replace(re, v[indice()]); break; } }
    }
    if (r === undefined) return s;
    const ini = s.slice(0, s.indexOf(t)); const fin = s.slice(s.indexOf(t) + t.length);
    return ini + r + fin;
  }

  const textos = new WeakMap();       // nodo de texto → { es, visto }
  const atributos = new WeakMap();    // elemento → { atributo: { es, visto } }
  const ATR = ['placeholder', 'aria-label', 'title'];
  const omitir = (el) => !el || el.closest('script,style,[data-no-traducir]');

  function nodoTexto(n) {
    if (omitir(n.parentElement)) return;
    let o = textos.get(n);
    if (!o || n.data !== o.visto) { o = { es: n.data }; textos.set(n, o); }
    const v = traducir(o.es);
    o.visto = v;
    if (n.data !== v) n.data = v;
  }
  function atributosDe(el) {
    if (omitir(el)) return;
    let m = atributos.get(el);
    if (!m) { m = {}; atributos.set(el, m); }
    for (const a of ATR) {
      if (!el.hasAttribute(a)) continue;
      const actual = el.getAttribute(a);
      let o = m[a];
      if (!o || actual !== o.visto) { o = m[a] = { es: actual }; }
      const v = traducir(o.es);
      o.visto = v;
      if (actual !== v) el.setAttribute(a, v);
    }
  }
  function recorrer(raiz) {
    if (raiz.nodeType === Node.TEXT_NODE) { nodoTexto(raiz); return; }
    if (raiz.nodeType !== Node.ELEMENT_NODE) return;
    atributosDe(raiz);
    const w = document.createTreeWalker(raiz, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) nodoTexto(n); else atributosDe(n);
    }
  }

  const obs = new MutationObserver((lista) => {
    for (const m of lista) {
      if (m.type === 'childList') m.addedNodes.forEach(recorrer);
      else if (m.type === 'characterData') nodoTexto(m.target);
      else if (m.type === 'attributes') atributosDe(m.target);
    }
  });

  // ---------------------------------------------------------------- selector (icono de globo)
  function pintarSelector() {
    let caja = document.getElementById('selector-idioma');
    if (!caja) {
      caja = document.createElement('div');
      caja.id = 'selector-idioma';
      caja.className = 'dropdown selector-idioma';
      caja.setAttribute('data-no-traducir', '');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm btn-light border shadow-sm dropdown-toggle';
      btn.setAttribute('data-bs-toggle', 'dropdown');
      btn.setAttribute('aria-expanded', 'false');
      const ic = document.createElement('i'); ic.className = 'bi bi-globe2'; ic.setAttribute('aria-hidden', 'true');
      const et = document.createElement('span'); et.className = 'ms-1 etiqueta-idioma';
      btn.append(ic, et);
      const menu = document.createElement('ul');
      menu.className = 'dropdown-menu dropdown-menu-end';
      for (const [c, nombre] of IDIOMAS) {
        const li = document.createElement('li');
        const a = document.createElement('button');
        a.type = 'button'; a.className = 'dropdown-item'; a.dataset.idioma = c; a.lang = c; a.textContent = nombre;
        a.addEventListener('click', () => cambiar(c));
        li.append(a); menu.append(li);
      }
      caja.append(btn, menu);
      document.body.append(caja);
    }
    const btn = caja.querySelector('button');
    btn.setAttribute('aria-label', { ca: 'Idioma', es: 'Idioma', en: 'Language' }[idioma]);
    btn.title = btn.getAttribute('aria-label');
    caja.querySelector('.etiqueta-idioma').textContent = idioma.toUpperCase();
    caja.querySelectorAll('[data-idioma]').forEach((a) => {
      const activo = a.dataset.idioma === idioma;
      a.classList.toggle('active', activo);
      a.setAttribute('aria-current', activo ? 'true' : 'false');
    });
  }

  function cambiar(c) {
    idioma = c;
    try { localStorage.setItem(CLAVE, c); } catch { /* sin almacenamiento */ }
    document.documentElement.lang = c;
    pintarSelector();
    recorrer(document.body);
    document.title = traducir(TITULO);
  }

  let TITULO = '';
  function iniciar() {
    TITULO = document.title;
    document.documentElement.lang = idioma;
    pintarSelector();
    recorrer(document.body);
    document.title = traducir(TITULO);
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATR });
  }
  window.FARM_I18N = { traducir: (s) => traducir(s), idioma: () => idioma };
  if (document.body) iniciar(); else document.addEventListener('DOMContentLoaded', iniciar);
})();
