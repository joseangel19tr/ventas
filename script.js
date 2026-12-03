
let historialVentas = [];
let clientesGuardados = {};
let ventaActual = { manga: '', estilo: '', talla: '', metodoPago: 'Efectivo' };
let ventaEditando = { manga: '', estilo: '', talla: '', metodoPago: 'Efectivo' };
let idVentaEditando = null;
let idVentaAnular = null;
let filtroAnalitica = 'hoy';
let ultimaVentaId = null;
let temporizadorToast = null;
let dbPromise = null;

function abrirDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(function(resolve) {
    if (!('indexedDB' in window)) { resolve(null); return; }
    var req = indexedDB.open('jyj-pos', 1);
    req.onupgradeneeded = function() {
      var db = req.result;
      if (!db.objectStoreNames.contains('ventas')) db.createObjectStore('ventas', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'clave' });
    };
    req.onsuccess = function() { resolve(req.result); };
    req.onerror = function() { resolve(null); };
  });
  return dbPromise;
}
function idbPoner(store, valor) {
  return abrirDB().then(function(db) {
    if (!db) return;
    return new Promise(function(res) {
      var tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(valor);
      tx.oncomplete = function() { res(); };
      tx.onerror = function() { res(); };
    });
  });
}
function idbLeerTodo(store) {
  return abrirDB().then(function(db) {
    if (!db) return null;
    return new Promise(function(res) {
      var tx = db.transaction(store, 'readonly');
      var req = tx.objectStore(store).getAll();
      req.onsuccess = function() { res(req.result || []); };
      req.onerror = function() { res(null); };
    });
  });
}
function guardarTodo() {
  // localStorage sigue como copia inmediata, IndexedDB como base durable
  try {
    localStorage.setItem('ventasPlayerasV3', JSON.stringify(historialVentas));
    localStorage.setItem('directorioClientesV3', JSON.stringify(clientesGuardados));
  } catch (e) {}
  // Guardar cada venta en IndexedDB (sin bloquear la UI)
  historialVentas.forEach(function(v) { idbPoner('ventas', v); });
  idbPoner('meta', { clave: 'clientes', valor: clientesGuardados });
}
function cargarDatosIniciales() {
  var lsVentas = [];
  var lsClientes = {};
  try {
    lsVentas = JSON.parse(localStorage.getItem('ventasPlayerasV3')) || [];
    lsClientes = JSON.parse(localStorage.getItem('directorioClientesV3')) || {};
  } catch (e) {}
  return idbLeerTodo('ventas').then(function(idbVentas) {
    if (idbVentas && idbVentas.length > 0) {
      // IndexedDB manda si tiene más datos que localStorage
      historialVentas = idbVentas;
    } else if (lsVentas.length > 0) {
      historialVentas = lsVentas;
      historialVentas.forEach(function(v) { idbPoner('ventas', v); });
    } else {
      historialVentas = [];
    }
    historialVentas.forEach(function(v) {
      if (!v.estado) v.estado = 'activa';
      if (!v.metodoPago) v.metodoPago = 'Efectivo';
      if (typeof v.corteHecho === 'undefined') v.corteHecho = false;
    });
    clientesGuardados = lsClientes;
    cargarClientes();
    actualizarTextoExportacion();
    actualizarBannerOffline();
  });
}

// ================= UTILIDADES DE FECHA - SIN CAMBIOS (v1) =================
function obtenerFechaLocal() { return new Date().toISOString(); }
function esMismoDia(fechaISO1, fechaISO2) {
  const d1 = new Date(fechaISO1); const d2 = new Date(fechaISO2);
  return d1.getDate() === d2.getDate() && d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear();
}
function estaEnRango(fechaISO, rango) {
  const dVenta = new Date(fechaISO);
  const dHoy = new Date();
  if (rango === 'hoy') return esMismoDia(fechaISO, dHoy.toISOString());
  if (rango === 'semana') {
    const hace7Dias = new Date(dHoy);
    hace7Dias.setDate(dHoy.getDate() - 6);
    hace7Dias.setHours(0,0,0,0);
    return dVenta >= hace7Dias;
  }
  if (rango === 'mes') {
    return dVenta.getMonth() === dHoy.getMonth() && dVenta.getFullYear() === dHoy.getFullYear();
  }
  return true;
}

// ================= OFFLINE =================
function actualizarBannerOffline() {
  var b = document.getElementById('banner-offline');
  if (!b) return;
  if (navigator.onLine === false) b.classList.remove('hidden');
  else b.classList.add('hidden');
}
window.addEventListener('online', actualizarBannerOffline);
window.addEventListener('offline', actualizarBannerOffline);

