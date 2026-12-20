import { db } from './db.js';
import { gcal } from './calendar.js';

const CVAC_INFO = {
    negocio: 'Estética Canina CVAC',
    encargada: 'Karla Cervantes',
    telefono: '5542785096',
    direccion: 'Calle Orión, Mz. 7, Lt. 24, Casa 2, Fraccionamiento Galaxia Cuautitlán, Cuautitlán, Estado de México',
    mapsUrl: 'https://maps.app.goo.gl/dGauptjSygtb5pU66'
};

function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function normalizeText(str) {
    return String(str || '').trim().replace(/\s+/g, ' ');
}

function normalizeMexicoPhone(rawPhone) {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (!digits) return '';

    if (digits.length === 13 && digits.startsWith('521')) {
        return digits.slice(3);
    }
    if (digits.length === 12 && digits.startsWith('52')) {
        return digits.slice(2);
    }
    if (digits.length > 10 && (digits.startsWith('521') || digits.startsWith('52'))) {
        return digits.slice(-10);
    }
    return digits;
}

function buildWhatsAppUrl(rawPhone, text = '') {
    const localDigits = normalizeMexicoPhone(rawPhone);
    if (!localDigits) return '';
    const fullNumber = localDigits.length === 10 ? `52${localDigits}` : localDigits;
    const query = text ? `?text=${encodeURIComponent(text)}` : '';
    return `https://wa.me/${fullNumber}${query}`;
}

function generateUUID() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

function getTodayISO() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function formatFechaBonita(fechaISO) {
    if (!fechaISO) return '';
    const parts = String(fechaISO).split('-');
    if (parts.length !== 3) return String(fechaISO);
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    const d = Number(parts[2]);
    if (!y || !m || !d) return String(fechaISO);

    const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const meses = [
        'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
        'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
    ];
    const dateObj = new Date(y, m - 1, d);
    const diaSemana = dias[dateObj.getDay()] || '';
    const nombreMes = meses[m - 1] || '';
    return `${diaSemana} ${d} de ${nombreMes}`;
}

function renderBehaviorBadge(score) {
    const val = Number(score);
    if (val >= 4) {
        return `<span class="behavior-badge behavior-high">🥰 ${val}/5 Dócil</span>`;
    }
    if (val >= 2) {
        return `<span class="behavior-badge behavior-mid">😬 ${val}/5 Inquieto</span>`;
    }
    return `<span class="behavior-badge behavior-low">⚠️ ${val}/5 Cuidado</span>`;
}

let modalMascotaInstance = null;
let returnToCitaAfterMascota = false;

document.addEventListener('DOMContentLoaded', () => {
    registerServiceWorker();
    initNavigation();
    initGoogleCalendarButton();
    initAgendaControls();
    initLocationCopyButtons();
    initCitaForm();
    initMascotaForm();
    initContactPicker();
    initReactiveListeners();

    renderSelectMascotas();
    renderAgenda();
    renderMascotas();

    db.pullRemote();
});

function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js').catch((err) => {
            console.warn('No se pudo registrar el Service Worker:', err);
        });
    }
}

function switchView(targetId) {
    document.querySelectorAll('.app-view').forEach((sec) => {
        sec.classList.add('d-none');
    });
    const target = document.getElementById(targetId);
    if (target) target.classList.remove('d-none');

    document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.target === targetId);
    });
}

function initNavigation() {
    document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.target;
            if (target === 'view-nueva-cita' && !document.getElementById('cita-id').value) {
                resetFormCita();
            }
            switchView(target);
        });
    });
}

async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext && typeof navigator.clipboard.writeText === 'function') {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Caer al respaldo clásico
        }
    }
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.style.position = 'fixed';
    helper.style.top = '12px';
    helper.style.left = '12px';
    helper.style.width = '1px';
    helper.style.height = '1px';
    document.body.appendChild(helper);
    helper.focus();
    helper.select();
    helper.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(helper);
    return ok;
}

