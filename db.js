import { CONFIG } from './config.js';

class HybridDatabase {
    constructor() {
        this.mascotas = this._loadLocal(CONFIG.CACHE_KEY_MASCOTAS);
        this.citas = this._loadLocal(CONFIG.CACHE_KEY_CITAS);
        this.isOnline = navigator.onLine;

        window.addEventListener('online', () => {
            this.isOnline = true;
            this._emitSyncStatus('online');
            this.pullRemote();
        });

        window.addEventListener('offline', () => {
            this.isOnline = false;
            this._emitSyncStatus('offline');
        });
    }

    _loadLocal(key) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : [];
        } catch (err) {
            console.error('Error leyendo caché local:', err);
            return [];
        }
    }

    _saveLocal(key, data) {
        try {
            localStorage.setItem(key, JSON.stringify(data));
        } catch (err) {
            console.error('Error guardando en localStorage:', err);
        }
    }

    _headers(extra = {}) {
        return {
            'apikey': CONFIG.SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${CONFIG.SUPABASE_ANON_KEY}`,
            'Content-Type': 'application/json',
            ...extra
        };
    }

    _emitUpdate(entity) {
        window.dispatchEvent(
            new CustomEvent('db:updated', {
                detail: {
                    entity,
                    mascotas: this.mascotas,
                    citas: this.citas
                }
            })
        );
    }

    _emitSyncStatus(status, message = '') {
        window.dispatchEvent(
            new CustomEvent('db:sync-status', {
                detail: { status, message }
            })
        );
    }

    getMascotas() {
        return [...this.mascotas].sort((a, b) =>
            a.nombre_perro.localeCompare(b.nombre_perro, 'es', { sensitivity: 'base' })
        );
    }

    getMascotaById(id) {
        return this.mascotas.find((m) => m.id === id) || null;
    }

    getCitas() {
        return [...this.citas].sort((a, b) => {
            const dtA = `${a.fecha}T${a.hora}`;
            const dtB = `${b.fecha}T${b.hora}`;
            return dtA.localeCompare(dtB);
        });
    }

    getCitaById(id) {
        return this.citas.find((c) => c.id === id) || null;
    }

    async pullRemote() {
        if (!navigator.onLine) {
            this._emitSyncStatus('offline', 'Sin internet (modo local)');
            return;
        }

        this._emitSyncStatus('syncing', 'Sincronizando...');
        try {
            const [resMascotas, resCitas] = await Promise.all([
                fetch(`${CONFIG.SUPABASE_URL}/rest/v1/mascotas?select=*`, {
                    method: 'GET',
                    headers: this._headers()
                }),
                fetch(`${CONFIG.SUPABASE_URL}/rest/v1/citas?select=*`, {
                    method: 'GET',
                    headers: this._headers()
                })
            ]);

            if (!resMascotas.ok || !resCitas.ok) {
                throw new Error('Error HTTP al descargar datos de Supabase');
            }

            const remoteMascotas = await resMascotas.json();
            const remoteCitas = await resCitas.json();

            this.mascotas = remoteMascotas;
            this.citas = remoteCitas;

            this._saveLocal(CONFIG.CACHE_KEY_MASCOTAS, this.mascotas);
            this._saveLocal(CONFIG.CACHE_KEY_CITAS, this.citas);

            this._emitUpdate('all');
            this._emitSyncStatus('synced', 'En línea y sincronizado');
        } catch (err) {
            console.error('Fallo en pullRemote:', err);
            this._emitSyncStatus('error', 'Usando copia local');
        }
    }

    async upsertMascota(mascotaObj) {
        const record = {
            ...mascotaObj,
            updated_at: new Date().toISOString()
        };

        const idx = this.mascotas.findIndex((m) => m.id === record.id);
        if (idx >= 0) {
            this.mascotas[idx] = record;
        } else {
            this.mascotas.push(record);
        }

        this._saveLocal(CONFIG.CACHE_KEY_MASCOTAS, this.mascotas);
        this._emitUpdate('mascotas');

        if (!navigator.onLine) return record;

        this._emitSyncStatus('syncing', 'Guardando perrito...');
        try {
            const response = await fetch(
                `${CONFIG.SUPABASE_URL}/rest/v1/mascotas?on_conflict=id`,
                {
                    method: 'POST',
                    headers: this._headers({
                        'Prefer': 'resolution=merge-duplicates,return=representation'
                    }),
                    body: JSON.stringify(record)
                }
            );

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(errText);
            }

            const [saved] = await response.json();
            if (saved) {
                const pos = this.mascotas.findIndex((m) => m.id === saved.id);
                if (pos >= 0) this.mascotas[pos] = saved;
                this._saveLocal(CONFIG.CACHE_KEY_MASCOTAS, this.mascotas);
                this._emitUpdate('mascotas');
            }
            this._emitSyncStatus('synced', 'Guardado en la nube');
            return saved || record;
        } catch (err) {
            console.error('Error en upsertMascota:', err);
            this._emitSyncStatus('error', 'Guardado solo localmente');
            return record;
        }
    }

    async deleteMascota(id) {
        this.mascotas = this.mascotas.filter((m) => m.id !== id);
        this.citas = this.citas.filter((c) => c.mascota_id !== id);

        this._saveLocal(CONFIG.CACHE_KEY_MASCOTAS, this.mascotas);
        this._saveLocal(CONFIG.CACHE_KEY_CITAS, this.citas);
        this._emitUpdate('all');

        if (!navigator.onLine) return true;

        this._emitSyncStatus('syncing', 'Eliminando...');
        try {
            const response = await fetch(
                `${CONFIG.SUPABASE_URL}/rest/v1/mascotas?id=eq.${encodeURIComponent(id)}`,
                {
                    method: 'DELETE',
                    headers: this._headers()
                }
            );
            if (!response.ok) throw new Error('Error eliminando mascota en Supabase');
            this._emitSyncStatus('synced', 'Eliminado');
            return true;
        } catch (err) {
            console.error('Error en deleteMascota:', err);
            this._emitSyncStatus('error', 'Error al borrar en nube');
            return false;
        }
    }

    async upsertCita(citaObj) {
        const record = {
            ...citaObj,
            updated_at: new Date().toISOString()
        };

        const idx = this.citas.findIndex((c) => c.id === record.id);
        if (idx >= 0) {
            this.citas[idx] = record;
        } else {
            this.citas.push(record);
        }

        this._saveLocal(CONFIG.CACHE_KEY_CITAS, this.citas);
        this._emitUpdate('citas');

        if (!navigator.onLine) return record;

        this._emitSyncStatus('syncing', 'Guardando cita...');
        try {
            const response = await fetch(
                `${CONFIG.SUPABASE_URL}/rest/v1/citas?on_conflict=id`,
                {
                    method: 'POST',
                    headers: this._headers({
                        'Prefer': 'resolution=merge-duplicates,return=representation'
                    }),
                    body: JSON.stringify(record)
                }
            );

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(errText);
            }

            const [saved] = await response.json();
            if (saved) {
                const pos = this.citas.findIndex((c) => c.id === saved.id);
                if (pos >= 0) this.citas[pos] = saved;
                this._saveLocal(CONFIG.CACHE_KEY_CITAS, this.citas);
                this._emitUpdate('citas');
            }
            this._emitSyncStatus('synced', 'Cita sincronizada');
            return saved || record;
        } catch (err) {
            console.error('Error en upsertCita:', err);
            this._emitSyncStatus('error', 'Guardada solo localmente');
            return record;
        }
    }

    async deleteCita(id) {
        this.citas = this.citas.filter((c) => c.id !== id);
        this._saveLocal(CONFIG.CACHE_KEY_CITAS, this.citas);
        this._emitUpdate('citas');

        if (!navigator.onLine) return true;

        this._emitSyncStatus('syncing', 'Eliminando cita...');
        try {
            const response = await fetch(
                `${CONFIG.SUPABASE_URL}/rest/v1/citas?id=eq.${encodeURIComponent(id)}`,
                {
                    method: 'DELETE',
                    headers: this._headers()
                }
            );
            if (!response.ok) throw new Error('Error eliminando cita en Supabase');
            this._emitSyncStatus('synced', 'Cita eliminada');
            return true;
        } catch (err) {
            console.error('Error en deleteCita:', err);
            this._emitSyncStatus('error', 'Error al borrar en nube');
            return false;
        }
    }
}

export const db = new HybridDatabase();
