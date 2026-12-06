let historialVentas = [];
let clientesGuardados = {};
let configFinanciera = { costosFijos: 0, costoPieza: 0 };
let syncUrl = '';
let subiendoNube = false;
let ventaActual = { manga: '', estilo: '', talla: '', metodoPago: 'Efectivo' };
let ventaEditando = { manga: '', estilo: '', talla: '', metodoPago: 'Efectivo' };
let idVentaEditando = null;
let idVentaAnular = null;
let filtroAnalitica = 'hoy';
let ultimaVentaId = null;
let temporizadorToast = null;
let dbPromise = null;

function generarUUID() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    var r = Math.random() * 16 | 0;
    var v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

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
  }).catch(function() {});
}
function idbBorrar(store, key) {
  return abrirDB().then(function(db) {
    if (!db) return;
    return new Promise(function(res) {
      var tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = function() { res(); };
      tx.onerror = function() { res(); };
    });
  }).catch(function() {});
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
  }).catch(function() { return null; });
}
function guardarLocalStorage() {
  try {
    localStorage.setItem('ventasPlayerasV3', JSON.stringify(historialVentas));
    localStorage.setItem('directorioClientesV3', JSON.stringify(clientesGuardados));
    localStorage.setItem('jyj_config_financiera', JSON.stringify(configFinanciera));
    localStorage.setItem('jyj_sync_url', syncUrl || '');
  } catch (e) {}
}
function guardarTodo() {
  guardarLocalStorage();
  historialVentas.forEach(function(v) { void idbPoner('ventas', v); });
  void idbPoner('meta', { clave: 'clientes', valor: clientesGuardados });
  void idbPoner('meta', { clave: 'finanzas', valor: configFinanciera });
  actualizarIndicadorSync();
}
function cargarDatosIniciales() {
  var lsVentas = [];
  var lsClientes = {};
  var lsFinanzas = { costosFijos: 0, costoPieza: 0 };
  try {
    lsVentas = JSON.parse(localStorage.getItem('ventasPlayerasV3')) || [];
    lsClientes = JSON.parse(localStorage.getItem('directorioClientesV3')) || {};
    lsFinanzas = JSON.parse(localStorage.getItem('jyj_config_financiera')) || { costosFijos: 0, costoPieza: 0 };
    syncUrl = localStorage.getItem('jyj_sync_url') || '';
  } catch (e) {}
  return Promise.all([idbLeerTodo('ventas'), idbLeerTodo('meta')]).then(function(resultados) {
    var idbVentas = resultados[0];
    var idbMeta = resultados[1] || [];
    if (idbVentas && idbVentas.length > 0) {
      historialVentas = idbVentas;
    } else if (lsVentas.length > 0) {
      historialVentas = lsVentas;
      historialVentas.forEach(function(v) { void idbPoner('ventas', v); });
    } else {
      historialVentas = [];
    }
    var metaFin = idbMeta.find(function(m) { return m.clave === 'finanzas'; });
    configFinanciera = (metaFin && metaFin.valor) ? metaFin.valor : lsFinanzas;
    var metaCli = idbMeta.find(function(m) { return m.clave === 'clientes'; });
    if (metaCli && metaCli.valor && Object.keys(lsClientes).length === 0) {
      clientesGuardados = metaCli.valor;
    } else {
      clientesGuardados = lsClientes;
    }

    var huboMigracion = false;
    historialVentas.forEach(function(v) {
      if (!v.estado) v.estado = 'activa';
      if (!v.metodoPago) v.metodoPago = 'Efectivo';
      if (typeof v.corteHecho === 'undefined') v.corteHecho = false;
      if (!v.uuid) { v.uuid = generarUUID(); huboMigracion = true; }
      if (!v.syncStatus) { v.syncStatus = 'pendiente'; huboMigracion = true; }
    });
    if (huboMigracion) guardarTodo();
    clientesGuardados = clientesGuardados || {};
    cargarClientes();
    actualizarTextoExportacion();
    actualizarIndicadorSync();
    if (syncUrl && navigator.onLine) void subirNube(false);
  }).catch(function() {});
}