function initLocationCopyButtons() {
    const btnDireccion = document.getElementById('btn-copiar-direccion');
    const btnDatos = document.getElementById('btn-copiar-datos-cvac');
    const feedback = document.getElementById('copiar-feedback');

    let timer = null;
    const showFeedback = (msg) => {
        if (!feedback) return;
        feedback.textContent = msg;
        feedback.classList.remove('d-none');
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            feedback.classList.add('d-none');
        }, 2500);
    };

    btnDireccion?.addEventListener('click', async () => {
        const payload = `${CVAC_INFO.direccion}\n${CVAC_INFO.mapsUrl}`;
        try {
            const ok = await copyToClipboard(payload);
            showFeedback(ok ? 'Dirección y enlace de Maps copiados.' : 'No se pudo copiar automáticamente.');
        } catch (err) {
            console.warn('No se pudo copiar:', err);
            showFeedback('No se pudo copiar automáticamente.');
        }
    });

    btnDatos?.addEventListener('click', async () => {
        const payload = [
            CVAC_INFO.negocio,
            `Atiende: ${CVAC_INFO.encargada}`,
            `Teléfono: ${CVAC_INFO.telefono}`,
            `Dirección: ${CVAC_INFO.direccion}`,
            `Maps: ${CVAC_INFO.mapsUrl}`
        ].join('\n');

        try {
            const ok = await copyToClipboard(payload);
            showFeedback(ok ? 'Datos completos de CVAC copiados.' : 'No se pudo copiar automáticamente.');
        } catch (err) {
            console.warn('No se pudo copiar:', err);
            showFeedback('No se pudo copiar automáticamente.');
        }
    });
}

function initGoogleCalendarButton() {
    const btn = document.getElementById('btn-google-auth');
    updateGoogleButtonState();

    btn.addEventListener('click', () => {
        if (gcal.isConnected()) {
            if (window.confirm('¿Deseas desconectar Google Calendar de esta sesión?')) {
                gcal.disconnect();
            }
        } else {
            gcal.connect();
        }
    });

    window.addEventListener('gcal:status', () => {
        updateGoogleButtonState();
    });
}

function updateGoogleButtonState() {
    const btn = document.getElementById('btn-google-auth');
    const text = document.getElementById('google-auth-text');
    if (gcal.isConnected()) {
        btn.classList.add('connected');
        text.textContent = 'Calendar Conectado';
    } else {
        btn.classList.remove('connected');
        text.textContent = 'Conectar Calendar';
    }
}

function initReactiveListeners() {
    window.addEventListener('db:updated', () => {
        renderSelectMascotas();
        renderAgenda();
        renderMascotas();
    });

    window.addEventListener('db:sync-status', (e) => {
        const badge = document.getElementById('sync-badge');
        const { status, message } = e.detail;
        if (status === 'syncing') {
            badge.innerHTML = `<i class="bi bi-arrow-repeat text-primary"></i> ${escapeHTML(message || 'Sincronizando...')}`;
        } else if (status === 'synced') {
            badge.innerHTML = `<i class="bi bi-cloud-check-fill text-success"></i> ${escapeHTML(message || 'Sincronizado')}`;
        } else if (status === 'offline') {
            badge.innerHTML = `<i class="bi bi-wifi-off text-warning"></i> ${escapeHTML(message || 'Modo sin conexión')}`;
        } else {
            badge.innerHTML = `<i class="bi bi-exclamation-circle text-danger"></i> ${escapeHTML(message || 'Copia local')}`;
        }
    });
}

function initAgendaControls() {
    const filtroFecha = document.getElementById('filtro-fecha');
    const btnHoy = document.getElementById('btn-hoy');
    const toggleTodas = document.getElementById('toggle-ver-todas');
    const toggleOcultarCompletadas = document.getElementById('toggle-ocultar-completadas');

    filtroFecha.value = getTodayISO();

    filtroFecha.addEventListener('change', () => {
        toggleTodas.checked = false;
        renderAgenda();
    });

    btnHoy.addEventListener('click', () => {
        filtroFecha.value = getTodayISO();
        toggleTodas.checked = false;
        renderAgenda();
    });

    toggleTodas.addEventListener('change', () => {
        renderAgenda();
    });

    toggleOcultarCompletadas.addEventListener('change', () => {
        renderAgenda();
    });
}

