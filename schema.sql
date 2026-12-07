CREATE TABLE IF NOT EXISTS public.mascotas (
    id UUID PRIMARY KEY,
    nombre_perro TEXT NOT NULL,
    raza TEXT NOT NULL DEFAULT 'Mestizo',
    tamano TEXT NOT NULL DEFAULT 'Mediano' CHECK (tamano IN ('Chico', 'Mediano', 'Grande')),
    comportamiento INTEGER NOT NULL DEFAULT 5 CHECK (comportamiento >= 0 AND comportamiento <= 5),
    observaciones_perro TEXT DEFAULT '',
    nombre_dueno TEXT NOT NULL,
    telefono_dueno TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.citas (
    id UUID PRIMARY KEY,
    mascota_id UUID NOT NULL REFERENCES public.mascotas(id) ON DELETE CASCADE,
    fecha DATE NOT NULL,
    hora TIME NOT NULL,
    duracion_min INTEGER NOT NULL DEFAULT 60 CHECK (duracion_min > 0),
    servicio TEXT NOT NULL DEFAULT 'Baño y Corte',
    observaciones TEXT DEFAULT '',
    google_event_id TEXT DEFAULT NULL,
    estado TEXT NOT NULL DEFAULT 'Pendiente' CHECK (estado IN ('Pendiente', 'Completada', 'Cancelada')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_citas_fecha ON public.citas(fecha);
CREATE INDEX IF NOT EXISTS idx_citas_mascota_id ON public.citas(mascota_id);

ALTER TABLE public.mascotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.citas ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Acceso total mascotas anon"
    ON public.mascotas FOR ALL TO anon USING (true) WITH CHECK (true);

CREATE POLICY "Acceso total citas anon"
    ON public.citas FOR ALL TO anon USING (true) WITH CHECK (true);