// ================= UTILIDADES DE FECHA =================
function obtenerFechaLocal() { return new Date().toISOString(); }
function claveDiaLocal(fecha) {
  var d = new Date(fecha);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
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

// ================= OFFLINE, RESPALDO LOCAL Y NUBE OPCIONAL =================
function actualizarIndicadorSync() {
  var nuevas = ventasParaExportar('nuevas').length;
  var pendientesNube = historialVentas.filter(function(v) { return v.syncStatus !== 'sincronizado'; }).length;

  var b = document.getElementById('banner-offline');
  if (b) {
    if (navigator.onLine === false) {
      b.style.background = '#fff3cd';
      b.style.color = '#7a4a00';
      b.style.cursor = 'default';
      b.onclick = null;
      b.innerText = nuevas > 0
        ? 'Sin internet — ' + nuevas + ' ventas nuevas guardadas en el teléfono'
        : 'Sin internet — guardando en el teléfono';
      b.classList.remove('hidden');
    } else if (nuevas > 0) {
      b.style.background = '#e5f1ff';
      b.style.color = '#007aff';
      b.style.cursor = 'pointer';
      b.innerText = 'Conexión lista — Toca aquí para respaldar ' + nuevas + ' ventas nuevas';
      b.onclick = function() { respaldarNuevas(true); };
      b.classList.remove('hidden');
    } else {
      b.onclick = null;
      b.classList.add('hidden');
    }
  }
  var txt = document.getElementById('estado-sync-texto');
  if (txt) {
    txt.innerText = nuevas === 0
      ? 'Respaldo al día (0 ventas nuevas)'
      : 'Respaldo pendiente: ' + nuevas + ' ventas nuevas';
  }
  var elNube = document.getElementById('texto-nube-estado');
  if (elNube) {
    if (!syncUrl) {
      elNube.innerText = 'Sin URL configurada (trabajando solo local).';
    } else if (subiendoNube) {
      elNube.innerText = 'Subiendo ' + pendientesNube + ' registros...';
    } else {
      elNube.innerText = pendientesNube === 0
        ? 'Nube al día (0 pendientes).'
        : 'Pendientes por subir a la nube: ' + pendientesNube;
    }
  }
}
function actualizarBannerOffline() {
  actualizarIndicadorSync();
}
function respaldarNuevas(manual) {
  var nuevas = ventasParaExportar('nuevas');
  if (nuevas.length === 0) {
    if (manual) mostrarToast('Todo está respaldado (0 ventas nuevas).', false);
    return;
  }
  exportarTXT('nuevas');
}
function guardarSyncUrl() {
  var input = document.getElementById('input-sync-url');
  syncUrl = (input ? input.value : '').trim();
  guardarLocalStorage();
  actualizarIndicadorSync();
  mostrarToast(syncUrl ? 'URL guardada. Intentando subir...' : 'URL eliminada (modo solo local).', false);
  if (syncUrl && navigator.onLine) void subirNube(true);
}
async function subirNube(manual) {
  if (!syncUrl) {
    if (manual) mostrarToast('Primero pega y guarda la URL de tu Google Apps Script.', false);
    return;
  }
  if (navigator.onLine === false) {
    if (manual) mostrarToast('Sin internet. Se subirá cuando vuelva la conexión.', false);
    return;
  }
  if (subiendoNube) return;
  var pendientes = historialVentas.filter(function(v) { return v.syncStatus !== 'sincronizado'; });
  if (pendientes.length === 0) {
    if (manual) mostrarToast('La nube ya está al día.', false);
    return;
  }

  subiendoNube = true;
  actualizarIndicadorSync();
  try {
    var resp = await fetch(syncUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ventas: pendientes })
    });
    if (resp.type !== 'opaque' && !resp.ok) throw new Error('HTTP ' + resp.status);
    pendientes.forEach(function(v) {
      v.syncStatus = 'sincronizado';
      void idbPoner('ventas', v);
    });
    guardarLocalStorage();
    if (manual) mostrarToast('Subidas ' + pendientes.length + ' ventas a la nube.', false);
  } catch (e) {
    if (manual) mostrarToast('No se pudo subir. Revisa la URL o tu conexión.', false);
  } finally {
    subiendoNube = false;
    actualizarIndicadorSync();
  }
}