function renderAgenda() {
    const container = document.getElementById('lista-citas');
    const resumen = document.getElementById('agenda-resumen');
    const filtroFecha = document.getElementById('filtro-fecha').value;
    const verTodas = document.getElementById('toggle-ver-todas').checked;
    const ocultarCompletadas = document.getElementById('toggle-ocultar-completadas').checked;

    let citas = db.getCitas();
    if (!verTodas && filtroFecha) {
        citas = citas.filter((c) => c.fecha === filtroFecha);
    }
    if (ocultarCompletadas) {
        citas = citas.filter((c) => c.estado !== 'Completada');
    }

    const alcance = verTodas ? 'en total' : 'para esta fecha';
    const sufijoFiltro = ocultarCompletadas ? ' (sin completadas)' : '';
    resumen.textContent = `${citas.length} ${citas.length === 1 ? 'cita' : 'citas'} ${alcance}${sufijoFiltro}`;

    if (citas.length === 0) {
        container.innerHTML = `
            <div class="pastel-card text-center py-5">
                <div style="font-size: 2.5rem;">🌸</div>
                <h3 class="h6 fw-bold mt-2">No hay citas registradas aquí</h3>
                <p class="text-muted small mb-3">Toca el botón de abajo para agendar un perrito.</p>
                <button type="button" class="btn btn-pink" id="btn-empty-agendar">
                    <i class="bi bi-plus-circle"></i> Agendar Cita
                </button>
            </div>
        `;
        document.getElementById('btn-empty-agendar')?.addEventListener('click', () => {
            resetFormCita();
            if (filtroFecha) document.getElementById('cita-fecha').value = filtroFecha;
            switchView('view-nueva-cita');
        });
        return;
    }

    container.innerHTML = citas
        .map((cita) => {
            const mascota = db.getMascotaById(cita.mascota_id);
            const nombrePerro = mascota ? escapeHTML(mascota.nombre_perro) : 'Perrito eliminado';
            const raza = mascota ? escapeHTML(mascota.raza) : '';
            const tamano = mascota ? escapeHTML(mascota.tamano) : '';
            const dueno = mascota ? escapeHTML(mascota.nombre_dueno) : '';
            const telefono = mascota ? escapeHTML(mascota.telefono_dueno) : '';
            const horaCorta = escapeHTML(cita.hora.slice(0, 5));
            const fechaEtiqueta = escapeHTML(formatFechaBonita(cita.fecha));
            const waUrl = mascota
                ? buildWhatsAppUrl(
                      mascota.telefono_dueno,
                      `Hola ${mascota.nombre_dueno}, te recordamos la cita de ${mascota.nombre_perro} en ${CVAC_INFO.negocio} el ${formatFechaBonita(cita.fecha)} a las ${horaCorta} hrs 🐾✨`
                  )
                : '';

            const cardClass =
                cita.estado === 'Completada'
                    ? 'cita-completada'
                    : cita.estado === 'Cancelada'
                    ? 'cita-cancelada'
                    : '';

            const calIcon = cita.google_event_id
                ? `<span class="badge rounded-pill text-bg-light border" title="Sincronizado con Google Calendar"><i class="bi bi-calendar-check text-success"></i> Calendar</span>`
                : '';

            return `
            <article class="pastel-card ${cardClass}" data-cita-id="${escapeHTML(cita.id)}">
                <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                    <div class="d-flex align-items-center flex-wrap gap-1">
                        ${fechaEtiqueta ? `<span class="badge rounded-pill text-bg-light border px-2 py-1 text-capitalize">${fechaEtiqueta}</span>` : ''}
                        <span class="time-badge">🕒 ${horaCorta}</span>
                    </div>
                    <div class="d-flex align-items-center gap-1 flex-wrap justify-content-end">
                        ${calIcon}
                        <span class="service-badge">✂️ ${escapeHTML(cita.servicio)}</span>
                    </div>
                </div>

                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-2">
                    <div>
                        <h3 class="h5 fw-bold mb-0" style="color: #880E4F;">
                            🐶 ${nombrePerro} <small class="text-muted fw-normal">(${raza} · ${tamano})</small>
                        </h3>
                        <div class="small text-muted mt-1">
                            <i class="bi bi-person-heart"></i> ${dueno}
                            ${telefono ? ` · <i class="bi bi-telephone"></i> ${telefono}` : ''}
                        </div>
                    </div>
                    <div>
                        ${mascota ? renderBehaviorBadge(mascota.comportamiento) : ''}
                    </div>
                </div>

                ${
                    mascota?.observaciones_perro
                        ? `<div class="obs-box"><strong>⚠️ Nota del perrito:</strong> ${escapeHTML(mascota.observaciones_perro)}</div>`
                        : ''
                }
                ${
                    cita.observaciones
                        ? `<div class="obs-box"><strong>📝 Nota de cita:</strong> ${escapeHTML(cita.observaciones)}</div>`
                        : ''
                }

                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-3 pt-2 border-top" style="border-color: var(--border-pastel) !important;">
                    <div class="d-flex gap-2">
                        ${
                            cita.estado !== 'Completada'
                                ? `<button type="button" class="btn btn-sm btn-success rounded-pill px-3 fw-bold btn-completar-cita" data-id="${escapeHTML(cita.id)}">
                                    <i class="bi bi-check2-circle"></i> Listo
                                   </button>`
                                : `<span class="badge rounded-pill text-bg-success px-3 py-2">✅ Completada</span>`
                        }
                        ${
                            waUrl
                                ? `<a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-sm btn-outline-success rounded-pill px-3 fw-bold">
                                    <i class="bi bi-whatsapp"></i>
                                   </a>`
                                : ''
                        }
                    </div>

                    <div class="d-flex gap-2">
                        <button type="button" class="btn btn-sm btn-pastel-outline py-1 px-3 btn-editar-cita" data-id="${escapeHTML(cita.id)}">
                            <i class="bi bi-pencil"></i> Editar
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-danger rounded-pill px-3 btn-borrar-cita" data-id="${escapeHTML(cita.id)}">
                            <i class="bi bi-trash"></i>
                        </button>
                    </div>
                </div>
            </article>
            `;
        })
        .join('');

    container.querySelectorAll('.btn-completar-cita').forEach((btn) => {
        btn.addEventListener('click', () => handleCompletarCita(btn.dataset.id));
    });

    container.querySelectorAll('.btn-editar-cita').forEach((btn) => {
        btn.addEventListener('click', () => handleEditarCita(btn.dataset.id));
    });

    container.querySelectorAll('.btn-borrar-cita').forEach((btn) => {
        btn.addEventListener('click', () => handleBorrarCita(btn.dataset.id));
    });
}

