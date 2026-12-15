/* estilo — lógica pura (medidas, hojas de cálculo, sincronización). Sin dependencias. */
(function (root) {
  'use strict';
  const C = {};

  // ---------- Medidas ----------
  C.fmt = function (d) {
    const s = (Math.round(d * 100) / 100).toFixed(2);
    return s.replace(/0+$/, '').replace(/\.$/, '');
  };

  function gcd(a, b) { return b === 0 ? a : gcd(b, a % b); }

  // Fracción simplificada con denominador potencia de 2 (hasta 1/64): 12 3/8, 5/16, 7
  C.textoPulgadas = function (p) {
    const n = Math.round(p * 64);
    if (Math.abs(p - n / 64) < 0.0005) {
      const ent = Math.floor(n / 64);
      let num = n % 64;
      let den = 64;
      if (num === 0) return String(ent);
      const g = gcd(num, den);
      num /= g; den /= g;
      return ent > 0 ? ent + ' ' + num + '/' + den : num + '/' + den;
    }
    return C.fmt(p);
  };

  C.textoMedida = function (p) {
    return C.textoPulgadas(p) + ' pulg = ' + C.fmt(p * 2.54) + ' cm';
  };

  // Acepta 12, 12.5, 12,5, 12 1/2, 3/4
  C.parsePulgadas = function (s) {
    const limpio = String(s == null ? '' : s).replace(/,/g, '.').replace(/"/g, '').trim();
    if (!limpio) return null;
    let total = 0;
    for (const t of limpio.split(/\s+/)) {
      let v;
      if (t.indexOf('/') >= 0) {
        const p = t.split('/');
        if (p.length !== 2 || !p[0] || !p[1]) return null;
        const a = Number(p[0]), b = Number(p[1]);
        if (isNaN(a) || isNaN(b) || b === 0) return null;
        v = a / b;
      } else {
        if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
        v = Number(t);
      }
      total += v;
    }
    return total > 0 ? total : null;
  };

  // ---------- Sincronización (mismo modelo que la app Android) ----------
  // locales: [{codigo, pulgadas, foto, mod}], borrados: {codigo: t}, remoto: {codigo: {p, t, d}}
  C.fusionar = function (locales, borrados, remoto) {
    const res = { subir: {}, fotosABorrar: [], huboCambios: false };
    const codigos = new Set();
    locales.forEach(function (r) { codigos.add(r.codigo); });
    Object.keys(borrados).forEach(function (k) { codigos.add(k); });
    Object.keys(remoto).forEach(function (k) { codigos.add(k); });
    codigos.forEach(function (c) {
      const idx = locales.findIndex(function (r) { return r.codigo === c; });
      const loc = idx >= 0 ? locales[idx] : null;
      const tb = borrados[c];
      const rem = remoto[c];
      const tLoc = loc ? loc.mod : (tb !== undefined ? tb : -1);
      if (!rem) {
        if (loc) res.subir[c] = { p: loc.pulgadas, t: loc.mod, d: false };
        else if (tb !== undefined) res.subir[c] = { p: 0, t: tb, d: true };
      } else if (rem.t > tLoc) {
        if (rem.d) {
          if (loc) {
            locales.splice(idx, 1);
            if (loc.foto) res.fotosABorrar.push(loc.foto);
          }
          borrados[c] = rem.t;
        } else {
          const nuevo = { codigo: c, pulgadas: rem.p, foto: loc ? loc.foto : null, mod: rem.t };
          if (idx >= 0) locales[idx] = nuevo; else locales.push(nuevo);
          delete borrados[c];
        }
        res.huboCambios = true;
      } else if (rem.t < tLoc) {
        if (loc) res.subir[c] = { p: loc.pulgadas, t: loc.mod, d: false };
        else res.subir[c] = { p: 0, t: tLoc, d: true };
      }
    });
    return res;
  };

  // ---------- ZIP mínimo (sin compresión al escribir; con inflate al leer) ----------
  const TABLA = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = TABLA[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function zipStore(archivos) {
    const enc = new TextEncoder();
    const u16 = function (v) { return [v & 255, (v >>> 8) & 255]; };
    const u32 = function (v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; };
    const partes = [];
    const central = [];
    let offset = 0;
    archivos.forEach(function (f) {
      const nombre = enc.encode(f.name);
      const datos = f.data;
      const crc = crc32(datos);
      const cab = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21),
        u32(crc), u32(datos.length), u32(datos.length), u16(nombre.length), u16(0));
      partes.push(Uint8Array.from(cab), nombre, datos);
      central.push(Uint8Array.from([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21),
        u32(crc), u32(datos.length), u32(datos.length), u16(nombre.length), u16(0), u16(0), u16(0), u16(0),
        u32(0), u32(offset))), nombre);
      offset += cab.length + nombre.length + datos.length;
    });
    let tamCentral = 0;
    central.forEach(function (c) { tamCentral += c.length; });
    const fin = Uint8Array.from([].concat(u32(0x06054b50), u16(0), u16(0), u16(archivos.length), u16(archivos.length),
      u32(tamCentral), u32(offset), u16(0)));
    const todo = partes.concat(central, [fin]);
    let total = 0;
    todo.forEach(function (p) { total += p.length; });
    const salida = new Uint8Array(total);
    let pos = 0;
    todo.forEach(function (p) { salida.set(p, pos); pos += p.length; });
    return salida;
  }

  async function inflarRaw(datos) {
    const ds = new DecompressionStream('deflate-raw');
    const flujo = new Blob([datos]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(flujo).arrayBuffer());
  }

  async function unzip(buf, filtro) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let e = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    }
    if (e < 0) throw new Error('archivo zip inválido');
    const n = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const dec = new TextDecoder();
    const salida = {};
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('zip dañado');
      const metodo = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true);
      const el = dv.getUint16(p + 30, true);
      const cl = dv.getUint16(p + 32, true);
      const lo = dv.getUint32(p + 42, true);
      const nombre = dec.decode(buf.subarray(p + 46, p + 46 + nl));
      if (filtro(nombre)) {
        const lnl = dv.getUint16(lo + 26, true);
        const lel = dv.getUint16(lo + 28, true);
        const ini = lo + 30 + lnl + lel;
        const datos = buf.subarray(ini, ini + csize);
        salida[nombre] = metodo === 0 ? datos : await inflarRaw(datos);
      }
      p += 46 + nl + el + cl;
    }
    return salida;
  }

  // ---------- Escribir hojas ----------
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // filas: [{codigo, pulg (texto), cm (número)}]
  C.crearXlsx = function (filas) {
    const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const textos = [];
    const idx = function (t) { textos.push(t); return textos.length - 1; };

    let hoja = CAB + '<worksheet xmlns="' + NS + '">' +
      '<cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="16" customWidth="1"/>' +
      '<col min="3" max="3" width="16" customWidth="1"/></cols><sheetData>';
    hoja += '<row r="1"><c r="A1" s="1" t="s"><v>' + idx('Estilo') + '</v></c>' +
      '<c r="B1" s="1" t="s"><v>' + idx('Pulgadas') + '</v></c>' +
      '<c r="C1" s="1" t="s"><v>' + idx('Centímetros') + '</v></c></row>';
    filas.forEach(function (f, n) {
      const r = n + 2;
      hoja += '<row r="' + r + '"><c r="A' + r + '" t="s"><v>' + idx(f.codigo) + '</v></c>' +
        '<c r="B' + r + '" t="s"><v>' + idx(f.pulg) + '</v></c>' +
        '<c r="C' + r + '"><v>' + f.cm.toFixed(2) + '</v></c></row>';
    });
    hoja += '</sheetData></worksheet>';

    let sst = CAB + '<sst xmlns="' + NS + '" count="' + textos.length + '" uniqueCount="' + textos.length + '">';
    textos.forEach(function (t) { sst += '<si><t xml:space="preserve">' + esc(t) + '</t></si>'; });
    sst += '</sst>';

    const estilos = CAB + '<styleSheet xmlns="' + NS + '">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    const tipos = CAB + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>';
    const rels = CAB + '<Relationships xmlns="' + PKG + '"><Relationship Id="rId1" Type="' + REL +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    const libro = CAB + '<workbook xmlns="' + NS + '" xmlns:r="' + REL + '"><sheets>' +
      '<sheet name="Estilos" sheetId="1" r:id="rId1"/></sheets></workbook>';
    const libroRels = CAB + '<Relationships xmlns="' + PKG + '">' +
      '<Relationship Id="rId1" Type="' + REL + '/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="' + REL + '/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId3" Type="' + REL + '/sharedStrings" Target="sharedStrings.xml"/></Relationships>';

    const enc = new TextEncoder();
    const a = function (name, txt) { return { name: name, data: enc.encode(txt) }; };
    return zipStore([
      a('[Content_Types].xml', tipos), a('_rels/.rels', rels), a('xl/workbook.xml', libro),
      a('xl/_rels/workbook.xml.rels', libroRels), a('xl/styles.xml', estilos),
      a('xl/sharedStrings.xml', sst), a('xl/worksheets/sheet1.xml', hoja)
    ]);
  };

  C.crearCsv = function (filas) {
    let s = '\uFEFFEstilo,Pulgadas,Centímetros\r\n';
    filas.forEach(function (f) {
      s += '"' + f.codigo.replace(/"/g, '""') + '","' + f.pulg.replace(/"/g, '""') + '",' + f.cm.toFixed(2) + '\r\n';
    });
    return s;
  };

  // ---------- Leer hojas ----------
  function desescapar(s) {
    return s.replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { return String.fromCodePoint(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (m, d) { return String.fromCodePoint(parseInt(d, 10)); })
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }

  function indiceColumna(ref) {
    let n = 0;
    for (let i = 0; i < ref.length; i++) {
      const ch = ref.charCodeAt(i);
      if (ch >= 65 && ch <= 90) n = n * 26 + (ch - 64); else break;
    }
    return n - 1;
  }

  function textosDe(xml) {
    const out = [];
    const re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
    let m;
    while ((m = re.exec(xml)) !== null) out.push(m[1] === undefined ? '' : desescapar(m[1]));
    return out.join('');
  }

  function parseCompartidas(xml) {
    const out = [];
    const re = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
    let m;
    while ((m = re.exec(xml)) !== null) out.push(m[1] === undefined ? '' : textosDe(m[1]));
    return out;
  }

  function parseHoja(xml, compartidas) {
    const filas = [];
    const reFila = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
    let mf;
    while ((mf = reFila.exec(xml)) !== null) {
      const fila = ['', '', ''];
      const cuerpo = mf[1] || '';
      const reCelda = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let mc;
      while ((mc = reCelda.exec(cuerpo)) !== null) {
        const attrs = mc[1];
        const cont = mc[2] || '';
        const ref = (/\br="([^"]*)"/.exec(attrs) || [, ''])[1];
        const tipo = (/\bt="([^"]*)"/.exec(attrs) || [, ''])[1];
        const col = indiceColumna(ref);
        if (col < 0 || col > 2) continue;
        let val = '';
        if (tipo === 'inlineStr') {
          val = textosDe(cont);
        } else {
          const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cont);
          const crudo = v ? desescapar(v[1]) : '';
          if (tipo === 's') val = compartidas[parseInt(crudo.trim(), 10)] || '';
          else val = crudo;
        }
        fila[col] = val;
      }
      filas.push(fila);
    }
    return filas;
  }

  C.leerXlsx = async function (buf) {
    const dec = new TextDecoder();
    const partes = await unzip(buf, function (n) {
      return n === 'xl/sharedStrings.xml' || (n.indexOf('xl/worksheets/') === 0 && /\.xml$/.test(n));
    });
    const nombres = Object.keys(partes).filter(function (n) { return n.indexOf('xl/worksheets/') === 0; }).sort();
    if (!nombres.length) return [];
    const compartidas = partes['xl/sharedStrings.xml'] ? parseCompartidas(dec.decode(partes['xl/sharedStrings.xml'])) : [];
    return parseHoja(dec.decode(partes[nombres[0]]), compartidas);
  };

  C.leerCsv = function (texto) {
    texto = texto.replace(/^\uFEFF/, '');
    const lineas = texto.split(/\r\n|\n|\r/).filter(function (l) { return l.trim() !== ''; });
    if (!lineas.length) return [];
    const primera = lineas[0];
    let sep = ',', max = -1;
    [';', ',', '\t'].forEach(function (c) {
      const n = primera.split(c).length - 1;
      if (n > max) { max = n; sep = c; }
    });
    return lineas.map(function (l) {
      const out = ['', '', ''];
      let col = 0, sb = '', q = false;
      for (let i = 0; i < l.length; i++) {
        const ch = l[i];
        if (q) {
          if (ch === '"') {
            if (l[i + 1] === '"') { sb += '"'; i++; } else q = false;
          } else sb += ch;
        } else if (ch === '"') q = true;
        else if (ch === sep) { if (col < 3) out[col] = sb; col++; sb = ''; }
        else sb += ch;
      }
      if (col < 3) out[col] = sb;
      return out;
    });
  };

  C.leerArchivo = async function (buf) {
    const esXlsx = buf.length > 3 && buf[0] === 0x50 && buf[1] === 0x4B;
    return esXlsx ? C.leerXlsx(buf) : C.leerCsv(new TextDecoder('utf-8').decode(buf));
  };

  function limpiarCodigo(t) {
    const x = String(t == null ? '' : t).trim();
    return /^\d+\.0+$/.test(x) ? x.split('.')[0] : x;
  }

  // Aplica las filas de una hoja a los registros. Devuelve el resumen.
  C.procesarFilas = function (filas, registros, borrados, ahora) {
    const r = { nuevos: 0, actualizados: 0, iguales: 0, invalidos: 0 };
    filas.forEach(function (f, n) {
      if (f.every(function (x) { return String(x).trim() === ''; })) return;
      const cod = limpiarCodigo(f[0]);
      if (n === 0 && !/^\d+$/.test(cod)) return; // encabezado
      if (!/^\d{6}$/.test(cod)) { r.invalidos++; return; }
      let p = C.parsePulgadas(f[1]);
      if (p === null) {
        const txt = String(f[2]).replace(',', '.').trim();
        const cm = Number(txt);
        if (txt !== '' && !isNaN(cm) && cm > 0) p = cm / 2.54;
      }
      if (p === null) { r.invalidos++; return; }
      const idx = registros.findIndex(function (x) { return x.codigo === cod; });
      if (idx < 0) {
        registros.push({ codigo: cod, pulgadas: p, foto: null, mod: ahora });
        delete borrados[cod];
        r.nuevos++;
      } else if (Math.abs(registros[idx].pulgadas - p) > 0.0005) {
        registros[idx] = { codigo: cod, pulgadas: p, foto: registros[idx].foto, mod: ahora };
        r.actualizados++;
      } else r.iguales++;
    });
    return r;
  };

  root.Core = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof window !== 'undefined' ? window : globalThis);
