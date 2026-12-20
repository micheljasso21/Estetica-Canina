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
        const hora = document.getElemen