async function handleCompletarCita(id) {
    const cita = db.getCitaById(id);
    if (!cita) return;
    await db.upsertCita({ ...cita, estado: 'Completada' });
}

function handleEditarCita(id) {
    const cita = db.getCitaById(id);
    if (!cita) return;

    document.getElementById('titulo-form-cita').innerHTML =
        '<i class="bi bi-pencil-square"></i> Editar Cita';
    document.getElementById('btn-cancelar-edicion-cita').classList.remove('d-none');

    document.getElementById('cita-id').value = cita.id;
    document.getElementById('cita-google-event-id').value = cita.google_event_id || '';
    document.getElementById('cita-mascota').value = cita.mascota_id;
    document.getElementById('cita-fecha').value = cita.fecha;
    document.getElementById('cita-hora').value = cita.hora.slice(0, 5);
    document.getElementById('cita-servicio').value = cita.servicio;
    document.getElementById('cita-duracion').value = String(cita.duracion_min || 60);
    document.getElementById('cita-estado').value = cita.estado || 'Pendiente';
    document.getElementById('cita-observaciones').value = cita.observaciones || '';

    updatePreviewMascotaEnCita();
    switchView('view-nueva-cita');
}

async function handleBorrarCita(id) {
    const cita = db.getCitaById(id);
    if (!cita) return;
    const mascota = db.getMascotaById(cita.mascota_id);
    const nombre = mascota ? mascota.nombre_perro : 'esta cita';

    if (!window.confirm(`¿Segura que deseas eliminar la cita de ${nombre}?`)) {
        return;
    }

    if (cita.google_event_id && gcal.isConnected()) {
        await gcal.deleteCitaEvent(cita.google_event_id);
    }

    await db.deleteCita(id);
}