// ================= TOAST DESHACER =================
function mostrarToast(texto, mostrarDeshacer) {
  var t = document.getElementById('toast');
  document.getElementById('toast-texto').innerText = texto;
  document.getElementById('toast-deshacer').style.display = mostrarDeshacer ? 'inline-block' : 'none';
  t.classList.remove('hidden');
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(function() { t.classList.add('hidden'); }, 5000);
}
function deshacerUltimaVenta() {
  if (!ultimaVentaId) return;
  var idx = historialVentas.findIndex(function(v) { return v.id === ultimaVentaId; });
  if (idx !== -1) {
    historialVentas.splice(idx, 1);
    guardarTodo();
    ultimaVentaId = null;
    document.getElementById('toast').classList.add('hidden');
    mostrarListaVentas();
    mostrarToast('Venta deshecha', false);
  }
}

// ================= MEMORIA DE CLIENTES =================
function cargarClientes() {
  const datalist = document.getElementById('lista-clientes');
  if (!datalist) return;
  datalist.innerHTML = '';
  for (let nombre in clientesGuardados) {
    let opcion = document.createElement('option');
    opcion.value = nombre;
    datalist.appendChild(opcion);
  }
}
function obtenerLlavePrecio() {
  if(!ventaActual.manga || !ventaActual.talla) return null;
  const catTalla = (ventaActual.talla === 'XL' || ventaActual.talla === 'XG' || ventaActual.talla === 'Unitalla') ? ventaActual.talla : 'Normal';
  return `${ventaActual.manga}_${catTalla}`;
}
function buscarPrecioCliente() {
  const nombre = document.getElementById('input-cliente').value.trim();
  const llave = obtenerLlavePrecio();
  if (llave && clientesGuardados[nombre] && clientesGuardados[nombre][llave]) {
    document.getElementById('input-precio').value = clientesGuardados[nombre][llave];
    recalcularDesdeUnitario();
  }
}

// ================= VENTA RÁPIDA / SELECCIÓN =================
function aplicarPreset(manga, estilo, talla, precio) {
  ventaActual.manga = manga; ventaActual.estilo = estilo; ventaActual.talla = talla;
  marcarSeleccion('manga', manga); marcarSeleccion('estilo', estilo); marcarSeleccion('talla', talla);
  document.getElementById('input-cantidad').value = '1';
  // El precio del preset manda. Antes aquí se llamaba a buscarPrecioCliente()
  // y si ese cliente ya tenía un precio guardado, por ejemplo 150, lo pisaba.
  document.getElementById('input-precio').value = precio;
  recalcularDesdeUnitario();
}
function marcarSeleccion(categoria, valor) {
  document.querySelectorAll('#grupo-' + categoria + ' .btn-opcion').forEach(function(btn) {
    btn.classList.toggle('seleccionado', btn.textContent.trim().toLowerCase().indexOf(valor.toLowerCase()) !== -1 || btn.textContent.trim() === valor);
  });
  // Corrección para tallas numéricas: marcar por texto exacto
  if (categoria === 'talla') {
    document.querySelectorAll('#grupo-talla .btn-opcion').forEach(function(btn) {
      btn.classList.toggle('seleccionado', btn.textContent.trim() === valor);
    });
  }
}
function seleccionar(categoria, valor, evento) {
  ventaActual[categoria] = valor;
  const botones = document.querySelectorAll(`#grupo-${categoria} .btn-opcion`);
  botones.forEach(btn => btn.classList.remove('seleccionado'));
  evento.target.classList.add('seleccionado');
  // XG disponible para manga corta y manga larga, sin restricción.
  buscarPrecioCliente();
}
function seleccionarPago(metodo, evento) {
  ventaActual.metodoPago = metodo;
  document.querySelectorAll('#grupo-pago .btn-opcion').forEach(function(b) { b.classList.remove('seleccionado'); });
  evento.target.classList.add('seleccionado');
}
function cambiarCantidadBoton(cambio) {
  const inputCant = document.getElementById('input-cantidad');
  let actual = parseInt(inputCant.value) || 0;
  actual += cambio;
  if (actual < 1) actual = 1;
  inputCant.value = actual;
  recalcularDesdeUnitario();
}
function recalcularDesdeUnitario() {
  const precio = parseFloat(document.getElementById('input-precio').value) || 0;
  const cant = parseInt(document.getElementById('input-cantidad').value) || 1;
  const total = precio * cant;
  document.getElementById('input-total').value = precio > 0 ? total : '';
}
function recalcularDesdeTotal() {
  const total = parseFloat(document.getElementById('input-total').value) || 0;
  const cant = parseInt(document.getElementById('input-cantidad').value) || 1;
  if(total > 0 && cant > 0) {
    const precioUnitario = total / cant;
    document.getElementById('input-precio').value = precioUnitario % 1 === 0 ? precioUnitario : precioUnitario.toFixed(2);
  } else {
    document.getElementById('input-precio').value = '';
  }
}
function registrarVenta() {
  let cliente = document.getElementById('input-cliente').value.trim();
  const precioUnitario = parseFloat(document.getElementById('input-precio').value);
  const cantidad = parseInt(document.getElementById('input-cantidad').value) || 1;
  const totalCobrado = parseFloat(document.getElementById('input-total').value);
  if (!ventaActual.manga || !ventaActual.estilo || !ventaActual.talla || !precioUnitario || !totalCobrado || cantidad < 1) {
    alert("Completa los botones de playera, la cantidad y el precio."); return;
  }
  if (cliente === "") cliente = "Público General";
  const llave = obtenerLlavePrecio();
  if (cliente !== "Público General" && llave) {
    if(!clientesGuardados[cliente]) clientesGuardados[cliente] = {};
    clientesGuardados[cliente][llave] = precioUnitario;
  }
  var nuevaVenta = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    fecha: obtenerFechaLocal(),
    cliente: cliente,
    manga: ventaActual.manga,
    estilo: ventaActual.estilo,
    talla: ventaActual.talla,
    cantidad: cantidad,
    precioUnitario: precioUnitario,
    totalDinero: totalCobrado,
    metodoPago: ventaActual.metodoPago || 'Efectivo',
    estado: 'activa',
    corteHecho: false
  };
  historialVentas.push(nuevaVenta);
  ultimaVentaId = nuevaVenta.id;
  guardarTodo();
  // UX vendedor: el producto queda para la siguiente venta, solo se limpia cliente y cantidad
  document.getElementById('input-cliente').value = '';
  document.getElementById('input-precio').value = '';
  document.getElementById('input-total').value = '';
  document.getElementById('input-cantidad').value = '1';
  cargarClientes();
  mostrarToast("Venta registrada: $" + totalCobrado.toFixed(2), true);
  if (navigator.vibrate) navigator.vibrate(20);
}

