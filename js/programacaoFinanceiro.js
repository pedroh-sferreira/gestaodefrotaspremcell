'use strict';
(function () {
  const GRID_ID = 'fin';
  const vazio = v => v === '' || v == null;
  const txt = v => (vazio(v) ? '—' : esc(v));

  // ---- Vencimento Previsto (coluna vencimento_previsto da tabela frota_locacoes) ----
  // 1º a coluna do banco (frota.js entrega como vencimentoPrevisto); se vazia, usa o mesmo
  // cálculo da tela Locações (a partir da devolução real). Para NÃO usar o cálculo, apague o último termo.
  const rawVenc = l => !vazio(l.vencimentoPrevisto) ? l.vencimentoPrevisto
    : (!vazio(l.vencimento_previsto) ? l.vencimento_previsto
      : ((typeof Calc !== 'undefined' && Calc.vencimentoPrevisto(l)) || null));
  // Normaliza para ISO yyyy-mm-dd (aceita string ISO, timestamp, Date ou dd/mm/aaaa)
  const isoVenc = l => {
    const v = rawVenc(l);
    if (vazio(v)) return '';
    if (v instanceof Date) return isNaN(v) ? '' : v.toISOString().slice(0, 10);
    const s = String(v).trim();
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    return br ? `${br[3]}-${br[2]}-${br[1]}` : s.slice(0, 10);
  };
  // Texto exibido (dd/mm/aaaa, conforme fmtD)
  const fmtVenc = l => { const iso = isoVenc(l); return iso ? fmtD(iso) : ''; };
  // Valor usado nos filtros (ISO yyyy-mm-dd, ordena cronologicamente)
  const valFiltro = (l, k) => k === 'vencimentoPrevisto' ? isoVenc(l) : String(l[k] ?? '');
  // Rótulo exibido nos filtros
  const rotFiltro = (k, v) => (k === 'vencimentoPrevisto' && v) ? fmtD(v) : v;

  const COLUNAS = [
    ['Placa', l => l.placa],
    ['Equipe', l => l.equipe],
    ['Condutor', l => l.condutor],
    ['Projeto', l => l.projeto],
    ['Centro de custo', l => l.centroCusto],
    ['Estado', l => l.estado],
    ['Locadora', l => l.locadora],
    ['Vencimento Previsto', l => fmtVenc(l)],
  ];
  const FILTROS = [
    ['status', 'Status'], ['equipe', 'Equipe'], ['condutor', 'Condutor'], ['projeto', 'Projeto'],
    ['centroCusto', 'Centro de custo'], ['estado', 'Estado'], ['locadora', 'Locadora'],
    ['vencimentoPrevisto', 'Vencimento Previsto'],
  ];
  const SEL = {};
  FILTROS.forEach(([k]) => { SEL[k] = new Set(); });
  function msHtml([campo, rotulo]) {
    return `<div class="ms" data-key="${campo}">
      <span class="ms-lab">${esc(rotulo)}</span>
      <button type="button" class="ms-btn"><span class="ms-val">Todos</span><span class="ms-car">▾</span></button>
      <div class="ms-pop">
        <input type="search" class="ms-q" placeholder="Buscar…">
        <div class="ms-actions"><a href="#" data-a="all">Marcar todos</a><a href="#" data-a="none">Limpar</a></div>
        <div class="ms-list"></div>
      </div></div>`;
  }
  function popularFiltros() {
    for (const [campo] of FILTROS) {
      const vals = [...new Set(DB.state.locacoes.map(l => valFiltro(l, campo)).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'pt-BR'));
      [...SEL[campo]].forEach(v => { if (!vals.includes(v)) SEL[campo].delete(v); });
      const root = $(`#view-financeiro .ms[data-key="${campo}"]`);
      if (!root) continue;
      const list = root.querySelector('.ms-list');
      const sig = JSON.stringify(vals);
      if (list.dataset.sig !== sig) {
        list.dataset.sig = sig;
        list.innerHTML = vals.map(v =>
          `<label class="ms-opt" data-t="${esc(norm(rotFiltro(campo, v)))}"><input type="checkbox" value="${esc(v)}"><span>${esc(rotFiltro(campo, v))}</span></label>`).join('')
          || '<div class="ms-empty">Sem opções</div>';
      }
      list.querySelectorAll('input').forEach(cb => { cb.checked = SEL[campo].has(cb.value); });
      const n = SEL[campo].size;
      root.querySelector('.ms-val').textContent = n === 0 ? 'Todos' : n === 1 ? rotFiltro(campo, [...SEL[campo]][0]) : `${n} selecionados`;
      root.classList.toggle('active', n > 0);
    }
  }
  function fecharPops() { $$('#view-financeiro .ms.open').forEach(m => m.classList.remove('open')); }
  function abrirPop(root) {
    const abrir = !root.classList.contains('open');
    fecharPops();
    if (!abrir) return;
    root.classList.add('open');
    const btn = root.querySelector('.ms-btn'), pop = root.querySelector('.ms-pop');
    const r = btn.getBoundingClientRect();
    pop.style.top = (r.bottom + 4) + 'px';
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 248)) + 'px';
    const q = pop.querySelector('.ms-q'); q.value = '';
    pop.querySelectorAll('.ms-opt').forEach(o => { o.style.display = ''; });
    q.focus();
  }
  const ordenarPorPlaca = (a, b) => String(a.l.placa || '').localeCompare(String(b.l.placa || ''), 'pt-BR');
  function filtradas() {
    const busca = $('#fin-busca'), now = new Date();
    const q = norm(busca ? busca.value : '');
    return DB.state.locacoes
      .filter(l =>
        FILTROS.every(([k]) => !SEL[k].size || SEL[k].has(valFiltro(l, k))) &&
        (!q || [l.placa, l.equipe, l.condutor, l.projeto, l.centroCusto, l.estado, l.locadora, l.contrato, fmtVenc(l)]
          .some(v => norm(v).includes(q))))
      .map(l => ({ id: l.id, l, total: Calc.resumo(l, now).total }))
      .sort(ordenarPorPlaca);
  }
  const GRID_COLS = [
    ...[
      ['placa', 'Placa'], ['equipe', 'Equipe'], ['condutor', 'Condutor'], ['projeto', 'Projeto'],
      ['centroCusto', 'Centro de custo'], ['estado', 'Estado'], ['locadora', 'Locadora'],
    ].map(([key, label]) => ({
      key, label,
      val: r => r.l[key] ?? '',
      td: r => key === 'placa' ? `<b>${txt(r.l[key])}</b>` : txt(r.l[key]),
    })),
    { key: 'vencimentoPrevisto', label: 'Vencimento Previsto',
      val: r => isoVenc(r.l),   // ISO para ordenar certo
      td: r => txt(fmtVenc(r.l)) },
    { key: 'total', label: 'Valor Total Previsto', cls: 'num', filter: false, val: r => r.total,
      td: r => `<b>${money(r.total)}</b>` },
    { key: 'status', label: 'Status', val: r => r.l.status || '',
      td: r => badge(r.l.status || '—', STATUS_LOC_KIND[r.l.status] || 'muted') },
  ];
  function setupGrid(rows) {
    TF.setup(GRID_ID, {
      cols: GRID_COLS, rows, idOf: r => r.id, rerender: render,
      rowClass: 'clickable',
      defaultSort: ordenarPorPlaca,
    });
  }

  function linhas() {
    setupGrid(filtradas());
    return TF.visible(GRID_ID);
  }
  function render() {
    if (!$('#view-financeiro')) return;
    popularFiltros();
    const temDados = DB.state.locacoes.length > 0;
    const rows = temDados ? linhas() : [];
    const validas = rows.filter(({ l }) => l.status !== 'Cancelado');
    const total = validas.reduce((a, r) => a + r.total, 0);
    $('#fin-stats').innerHTML = [
      ['Locações exibidas', rows.length],
      ['Valor Total Previsto (exceto canceladas)', money(total)],
    ].map(([k, v]) => `<div class="fin-card"><span class="fin-card-label">${k}</span><b class="fin-card-value">${v}</b></div>`).join('');
    const host = $('#fin-table');
    if (!temDados) {
      host.innerHTML = `<div class="empty-state"><h3>Nenhuma locação cadastrada</h3>
        <p>A programação financeira é montada a partir das locações cadastradas na aba Locações.</p></div>`;
      return;
    }
    TF.mount(host, GRID_ID);
  }
  function baixarBlob(blob, nome) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const KINDS = ['info', 'warn', 'danger', 'muted', 'ok'];
  const KIND_COR = { info: ['0B5394', 'E3F0FB'], warn: ['8A5A00', 'FFF4D6'], danger: ['A61B1B', 'FDE4E4'], muted: ['4A5568', 'ECEFF3'], ok: ['1B6E3C', 'E1F5E8'] };
  const kindDe = l => { const k = STATUS_LOC_KIND[l.status]; return KINDS.includes(k) ? k : 'muted'; };
  const CRC_TABLE = (() => {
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
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zipStore(files) {
    const enc = new TextEncoder();
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const chunks = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      chunks.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true);
      ch.setUint16(34, 0, true); ch.setUint16(36, 0, true); ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, c) => a + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(4, 0, true); end.setUint16(6, 0, true);
    end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true); end.setUint16(20, 0, true);
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)],
      { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const xe = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colL = i => String.fromCharCode(65 + i);

  function xlStyles() {
    const fonts = [
      '<font><sz val="11"/><name val="Calibri"/></font>',
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
      '<font><b/><sz val="11"/><name val="Calibri"/></font>',
      '<font><b/><sz val="16"/><color rgb="FF1F3A5F"/><name val="Calibri"/></font>',
      '<font><i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font>',
      ...KINDS.map(k => `<font><b/><sz val="10"/><color rgb="FF${KIND_COR[k][0]}"/><name val="Calibri"/></font>`),
    ];
    const solid = h => `<fill><patternFill patternType="solid"><fgColor rgb="FF${h}"/><bgColor indexed="64"/></patternFill></fill>`;
    const fills = [
      '<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>',
      solid('1F3A5F'), solid('F4F7FB'), solid('DDE5F0'), ...KINDS.map(k => solid(KIND_COR[k][1])),
    ];
    const side = n => `<${n} style="thin"><color rgb="FFD0D7E2"/></${n}>`;
    const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>',
      `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`];
    const MONEY = 164;
    const al = (h, v, wrap) => `<alignment horizontal="${h}" vertical="${v}"${wrap ? ' wrapText="1"' : ''}/>`;
    const xf = (nf, font, fill, border, align) =>
      `<xf numFmtId="${nf}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`;
    const xfs = [
      xf(0, 0, 0, 0, al('left', 'top')),
      xf(0, 1, 2, 1, al('center', 'center', true)),
      xf(0, 0, 0, 1, al('left', 'top')),
      xf(0, 0, 3, 1, al('left', 'top')),
      xf(MONEY, 2, 0, 1, al('right', 'top')),
      xf(MONEY, 2, 3, 1, al('right', 'top')),
      xf(0, 3, 0, 0, al('left', 'center')),
      xf(0, 4, 0, 0, al('left', 'center')),
      xf(0, 2, 4, 1, al('right', 'center')),
      xf(MONEY, 2, 4, 1, al('right', 'center')),
      ...KINDS.map((_, i) => xf(0, 5 + i, 5 + i, 1, al('center', 'top'))),
    ];
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00"/></numFmts>
<fonts count="${fonts.length}">${fonts.join('')}</fonts>
<fills count="${fills.length}">${fills.join('')}</fills>
<borders count="${borders.length}">${borders.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  }
  // ---- Exportação Excel (mantém o detalhamento completo por locação) ----
  function exportarExcel() {
    const rows = linhas();
    if (!rows.length) { if (typeof toast === 'function') toast('Nada para exportar com os filtros atuais.'); return; }
    const hoje = toDate(new Date());
    const HEAD = COLUNAS.map(c => c[0]).concat(['Valor Total Previsto', 'Status']);   // 10 colunas
    const WIDTHS = [11, 16, 22, 20, 18, 9, 18, 19, 19, 16];
    const LAST = HEAD.length - 1, VAL = LAST - 1;   // I = valor, J = status
    const HR = 4, FIRST = 5, LASTROW = FIRST + rows.length - 1, TOT = LASTROW + 1;
    const S = (ref, s, v) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
    const validas = rows.filter(({ l }) => l.status !== 'Cancelado');
    const totalCents = validas.reduce((a, r) => a + r.total, 0);
    let sd = '';
    sd += `<row r="1" ht="28" customHeight="1">${S('A1', 6, 'Programação Financeira — valores previstos por locação')}</row>`;
    sd += `<row r="2" ht="16" customHeight="1">${S('A2', 7, `Gerado em ${fmtD(hoje)} · ${rows.length} locação(ões) conforme os filtros aplicados`)}</row>`;
    sd += `<row r="${HR}" ht="34" customHeight="1">${HEAD.map((h, i) => S(colL(i) + HR, 1, h)).join('')}</row>`;
    rows.forEach(({ l, total }, i) => {
      const n = FIRST + i, z = i % 2;
      const txtS = 2 + z, valS = 4 + z, stS = 10 + KINDS.indexOf(kindDe(l));
      const cells = COLUNAS.map(([, fn], c) => S(colL(c) + n, txtS, fn(l)));
      cells.push(`<c r="${colL(VAL)}${n}" s="${valS}"><v>${(total || 0) / 100}</v></c>`);
      cells.push(S(colL(LAST) + n, stS, l.status));
      sd += `<row r="${n}">${cells.join('')}</row>`;
    });
    let tot = S('A' + TOT, 8, `Total (${validas.length} locação(ões), exceto canceladas)`);
    for (let c = 1; c < VAL; c++) tot += `<c r="${colL(c)}${TOT}" s="8"/>`;
    tot += `<c r="${colL(VAL)}${TOT}" s="9"><f>SUMIF(${colL(LAST)}${FIRST}:${colL(LAST)}${LASTROW},"&lt;&gt;Cancelado",${colL(VAL)}${FIRST}:${colL(VAL)}${LASTROW})</f><v>${totalCents / 100}</v></c>`;
    tot += `<c r="${colL(LAST)}${TOT}" s="8"/>`;
    sd += `<row r="${TOT}" ht="22" customHeight="1">${tot}</row>`;
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${colL(LAST)}${TOT}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${HR}" topLeftCell="A${FIRST}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${FIRST}" sqref="A${FIRST}"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${WIDTHS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${sd}</sheetData>
<autoFilter ref="A${HR}:${colL(LAST)}${LASTROW}"/>
<mergeCells count="3"><mergeCell ref="A1:${colL(LAST)}1"/><mergeCell ref="A2:${colL(LAST)}2"/><mergeCell ref="A${TOT}:${colL(VAL - 1)}${TOT}"/></mergeCells>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="Programação Financeira" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Programação Financeira'!$A$${HR}:$${colL(LAST)}$${LASTROW}</definedName></definedNames></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: xlStyles() },
      { name: 'xl/worksheets/sheet1.xml', data: sheet },
    ];
    baixarBlob(zipStore(files), `programacao-financeira-${hoje}.xlsx`);
    if (typeof toast === 'function') toast(`${rows.length} locação(ões) exportada(s) para Excel.`, 'ok');
  }

    // ---- Resumos (usados no "Copiar p/ Outlook") ----
  // Cada grupo: [título, função que devolve a CHAVE do grupo, função que converte chave em rótulo, ordenação (opcional)]
  const SEM_INFO = 'Sem informação';
  const SEM_VENC = 'Sem vencimento';
  const chaveCampo = campo => l => (vazio(l[campo]) ? '' : String(l[campo]));
  const rotCampo = k => k || SEM_INFO;
  const chaveDia = l => isoVenc(l);                                   // yyyy-mm-dd
  const rotDia = k => (k ? fmtD(k) : SEM_VENC);
  // Cronológico, com "Sem vencimento" por último
  const ordemCronologica = (a, b) => (!a[0] ? 1 : !b[0] ? -1 : a[0].localeCompare(b[0]));

  const GRUPOS_RESUMO = [
    ['Centro de custo', chaveCampo('centroCusto'), rotCampo],
    ['Projeto', chaveCampo('projeto'), rotCampo],    
    ['Locadora', chaveCampo('locadora'), rotCampo], 
    ['Vencimento Previsto', chaveDia, rotDia, ordemCronologica],
    ['Estado', chaveCampo('estado'), rotCampo],
  ];
  // Linhas de blocos lado a lado no e-mail (índices de GRUPOS_RESUMO)
  const LINHAS_BLOCOS = [[0, 1, 2], [3, 4]];

  function resumoPor(validas, [, chaveFn, rotFn, ordem]) {
    const m = new Map();
    validas.forEach(({ l, total }) => {
      const k = chaveFn(l);
      const o = m.get(k) || { valor: 0, carros: new Set() };
      o.valor += total || 0;
      o.carros.add(l.placa || ('id:' + l.id));
      m.set(k, o);
    });
    const lista = [...m.entries()].map(([k, o]) => [k, rotFn(k), o]);
    lista.sort(ordem
      ? ordem
      : (a, b) => b[2].valor - a[2].valor || a[1].localeCompare(b[1], 'pt-BR'));
    return lista.map(([, rot, o]) => [rot, o]);
  }
  function totaisGerais(validas) {
    return {
      carros: new Set(validas.map(({ l }) => l.placa || ('id:' + l.id))).size,
      valor: validas.reduce((a, r) => a + (r.total || 0), 0),
    };
  }
      function resumosHtml(validas) {
    if (!validas.length) return '';
    const COLS = 3;                                  // blocos por linha
    const W_NOME = 170, W_QTD = 70, W_VAL = 120, W_GAP = 20;
    const { carros: totalCarros, valor: totalValor } = totaisGerais(validas);

    const B = '1px solid #c5ccd6', B2 = '1px solid #d5dbe3';
    const cel = (t, w, o = {}) => {
      const right = o.right, head = o.head, bold = o.bold, bg = o.bg;
      return `<td width="${w}" align="${right ? 'right' : 'left'}" valign="middle" style="width:${w}px;`
        + `padding:4px 8px;font-size:11px;font-family:Calibri,Arial,sans-serif;`
        + `border:${head ? B : B2};text-align:${right ? 'right' : 'left'};`
        + `${head ? 'background:#1f3a5f;color:#ffffff;font-weight:bold;' : ''}`
        + `${bold ? 'font-weight:bold;' : ''}${bg && !head ? `background:${bg};` : ''}`
        + `${right ? 'white-space:nowrap;' : ''}">${t}</td>`;
    };
    const vazioCels = () => `<td width="${W_NOME}"></td><td width="${W_QTD}"></td><td width="${W_VAL}"></td>`;
    const gap = `<td width="${W_GAP}" style="width:${W_GAP}px;">&nbsp;</td>`;

    // Cada bloco vira uma lista de linhas, cada linha = array de 3 <td>
    const linhasDoBloco = grupo => {
      const lista = resumoPor(validas, grupo);
      const out = [[
        cel(esc(grupo[0]), W_NOME, { head: true }),
        cel('Qtd. de carros', W_QTD, { head: true, right: true }),
        cel('Valor Total Previsto', W_VAL, { head: true, right: true }),
      ]];
      lista.forEach(([nome, o], i) => {
        const bg = i % 2 ? '#f6f8fb' : '#ffffff';
        out.push([
          cel(esc(nome), W_NOME, { bg }),
          cel(String(o.carros.size), W_QTD, { right: true, bg }),
          cel(`<b>${esc(money(o.valor))}</b>`, W_VAL, { right: true, bg }),
        ]);
      });
      out.push([
        cel('Total', W_NOME, { bold: true, bg: '#e8edf4' }),
        cel(String(totalCarros), W_QTD, { right: true, bold: true, bg: '#e8edf4' }),
        cel(esc(money(totalValor)), W_VAL, { right: true, bold: true, bg: '#e8edf4' }),
      ]);
      return out;
    };

    // Uma "faixa" = uma linha de blocos; todas as faixas ficam na MESMA tabela
    const faixa = idxs => {
      const blocos = [];
      for (let c = 0; c < COLS; c++) blocos.push(idxs[c] != null ? linhasDoBloco(GRUPOS_RESUMO[idxs[c]]) : []);
      const altura = Math.max(...blocos.map(b => b.length));
      let html = '';
      for (let r = 0; r < altura; r++) {
        html += '<tr>' + blocos.map(b => (b[r] ? b[r].join('') : vazioCels())).join(gap) + '</tr>';
      }
      // linha em branco entre faixas
      html += `<tr><td colspan="${COLS * 4 - 1}" height="18" style="height:18px;line-height:18px;font-size:1px;">&nbsp;</td></tr>`;
      return html;
    };

    const colgroup = '<colgroup>' + Array.from({ length: COLS }, (_, c) =>
      `<col width="${W_NOME}"><col width="${W_QTD}"><col width="${W_VAL}">` + (c < COLS - 1 ? `<col width="${W_GAP}">` : '')).join('') + '</colgroup>';
    const largura = COLS * (W_NOME + W_QTD + W_VAL) + (COLS - 1) * W_GAP;

    return `<p style="margin:10px 0 8px 0;font-size:12px;"><b>Resumo do valor previsto e da quantidade de carros</b>
      <span style="color:#6b7280;"> (exceto locações canceladas)</span></p>
      <table width="${largura}" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed;width:${largura}px;">
        ${colgroup}
        ${LINHAS_BLOCOS.map(faixa).join('')}
      </table>`;
  }
  // Versão em texto puro (fallback do clipboard) — somente resumos
  function resumosTexto(validas) {
    const num = c => (c / 100).toFixed(2).replace('.', ',');
    const { carros, valor } = totaisGerais(validas);
    return GRUPOS_RESUMO.map(g => {
      const lista = resumoPor(validas, g);
      return [g[0] + '\tQtd. de carros\tValor Total Previsto']
        .concat(lista.map(([nome, o]) => `${nome}\t${o.carros.size}\t${num(o.valor)}`))
        .concat([`Total\t${carros}\t${num(valor)}`]).join('\n');
    }).join('\n\n');
  }
  function montarHtmlOutlook(rows) {
    const hoje = toDate(new Date());
    const validas = rows.filter(({ l }) => l.status !== 'Cancelado');
    const total = validas.reduce((a, r) => a + r.total, 0);
    return `<div style="font-family:Calibri,Arial,sans-serif;font-size:12px;color:#1a202c;">
      <p style="margin:0 0 6px 0;font-size:13px;"><b>Programação Financeira — valores previstos</b>
      <span style="color:#6b7280;"> · ${rows.length} locação(ões) · gerado em ${esc(fmtD(hoje))}</span></p>
      <p style="margin:0 0 6px 0;font-size:12px;">Valor Total Previsto (exceto canceladas): <b>${esc(money(total))}</b></p>
      ${resumosHtml(validas) || '<p style="color:#6b7280;">Nenhuma locação válida (todas canceladas) para resumir.</p>'}
    </div>`;
  }
  async function copiarOutlook() {
    const rows = linhas();
    const aviso = (m, k) => { if (typeof toast === 'function') toast(m, k); };
    if (!rows.length) { aviso('Nada para copiar com os filtros atuais.'); return; }
    const html = montarHtmlOutlook(rows);
    const plano = resumosTexto(rows.filter(({ l }) => l.status !== 'Cancelado'));
    const ok = `Resumo de ${rows.length} locação(ões) copiado. Cole no Outlook (Ctrl+V).`;
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plano], { type: 'text/plain' }),
        })]);
      } else {
        throw new Error('sem ClipboardItem');
      }
      aviso(ok, 'ok');
    } catch (err) {
      const box = document.createElement('div');
      box.contentEditable = 'true';
      box.style.cssText = 'position:fixed;left:-99999px;top:0;background:#fff;';
      box.innerHTML = html;
      document.body.appendChild(box);
      const range = document.createRange(); range.selectNodeContents(box);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
      let copiou = false;
      try { copiou = document.execCommand('copy'); } catch (e) { copiou = false; }
      s.removeAllRanges(); box.remove();
      aviso(copiou ? ok : 'Não foi possível copiar. Verifique a permissão da área de transferência.', copiou ? 'ok' : 'warn');
    }
  }
  function limparFiltros() {
    FILTROS.forEach(([k]) => SEL[k].clear());
    $('#fin-busca').value = '';
    const s = TF.get(GRID_ID);
    s.filters = {}; s.sort = null;
    if (typeof Pop !== 'undefined') Pop.close();
    fecharPops();
    render();
  }
  function injetarEstilos() {
    if (document.getElementById('fin-style')) return;
    const st = document.createElement('style');
    st.id = 'fin-style';
    st.textContent = `
    /* cards de valores */
    #view-financeiro #fin-topo{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:0 0 8px}
    #view-financeiro #fin-stats{display:flex !important;flex-wrap:wrap;gap:8px;margin:0 !important}
    #view-financeiro .fin-card{display:flex;align-items:baseline;gap:8px;padding:6px 12px;border:1px solid var(--border,#dde2ea);
      border-radius:8px;background:var(--surface,#fff)}
    #view-financeiro .fin-card-label{font-size:11px;opacity:.7}
    #view-financeiro .fin-card-value{font-size:14px;line-height:1.3}
    /* barra de filtros */
    #view-financeiro #fin-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;padding:8px;margin:0 0 8px;
      border:1px solid var(--border,#dde2ea);border-radius:10px;background:var(--surface,#fff)}
    #view-financeiro #fin-busca{box-sizing:border-box;flex:2 1 180px;width:auto;height:28px;min-height:0;margin:0;
      padding:2px 8px;font-size:12px;border:1px solid var(--border,#cfd6df);border-radius:6px;background:var(--surface,#fff);color:inherit}
    #view-financeiro .ms{position:relative;display:flex;flex-direction:column;gap:2px;flex:1 1 105px;min-width:0}
    #view-financeiro .ms-lab{font-size:10px;font-weight:600;opacity:.7}
    #view-financeiro .ms-btn{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;
      height:28px;min-height:0;margin:0;padding:2px 8px;border:1px solid var(--border,#cfd6df);border-radius:6px;
      background:var(--surface,#fff);color:inherit;font:inherit;font-size:12px;cursor:pointer;text-align:left}
    #view-financeiro .ms-val{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #view-financeiro .ms.active .ms-btn{border-color:var(--primary,#2563eb);box-shadow:0 0 0 1px var(--primary,#2563eb) inset;font-weight:600}
    #view-financeiro .ms-pop{display:none;position:fixed;z-index:1000;box-sizing:border-box;width:240px;padding:8px;
      border:1px solid var(--border,#cfd6df);border-radius:10px;background:var(--surface,#fff);color:var(--text,inherit);
      box-shadow:0 10px 30px rgba(0,0,0,.18)}
    #view-financeiro .ms.open .ms-pop{display:block}
    #view-financeiro .ms-q{width:100%;box-sizing:border-box;height:28px;min-height:0;margin:0 0 6px;padding:2px 8px;font-size:12px}
    #view-financeiro .ms-actions{display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px}
    #view-financeiro .ms-actions a{color:var(--primary,#2563eb);text-decoration:none;cursor:pointer}
    #view-financeiro .ms-list{max-height:220px;overflow:auto}
    #view-financeiro .ms-opt{display:flex;flex-direction:row;align-items:center;gap:8px;margin:0;padding:4px;border-radius:6px;font-size:12px;cursor:pointer}
    #view-financeiro .ms-opt input{width:auto;height:auto;min-height:0;margin:0;padding:0}
    #view-financeiro .ms-opt:hover{background:rgba(127,127,127,.12)}
    #view-financeiro .ms-empty{padding:8px;font-size:12px;opacity:.6}
    #view-financeiro #fin-limpar{flex:0 0 auto;width:auto;height:28px;min-height:0;margin:0;padding:0 6px;border:0;background:none;
      box-shadow:none;color:var(--primary,#14339a);font:inherit;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}
    #view-financeiro #fin-limpar:hover{text-decoration:underline}
    #view-financeiro .fin-actions{display:flex;gap:8px;flex-wrap:wrap;margin-left:auto}
    #view-financeiro .fin-actions button{width:auto;height:32px;min-height:0;margin:0;padding:0 14px;border:1px solid var(--border,#cfd6df);
      border-radius:8px;background:var(--surface,#fff);color:inherit;box-shadow:none;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    #view-financeiro .fin-actions button:hover{border-color:var(--primary,#14339a)}
    #view-financeiro .fin-actions button.principal{border-color:var(--primary,#14339a);background:var(--primary,#14339a);color:#fff}
    #view-financeiro .fin-actions button.principal:hover{filter:brightness(1.12)}
    /* alinhamento da coluna de valor (corrige o valor desalinhado / sobreposto à Locadora) */
    #view-financeiro #fin-table .ag-cell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #view-financeiro #fin-table .ag-cell[col-id="total"],
    #view-financeiro #fin-table .ag-cell.num{
      display:flex;align-items:center;justify-content:flex-end;text-align:right;
      padding-left:16px;padding-right:20px;font-variant-numeric:tabular-nums}
    #view-financeiro #fin-table .ag-header-cell[col-id="total"] .ag-header-cell-label,
    #view-financeiro #fin-table .ag-header-cell.num .ag-header-cell-label{
      justify-content:flex-end;text-align:right}
    #view-financeiro #fin-table .ag-header-cell[col-id="total"],
    #view-financeiro #fin-table .ag-header-cell.num{padding-left:16px;padding-right:20px}
    `;
    document.head.appendChild(st);
  }
  function montarBarra() {
    const view = $('#view-financeiro');
    if ($('#fin-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'fin-bar';
    bar.innerHTML =
      `<input type="search" id="fin-busca" placeholder="Buscar placa, condutor, contrato…">` +
      FILTROS.map(msHtml).join('') +
      `<button type="button" id="fin-limpar">Limpar filtros</button>`;
    const stats = $('#fin-stats'), tabela = $('#fin-table');
    let antiga = $('#ff-busca');
    while (antiga && antiga.parentElement && antiga.parentElement !== view &&
      !antiga.parentElement.contains(stats) && !antiga.parentElement.contains(tabela)) antiga = antiga.parentElement;

    if (antiga) {
      antiga.insertAdjacentElement('beforebegin', bar);
      antiga.style.setProperty('display', 'none', 'important');
    } else {
      tabela.insertAdjacentElement('beforebegin', bar);
    }
    const topo = document.createElement('div');
    topo.id = 'fin-topo';
    const acoes = document.createElement('div');
    acoes.className = 'fin-actions';
    acoes.innerHTML = `<button type="button" id="fin-xlsx">Exportar Excel</button>
      <button type="button" id="fin-outlook" class="principal">Copiar p/ Outlook</button>`;
    stats.insertAdjacentElement('beforebegin', topo);
    topo.append(stats, acoes);
  }
  function ligarEventos() {
    const bar = $('#fin-bar');
    bar.addEventListener('click', e => {
      const btn = e.target.closest('.ms-btn');
      if (btn) { abrirPop(btn.closest('.ms')); return; }
      const a = e.target.closest('[data-a]');
      if (a) {
        e.preventDefault();
        const root = a.closest('.ms'), k = root.dataset.key;
        if (a.dataset.a === 'none') SEL[k].clear();
        else root.querySelectorAll('.ms-opt').forEach(o => { if (o.style.display !== 'none') SEL[k].add(o.querySelector('input').value); });
        render();
      }
    });
    bar.addEventListener('change', e => {
      const cb = e.target.closest('.ms-list input');
      if (!cb) return;
      const k = cb.closest('.ms').dataset.key;
      cb.checked ? SEL[k].add(cb.value) : SEL[k].delete(cb.value);
      render();
    });
    bar.addEventListener('input', e => {
      if (e.target.id === 'fin-busca') { render(); return; }
      if (e.target.classList.contains('ms-q')) {
        const t = norm(e.target.value);
        e.target.closest('.ms').querySelectorAll('.ms-opt').forEach(o => { o.style.display = !t || o.dataset.t.includes(t) ? '' : 'none'; });
      }
    });
    document.addEventListener('click', e => { if (!e.target.closest('#view-financeiro .ms')) fecharPops(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharPops(); });
    window.addEventListener('resize', fecharPops);
    window.addEventListener('scroll', e => {
      if (!(e.target && e.target.closest && e.target.closest('.ms-pop'))) fecharPops();
    }, true);

    $('#fin-limpar').addEventListener('click', limparFiltros);
    $('#fin-xlsx').addEventListener('click', exportarExcel);
    $('#fin-outlook').addEventListener('click', copiarOutlook);
  }
  function init() {
    if (typeof ROUTES === 'undefined' || typeof DB === 'undefined' || typeof Calc === 'undefined' || typeof TF === 'undefined') {
      console.error('frotaFinanceiro.js: carregue-o depois do frota.js');
      return;
    }
    if (!$('#view-financeiro')) { console.error('frotaFinanceiro.js: faltou a <section id="view-financeiro"> no HTML'); return; }
    ROUTES.financeiro = {
      title: 'Programação Financeira',
      sub: 'Valores previstos por placa, equipe, projeto e centro de custo',
      render,
    };
    injetarEstilos();
    montarBarra();
    ligarEventos();
    TF.bind($('#fin-table'), GRID_ID);
    $('#fin-table').addEventListener('click', e => {
      const rowEl = e.target.closest('.ag-row');
      if (!rowEl) return;
      const l = DB.get('locacoes', (TF.ctx[GRID_ID].rows.find(x => String(x.id) === rowEl.getAttribute('row-id')) || {}).id);
      if (l && typeof openLocacao === 'function') openLocacao(l);
    });
    const original = window.renderLocacoes;
    if (typeof original === 'function') {
      window.renderLocacoes = function () {
        const r = original.apply(this, arguments);
        if (!$('#view-financeiro').hidden) render();
        return r;
      };
    }
    document.addEventListener('frota:locacoes-atualizadas', () => { if (!$('#view-financeiro').hidden) render(); });
    if (location.hash === '#financeiro' && typeof route === 'function') route();
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  }
  if (typeof window !== 'undefined') window.FrotaFinanceiro = { render, linhas, exportarExcel, copiarOutlook };
})();