window.addEventListener('online', function() {
  actualizarIndicadorSync();
  if (syncUrl) {
    void subirNube(false);
  } else {
    var nuevas = ventasParaExportar('nuevas').length;
    if (nuevas > 0) mostrarToast('Conexión recuperada: ' + nuevas + ' ventas listas para respaldar', false);
  }
});
window.addEventListener('offline', actualizarIndicadorSync);
document.addEventListener('visibilitychange', function() {
  if (document.visibilityState === 'visible') {
    actualizarIndicadorSync();
    if (syncUrl && navigator.onLine) void subirNube(false);
  }
});

// ================= RESPALDO COMPLETO (.JSON) E IMPORTACIÓN (.JSON / .TXT) =================
function exportarRespaldoJSON() {
  var paquete = {
    app: 'J&J Ventas',
    version: 1,
    exportadoEn: obtenerFechaLocal(),
    ventas: historialVentas,
    clientes: clientesGuardados,
    finanzas: configFinanciera
  };
  var hoy = new Date();
  var f = hoy.getFullYear() + '-' + String(hoy.getMonth() + 1).padStart(2, '0') + '-' + String(hoy.getDate()).padStart(2, '0');
  var nombre = 'respaldo_jyj_' + f + '.json';
  var blob = new Blob([JSON.stringify(paquete, null, 2)], { type: 'application/json' });
  var archivo = new File([blob], nombre, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    navigator.share({ files: [archivo], title: 'Respaldo J&J Ventas' }).catch(function() { descargarArchivo(blob, nombre); });
  } else {
    descargarArchivo(blob, nombre);
  }
}