// ================= EXPORTAR TXT - PARA BI =================
// Formato: fecha;cliente;manga;estilo;talla;cantidad;precio_unitario;total;metodo_pago;estado;corte
// Separador ; para que Excel México lo abra directo. Sin folio, sin descuento.
function limpiarTextoCSV(texto) {
  return String(texto == null ? '' : texto).replace(/;/g, ',').replace(/\n/g, ' ').trim();
}
function ventasParaExportar(tipo) {
  var activas = historialVentas.filter(function(v) { return v.estado !== 'anulada'; });
  if (tipo === 'hoy') return activas.filter(function(v) { return estaEnRango(v.fecha, 'hoy'); });
  if (tipo === 'periodo') return activas.filter(function(v) { return estaEnRango(v.fecha, filtroAnalitica); });
  if (tipo === 'nuevas') {
    var ultima = null;
    try { ultima = localStorage.getItem('jyj_ultima_exportacion'); } catch (e) {}
    if (!ultima) return activas;
    return activas.filter(function(v) { return v.fecha > ultima; });
  }
  return activas;
}
function generarContenidoTXT(ventas) {
  var lineas = [];
  lineas.push('fecha;cliente;manga;estilo;talla;cantidad;precio_unitario;total;metodo_pago;estado;corte');
  ventas.forEach(function(v) {
    lineas.push([
      v.fecha,
      limpiarTextoCSV(v.cliente),
      limpiarTextoCSV(v.manga),
      limpiarTextoCSV(v.estilo),
      limpiarTextoCSV(v.talla),
      v.cantidad,
      v.precioUnitario,
      v.totalDinero,
      limpiarTextoCSV(v.metodoPago || 'Efectivo'),
      limpiarTextoCSV(v.estado || 'activa'),
      v.corteHecho ? 'si' : 'no'
    ].join(';'));
  });
  // Resumen al final, útil para verificar sin abrir Excel
  var total = ventas.reduce(function(a, v) { return a + (v.totalDinero || 0); }, 0);
  var piezas = ventas.reduce(function(a, v) { return a + (v.cantidad || 0); }, 0);
  lineas.push('');
  lineas.push('RESUMEN;ventas;' + ventas.length + ';piezas;' + piezas + ';total;' + total.toFixed(2));
  return lineas.join('\n');
}
function nombreArchivoTXT(tipo) {
  var hoy = new Date();
  var f = hoy.getFullYear() + '-' + String(hoy.getMonth() + 1).padStart(2, '0') + '-' + String(hoy.getDate()).padStart(2, '0');
  if (tipo === 'todo') return 'ventas_jyj_todo_' + f + '.txt';
  if (tipo === 'periodo') return 'ventas_jyj_' + filtroAnalitica + '_' + f + '.txt';
  return 'ventas_jyj_' + f + '.txt';
}
function exportarTXT(tipo) {
  var ventas = ventasParaExportar(tipo);
  if (ventas.length === 0) { alert('No hay ventas para exportar en este filtro.'); return; }
  var contenido = generarContenidoTXT(ventas);
  var nombre = nombreArchivoTXT(tipo);
  var blob = new Blob(['\ufeff' + contenido], { type: 'text/plain;charset=utf-8' });
  var archivo = new File([blob], nombre, { type: 'text/plain' });
  // iPhone: compartir a Archivos / WhatsApp / Correo, funciona sin internet
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    navigator.share({ files: [archivo], title: 'Ventas J&J', text: 'Ventas J&J - ' + ventas.length + ' ventas' }).then(function() {
      marcarExportacion();
    }).catch(function() { descargarArchivo(blob, nombre); });
  } else if (navigator.share) {
    navigator.share({ title: 'Ventas J&J', text: contenido }).catch(function() { descargarArchivo(blob, nombre); });
  } else {
    descargarArchivo(blob, nombre);
  }
}
function descargarArchivo(blob, nombre) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click();
  setTimeout(function() { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
  marcarExportacion();
}
function marcarExportacion() {
  try {
    var ahora = obtenerFechaLocal();
    localStorage.setItem('jyj_ultima_exportacion', ahora);
    localStorage.setItem('jyj_ultima_exportacion_texto', new Date().toLocaleString('es-MX'));
  } catch (e) {}
  actualizarTextoExportacion();
  mostrarToast('Exportado. Revisa Archivos o WhatsApp.', false);
}
function actualizarTextoExportacion() {
  var el = document.getElementById('texto-ultima-exportacion');
  if (!el) return;
  var txt = 'nunca';
  try { txt = localStorage.getItem('jyj_ultima_exportacion_texto') || 'nunca'; } catch (e) {}
  el.innerText = 'Última exportación: ' + txt + '. Exporta al final del día, con o sin internet.';
}

// ================= CAJA =================
function ventasActivas() {
  return historialVentas.filter(function(v) { return !v.corteHecho && v.estado !== 'anulada'; });
}
function mostrarListaVentas() {
  const contenedor = document.getElementById('contenedor-lista-ventas');
  if (!contenedor) return;
  contenedor.innerHTML = '';
  const ventasAct = ventasActivas();
  let dineroEfectivo = 0, dineroOtros = 0;
  ventasAct.forEach(function(v) {
    if (v.metodoPago === 'Efectivo') dineroEfectivo += v.totalDinero;
    else dineroOtros += v.totalDinero;
  });
  document.getElementById('turno-dinero').innerText = '$' + dineroEfectivo.toFixed(2);
  document.getElementById('turno-otros').innerText = '$' + dineroOtros.toFixed(2) + ' en transferencia / tarjeta';
  actualizarTextoExportacion();
  if (ventasAct.length === 0) {
    contenedor.innerHTML = '<p style="text-align:center; margin-top:30px; color:var(--gris);">Caja limpia. No hay ventas nuevas.</p>';
    return;
  }
  [...ventasAct].reverse().forEach(function(venta) {
    const fechaFormat = new Date(venta.fecha).toLocaleDateString('es-MX', {hour: '2-digit', minute:'2-digit'});
    contenedor.innerHTML += `
      <div class="tarjeta-venta">
        <span class="venta-fecha">${fechaFormat}</span>
        <div class="venta-cliente">${venta.cliente}</div>
        <div class="venta-detalles">${venta.cantidad} pzs - M. ${venta.manga}, ${venta.estilo} (T. ${venta.talla})</div>
        <div class="venta-detalles">A $${venta.precioUnitario} c/u · ${venta.metodoPago || 'Efectivo'}</div>
        <div class="venta-total">Pagó: $${venta.totalDinero}</div>
        <div class="botones-venta">
          <button class="btn-accion-chico btn-editar" onclick="abrirEdicion(${venta.id})">Corregir</button>
          <button class="btn-accion-chico btn-anular" onclick="abrirAnular(${venta.id})">Anular</button>
        </div>
      </div>`;
  });
}
function abrirModalCorte() {
  const ventasAct = ventasActivas();
  if(ventasAct.length === 0) { alert("La caja ya está en $0. No hay nada que cortar."); return; }
  let totalEfectivo = 0, totalOtros = 0, totalPiezas = 0;
  ventasAct.forEach(function(v) {
    if (v.metodoPago === 'Efectivo') totalEfectivo += v.totalDinero; else totalOtros += v.totalDinero;
    totalPiezas += v.cantidad;
  });
  document.getElementById('resumen-corte-dinero').innerText = '$' + totalEfectivo.toFixed(2);
  document.getElementById('resumen-corte-piezas').innerText = totalPiezas;
  document.getElementById('resumen-corte-otros').innerText = '$' + totalOtros.toFixed(2);
  document.getElementById('ventana-corte').classList.remove('hidden');
}
function cerrarModalCorte() { document.getElementById('ventana-corte').classList.add('hidden'); }
function confirmarCorte() {
  historialVentas.forEach(function(v) { if(!v.corteHecho && v.estado !== 'anulada') v.corteHecho = true; });
  guardarTodo();
  cerrarModalCorte();
  mostrarListaVentas();
  alert("Cierre de turno exitoso. La caja está en $0.");
}
function cerrarDiaYExportar() {
  var ventasHoy = ventasParaExportar('hoy');
  if (ventasHoy.length === 0 && ventasActivas().length === 0) { alert('No hay ventas hoy para cerrar.'); return; }
  if (confirm('¿Cerrar el día? Se vacía la caja y se exporta el .txt de hoy.')) {
    exportarTXT('hoy');
    historialVentas.forEach(function(v) { if(!v.corteHecho && v.estado !== 'anulada') v.corteHecho = true; });
    guardarTodo();
    mostrarListaVentas();
  }
}

// ================= HISTORIAL / CRUD =================
function mostrarHistorial() {
  var cont = document.getElementById('contenedor-historial');
  if (!cont) return;
  var q = (document.getElementById('input-buscar').value || '').toLowerCase().trim();
  var fEstado = document.getElementById('filtro-estado').value;
  var fPago = document.getElementById('filtro-pago').value;
  var lista = historialVentas.filter(function(v) {
    if (fEstado !== 'todas' && v.estado !== fEstado) return false;
    if (fPago !== 'todos' && (v.metodoPago || 'Efectivo') !== fPago) return false;
    if (q) {
      var texto = (v.cliente + ' ' + v.manga + ' ' + v.estilo + ' ' + v.talla + ' ' + (v.metodoPago || '')).toLowerCase();
      if (texto.indexOf(q) === -1) return false;
    }
    return true;
  });
  var total = lista.filter(function(v) { return v.estado !== 'anulada'; }).reduce(function(a, v) { return a + v.totalDinero; }, 0);
  document.getElementById('texto-historial-total').innerText = lista.length + ' ventas · $' + total.toFixed(2) + ' en activas';
  if (lista.length === 0) { cont.innerHTML = '<p style="text-align:center; margin-top:30px; color:var(--gris);">Sin resultados. Cambia el filtro o la búsqueda.</p>'; return; }
  cont.innerHTML = '';
  [...lista].reverse().forEach(function(venta) {
    var fechaFormat = new Date(venta.fecha).toLocaleDateString('es-MX', {hour: '2-digit', minute:'2-digit'});
    var etiquetaEstado = venta.estado === 'anulada' ? '<span class="etiqueta-anulada">ANULADA · ' + (venta.motivoAnulacion || '') + '</span>' : '';
    var botones = venta.estado === 'anulada'
      ? '<button class="btn-accion-chico btn-editar" onclick="restaurarVenta(' + venta.id + ')">Restaurar</button>'
      : '<button class="btn-accion-chico btn-editar" onclick="abrirEdicion(' + venta.id + ')">Corregir</button><button class="btn-accion-chico btn-anular" onclick="abrirAnular(' + venta.id + ')">Anular</button>';
    cont.innerHTML += `
      <div class="tarjeta-venta ${venta.estado === 'anulada' ? 'anulada' : ''}">
        <span class="venta-fecha">${fechaFormat}</span>
        <div class="venta-cliente">${venta.cliente} ${etiquetaEstado}</div>
        <div class="venta-detalles">${venta.cantidad} pzs - M. ${venta.manga}, ${venta.estilo} (T. ${venta.talla})</div>
        <div class="venta-detalles">A $${venta.precioUnitario} c/u · ${venta.metodoPago || 'Efectivo'} ${venta.corteHecho ? '· Cortada' : '· En caja'}</div>
        <div class="venta-total">$${venta.totalDinero}</div>
        <div class="botones-venta">${botones}</div>
      </div>`;
  });
}

// ================= EDICIÓN COMPLETA =================
function abrirEdicion(id) {
  const venta = historialVentas.find(function(v) { return v.id === id; });
  if (!venta) return;
  idVentaEditando = id;
  ventaEditando = { manga: venta.manga, estilo: venta.estilo, talla: venta.talla, metodoPago: venta.metodoPago || 'Efectivo' };
  document.getElementById('texto-editar-info').innerText = venta.cliente + ' - Manga ' + venta.manga + ', ' + venta.estilo;
  document.getElementById('input-cliente-edicion').value = venta.cliente;
  document.getElementById('input-cantidad-edicion').value = venta.cantidad;
  document.getElementById('input-precio-edicion').value = venta.precioUnitario;
  marcarSeleccionEdicion('manga', venta.manga);
  marcarSeleccionEdicion('estilo', venta.estilo);
  marcarSeleccionEdicion('talla', venta.talla);
  marcarSeleccionEdicion('metodoPago', venta.metodoPago || 'Efectivo');
  document.getElementById('ventana-editar').classList.remove('hidden');
}
function marcarSeleccionEdicion(categoria, valor) {
  var mapa = { manga: 'grupo-manga-edicion', estilo: 'grupo-estilo-edicion', talla: 'grupo-talla-edicion', metodoPago: 'grupo-pago-edicion' };
  document.querySelectorAll('#' + mapa[categoria] + ' .btn-opcion').forEach(function(btn) {
    btn.classList.toggle('seleccionado', btn.textContent.trim() === valor || btn.textContent.trim().indexOf(valor) !== -1);
  });
}
function seleccionarEdicion(categoria, valor, evento) {
  ventaEditando[categoria] = valor;
  var mapa = { manga: 'grupo-manga-edicion', estilo: 'grupo-estilo-edicion', talla: 'grupo-talla-edicion', metodoPago: 'grupo-pago-edicion' };
  document.querySelectorAll('#' + mapa[categoria] + ' .btn-opcion').forEach(function(b) { b.classList.remove('seleccionado'); });
  evento.target.classList.add('seleccionado');
}
function cerrarEdicion() { document.getElementById('ventana-editar').classList.add('hidden'); idVentaEditando = null; }
function cambiarCantidadEdicion(cambio) {
  const input = document.getElementById('input-cantidad-edicion');
  let actual = parseInt(input.value) || 0;
  actual += cambio;
  if (actual < 1) actual = 1;
  input.value = actual;
}
function guardarCorreccion() {
  const nuevoPrecio = parseFloat(document.getElementById('input-precio-edicion').value);
  const nuevaCantidad = parseInt(document.getElementById('input-cantidad-edicion').value);
  const nuevoCliente = document.getElementById('input-cliente-edicion').value.trim() || 'Público General';
  if (!nuevoPrecio || nuevoPrecio <= 0 || !nuevaCantidad || nuevaCantidad <= 0) { alert("Datos inválidos."); return; }
  if (!ventaEditando.manga || !ventaEditando.estilo || !ventaEditando.talla) { alert("Elige manga, estilo y talla."); return; }
  const index = historialVentas.findIndex(function(v) { return v.id === idVentaEditando; });
  if (index !== -1) {
    var anterior = historialVentas[index];
    historialVentas[index] = Object.assign({}, anterior, {
      cliente: nuevoCliente,
      manga: ventaEditando.manga,
      estilo: ventaEditando.estilo,
      talla: ventaEditando.talla,
      metodoPago: ventaEditando.metodoPago || 'Efectivo',
      cantidad: nuevaCantidad,
      precioUnitario: nuevoPrecio,
      totalDinero: nuevaCantidad * nuevoPrecio,
      editadaEn: obtenerFechaLocal()
    });
    guardarTodo();
  }
  cerrarEdicion(); mostrarListaVentas(); mostrarHistorial();
  mostrarToast('Venta corregida', false);
}

// ================= ANULAR / RESTAURAR (soft delete) =================
function abrirAnular(id) {
  const venta = historialVentas.find(function(v) { return v.id === id; });
  if (!venta) return;
  idVentaAnular = id;
  document.getElementById('texto-anular-info').innerText = venta.cliente + ' - $' + venta.totalDinero + ' · ' + venta.cantidad + ' pzs ' + venta.manga + ' ' + venta.estilo + ' T.' + venta.talla;
  document.getElementById('ventana-anular').classList.remove('hidden');
}
function cerrarAnular() { document.getElementById('ventana-anular').classList.add('hidden'); idVentaAnular = null; }
function confirmarAnular() {
  var motivo = document.getElementById('input-motivo-anular').value;
  var idx = historialVentas.findIndex(function(v) { return v.id === idVentaAnular; });
  if (idx !== -1) {
    historialVentas[idx].estado = 'anulada';
    historialVentas[idx].motivoAnulacion = motivo;
    historialVentas[idx].anuladaEn = obtenerFechaLocal();
    guardarTodo();
  }
  cerrarAnular(); mostrarListaVentas(); mostrarHistorial();
  mostrarToast('Venta anulada. Queda en historial.', false);
}
function restaurarVenta(id) {
  var idx = historialVentas.findIndex(function(v) { return v.id === id; });
  if (idx !== -1) {
    historialVentas[idx].estado = 'activa';
    delete historialVentas[idx].motivoAnulacion;
    guardarTodo();
    mostrarListaVentas(); mostrarHistorial();
  }
}

// ================= ANALÍTICAS + BI BÁSICO =================
function cambiarFiltroTiempo(filtro, evento) {
  filtroAnalitica = filtro;
  document.querySelectorAll('.btn-tiempo').forEach(function(btn) { btn.classList.remove('activo'); });
  evento.target.classList.add('activo');
  generarAnaliticas();
}
function generarAnaliticas() {
  let granTotalDinero = 0;
  let granTotalPiezas = 0;
  let numVentas = 0;
  let stats = {
    mangaCorta: 0, mangaLarga: 0, lisa: 0, combinada: 0,
    tallas: { '34':0, '36':0, '38':0, '40':0, 'XL':0, 'XG':0, 'Unitalla':0 },
    ventasPorDia: {}, porProducto: {}, porCliente: {}, porPago: {}
  };
  const ventasFiltradas = historialVentas.filter(function(v) { return v.estado !== 'anulada' && estaEnRango(v.fecha, filtroAnalitica); });
  ventasFiltradas.forEach(function(venta) {
    granTotalDinero += venta.totalDinero;
    granTotalPiezas += venta.cantidad;
    numVentas += 1;
    if (venta.manga === 'Corta') stats.mangaCorta += venta.cantidad;
    if (venta.manga === 'Larga') stats.mangaLarga += venta.cantidad;
    if (venta.estilo === 'Lisa') stats.lisa += venta.cantidad;
    if (venta.estilo === 'Combinada') stats.combinada += venta.cantidad;
    if (stats.tallas[venta.talla] !== undefined) stats.tallas[venta.talla] += venta.cantidad;
    var claveProd = venta.manga + ' ' + venta.estilo + ' T.' + venta.talla;
    stats.porProducto[claveProd] = (stats.porProducto[claveProd] || 0) + venta.cantidad;
    stats.porCliente[venta.cliente] = (stats.porCliente[venta.cliente] || 0) + venta.totalDinero;
    var pago = venta.metodoPago || 'Efectivo';
    stats.porPago[pago] = (stats.porPago[pago] || 0) + venta.totalDinero;
    const fechaCorta = new Date(venta.fecha).toLocaleDateString('es-MX', {day: 'numeric', month: 'short'});
    if(!stats.ventasPorDia[fechaCorta]) stats.ventasPorDia[fechaCorta] = 0;
    stats.ventasPorDia[fechaCorta] += venta.cantidad;
  });
  document.getElementById('corte-dinero').innerText = '$' + granTotalDinero.toFixed(2);
  document.getElementById('corte-piezas').innerText = granTotalPiezas;
  document.getElementById('corte-ticket').innerText = numVentas > 0 ? '$' + (granTotalDinero / numVentas).toFixed(2) : '$0';
  // Mejor producto y mejor cliente
  var mejorProd = Object.keys(stats.porProducto).sort(function(a,b) { return stats.porProducto[b] - stats.porProducto[a]; })[0];
  document.getElementById('mejor-producto').innerText = mejorProd ? '' + mejorProd + ' — ' + stats.porProducto[mejorProd] + ' pzs' : 'Sin datos';
  var mejorCli = Object.keys(stats.porCliente).sort(function(a,b) { return stats.porCliente[b] - stats.porCliente[a]; })[0];
  document.getElementById('mejor-cliente').innerText = mejorCli ? 'Mejor cliente: ' + mejorCli + ' — $' + stats.porCliente[mejorCli].toFixed(2) : 'Sin datos';
  // Pagos
  var contPagos = document.getElementById('grafica-pagos');
  contPagos.innerHTML = '';
  var maxPago = Math.max.apply(null, Object.values(stats.porPago).concat([1]));
  Object.keys(stats.porPago).forEach(function(pago) {
    var pct = (stats.porPago[pago] / maxPago) * 100;
    contPagos.innerHTML += '<div class="barra-talla-fila"><span class="etiqueta-talla" style="width:110px">' + pago + '</span><div class="contenedor-barra-talla"><div class="relleno-talla" style="width:' + pct + '%"></div><span class="numero-talla">$' + stats.porPago[pago].toFixed(2) + '</span></div></div>';
  });
  if (Object.keys(stats.porPago).length === 0) contPagos.innerHTML = '<p style="color:var(--gris)">Sin datos</p>';
  // Tendencia - ordenada por fecha real usando la primera aparición ordenada
  const contenedorTendencia = document.getElementById('grafica-tendencia');
  contenedorTendencia.innerHTML = '';
  const dias = Object.keys(stats.ventasPorDia);
  if(dias.length === 0) {
    contenedorTendencia.innerHTML = '<p style="color:var(--gris); width:100%; text-align:center;">Sin datos para graficar</p>';
  } else {
    const diasMostrar = dias.slice(-6);
    let maxPiezasDia = Math.max.apply(null, Object.values(stats.ventasPorDia));
    if(maxPiezasDia === 0) maxPiezasDia = 1;
    diasMostrar.forEach(function(dia) {
      const cant = stats.ventasPorDia[dia];
      const heightPorcentaje = (cant / maxPiezasDia) * 100;
      contenedorTendencia.innerHTML += `
        <div class="columna-tendencia">
          <span style="font-size:0.75rem; color:var(--azul-ios); font-weight:bold; margin-bottom:2px;">${cant}</span>
          <div class="barra-vertical" style="height: ${heightPorcentaje}%;"></div>
          <span class="etiqueta-tiempo">${dia.split(' ')[0]}</span>
        </div>`;
    });
  }
  let totalMangas = stats.mangaCorta + stats.mangaLarga || 1;
  document.getElementById('stat-corta').innerText = stats.mangaCorta;
  document.getElementById('stat-larga').innerText = stats.mangaLarga;
  document.getElementById('barra-corta').style.width = `${(stats.mangaCorta / totalMangas) * 100}%`;
  document.getElementById('barra-larga').style.width = `${(stats.mangaLarga / totalMangas) * 100}%`;
  let totalEstilo = stats.lisa + stats.combinada || 1;
  document.getElementById('stat-lisa').innerText = stats.lisa;
  document.getElementById('stat-combinada').innerText = stats.combinada;
  document.getElementById('barra-lisa').style.width = `${(stats.lisa / totalEstilo) * 100}%`;
  document.getElementById('barra-combinada').style.width = `${(stats.combinada / totalEstilo) * 100}%`;
  const contenedorTallas = document.getElementById('grafica-tallas');
  contenedorTallas.innerHTML = '';
  let maxTalla = Math.max.apply(null, Object.values(stats.tallas));
  if (maxTalla === 0) maxTalla = 1;
  for (let t in stats.tallas) {
    if (stats.tallas[t] > 0) {
      let porcentaje = (stats.tallas[t] / maxTalla) * 100;
      contenedorTallas.innerHTML += `
        <div class="barra-talla-fila">
          <span class="etiqueta-talla">${t}</span>
          <div class="contenedor-barra-talla">
            <div class="relleno-talla" style="width: ${porcentaje}%;"></div>
            <span class="numero-talla">${stats.tallas[t]} pzs</span>
          </div>
        </div>`;
    }
  }
}

// ================= NAVEGACIÓN =================
function cambiarPantalla(pantalla) {
  ['venta','lista','historial','corte'].forEach(function(p) {
    var el = document.getElementById('pantalla-' + p);
    if (el) el.classList.add('hidden');
    var nav = document.getElementById('nav-' + p);
    if (nav) nav.classList.remove('activo');
  });
  document.getElementById('pantalla-' + pantalla).classList.remove('hidden');
  document.getElementById('nav-' + pantalla).classList.add('activo');
  if (pantalla === 'corte') generarAnaliticas();
  if (pantalla === 'lista') mostrarListaVentas();
  if (pantalla === 'historial') mostrarHistorial();
}

// Inicio
cargarDatosIniciales();