function initCitaForm() {
    const form = document.getElementById('form-cita');
    const selectMascota = document.getElementById('cita-mascota');
    const btnAtajoPerro = document.getElementById('btn-atajo-nuevo-perro');
    const btnCancelar = document.getElementById('btn-cancelar-edicion-cita');

    resetFormCita();

    selectMascota.addEventListener('change', updatePreviewMascotaEnCita);

    btnAtajoPerro.addEventListener('click', () => {
        returnToCitaAfterMascota = true;
        openModalMascota(null);
    });

    btnCancelar.addEventListener('click', () => {
        resetFormCita();
        switchView('view-agenda');
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const mascotaId = document.getElementById('cita-mascota').value;
        const fecha = document.getElementById('cita-fecha').value;
        const hora = document.getElementById('cita-hora').value;
        const servicio = normalizeText(document.getElementById('cita-servicio').value);
        const duracionMin = Number(document.getElementById('cita-duracion').value) || 60;
        const estado = document.getElementById('cita-estado').value;
        const observaciones = normalizeText(document.getElementById('cita-observaciones').value);

        if (!mascotaId || !fecha || !hora) {
            alert('Por favor selecciona el perrito, la fecha y la hora de la cita.');
            return;
        }

        const existingId = document.getElementById('cita-id').value;
        const existingGoogleId = document.getElementById('cita-google-event-id').value || null;

        let citaObj = {
            id: existingId || generateUUID(),
            mascota_id: mascotaId,
            fecha,
            hora: hora.length === 5 ? `${hora}:00` : hora,
            duracion_min: duracionMin,
            servicio,
            observaciones,
            google_event_id: existingGoogleId,
            estado
        };

        if (gcal.isConnected()) {
            const mascota = db.getMascotaById(mascotaId);
            citaObj.google_event_id = await gcal.syncCitaEvent(citaObj, mascota);
        }

        await db.upsertCita(citaObj);

        document.getElementById('filtro-fecha').value = fecha;
        document.getElementById('toggle-ver-todas').checked = false;

        resetFormCita();
        switchView('view-agenda');
    });
}

function resetFormCita() {
    document.getElementById('form-cita').reset();
    document.getElementById('cita-id').value = '';
    document.getElementById('cita-google-event-id').value = '';
    document.getElementById('cita-fecha').value = getTodayISO();
    document.getElementById('cita-hora').value = '10:00';
    document.getElementById('cita-duracion').value = '60';
    document.getElementById('cita-estado').value = 'Pendiente';
    document.getElementById('titulo-form-cita').innerHTML =
        '<i class="bi bi-calendar-plus"></i> Agendar Nueva Cita';
    document.getElementById('btn-cancelar-edicion-cita').classList.add('d-none');
    document.getElementById('preview-mascota-cita').classList.add('d-none');
}

function renderSelectMascotas(selectedId = null) {
    const select = document.getElementById('cita-mascota');
    const currentVal = selectedId || select.value;
    const mascotas = db.getMascotas();

    select.innerHTML =
        '<option value="">-- Elige un perrito --</option>' +
        mascotas
            .map(
                (m) =>
                    `<option value="${escapeHTML(m.id)}">🐶 ${escapeHTML(m.nombre_perro)} (${escapeHTML(m.nombre_dueno)} - ${escapeHTML(m.raza)})</option>`
            )
            .join('');

    if (currentVal && mascotas.some((m) => m.id === currentVal)) {
        select.value = currentVal;
    }
    updatePreviewMascotaEnCita();
}

function updatePreviewMascotaEnCita() {
    const select = document.getElementById('cita-mascota');
    const preview = document.getElementById('preview-mascota-cita');
    const mascota = db.getMascotaById(select.value);

    if (!mascota) {
        preview.classList.add('d-none');
        return;
    }

    preview.classList.remove('d-none');
    preview.innerHTML = `
        <div class="d-flex justify-content-between align-items-center">
            <span><strong>Dueño:</strong> ${escapeHTML(mascota.nombre_dueno)} (${escapeHTML(mascota.telefono_dueno)})</span>
            ${renderBehaviorBadge(mascota.comportamiento)}
        </div>
        ${
            mascota.observaciones_perro
                ? `<div class="mt-1 text-danger"><strong>⚠️ Ojo:</strong> ${escapeHTML(mascota.observaciones_perro)}</div>`
                : ''
        }
    `;
}