function importarRespaldo(evento) {
  var archivo = evento.target.files && evento.target.files[0];
  if (!archivo) return;
  var lector = new FileReader();
  lector.onload = function(e) {
    var contenido = e.target.result || '';
    var agregadas = 0;
    try {
      if (archivo.name.toLowerCase().endsWith('.json')) {
        var data = JSON.parse(contenido);
        var lista = Array.isArray(data) ? data : (data.ventas || []);
        var existentesUUID = {};
        historialVentas.forEach(function(v) { if (v.uuid) existentesUUID[v.uuid] = true; });
        lista.forEach(function(v) {
          var uid = v.uuid || (v.fecha + '_' + v.cliente + '_' + v.totalDinero);
          if (!existentesUUID[uid]) {
            v.uuid = v.uuid || generarUUID();
            v.id = v.id || (Date.now() + Math.floor(Math.random() * 10000));
            v.estado = v.estado || 'activa';
            v.metodoPago = v.metodoPago || 'Efectivo';
            if (typeof v.corteHecho === 'undefined') v.corteHecho = true;
            v.syncStatus = v.syncStatus || 'pendiente';
            historialVentas.push(v);
            existentesUUID[uid] = true;
            agregadas++;
          }
        });
        if (data.clientes) clientesGuardados = Object.assign({}, data.clientes, clientesGuardados);
        if (data.finanzas && (data.finanzas.costosFijos || data.finanzas.costoPieza)) {
          configFinanciera = data.finanzas;
        }
      } else {
        var lineas = contenido.replace(/^\ufeff/, '').split(/\r?\n/);
        var existentesFirma = {};
        historialVentas.forEach(function(v) {
          existentesFirma[v.fecha + '|' + v.cliente + '|' + v.totalDinero + '|' + v.cantidad] = true;
        });
        lineas.forEach(function(linea, idx) {
          if (idx === 0 || !linea.trim() || linea.indexOf('RESUMEN;') === 0) return;
          var cols = linea.split(';');
          if (cols.length < 8) return;
          var fecha = cols[0].trim();
          var cliente = cols[1].trim() || 'Público General';
          var manga = cols[2].trim();
          var estilo = cols[3].trim();
          var talla = cols[4].trim();
          var cantidad = parseInt(cols[5]) || 1;
          var precioUnitario = parseFloat(cols[6]) || 0;
          var totalDinero = parseFloat(cols[7]) || 0;
          var metodoPago = (cols[8] || 'Efectivo').trim();
          var estado = (cols[9] || 'activa').trim();
          var corteHecho = (cols[10] || 'si').trim().toLowerCase() === 'si';
          var firma = fecha + '|' + cliente + '|' + totalDinero + '|' + cantidad;
          if (!existentesFirma[firma]) {
            historialVentas.push({
              id: Date.now() + idx + Math.floor(Math.random() * 1000),
              uuid: generarUUID(),
              fecha: fecha,
              cliente: cliente,
              manga: manga,
              estilo: estilo,
              talla: talla,
              cantidad: cantidad,
              precioUnitario: precioUnitario,
              totalDinero: totalDinero,
              metodoPago: metodoPago,
              estado: estado,
              corteHecho: corteHecho,
              syncStatus: 'pendiente'
            });
            existentesFirma[firma] = true;
            agregadas++;
          }
        });
      }
      guardarTodo();
      cargarClientes();
      mostrarHistorial();
      mostrarListaVentas();
      mostrarToast('Importadas ' + agregadas + ' ventas nuevas.', false);
    } catch (err) {
      alert('No se pudo leer el archivo. Verifica que sea un .json o .txt de J&J Ventas.');
    }
    evento.target.value = '';
  };
  lector.readAsText(archivo, 'UTF-8');
}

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
    var venta = historialVentas[idx];
    historialVentas.splice(idx, 1);
    guardarLocalStorage();
    void idbBorrar('ventas', venta.id);
    actualizarIndicadorSync();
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
  document.getElementById('input-precio').value = precio;
  recalcularDesdeUnitario();
}
function marcarSeleccion(categoria, valor) {
  document.querySelectorAll('#grupo-' + categoria + ' .btn-opcion').forEach(function(btn) {
    btn.classList.toggle('seleccionado', btn.textContent.trim().toLowerCase().indexOf(valor.toLowerCase()) !== -1 || btn.textContent.trim() === valor);
  });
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
    uuid: generarUUID(),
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
    corteHecho: false,
    syncStatus: 'pendiente'
  };
  historialVentas.push(nuevaVenta);
  ultimaVentaId = nuevaVenta.id;
  guardarTodo();
  if (syncUrl && navigator.onLine) void subirNube(false);
  document.getElementById('input-cliente').value = '';
  document.getElementById('input-precio').value = '';
  document.getElementById('input-total').value = '';
  document.getElementById('input-cantidad').value = '1';
  cargarClientes();
  mostrarToast("Venta registrada: $" + totalCobrado.toFixed(2), true);
  if (navigator.vibrate) navigator.vibrate(20);
}

// ================= EXPORTAR TXT - PARA BI =================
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
  if (tipo === 'nuevas') return 'ventas_jyj_nuevas_' + f + '.txt';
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
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    navigator.share({ files: [archivo], title: 'Ventas J&J', text: 'Ventas J&J - ' + ventas.length + ' ventas' }).then(function() {
      marcarExportacion();
    }).catch(function() { descargarArchivo(blob, nombre); });
  } else if (navigator.share) {
    navigator.share({ title: 'Ventas J&J', text: contenido }).then(function() {
      marcarExportacion();
    }).catch(function() { descargarArchivo(blob, nombre); });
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
  actualizarIndicadorSync();
  mostrarToast('Respaldo listo. Revisa Archivos o WhatsApp.', false);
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
  actualizarIndicadorSync();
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
  historialVentas.forEach(function(v) { if(!v.corteHecho && v.estado !== 'anulada') { v.corteHecho = true; v.syncStatus = 'pendiente'; } });
  guardarTodo();
  if (syncUrl && navigator.onLine) void subirNube(false);
  cerrarModalCorte();
  mostrarListaVentas();
  alert("Cierre de turno exitoso. La caja está en $0.");
}
function cerrarDiaYExportar() {
  var ventasHoy = ventasParaExportar('hoy');
  if (ventasHoy.length === 0 && ventasActivas().length === 0) { alert('No hay ventas hoy para cerrar.'); return; }
  if (confirm('¿Cerrar el día? Se vacía la caja y se exporta el .txt de hoy.')) {
    exportarTXT('hoy');
    historialVentas.forEach(function(v) { if(!v.corteHecho && v.estado !== 'anulada') { v.corteHecho = true; v.syncStatus = 'pendiente'; } });
    guardarTodo();
    if (syncUrl && navigator.onLine) void subirNube(false);
    mostrarListaVentas();
  }
}

