# J&J Ventas 

### 1. Exportar en .txt (para BI)
- Botones en Caja, Historial y Analítica: `Exportar hoy (.txt)`, `Exportar todo`, `Exportar este periodo`.
- Botón `Cerrar día y exportar`: vacía la caja y genera el .txt en un solo toque.
- Formato: una línea por venta, separador `;`, UTF-8 con BOM. Excel México y Power BI lo abren directo.
- En iPhone usa Compartir: sale a Archivos, WhatsApp o Correo, sin internet.
- Archivo: `ventas_jyj_2026-11-22.txt`




### 2. CRUD completo
- **Crear:**  método de pago (Efectivo / Transferencia / Tarjeta).
- **Leer:** nueva pantalla Historial con buscador y filtros por estado y pago.
- **Actualizar:**  cliente, manga, estilo, talla, cantidad, precio y pago. Antes solo cantidad y precio.
- **Eliminar:** no se borra. Se anula con motivo (error de cobro, error de producto, devolución, duplicada). Queda en historial como ANULADA y no suma a caja ni a BI, pero queda trazabilidad. Se puede restaurar.

Extra: al registrar sale un aviso 5 segundos con Deshacer.

### 3. Offline real en iPhone
- IndexedDB como base principal + localStorage como copia. En iPhone, localStorage solo se puede purgar; IndexedDB aguanta más.
- Al abrir, migra automáticamente los datos (`ventasPlayerasV3`).
- Banner: "Sin internet — guardando en el teléfono" cuando no hay red.
- Service Worker v2 con rutas relativas `./`, cachea index, css, js, manifest e iconn Limpia caché viejo al activar
- Se le agregó pequeño back para recuperar los datos en cambios de dispositivos 

### 4. Método de pago y caja
- Caja ahora separa Efectivo en caja vs Transferencia/Tarjeta. El corte muestra ambos, pero solo pide retirar el efectivo.

### 5. KPIs generales en Analítica
- Se vende 1 jornada por semana (lunes o domingo), por eso no hay vista "esta semana".
- Dos vistas: **Esta jornada** contra la jornada pasada, y **Este mes** contra el mes pasado comparando promedio por jornada (un mes puede tener 5 jornadas y otro 4).
- 8 tarjetas con porcentaje y diferencia: ventas, número de ventas, gasto promedio por cliente, piezas, lo que más se vende (% de piezas), talla más vendida (%), cómo pagan (efectivo % vs transferencia/tarjeta %) y manga/estilo (%).
- Primera jornada o anterior en cero: se dice en palabras, sin porcentaje infinito. Las anuladas no suman.
- En Analítica ya no va Exportar; va **Subir y actualizar ahora**. Exportar .txt se queda en Caja e Historial.

### 6. UX para el vendedor
- Venta rápida: 3 presets arriba (Corta Lisa 38 $150, etc.).
- El producto queda seleccionado para la siguiente venta. Solo se limpia cliente y cantidad.

## Cómo usar el .txt para BI
1. Al final del día, toca `Cerrar día y exportar`.
2. Comparte a Archivos o por WhatsApp.
3. En Excel: Abrir > el .txt > delimitado por `;`.
4. En Power BI: Obtener datos > Texto/CSV > delimitador `;`.

## Archivos
- `index.html` — 4 pantallas + modales editar/anular/corte
- `script.js` — lógica, IndexedDB, export, CRUD, BI
- `styles.css` — diseño iOS, banner offline, toast, presets
- `manifest.json` — PWA iPhone
- `sw.js` — caché offline v2


## Mini backend Django (carpeta `backend/`)
- Arquitectura: vender sin internet guarda en el teléfono (IndexedDB + localStorage, cada venta con `uuid` y `syncStatus: pendiente`). **Cerrar día** genera el .txt, deja la caja en $0 y **conserva el historial**; las ventas quedan pendientes de subir.
- Al volver la red, la PWA sube pendientes a `POST /api/sync/` (idempotente por `client_uuid`, solo marca sincronizado lo que el servidor confirma) y baja cambios de `GET /api/sync/pull/` para actualizarse sola. Botón manual: **Subir y actualizar ahora** en Historial y Analítica.
- Configuración en el teléfono: en Historial, URL del backend + token. Nunca se guarda el token en el repo.
- Backend: Django REST en `backend/`, SQLite local y Postgres en producción por `DATABASE_URL`. Endpoints: `/api/health/`, `/api/sync/`, `/api/sync/pull/`, `/api/analytics/kpis/?vista=jornada|mes`, `/api/sales/`.
- Despliegue: ver `backend/README.md` y `render.yaml`. Variables: `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=0`, `ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `DATABASE_URL`.