function initContactPicker() {
    const btn = document.getElementById('btn-elegir-contacto');
    if (!btn) return;

    const isSupported = 'contacts' in navigator && 'ContactsManager' in window;
    if (!isSupported) return;

    btn.classList.remove('d-none');

    btn.addEventListener('click', async () => {
        try {
            const contacts = await navigator.contacts.select(['name', 'tel'], {
                multiple: false
            });

            if (!contacts || contacts.length === 0) return;

            const contact = contacts[0];
            const rawName = Array.isArray(contact.name) ? contact.name[0] : '';
            const rawTel = Array.isArray(contact.tel) ? contact.tel[0] : '';

            const cleanName = normalizeText(rawName);
            const cleanTel = normalizeMexicoPhone(rawTel);

            if (cleanName) {
                document.getElementById('dueno-nombre').value = cleanName;
            }
            if (cleanTel) {
                document.getElementById('dueno-telefono').value = cleanTel;
            }
        } catch (err) {
            if (err?.name !== 'AbortError') {
                console.warn('No se pudo leer el contacto:', err);
            }
        }
    });
}

function initMascotaForm() {
    const modalEl = document.getElementById('modalMascota');
    modalMascotaInstance = new bootstrap.Modal(modalEl);

    document.getElementById('btn-abrir-modal-mascota').addEventListener('click', () => {
        returnToCitaAfterMascota = false;
        openModalMascota(null);
    });

    document.getElementById('buscador-mascotas').addEventListener('input', () => {
        renderMascotas();
    });

    document.querySelectorAll('#rating-selector .rating-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            setBehaviorScore(Number(btn.dataset.score));
        });
    });

    document.getElementById('form-mascota').addEventListener('submit', async (e) => {
        e.preventDefault();

        const nombrePerro = normalizeText(document.getElementById('mascota-nombre').value);
        const raza = normalizeText(document.getElementById('mascota-raza').value) || 'Mestizo';
        const tamano = document.getElementById('mascota-tamano').value;
        const comportamiento = Number(document.getElementById('mascota-comportamiento').value);
        const observacionesPerro = normalizeText(document.getElementById('mascota-observaciones').value);
        const nombreDueno = normalizeText(document.getElementById('dueno-nombre').value);
        const telefonoDueno = normalizeMexicoPhone(document.getElementById('dueno-telefono').value);

        if (!nombrePerro || !nombreDueno) {
            alert('Por favor ingresa al menos el nombre del perrito y el nombre del dueño.');
            return;
        }

        const existingId = document.getElementById('mascota-id').value;
        const mascotaObj = {
            id: existingId || generateUUID(),
            nombre_perro: nombrePerro,
            raza,
            tamano,
            comportamiento: Number.isFinite(comportamiento) ? comportamiento : 5,
            observaciones_perro: observacionesPerro,
            nombre_dueno: nombreDueno,
            telefono_dueno: telefonoDueno
        };

        const saved = await db.upsertMascota(mascotaObj);
        modalMascotaInstance.hide();

        if (returnToCitaAfterMascota) {
            returnToCitaAfterMascota = false;
            renderSelectMascotas(saved.id);
        }
    });
}

function setBehaviorScore(score) {
    document.getElementById('mascota-comportamiento').value = String(score);
    document.querySelectorAll('#rating-selector .rating-btn').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.score) === score);
    });
}

function openModalMascota(mascotaId = null) {
    const form = document.getElementById('form-mascota');
    form.reset();

    if (mascotaId) {
        const m = db.getMascotaById(mascotaId);
        if (!m) return;
        document.getElementById('titulo-modal-mascota').textContent = '✏️ Editar Perrito y Dueño';
        document.getElementById('mascota-id').value = m.id;
        document.getElementById('mascota-nombre').value = m.nombre_perro;
        document.getElementById('mascota-raza').value = m.raza;
        document.getElementById('mascota-tamano').value = m.tamano;
        setBehaviorScore(Number(m.comportamiento ?? 5));
        document.getElementById('mascota-observaciones').value = m.observaciones_perro || '';
        document.getElementById('dueno-nombre').value = m.nombre_dueno;
        document.getElementById('dueno-telefono').value = m.telefono_dueno || '';
    } else {
        document.getElementById('titulo-modal-mascota').textContent = '🐶 Registrar Perrito y Dueño';
        document.getElementById('mascota-id').value = '';
        document.getElementById('mascota-tamano').value = 'Mediano';
        setBehaviorScore(5);
    }

    modalMascotaInstance.show();
}