// ================= HISTORIAL / CRUD =================
function mostrarHistorial() {
  var inputUrl = document.getElementById('input-sync-url');
  if (inputUrl && !inputUrl.value && syncUrl) inputUrl.value = syncUrl;
  actualizarIndicadorSync();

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
      editadaEn: obtenerFechaLocal(),
      syncStatus: 'pendiente'
    });
    guardarTodo();
    if (syncUrl && navigator.onLine) void subirNube(false);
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
    historialVentas[idx].syncStatus = 'pendiente';
    guardarTodo();
    if (syncUrl && navigator.onLine) void subirNube(false);
  }
  cerrarAnular(); mostrarListaVentas(); mostrarHistorial();
  mostrarToast('Venta anulada. Queda en historial.', false);
}
function restaurarVenta(id) {
  var idx = historialVentas.findIndex(function(v) { return v.id === id; });
  if (idx !== -1) {
    historialVentas[idx].estado = 'activa';
    delete historialVentas[idx].motivoAnulacion;
    historialVentas[idx].syncStatus = 'pendiente';
    guardarTodo();
    if (syncUrl && navigator.onLine) void subirNube(false);
    mostrarListaVentas(); mostrarHistorial();
  }
}

// ================= CONFIGURACIÓN FINANCIERA (COSTOS) =================
function abrirModalCostos() {
  document.getElementById('input-costos-fijos').value = configFinanciera.costosFijos || '';
  document.getElementById('input-costo-pieza').value = configFinanciera.costoPieza || '';
  document.getElementById('ventana-costos').classList.remove('hidden');
}
function cerrarModalCostos() {
  document.getElementById('ventana-costos').classList.add('hidden');
}
function guardarConfigFinanciera() {
  var fijos = parseFloat(document.getElementById('input-costos-fijos').value) || 0;
  var costoP = parseFloat(document.getElementById('input-costo-pieza').value) || 0;
  if (fijos < 0 || costoP < 0) { alert('Ingresa valores válidos mayores o iguales a 0.'); return; }
  configFinanciera = { costosFijos: fijos, costoPieza: costoP };
  guardarTodo();
  cerrarModalCostos();
  generarAnaliticas();
  mostrarToast('Costos guardados para análisis.', false);
}

// ================= ANALÍTICAS + PREDICCIÓN + EQUILIBRIO + PARETO =================
function cambiarFiltroTiempo(filtro, evento) {
  filtroAnalitica = filtro;
  document.querySelectorAll('.btn-tiempo').forEach(function(btn) { btn.classList.remove('activo'); });
  evento.target.classList.add('activo');
  generarAnaliticas();
}

