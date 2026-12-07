import { CONFIG } from './config.js';

class GoogleCalendarService {
    constructor() {
        this.tokenClient = null;
        this.accessToken = sessionStorage.getItem('gcal_access_token') || null;
        this.tokenExpiresAt = Number(sessionStorage.getItem('gcal_expires_at') || 0);
    }

    init() {
        if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
            return false;
        }
        if (CONFIG.GOOGLE_CLIENT_ID.startsWith('TU_CLIENT_ID')) {
            return false;
        }

        this.tokenClient = window.google.accounts.oauth2.initTokenClient({
            client_id: CONFIG.GOOGLE_CLIENT_ID,
            scope: CONFIG.GOOGLE_SCOPES,
            callback: (tokenResponse) => {
                if (tokenResponse && tokenResponse.access_token) {
                    this.accessToken = tokenResponse.access_token;
                    const expiresInMs = (Number(tokenResponse.expires_in) || 3500) * 1000;
                    this.tokenExpiresAt = Date.now() + expiresInMs - 60000;

                    sessionStorage.setItem('gcal_access_token', this.accessToken);
                    sessionStorage.setItem('gcal_expires_at', String(this.tokenExpiresAt));

                    window.dispatchEvent(
                        new CustomEvent('gcal:status', { detail: { connected: true } })
                    );
                }
            }
        });
        return true;
    }

    isConnected() {
        return Boolean(this.accessToken && Date.now() < this.tokenExpiresAt);
    }

    connect() {
        if (!this.tokenClient) {
            const ready = this.init();
            if (!ready) {
                alert(
                    'Falta configurar el GOOGLE_CLIENT_ID en config.js o aún no carga el script de Google.'
                );
                return;
            }
        }
        this.tokenClient.requestAccessToken({ prompt: 'consent' });
    }

    disconnect() {
        if (this.accessToken && window.google?.accounts?.oauth2) {
            window.google.accounts.oauth2.revoke(this.accessToken, () => {});
        }
        this.accessToken = null;
        this.tokenExpiresAt = 0;
        sessionStorage.removeItem('gcal_access_token');
        sessionStorage.removeItem('gcal_expires_at');
        window.dispatchEvent(
            new CustomEvent('gcal:status', { detail: { connected: false } })
        );
    }

    _buildEventPayload(cita, mascota) {
        const cleanHour = cita.hora.slice(0, 5);
        const startDateTime = new Date(`${cita.fecha}T${cleanHour}:00`);
        const endDateTime = new Date(
            startDateTime.getTime() + (Number(cita.duracion_min) || 60) * 60000
        );

        const toIsoLocal = (dateObj) => {
            const pad = (n) => String(n).padStart(2, '0');
            return (
                `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}` +
                `T${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}:00`
            );
        };

        const nombrePerro = mascota ? mascota.nombre_perro : 'Mascota';
        const raza = mascota ? mascota.raza : '';
        const dueno = mascota ? mascota.nombre_dueno : '';
        const tel = mascota ? mascota.telefono_dueno : '';
        const comp = mascota ? `${mascota.comportamiento}/5` : 'N/A';
        const obsPerro = mascota?.observaciones_perro || 'Ninguna';
        const obsCita = cita.observaciones || 'Ninguna';

        return {
            summary: `🐾 ${cita.servicio}: ${nombrePerro} (${dueno})`,
            description: [
                `🐶 Mascota: ${nombrePerro} (${raza} - ${mascota?.tamano || ''})`,
                `⭐ Comportamiento: ${comp}`,
                `👤 Dueño: ${dueno}`,
                `📞 Teléfono: ${tel}`,
                `✂️ Servicio: ${cita.servicio}`,
                `⚠️ Notas del perrito: ${obsPerro}`,
                `📝 Notas de la cita: ${obsCita}`
            ].join('\n'),
            start: {
                dateTime: toIsoLocal(startDateTime),
                timeZone: CONFIG.TIMEZONE
            },
            end: {
                dateTime: toIsoLocal(endDateTime),
                timeZone: CONFIG.TIMEZONE
            },
            reminders: {
                useDefault: false,
                overrides: [
                    { method: 'popup', minutes: 60 },
                    { method: 'popup', minutes: 15 }
                ]
            }
        };
    }

    async syncCitaEvent(cita, mascota) {
        if (!this.isConnected()) return cita.google_event_id || null;

        const payload = this._buildEventPayload(cita, mascota);
        const baseUrl = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

        try {
            if (cita.estado === 'Cancelada' && cita.google_event_id) {
                await this.deleteCitaEvent(cita.google_event_id);
                return null;
            }

            const isUpdate = Boolean(cita.google_event_id);
            const url = isUpdate
                ? `${baseUrl}/${encodeURIComponent(cita.google_event_id)}`
                : baseUrl;
            const method = isUpdate ? 'PATCH' : 'POST';

            const res = await fetch(url, {
                method,
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(payload)
            });

            if (res.status === 401) {
                this.disconnect();
                return cita.google_event_id || null;
            }

            if (!res.ok) {
                throw new Error(`Google Calendar API error: ${res.status}`);
            }

            const data = await res.json();
            return data.id || null;
        } catch (err) {
            console.error('Error sincronizando con Google Calendar:', err);
            return cita.google_event_id || null;
        }
    }

    async deleteCitaEvent(googleEventId) {
        if (!this.isConnected() || !googleEventId) return false;

        try {
            const res = await fetch(
                `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(googleEventId)}`,
                {
                    method: 'DELETE',
                    headers: {
                        'Authorization': `Bearer ${this.accessToken}`
                    }
                }
            );
            return res.ok || res.status === 404;
        } catch (err) {
            console.error('Error eliminando evento de Google Calendar:', err);
            return false;
        }
    }
}

export const gcal = new GoogleCalendarService();
