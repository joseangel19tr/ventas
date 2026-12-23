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

// ================= ANALÍTICA — KPIs GENERALES =================
function cambiarFiltroTiempo(filtro, evento) {
  filtroAnalitica = filtro;
  document.querySelectorAll('.btn-tiempo').forEach(function(btn) { btn.classList.remove('activo'); });
  evento.target.classList.add('activo');
  generarAnaliticas();
}

function generarAnaliticas() {
  var ventasFiltradas = historialVentas.filter(function(v) { return v.estado !== 'anulada' && estaEnRango(v.fecha, filtroAnalitica); });
  var totalDinero = 0;
  var totalPiezas = 0;
  var efectivo = 0;
  var transferenciaTarjeta = 0;
  var porProducto = {};
  var porTalla = {};
  ventasFiltradas.forEach(function(venta) {
    totalDinero += (venta.totalDinero || 0);
    totalPiezas += (venta.cantidad || 0);
    if ((venta.metodoPago || 'Efectivo') === 'Efectivo') efectivo += (venta.totalDinero || 0);
    else transferenciaTarjeta += (venta.totalDinero || 0);
    var claveProd = venta.manga + ' ' + venta.estilo + ' T.' + venta.talla;
    porProducto[claveProd] = (porProducto[claveProd] || 0) + (venta.cantidad || 0);
    if (venta.talla) porTalla[venta.talla] = (porTalla[venta.talla] || 0) + (venta.cantidad || 0);
  });
  var numVentas = ventasFiltradas.length;
  var masVendido = Object.keys(porProducto).sort(function(a, b) { return porProducto[b] - porProducto[a]; })[0];
  var tallaMasVendida = Object.keys(porTalla).sort(function(a, b) { return porTalla[b] - porTalla[a]; })[0];
  function poner(id, texto) { var el = document.getElementById(id); if (el) el.innerText = texto; }
  poner('kpi-ventas', '$' + totalDinero.toFixed(2));
  poner('kpi-num-ventas', numVentas);
  poner('kpi-ticket', numVentas > 0 ? '$' + (totalDinero / numVentas).toFixed(2) : '$0');
  poner('kpi-piezas', totalPiezas);
  poner('kpi-mas-vendido', masVendido || 'Sin datos');
  poner('kpi-mas-vendido-detalle', masVendido ? porProducto[masVendido] + ' piezas en el periodo' : '');
  poner('kpi-talla', tallaMasVendida || '—');
  poner('kpi-talla-detalle', tallaMasVendida ? porTalla[tallaMasVendida] + ' piezas en el periodo' : '');
  poner('kpi-efectivo', '$' + efectivo.toFixed(2));
  poner('kpi-transferencia', '$' + transferenciaTarjeta.toFixed(2));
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