function calcularPrediccionYRunRate() {
  var elMonto = document.getElementById('run-rate-monto');
  var elDetalle = document.getElementById('run-rate-detalle');
  var elHoy = document.getElementById('pronostico-hoy');
  var elSemana = document.getElementById('pronostico-semana');
  var elNota = document.getElementById('pronostico-nota');
  if (!elMonto) return { proyeccionMes: 0, acumuladoMes: 0 };

  var activas = historialVentas.filter(function(v) { return v.estado !== 'anulada'; });
  var hoy = new Date();
  hoy.setHours(0, 0, 0, 0);

  var ventasMes = activas.filter(function(v) { return estaEnRango(v.fecha, 'mes'); });
  var acumuladoMes = ventasMes.reduce(function(sum, v) { return sum + (v.totalDinero || 0); }, 0);
  var diasTranscurridos = Math.max(1, hoy.getDate());
  var diasTotalesMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
  var promedioDiario = acumuladoMes / diasTranscurridos;
  var proyeccionMes = promedioDiario * diasTotalesMes;

  elMonto.innerText = '$' + proyeccionMes.toFixed(2);
  if (acumuladoMes === 0) {
    elDetalle.innerText = 'Sin ventas registradas en lo que va del mes';
  } else {
    elDetalle.innerText = 'Ritmo: $' + promedioDiario.toFixed(2) + '/día · Día ' + diasTranscurridos + ' de ' + diasTotalesMes + ' ($' + acumuladoMes.toFixed(2) + ' acumulados)';
  }

  var totalesPorFecha = {};
  activas.forEach(function(v) {
    var k = claveDiaLocal(v.fecha);
    totalesPorFecha[k] = (totalesPorFecha[k] || 0) + (v.totalDinero || 0);
  });

  var sumaPorDiaSemana = [0, 0, 0, 0, 0, 0, 0];
  var conteoPorDiaSemana = [0, 0, 0, 0, 0, 0, 0];
  for (var i = 1; i <= 28; i++) {
    var d = new Date(hoy);
    d.setDate(hoy.getDate() - i);
    var k = claveDiaLocal(d);
    var dow = d.getDay();
    sumaPorDiaSemana[dow] += (totalesPorFecha[k] || 0);
    conteoPorDiaSemana[dow] += 1;
  }

  var promedioPorDiaSemana = sumaPorDiaSemana.map(function(s, idx) {
    return conteoPorDiaSemana[idx] > 0 ? s / conteoPorDiaSemana[idx] : 0;
  });

  var vendidoHoy = totalesPorFecha[claveDiaLocal(hoy)] || 0;
  var esperadoHoy = promedioPorDiaSemana[hoy.getDay()];
  var pronostico7Dias = 0;
  for (var h = 0; h < 7; h++) {
    var df = new Date(hoy);
    df.setDate(hoy.getDate() + h);
    pronostico7Dias += promedioPorDiaSemana[df.getDay()];
  }

  var nombresDias = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
  elHoy.innerText = '$' + vendidoHoy.toFixed(0) + ' / $' + esperadoHoy.toFixed(0);
  elSemana.innerText = '$' + pronostico7Dias.toFixed(2);
  elNota.innerText = 'Comparando hoy contra el promedio de tus últimos 4 ' + nombresDias[hoy.getDay()] + ' (incluye días en $0).';

  return { proyeccionMes: proyeccionMes, acumuladoMes: acumuladoMes, ventasMes: ventasMes };
}