function renderMascotas() {
    const container = document.getElementById('lista-mascotas');
    const query = normalizeText(document.getElementById('buscador-mascotas').value).toLowerCase();

    let mascotas = db.getMascotas();
    if (query) {
        mascotas = mascotas.filter(
            (m) =>
                m.nombre_perro.toLowerCase().includes(query) ||
                m.raza.toLowerCase().includes(query) ||
                m.nombre_dueno.toLowerCase().includes(query) ||
                m.telefono_dueno.toLowerCase().includes(query)
        );
    }

    if (mascotas.length === 0) {
        container.innerHTML = `
            <div class="pastel-card text-center py-5">
                <div style="font-size: 2.5rem;">🐩</div>
                <h3 class="h6 fw-bold mt-2">No se encontraron perritos</h3>
                <p class="text-muted small mb-0">Agrega tu primer cliente tocando el botón rosado "Agregar".</p>
            </div>
        `;
        return;
    }

    container.innerHTML = mascotas
        .map((m) => {
            const waUrl = buildWhatsAppUrl(m.telefono_dueno);
            return `
            <article class="pastel-card">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <div>
                        <h3 class="h5 fw-bold mb-1" style="color: #AD1457;">
                            🐶 ${escapeHTML(m.nombre_perro)}
                        </h3>
                        <span class="badge rounded-pill text-bg-light border">
                            ${escapeHTML(m.raza)} · Tamaño ${escapeHTML(m.tamano)}
                        </span>
                    </div>
                    <div>
                        ${renderBehaviorBadge(m.comportamiento)}
                    </div>
                </div>

                <div class="mt-2 small">
                    <div><strong>👤 Dueño/a:</strong> ${escapeHTML(m.nombre_dueno)}</div>
                    <div>
                        <strong>📞 Teléfono:</strong> ${escapeHTML(m.telefono_dueno || 'Sin teléfono')}
                        ${
                            waUrl
                                ? `<a href="${waUrl}" target="_blank" rel="noopener" class="ms-2 text-success fw-bold text-decoration-none">
                                    <i class="bi bi-whatsapp"></i> WhatsApp
                                   </a>`
                                : ''
                        }
                    </div>
                </div>

                ${
                    m.observaciones_perro
                        ? `<div class="obs-box"><strong>⚠️ Observaciones:</strong> ${escapeHTML(m.observaciones_perro)}</div>`
                        : ''
                }

                <div class="d-flex justify-content-between align-items-center mt-3 pt-2 border-top" style="border-color: var(--border-pastel) !important;">
                    <button type="button" class="btn btn-sm btn-pink px-3 btn-agendar-a-mascota" data-id="${escapeHTML(m.id)}">
                        <i class="bi bi-calendar-plus"></i> Agendar Cita
                    </button>

                    <div class="d-flex gap-2">
                        <button type="button" class="btn btn-sm btn-pastel-outline py-1 px-3 btn-editar-mascota" data-id="${escapeHTML(m.id)}">
                            <i class="bi bi-pencil"></i> Editar
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-danger rounded-pill px-3 btn-borrar-mascota" data-id="${escapeHTML(m.id)}">
                            <i class="bi bi-trash"></i>
                        </button>
                    </div>
                </div>
            </article>
            `;
        })
        .join('');

    container.querySelectorAll('.btn-agendar-a-mascota').forEach((btn) => {
        btn.addEventListener('click', () => {
            resetFormCita();
            renderSelectMascotas(btn.dataset.id);
            switchView('view-nueva-cita');
        });
    });

    container.querySelectorAll('.btn-editar-mascota').forEach((btn) => {
        btn.addEventListener('click', () => openModalMascota(btn.dataset.id));
    });

    container.querySelectorAll('.btn-borrar-mascota').forEach((btn) => {
        btn.addEventListener('click', () => handleBorrarMascota(btn.dataset.id));
    });
}

async function handleBorrarMascota(id) {
    const mascota = db.getMascotaById(id);
    if (!mascota) return;

    const confirmMsg = `¿Segura que deseas eliminar a "${mascota.nombre_perro}"? También se borrarán todas sus citas registradas.`;
    if (!window.confirm(confirmMsg)) {
        return;
    }

    await db.deleteMascota(id);
}