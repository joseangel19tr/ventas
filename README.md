# J&J Ventas v2 — Playeras

Versión mejorada, autorizada por Jose el 22 nov 2026.
NO incluye: folio, descuento, ni cambios de fecha/hora. La lógica de fecha queda igual a la v1.

## Qué cambió

### 1. Exportar en .txt (para BI)
- Botones en Caja, Historial y Analítica: `Exportar hoy (.txt)`, `Exportar todo`, `Exportar este periodo`.
- Botón `Cerrar día y exportar`: vacía la caja y genera el .txt en un solo toque.
- Formato: una línea por venta, separador `;`, UTF-8 con BOM. Excel México y Power BI lo abren directo.
- En iPhone usa Compartir: sale a Archivos, WhatsApp o Correo, sin internet.
- Archivo: `ventas_jyj_2026-11-22.txt`

Ejemplo:
```
fecha;cliente;manga;estilo;talla;cantidad;precio_unitario;total;metodo_pago;estado;corte
2026-11-22T14:03:00-06:00;Publico General;Corta;Lisa;38;2;150;300;Efectivo;activa;no
```

Columnas para BI: fecha, cliente, manga, estilo, talla, cantidad, precio_unitario, total, metodo_pago, estado, corte. Con eso sacas ingresos, piezas, ticket promedio, mejor producto, mejor cliente y ventas por pago.

### 2. CRUD completo
- **Crear:** igual que antes + método de pago (Efectivo / Transferencia / Tarjeta).
- **Leer:** nueva pantalla Historial con buscador y filtros por estado y pago.
- **Actualizar:** corregir TODO: cliente, manga, estilo, talla, cantidad, precio y pago. Antes solo cantidad y precio.
- **Eliminar:** no se borra. Se anula con motivo (error de cobro, error de producto, devolución, duplicada). Queda en historial como ANULADA y no suma a caja ni a BI, pero queda trazabilidad. Se puede restaurar.

Extra: al registrar sale un aviso 5 segundos con Deshacer.

### 3. Offline real en iPhone
- IndexedDB como base principal + localStorage como copia. En iPhone, localStorage solo se puede purgar; IndexedDB aguanta más.
- Al abrir, migra automáticamente los datos de la v1 (`ventasPlayerasV3`).
- Banner: "Sin internet — guardando en el teléfono" cuando no hay red.
- Service Worker v2 con rutas relativas `./`, cachea index, css, js, manifest e icon. Funciona en Netlify en subcarpeta o dominio propio. Limpia caché viejo al activar.
- Manifest corregido: iconos 192 y 512, scope `./`, start_url `./index.html`.

### 4. Método de pago y caja
- Caja ahora separa Efectivo en caja vs Transferencia/Tarjeta. El corte muestra ambos, pero solo pide retirar el efectivo.

### 5. BI básico en Analítica
- Ticket promedio = ingresos / número de ventas.
- Mejor producto del periodo (manga + estilo + talla con más piezas).
- Mejor cliente del periodo.
- Ventas por método de pago en barras.

### 6. UX para el vendedor
- Venta rápida: 3 presets arriba (Corta Lisa 38 $150, etc.). Los precios se pueden editar en el código, en `aplicarPreset`.
- El producto queda seleccionado para la siguiente venta. Solo se limpia cliente y cantidad.
- Botones mínimo 56px, botón verde fijo y grande, 4 pestañas abajo: Vender, Caja, Historial, Analítica.

## Cómo subirlo a Netlify
1. Copia los 5 archivos + tu `icon.png` actual a una carpeta.
2. Arrastra la carpeta a Netlify Drop, o sube a tu sitio `ventasjyj.netlify.app` reemplazando los archivos viejos.
3. Abre el sitio en el iPhone con Safari.
4. Compartir > Añadir a pantalla de inicio.
5. Abre desde el icono. La primera vez con internet, luego funciona sin red.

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
- Copia tu `icon.png` de la v1 a esta carpeta, no venía en los archivos subidos.