function calcularPuntoEquilibrio(datosMes) {
  var elEstado = document.getElementById('pe-estado');
  var elBarra = document.getElementById('pe-barra');
  var elPct = document.getElementById('pe-porcentaje');
  var elDetalle = document.getElementById('pe-detalle');
  if (!elEstado) return;

  var fijos = configFinanciera.costosFijos || 0;
  var costoP = configFinanciera.costoPieza || 0;

  if (fijos <= 0 || costoP <= 0) {
    elEstado.innerText = 'Configura tus costos para ver tu punto de equilibrio';
    elBarra.style.width = '0%';
    elPct.innerText = '0%';
    elDetalle.innerText = 'Toca "Configurar" para ingresar renta/gastos fijos y costo por playera.';
    return;
  }

  var ventasMes = datosMes.ventasMes || [];
  var acumulado = datosMes.acumuladoMes || 0;
  var piezasMes = ventasMes.reduce(function(s, v) { return s + (v.cantidad || 0); }, 0);

  if (acumulado <= 0 || piezasMes <= 0) {
    elEstado.innerText = 'Registra ventas este mes para calcular tu margen';
    elBarra.style.width = '0%';
    elPct.innerText = '0%';
    elDetalle.innerText = 'Costos fijos configurados: $' + fijos.toFixed(2) + ' · Costo por pieza: $' + costoP.toFixed(2);
    return;
  }

  var costoVariablesMes = piezasMes * costoP;
  var margenPonderado = (acumulado - costoVariablesMes) / acumulado;

  if (margenPonderado <= 0) {
    elEstado.style.color = 'var(--rojo)';
    elEstado.innerText = 'Alerta: margen negativo o cero';
    elBarra.style.width = '0%';
    elPct.innerText = '0%';
    elDetalle.innerText = 'Tu precio promedio ($' + (acumulado / piezasMes).toFixed(2) + ') no supera tu costo ($' + costoP.toFixed(2) + ').';
    return;
  }

  var puntoEquilibrio = fijos / margenPonderado;
  var cobertura = (acumulado / puntoEquilibrio) * 100;
  var falta = Math.max(0, puntoEquilibrio - acumulado);

  elBarra.style.width = Math.min(100, cobertura).toFixed(1) + '%';
  elPct.innerText = cobertura.toFixed(0) + '%';

  if (cobertura >= 100) {
    elEstado.style.color = 'var(--verde)';
    elBarra.style.backgroundColor = '#d4f5dd';
    var utilidadNetaEst = (acumulado - costoVariablesMes) - fijos;
    elEstado.innerText = '¡Punto de equilibrio superado!';
    elDetalle.innerText = 'Margen real: ' + (margenPonderado * 100).toFixed(1) + '% · Equilibrio: $' + puntoEquilibrio.toFixed(0) + ' · Utilidad neta actual: $' + utilidadNetaEst.toFixed(2);
  } else {
    elEstado.style.color = cobertura >= 60 ? 'var(--azul-ios)' : 'var(--naranja)';
    elBarra.style.backgroundColor = 'var(--azul-claro)';
    elEstado.innerText = 'Faltan $' + falta.toFixed(0) + ' para cubrir gastos';
    elDetalle.innerText = 'Meta equilibrio: $' + puntoEquilibrio.toFixed(0) + ' (margen ' + (margenPonderado * 100).toFixed(1) + '%) · Run Rate proyecta $' + datosMes.proyeccionMes.toFixed(0);
  }
}

function calcularPareto8020() {
  var cont = document.getElementById('grafica-pareto');
  if (!cont) return;
  cont.innerHTML = '';

  var hoy = new Date();
  var hace90 = new Date(hoy);
  hace90.setDate(hoy.getDate() - 90);
  var ventas90 = historialVentas.filter(function(v) {
    return v.estado !== 'anulada' && new Date(v.fecha) >= hace90;
  });

  if (ventas90.length === 0) {
    cont.innerHTML = '<p class="ayuda">Sin historial suficiente (últimos 90 días).</p>';
    return;
  }

  var porProducto = {};
  var totalIngresos = 0;
  ventas90.forEach(function(v) {
    var clave = v.manga + ' ' + v.estilo + ' T.' + v.talla;
    if (!porProducto[clave]) porProducto[clave] = { dinero: 0, piezas: 0 };
    porProducto[clave].dinero += (v.totalDinero || 0);
    porProducto[clave].piezas += (v.cantidad || 0);
    totalIngresos += (v.totalDinero || 0);
  });

  var ordenados = Object.keys(porProducto).map(function(k) {
    return { nombre: k, dinero: porProducto[k].dinero, piezas: porProducto[k].piezas };
  }).sort(function(a, b) { return b.dinero - a.dinero; });

  var acumulado = 0;
  var maxDinero = ordenados[0] ? ordenados[0].dinero : 1;
  var mostrados = 0;

  ordenados.forEach(function(item) {
    var pctPrevio = totalIngresos > 0 ? (acumulado / totalIngresos) * 100 : 0;
    acumulado += item.dinero;
    var esClaseA = pctPrevio < 80;
    if (esClaseA && mostrados < 5) {
      mostrados++;
      var ancho = (item.dinero / maxDinero) * 100;
      var aporte = totalIngresos > 0 ? ((item.dinero / totalIngresos) * 100).toFixed(0) : 0;
      cont.innerHTML += '<div class="barra-talla-fila"><span class="etiqueta-talla" style="width: 135px; font-size: 0.8rem;">' + item.nombre + '</span><div class="contenedor-barra-talla"><div class="relleno-talla" style="width:' + ancho + '%"></div><span class="numero-talla" style="font-size: 0.78rem;">$' + item.dinero.toFixed(0) + ' (' + aporte + '%)</span></div></div>';
    }
  });
}

