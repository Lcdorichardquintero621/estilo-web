(function () {
  'use strict';
  const Core = window.Core;
  const $ = function (s) { return document.querySelector(s); };

  function h(tag, attrs) {
    const e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      const v = attrs[k];
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    });
    Array.prototype.slice.call(arguments, 2).forEach(function (c) {
      if (c != null) e.append(c);
    });
    return e;
  }

  // ---------- Datos ----------
  let registros = []; // {codigo, pulgadas, foto, mod}
  let borrados = {};  // {codigo: t}

  function cargar() {
    try {
      const d = JSON.parse(localStorage.getItem('estilo_data') || 'null');
      if (d) { registros = d.registros || []; borrados = d.borrados || {}; }
    } catch (e) { /* datos vacíos */ }
  }
  function guardar() {
    try { localStorage.setItem('estilo_data', JSON.stringify({ registros: registros, borrados: borrados })); }
    catch (e) { toast('No se pudo guardar en este navegador'); }
  }
  function getCfg() {
    try { return JSON.parse(localStorage.getItem('estilo_sync') || '{}') || {}; } catch (e) { return {}; }
  }

  // ---------- Fotos (solo en este dispositivo, no se sincronizan) ----------
  let dbp = null;
  function db() {
    if (!dbp) {
      dbp = new Promise(function (res, rej) {
        const r = indexedDB.open('estilo-fotos', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('fotos'); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
    }
    return dbp;
  }
  async function fotoPut(id, blob) {
    const d = await db();
    return new Promise(function (res, rej) {
      const t = d.transaction('fotos', 'readwrite');
      t.objectStore('fotos').put(blob, id);
      t.oncomplete = function () { res(); };
      t.onerror = function () { rej(t.error); };
    });
  }
  async function fotoGet(id) {
    const d = await db();
    return new Promise(function (res, rej) {
      const q = d.transaction('fotos', 'readonly').objectStore('fotos').get(id);
      q.onsuccess = function () { res(q.result); };
      q.onerror = function () { rej(q.error); };
    });
  }
  async function fotoDel(id) {
    const d = await db();
    return new Promise(function (res, rej) {
      const t = d.transaction('fotos', 'readwrite');
      t.objectStore('fotos').delete(id);
      t.oncomplete = function () { res(); };
      t.onerror = function () { rej(t.error); };
    });
  }
  const urlFotos = new Map();
  async function urlFoto(id) {
    if (!id) return null;
    if (urlFotos.has(id)) return urlFotos.get(id);
    const b = await fotoGet(id);
    if (!b) return null;
    const u = URL.createObjectURL(b);
    urlFotos.set(id, u);
    return u;
  }
  function borrarFotoArchivo(id) {
    if (!id) return;
    fotoDel(id).catch(function () {});
    const u = urlFotos.get(id);
    if (u) { URL.revokeObjectURL(u); urlFotos.delete(id); }
  }
  async function reducirImagen(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k), hh = Math.round(img.naturalHeight * k);
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = hh;
      cv.getContext('2d').drawImage(img, 0, 0, w, hh);
      return await new Promise(function (res, rej) {
        cv.toBlob(function (b) { b ? res(b) : rej(new Error('sin imagen')); }, 'image/jpeg', 0.85);
      });
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------- Interfaz base ----------
  let toastT = null;
  function toast(t) {
    const e = $('#toast');
    e.textContent = t;
    e.classList.add('ver');
    clearTimeout(toastT);
    toastT = setTimeout(function () { e.classList.remove('ver'); }, 2600);
  }
  function estado(t) { $('#estado').textContent = t; }

  function modal(titulo, contenido, botones, onCerrar) {
    const d = document.createElement('dialog');
    const barra = h('div', { class: 'barra' });
    d.append(h('h2', {}, titulo), typeof contenido === 'string' ? h('p', {}, contenido) : contenido, barra);
    botones.forEach(function (b) {
      const btn = h('button', { class: 'btn' + (b.primario ? ' primario' : ''), type: 'button' }, b.texto);
      btn.addEventListener('click', async function () {
        let r;
        if (b.accion) r = await b.accion(d);
        if (r !== false) d.close();
      });
      barra.append(btn);
    });
    d.addEventListener('close', function () { d.remove(); if (onCerrar) onCerrar(); });
    document.body.append(d);
    d.showModal();
    return d;
  }

  const porCodigo = function (a, b) { return a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0; };

  function render() {
    const q = $('#buscar').value.trim();
    const lista = $('#lista');
    lista.textContent = '';
    const filtrados = registros.filter(function (r) { return r.codigo.indexOf(q) >= 0; }).sort(porCodigo);
    $('#vacio').textContent = filtrados.length ? '' : (registros.length ? 'Sin coincidencias.' : 'Aún no hay registros.');
    filtrados.forEach(function (r) {
      const col = h('div', {}, h('div', { class: 'cod' }, r.codigo), h('div', { class: 'med' }, Core.textoMedida(r.pulgadas)));
      const item = h('div', { class: 'item', onclick: function () { detalle(r); } });
      if (r.foto) {
        const img = h('img', { alt: '' });
        item.append(img);
        urlFoto(r.foto).then(function (u) { if (u) img.src = u; else img.remove(); }).catch(function () { img.remove(); });
      }
      item.append(col);
      lista.append(item);
    });
  }

  // ---------- Buscar ----------
  function buscar() {
    const c = $('#buscar').value.trim();
    if (c.length !== 6) { toast('Escribe los 6 dígitos para buscar'); return; }
    const r = registros.find(function (x) { return x.codigo === c; });
    if (r) {
      modal('Ya está registrado', 'Código ' + c + '\nMedida: ' + Core.textoMedida(r.pulgadas), [
        { texto: 'Cerrar' },
        { texto: 'Ver', primario: true, accion: function () { detalle(r); } }
      ]);
    } else {
      modal('No está registrado', 'El código ' + c + ' no aparece. ¿Deseas agregarlo?', [
        { texto: 'No' },
        { texto: 'Sí, agregar', primario: true, accion: function () { formulario(null, c); } }
      ]);
    }
  }

  // ---------- Detalle / borrar ----------
  function detalle(r) {
    const cont = h('div', {}, h('p', {}, 'Medida: ' + Core.textoMedida(r.pulgadas)));
    if (r.foto) {
      const img = h('img', { class: 'foto', alt: 'Foto del estilo' });
      cont.append(img);
      urlFoto(r.foto).then(function (u) { if (u) img.src = u; else img.remove(); }).catch(function () { img.remove(); });
    }
    modal('Código ' + r.codigo, cont, [
      { texto: 'Borrar', accion: function () { confirmarBorrar(r); } },
      { texto: 'Cerrar' },
      { texto: 'Editar', primario: true, accion: function () { formulario(r, null); } }
    ]);
  }

  function confirmarBorrar(r) {
    modal('Borrar registro', '¿Borrar por completo el código ' + r.codigo + ' y su foto?', [
      { texto: 'Cancelar' },
      {
        texto: 'Borrar', primario: true, accion: function () {
          borrarFotoArchivo(r.foto);
          registros = registros.filter(function (x) { return x.codigo !== r.codigo; });
          borrados[r.codigo] = Date.now();
          guardar(); render(); toast('Registro borrado'); sincronizar();
        }
      }
    ]);
  }

  // ---------- Agregar / editar ----------
  function formulario(original, codigoInicial) {
    let fotoActual = original ? original.foto : null;
    const creadas = [];
    let guardado = false;

    const c = h('input', { type: 'text', inputmode: 'numeric', maxlength: '6', placeholder: 'Código (6 dígitos)', autocomplete: 'off' });
    c.value = original ? original.codigo : (codigoInicial || '');
    const cont = h('div', { class: 'contador' });
    function actualizarContador() {
      const n = c.value.length;
      cont.textContent = n === 6 ? '6/6 dígitos ✓' : n + '/6 dígitos (deben ser exactamente 6)';
      cont.style.color = n === 6 ? 'var(--ok)' : 'var(--mal)';
    }
    c.addEventListener('input', function () { c.value = c.value.replace(/\D/g, '').slice(0, 6); actualizarContador(); });
    actualizarContador();

    const m = h('input', { type: 'text', inputmode: 'text', placeholder: 'Medida en pulgadas (ej. 12.5 o 12 1/2)', autocomplete: 'off' });
    if (original) m.value = Core.textoPulgadas(original.pulgadas);
    const cmTxt = h('div', { class: 'cmtxt' });
    function actualizarCm() {
      const p = Core.parsePulgadas(m.value);
      cmTxt.textContent = p !== null ? Core.textoMedida(p) : '';
    }
    m.addEventListener('input', function () { m.value = m.value.replace(/[^0-9.,\/ ]/g, ''); actualizarCm(); });
    actualizarCm();

    const fracs = h('div', { class: 'fracs' });
    ['1/2', '1/4', '1/8', '1/16', '1/32'].forEach(function (fr) {
      fracs.append(h('button', {
        class: 'btn', type: 'button', onclick: function () {
          m.value = (m.value.trim() + ' ' + fr).trim();
          actualizarCm();
        }
      }, '+' + fr));
    });

    const img = h('img', { class: 'foto', alt: 'Foto', style: 'display:none' });
    const btnQuitar = h('button', { class: 'btn', type: 'button', style: 'display:none;margin-top:8px' }, 'Quitar foto');
    async function mostrarFoto() {
      const u = fotoActual ? await urlFoto(fotoActual) : null;
      if (u) { img.src = u; img.style.display = 'block'; btnQuitar.style.display = 'inline-block'; }
      else { img.style.display = 'none'; btnQuitar.style.display = 'none'; }
    }
    mostrarFoto();
    btnQuitar.addEventListener('click', function () { fotoActual = null; mostrarFoto(); });
    const btnFoto = h('button', { class: 'btn', type: 'button', style: 'margin-top:10px' }, '📷 Tomar foto (opcional)');
    btnFoto.addEventListener('click', function () {
      const inp = $('#fotoInput');
      inp.value = '';
      inp.onchange = async function () {
        const file = inp.files && inp.files[0];
        if (!file) return;
        try {
          const blob = await reducirImagen(file);
          const id = 'f_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
          await fotoPut(id, blob);
          creadas.push(id);
          fotoActual = id;
          await mostrarFoto();
        } catch (e) { toast('No se pudo guardar la foto'); }
      };
      inp.click();
    });

    const cuerpo = h('div', {},
      h('div', { class: 'campo' }, c, cont),
      h('div', { class: 'campo' }, m, fracs, cmTxt),
      h('div', {}, btnFoto, img, btnQuitar));

    modal(original ? 'Editar registro' : 'Nuevo dato', cuerpo, [
      { texto: 'Cancelar' },
      {
        texto: 'Guardar', primario: true, accion: function () {
          const cod = c.value.trim();
          if (!/^\d{6}$/.test(cod)) { toast('El código debe tener exactamente 6 dígitos'); return false; }
          const p = Core.parsePulgadas(m.value);
          if (p === null) { toast('Escribe una medida válida en pulgadas'); return false; }
          if ((!original || cod !== original.codigo) && registros.some(function (x) { return x.codigo === cod; })) {
            toast('Ese código ya está registrado'); return false;
          }
          const ahora = Date.now();
          const nuevo = { codigo: cod, pulgadas: p, foto: fotoActual, mod: ahora };
          delete borrados[cod];
          if (original && original.codigo !== cod) borrados[original.codigo] = ahora;
          if (original) {
            const idx = registros.findIndex(function (x) { return x.codigo === original.codigo; });
            if (idx >= 0) registros[idx] = nuevo; else registros.push(nuevo);
            if (original.foto && original.foto !== fotoActual) borrarFotoArchivo(original.foto);
          } else registros.push(nuevo);
          creadas.filter(function (x) { return x !== fotoActual; }).forEach(borrarFotoArchivo);
          guardado = true;
          guardar(); render(); toast('Guardado'); sincronizar();
        }
      }
    ], function () { if (!guardado) creadas.forEach(borrarFotoArchivo); });
  }

  // ---------- Hoja de cálculo ----------
  function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: nombre });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  }

  function exportar(csv) {
    if (!registros.length) { toast('No hay estilos para exportar'); return; }
    const filas = registros.slice().sort(porCodigo).map(function (r) {
      return { codigo: r.codigo, pulg: Core.textoPulgadas(r.pulgadas), cm: r.pulgadas * 2.54 };
    });
    const f = new Date();
    const fecha = f.getFullYear() + String(f.getMonth() + 1).padStart(2, '0') + String(f.getDate()).padStart(2, '0');
    if (csv) descargar(new Blob([Core.crearCsv(filas)], { type: 'text/csv;charset=utf-8' }), 'estilos_' + fecha + '.csv');
    else descargar(new Blob([Core.crearXlsx(filas)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'estilos_' + fecha + '.xlsx');
    toast('Hoja con ' + filas.length + ' estilos');
  }

  function menuExportar() {
    modal('Exportar como', 'La hoja incluye estilo, pulgadas y centímetros. No incluye fotos.', [
      { texto: 'Cancelar' },
      { texto: 'CSV (.csv)', accion: function () { exportar(true); } },
      { texto: 'Excel (.xlsx)', primario: true, accion: function () { exportar(false); } }
    ]);
  }

  function importar() {
    const inp = $('#hojaInput');
    inp.value = '';
    inp.onchange = async function () {
      const file = inp.files && inp.files[0];
      if (!file) return;
      try {
        const filas = await Core.leerArchivo(new Uint8Array(await file.arrayBuffer()));
        const r = Core.procesarFilas(filas, registros, borrados, Date.now());
        guardar(); render(); sincronizar();
        modal('Hoja cargada',
          'Nuevos: ' + r.nuevos + '\nActualizados: ' + r.actualizados + '\nSin cambios: ' + r.iguales +
          '\nFilas no válidas: ' + r.invalidos + (r.invalidos ? '\n(el estilo debe tener 6 dígitos y una medida válida)' : ''),
          [{ texto: 'Aceptar', primario: true }]);
      } catch (e) { toast('No se pudo leer la hoja. Usa un archivo .xlsx o .csv'); }
    };
    inp.click();
  }

  // ---------- Sincronización por internet ----------
  let sincronizando = false, pendiente = false;

  function errHttp(c) {
    if (c === 401 || c === 403) return 'sin permiso (revisa las reglas de Firebase)';
    if (c === 404) return 'dirección de base de datos no encontrada';
    return 'error HTTP ' + c;
  }

  async function sincronizar() {
    const cfg = getCfg();
    if (!(cfg.url && cfg.grupo)) { estado('☁ Sincronización desactivada'); return; }
    if (sincronizando) { pendiente = true; return; }
    sincronizando = true;
    estado('☁ Sincronizando…');
    let error = null;
    try {
      const base = cfg.url.replace(/\/+$/, '') + '/grupos/' + cfg.grupo + '/estilos';
      const resp = await fetch(base + '.json', { cache: 'no-store' });
      if (!resp.ok) throw new Error(errHttp(resp.status));
      const crudo = (await resp.json()) || {};
      const remoto = {};
      Object.keys(crudo).forEach(function (k) {
        const v = crudo[k];
        if (v && typeof v === 'object') remoto[k] = { p: Number(v.p) || 0, t: Number(v.t) || 0, d: !!v.d };
      });
      const res = Core.fusionar(registros, borrados, remoto);
      res.fotosABorrar.forEach(borrarFotoArchivo);
      if (res.huboCambios) { guardar(); render(); }
      const claves = Object.keys(res.subir);
      for (let i = 0; i < claves.length; i++) {
        const k = claves[i];
        const r = await fetch(base + '/' + k + '.json', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(res.subir[k])
        });
        if (!r.ok) throw new Error(errHttp(r.status));
      }
    } catch (e) {
      error = (e instanceof TypeError) ? 'sin conexión' : (e.message || 'error');
    }
    sincronizando = false;
    estado(error ? '☁ Sin sincronizar: ' + error : '☁ Sincronizado a las ' + new Date().toLocaleTimeString('es', { hour12: false }));
    if (pendiente) { pendiente = false; sincronizar(); }
  }

  function dialogoSync() {
    const cfg = getCfg();
    const u = h('input', { type: 'text', placeholder: 'Dirección de la base de datos (https://...)', autocomplete: 'off', autocapitalize: 'off' });
    const g = h('input', { type: 'text', placeholder: 'Código de grupo (8 o más letras o números)', autocomplete: 'off', autocapitalize: 'off' });
    u.value = cfg.url || ''; g.value = cfg.grupo || '';
    const cuerpo = h('div', {},
      h('p', {}, 'Usa la misma dirección y el mismo código de grupo en todos los dispositivos, también en la app de Android. ' +
        'El código funciona como contraseña: elige uno largo y no lo compartas con extraños. Las fotos no se sincronizan.'),
      h('div', { class: 'campo' }, u), h('div', { class: 'campo' }, g));
    modal('Sincronización por internet', cuerpo, [
      { texto: 'Cancelar' },
      { texto: 'Desactivar', accion: function () { localStorage.removeItem('estilo_sync'); estado('☁ Sincronización desactivada'); } },
      {
        texto: 'Guardar', primario: true, accion: function () {
          const url = u.value.trim(), grupo = g.value.trim();
          if (url.indexOf('https://') !== 0) { toast('La dirección debe empezar con https://'); return false; }
          if (!/^[A-Za-z0-9_-]{8,}$/.test(grupo)) { toast('El código: 8 o más letras o números, sin espacios'); return false; }
          localStorage.setItem('estilo_sync', JSON.stringify({ url: url, grupo: grupo }));
          sincronizar();
        }
      }
    ]);
  }

  // ---------- Instalar ----------
  let promptInstalar = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); promptInstalar = e; });
  const yaInstalada = window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone);
  function instalar() {
    if (promptInstalar) { promptInstalar.prompt(); promptInstalar = null; return; }
    modal('Instalar app', h('div', { html:
      '<p><b>Android (Chrome):</b> menú ⋮ → <i>Instalar app</i> o <i>Añadir a pantalla de inicio</i>.</p>' +
      '<p><b>iPhone (Safari):</b> botón Compartir → <i>Añadir a pantalla de inicio</i>.</p>' +
      '<p><b>Computadora (Chrome/Edge):</b> icono de instalar en la barra de direcciones.</p>' }),
      [{ texto: 'Cerrar', primario: true }]);
  }

  // ---------- Arranque ----------
  function menu(mostrar) { $('#menu').hidden = !mostrar; }
  $('#gear').addEventListener('click', function (e) { e.stopPropagation(); menu($('#menu').hidden); });
  document.addEventListener('click', function () { menu(false); });
  $('#menu').addEventListener('click', function (e) {
    const b = e.target.closest('button');
    if (!b) return;
    menu(false);
    const acc = b.getAttribute('data-acc');
    if (acc === 'sync') dialogoSync();
    else if (acc === 'exportar') menuExportar();
    else if (acc === 'importar') importar();
    else if (acc === 'instalar') instalar();
  });
  if (yaInstalada) $('#itemInstalar').remove();

  $('#buscar').addEventListener('input', function () {
    this.value = this.value.replace(/\D/g, '').slice(0, 6);
    render();
  });
  $('#btnBuscar').addEventListener('click', buscar);
  $('#btnAgregar').addEventListener('click', function () { formulario(null, null); });

  cargar();
  render();
  sincronizar();
  setInterval(function () { if (!document.hidden) sincronizar(); }, 15000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) sincronizar(); });
  window.addEventListener('online', sincronizar);

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