function generarAnaliticas() {
  let granTotalDinero = 0;
  let granTotalPiezas = 0;
  let numVentas = 0;
  let stats = {
    mangaCorta: 0, mangaLarga: 0, lisa: 0, combinada: 0,
    tallas: { '34':0, '36':0, '38':0, '40':0, 'XL':0, 'XG':0, 'Unitalla':0 },
    porProducto: {}, porCliente: {}, porPago: {}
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
  });

  document.getElementById('corte-dinero').innerText = '$' + granTotalDinero.toFixed(2);
  document.getElementById('corte-piezas').innerText = granTotalPiezas;
  document.getElementById('corte-ticket').innerText = numVentas > 0 ? '$' + (granTotalDinero / numVentas).toFixed(2) : '$0';

  var datosMes = calcularPrediccionYRunRate();
  calcularPuntoEquilibrio(datosMes);
  calcularPareto8020();

  var mejorProd = Object.keys(stats.porProducto).sort(function(a,b) { return stats.porProducto[b] - stats.porProducto[a]; })[0];
  document.getElementById('mejor-producto').innerText = mejorProd ? mejorProd + ' — ' + stats.porProducto[mejorProd] + ' pzs' : 'Sin datos';
  var mejorCli = Object.keys(stats.porCliente).sort(function(a,b) { return stats.porCliente[b] - stats.porCliente[a]; })[0];
  document.getElementById('mejor-cliente').innerText = mejorCli ? 'Mejor cliente: ' + mejorCli + ' — $' + stats.porCliente[mejorCli].toFixed(2) : 'Sin datos';

  var contPagos = document.getElementById('grafica-pagos');
  contPagos.innerHTML = '';
  var maxPago = Math.max.apply(null, Object.values(stats.porPago).concat([1]));
  Object.keys(stats.porPago).forEach(function(pago) {
    var pct = (stats.porPago[pago] / maxPago) * 100;
    contPagos.innerHTML += '<div class="barra-talla-fila"><span class="etiqueta-talla" style="width:110px">' + pago + '</span><div class="contenedor-barra-talla"><div class="relleno-talla" style="width:' + pct + '%"></div><span class="numero-talla">$' + stats.porPago[pago].toFixed(2) + '</span></div></div>';
  });
  if (Object.keys(stats.porPago).length === 0) contPagos.innerHTML = '<p style="color:var(--gris)">Sin datos</p>';

  const contenedorTendencia = document.getElementById('grafica-tendencia');
  contenedorTendencia.innerHTML = '';
  var piezasPorFecha = {};
  historialVentas.filter(function(v) { return v.estado !== 'anulada'; }).forEach(function(v) {
    var k = claveDiaLocal(v.fecha);
    piezasPorFecha[k] = (piezasPorFecha[k] || 0) + (v.cantidad || 0);
  });
  var hoyCal = new Date();
  var ultimos6 = [];
  var maxPiezasDia = 1;
  for (var i = 5; i >= 0; i--) {
    var d = new Date(hoyCal);
    d.setDate(hoyCal.getDate() - i);
    var k = claveDiaLocal(d);
    var cant = piezasPorFecha[k] || 0;
    if (cant > maxPiezasDia) maxPiezasDia = cant;
    ultimos6.push({ etiqueta: d.getDate() + '/' + (d.getMonth() + 1), cant: cant });
  }
  ultimos6.forEach(function(item) {
    var heightPorcentaje = (item.cant / maxPiezasDia) * 100;
    contenedorTendencia.innerHTML += `
      <div class="columna-tendencia">
        <span style="font-size:0.75rem; color:var(--azul-ios); font-weight:bold; margin-bottom:2px;">${item.cant}</span>
        <div class="barra-vertical" style="height: ${heightPorcentaje}%;"></div>
        <span class="etiqueta-tiempo">${item.etiqueta}</span>
      </div>`;
  });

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
void cargarDatosIniciales();
