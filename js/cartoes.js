'use strict';
(function () {
  const GRID_ID = 'cart';
  const COL = 'cartoes';
  const COLUNA_CHAVE = 'chave'; // coluna própria da tabela frota_cartoes
  const CART = {
    CONTRATOS: ['TERCEIRO', 'CLT rent a car', 'PARTICULAR'],
    CONTAS: ['BA/SE', 'IMP_CO', 'IMP_NE1', 'IMP_NE2', 'IMP_NOKIA', 'IMP_NO', 'IMP_SO', 'INFRA'],
    STATUS: ['Ativo', 'Inativo', 'Bloqueado', 'Cancelado'],
  };
  const STATUS_KIND = { 'Ativo': 'ok', 'Inativo': 'muted', 'Bloqueado': 'warn', 'Cancelado': 'danger' };
  const CAMPOS = [
    ['numeracao', 'Numeração Cartão'], ['codigo', 'Código Cartão'], ['contrato', 'Contrato'], ['nome', 'Nome'],
    ['contaGerencial', 'Conta Gerencial'], ['estado', 'Estado'], ['utilizAnterior', 'Utiliz. Anterior'], ['status', 'Status'],
  ];
  const FILTROS = [
    ['status', 'Status'], ['contrato', 'Contrato'], ['contaGerencial', 'Conta Gerencial'],
    ['estado', 'Estado'], ['nome', 'Nome'],
  ];
  const ORDEM_FIXA = { status: CART.STATUS, contrato: CART.CONTRATOS, contaGerencial: CART.CONTAS };
  const SEL = {};
  FILTROS.forEach(([k]) => { SEL[k] = new Set(); });
  let VIEW = null;
  let IDX = new Map();
  if (typeof DB !== 'undefined' && !DB.state[COL]) DB.state[COL] = [];

  /* O adaptador do frota.js grava row[KEY[col]] = item[KEY[col]].
     Sem "cartoes" no KEY, a coluna vira "undefined" e o Supabase recusa.
     Aqui registramos a coluna "chave" para cartões sem precisar mexer no frota.js. */
  function registrarChave() {
    try {
      const a = DB.adapter;
      if (a && a.KEY && !a.KEY[COL]) a.KEY[COL] = COLUNA_CHAVE;
    } catch (e) {
      console.warn('cartoes.js: não foi possível registrar a chave no adaptador', e);
    }
  }

  const carregar = async () => { registrarChave(); DB.state[COL] = await DB.adapter.list(COL); };
  const vazio = v => v === '' || v == null;
  const txt = v => (vazio(v) ? '—' : esc(v));
  const inView = sel => (VIEW ? VIEW.querySelector(sel) : null);
  const inViewAll = sel => (VIEW ? [...VIEW.querySelectorAll(sel)] : []);
  const kindStatus = c => STATUS_KIND[c.status] || 'muted';
  const ordenarPorNome = (a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR') ||
    String(a.numeracao || '').localeCompare(String(b.numeracao || ''), 'pt-BR');

  function validate(d, others) {
    const e = [], add = (f, m) => e.push({ field: f, msg: m });
    if (!d.numeracao) add('numeracao', 'Informe a numeração do cartão.');
    else if (others.some(o => o.id !== d.id && norm(o.numeracao) === norm(d.numeracao))) add('numeracao', 'Já existe um cartão com esta numeração.');
    if (!d.codigo) add('codigo', 'Informe o código do cartão.');
    if (!d.contrato) add('contrato', 'Selecione o contrato.');
    if (!d.nome) add('nome', 'Informe o nome.');
    if (!d.contaGerencial) add('contaGerencial', 'Selecione a conta gerencial.');
    if (!d.estado) add('estado', 'Selecione o estado.');
    if (!d.status) add('status', 'Selecione o status.');
    return e;
  }

  async function salvarCartao(item) {
    registrarChave();
    item[COLUNA_CHAVE] = String(item.numeracao || item.codigo || item.id).trim();
    await DB.adapter.upsert(COL, item);
    const lista = DB.state[COL];
    const i = lista.findIndex(x => x.id === item.id);
    if (i >= 0) lista[i] = item; else lista.unshift(item);
  }

  function openForm(c) {
    const o = c || { status: 'Ativo' };
    const form = h(`<form novalidate autocomplete="off"><div class="err-box" hidden></div><div class="form-grid">
      ${fld({ label: 'Numeração Cartão', name: 'numeracao', value: o.numeracao, required: true })}
      ${fld({ label: 'Código Cartão', name: 'codigo', value: o.codigo, required: true })}
      ${fld({ label: 'Contrato', name: 'contrato', value: o.contrato, options: CART.CONTRATOS, required: true })}
      ${fld({ label: 'Nome', name: 'nome', value: o.nome, required: true })}
      ${fld({ label: 'Conta Gerencial', name: 'contaGerencial', value: o.contaGerencial, options: CART.CONTAS, required: true })}
      ${fld({ label: 'Estado', name: 'estado', value: o.estado, options: CONFIG.UFS, required: true })}
      ${fld({ label: 'Utiliz. Anterior', name: 'utilizAnterior', value: o.utilizAnterior, hint: 'Nome do portador anterior do cartão.' })}
      ${fld({ label: 'Status', name: 'status', value: o.status, options: CART.STATUS, placeholder: false, required: true })}
    </div></form>`);
    liveClear(form);
    const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
    footer.append(
      mkBtn('Cancelar', 'btn-secondary', () => m.close()),
      mkBtn('Salvar cartão', 'btn-accent', async () => {
        const d = collectForm(form);
        delete d.undefined; delete d[''];
        d.id = c ? c.id : uid();
        const errs = validate(d, DB.state[COL]);
        if (errs.length) { showErrors(form, errs); return; }
        const item = Object.assign({}, c || { criadoEm: new Date().toISOString() }, d);
        try {
          await salvarCartao(item);
        } catch (err) { toast('Não foi possível salvar: ' + err.message, 'err'); return; }
        m.close(true); render(); toast(`Cartão ${item.numeracao} salvo.`, 'ok');
      })
    );
    const m = Modal.open({
      title: c ? `Cartão ${c.numeracao}` : 'Novo cartão', body: form, footer, width: 760,
      canClose: () => !form.dataset.dirty || confirm('Há alterações não salvas. Descartar?'),
    });
    form.addEventListener('input', () => { form.dataset.dirty = '1'; });
    $('input', form).focus();
  }

  async function excluir(c) {
    if (!confirm(`Excluir o cartão ${c.numeracao}?`)) return;
    try {
      await DB.adapter.remove(COL, c.id);
      DB.state[COL] = DB.state[COL].filter(x => x.id !== c.id);
    } catch (err) { toast('Não foi possível excluir: ' + err.message, 'err'); return; }
    render(); toast('Cartão excluído.', 'ok');
  }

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
  function ordenarOpcoes(campo, vals) {
    const fixa = ORDEM_FIXA[campo];
    if (fixa) {
      const pos = v => { const i = fixa.indexOf(v); return i < 0 ? 999 : i; };
      return vals.sort((a, b) => pos(a) - pos(b) || a.localeCompare(b, 'pt-BR'));
    }
    return vals.sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }
  function popularFiltros() {
    const todos = DB.state[COL];
    for (const [campo] of FILTROS) {
      const vals = ordenarOpcoes(campo, [...new Set(todos.map(c => String(c[campo] ?? '')).filter(Boolean))]);
      [...SEL[campo]].forEach(v => { if (!vals.includes(v)) SEL[campo].delete(v); });
      const root = inView(`.ms[data-key="${campo}"]`);
      if (!root) continue;
      const list = root.querySelector('.ms-list');
      const sig = JSON.stringify(vals);
      if (list.dataset.sig !== sig) {
        list.dataset.sig = sig;
        list.innerHTML = vals.map(v =>
          `<label class="ms-opt" data-t="${esc(norm(v))}"><input type="checkbox" value="${esc(v)}"><span>${esc(v)}</span></label>`).join('')
          || '<div class="ms-empty">Sem opções</div>';
      }
      list.querySelectorAll('input').forEach(cb => { cb.checked = SEL[campo].has(cb.value); });
      const n = SEL[campo].size;
      root.querySelector('.ms-val').textContent = n === 0 ? 'Todos' : n === 1 ? [...SEL[campo]][0] : `${n} selecionados`;
      root.classList.toggle('active', n > 0);
    }
  }
  function fecharPops() { inViewAll('.ms.open').forEach(m => m.classList.remove('open')); }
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
  function filtrados() {
    const busca = $('#cart-busca');
    const q = norm(busca ? busca.value : '');
    return DB.state[COL]
      .filter(c =>
        FILTROS.every(([k]) => !SEL[k].size || SEL[k].has(String(c[k] ?? ''))) &&
        (!q || [c.numeracao, c.codigo, c.nome, c.contrato, c.contaGerencial, c.estado, c.utilizAnterior]
          .some(v => norm(v).includes(q))))
      .slice()
      .sort(ordenarPorNome);
  }
  const GRID_COLS = [
    ...CAMPOS.filter(([k]) => k !== 'status').map(([key, label]) => ({
      key, label,
      val: c => c[key] ?? '',
      td: c => (key === 'numeracao' ? `<b>${txt(c[key])}</b>` : txt(c[key])),
    })),
    { key: 'status', label: 'Status', val: c => c.status || '', td: c => badge(c.status || '—', kindStatus(c)) },
    { key: 'acoes', label: '', filter: false, sort: false, val: () => '',
      td: c => `<div class="cart-acoes">
        <button type="button" class="btn-sm" data-action="editar" data-id="${esc(c.id)}">Editar</button>
        <button type="button" class="btn-danger btn-sm" data-action="excluir" data-id="${esc(c.id)}">Excluir</button></div>` },
  ];
  function setupGrid(rows) {
    TF.setup(GRID_ID, {
      cols: GRID_COLS, rows, idOf: c => c.id, rerender: render,
      rowClass: 'clickable',
      defaultSort: ordenarPorNome,
    });
  }
  function linhas() {
    const f = filtrados();
    IDX = new Map(f.map(c => [String(c.id), c]));
    setupGrid(f);
    return TF.visible(GRID_ID);
  }
  function render() {
    if (!VIEW || !$('#cart-table')) return;
    popularFiltros();
    const all = DB.state[COL];
    const rows = all.length ? linhas() : [];
    $('#cart-stats').innerHTML = [
      ['Cartões exibidos', rows.length],
      ['Ativos', rows.filter(c => c.status === 'Ativo').length],
      ['Bloqueados / Cancelados', rows.filter(c => c.status === 'Bloqueado' || c.status === 'Cancelado').length],
      ['Total cadastrado', all.length],
    ].map(([k, v]) => `<div class="cart-card"><span class="cart-card-label">${k}</span><b class="cart-card-value">${v}</b></div>`).join('');

    const host = $('#cart-table');
    if (!all.length) {
      host.innerHTML = `<div class="empty-state"><h3>Nenhum cartão cadastrado</h3><p>Use “+ Novo cartão” para cadastrar o primeiro.</p></div>`;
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
  const ST = { cab: 1, txt: 2, neg: 4, titulo: 6, sub: 7, tot: 8, kind: 9 };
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
    const al = (h, v, wrap) => `<alignment horizontal="${h}" vertical="${v}"${wrap ? ' wrapText="1"' : ''}/>`;
    const xf = (font, fill, border, align) =>
      `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`;
    const xfs = [
      xf(0, 0, 0, al('left', 'top')),
      xf(1, 2, 1, al('center', 'center', true)),
      xf(0, 0, 1, al('left', 'top')),
      xf(0, 3, 1, al('left', 'top')),
      xf(2, 0, 1, al('left', 'top')),
      xf(2, 3, 1, al('left', 'top')),
      xf(3, 0, 0, al('left', 'center')),
      xf(4, 0, 0, al('left', 'center')),
      xf(2, 4, 1, al('left', 'center')),
      ...KINDS.map((_, i) => xf(5 + i, 5 + i, 1, al('center', 'top'))),
    ];
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="${fonts.length}">${fonts.join('')}</fonts>
<fills count="${fills.length}">${fills.join('')}</fills>
<borders count="${borders.length}">${borders.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  }
  function exportarExcel() {
    const rows = linhas();
    if (!rows.length) { toast('Nada para exportar com os filtros atuais.'); return; }
    const hoje = toDate(new Date());
    const HEAD = CAMPOS.map(c => c[1]);
    const WIDTHS = [20, 15, 18, 30, 17, 9, 26, 13];
    const LAST = HEAD.length - 1;
    const HR = 4, FIRST = 5, LASTROW = FIRST + rows.length - 1, TOT = LASTROW + 1;
    const ativos = rows.filter(c => c.status === 'Ativo').length;
    const S = (ref, s, v) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
    let sd = '';
    sd += `<row r="1" ht="28" customHeight="1">${S('A1', ST.titulo, 'Controle de Cartões')}</row>`;
    sd += `<row r="2" ht="16" customHeight="1">${S('A2', ST.sub, `Gerado em ${fmtD(hoje)} · ${rows.length} cartão(ões) conforme os filtros aplicados`)}</row>`;
    sd += `<row r="${HR}" ht="34" customHeight="1">${HEAD.map((t, i) => S(colL(i) + HR, ST.cab, t)).join('')}</row>`;
    rows.forEach((c, i) => {
      const n = FIRST + i, z = i % 2;
      const cells = CAMPOS.map(([k], ci) => {
        const ref = colL(ci) + n;
        if (k === 'status') return S(ref, ST.kind + KINDS.indexOf(kindStatus(c)), c.status);
        return S(ref, (k === 'numeracao' ? ST.neg : ST.txt) + z, c[k]);
      });
      sd += `<row r="${n}">${cells.join('')}</row>`;
    });
    let tot = S('A' + TOT, ST.tot, `Total: ${rows.length} cartão(ões) · ${ativos} ativo(s)`);
    for (let ci = 1; ci <= LAST; ci++) tot += `<c r="${colL(ci)}${TOT}" s="${ST.tot}"/>`;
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
    <mergeCells count="3"><mergeCell ref="A1:${colL(LAST)}1"/><mergeCell ref="A2:${colL(LAST)}2"/><mergeCell ref="A${TOT}:${colL(LAST)}${TOT}"/></mergeCells>
    <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
    <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
    </worksheet>`;

    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="Cartões" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Cartões'!$A$${HR}:$${colL(LAST)}$${LASTROW}</definedName></definedNames></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: xlStyles() },
      { name: 'xl/worksheets/sheet1.xml', data: sheet },
    ];
    baixarBlob(zipStore(files), `controle-cartoes-${hoje}.xlsx`);
    toast(`${rows.length} cartão(ões) exportado(s) para Excel.`, 'ok');
  }
  function resumoPor(rows, campo) {
    const m = new Map();
    rows.forEach(c => {
      const k = vazio(c[campo]) ? 'Sem informação' : String(c[campo]);
      const o = m.get(k) || { qtd: 0, ativos: 0 };
      o.qtd += 1;
      if (c.status === 'Ativo') o.ativos += 1;
      m.set(k, o);
    });
    return [...m.entries()].sort((a, b) => b[1].qtd - a[1].qtd || a[0].localeCompare(b[0], 'pt-BR'));
  }
  function resumosHtml(rows) {
    if (!rows.length) return '';
    const th = (t, right) => `<th style="background:#1f3a5f;color:#ffffff;font-weight:bold;padding:5px 8px;border:1px solid #c5ccd6;font-size:11px;text-align:${right ? 'right' : 'left'};white-space:nowrap;">${esc(t)}</th>`;
    const td = (t, right, bold) => `<td style="padding:4px 8px;border:1px solid #d5dbe3;font-size:11px;${bold ? 'font-weight:bold;' : ''}${right ? 'text-align:right;white-space:nowrap;' : ''}">${t}</td>`;
    const totalAtivos = rows.filter(c => c.status === 'Ativo').length;
    const bloco = (titulo, campo) => {
      const lista = resumoPor(rows, campo);
      return `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;">
        <thead><tr>${th(titulo)}${th('Cartões', true)}${th('Ativos', true)}</tr></thead><tbody>
        ${lista.map(([nome, o], i) => `<tr style="background:${i % 2 ? '#f6f8fb' : '#ffffff'};">${td(esc(nome))}${td(`<b>${o.qtd}</b>`, true)}${td(String(o.ativos), true)}</tr>`).join('')}
        </tbody><tfoot><tr style="background:#e8edf4;">${td('Total', false, true)}${td(String(rows.length), true, true)}${td(String(totalAtivos), true, true)}</tr></tfoot></table>`;
    };
    const gap = '<td style="width:18px;"></td>';
    return `<p style="margin:10px 0 4px 0;font-size:12px;"><b>Resumo dos cartões</b></p>
      <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr>
        <td style="vertical-align:top;">${bloco('Contrato', 'contrato')}</td>${gap}
        <td style="vertical-align:top;">${bloco('Conta Gerencial', 'contaGerencial')}</td>${gap}
        <td style="vertical-align:top;">${bloco('Estado', 'estado')}</td>
      </tr></table>
      <p style="margin:14px 0 4px 0;font-size:12px;"><b>Detalhamento por cartão</b></p>`;
  }
  function montarHtmlOutlook(rows) {
    const hoje = toDate(new Date());
    const th = t => `<th style="background:#1f3a5f;color:#ffffff;font-weight:bold;padding:6px 8px;border:1px solid #c5ccd6;text-align:left;white-space:nowrap;">${esc(t)}</th>`;
    const td = (t, nowrap) => `<td style="padding:5px 8px;border:1px solid #d5dbe3;font-size:11px;vertical-align:top;${nowrap ? 'white-space:nowrap;' : ''}">${t}</td>`;
    const cor = { info: ['#e3f0fb', '#0b5394'], warn: ['#fff4d6', '#8a5a00'], danger: ['#fde4e4', '#a61b1b'], muted: ['#eceff3', '#4a5568'], ok: ['#e1f5e8', '#1b6e3c'] };
    const ativos = rows.filter(c => c.status === 'Ativo').length;
    const linhasHtml = rows.map((c, i) => {
      const [bg, fg] = cor[kindStatus(c)];
      const cells = CAMPOS.map(([k]) => {
        if (k === 'status') return td(`<span style="background:${bg};color:${fg};font-weight:bold;padding:1px 6px;">${esc(c.status || '—')}</span>`, true);
        if (k === 'numeracao') return td(`<b>${txt(c[k])}</b>`, true);
        return td(txt(c[k]), k === 'estado' || k === 'codigo');
      });
      return `<tr style="background:${i % 2 ? '#f6f8fb' : '#ffffff'};">${cells.join('')}</tr>`;
    }).join('');
    return `<div style="font-family:Calibri,Arial,sans-serif;font-size:12px;color:#1a202c;">
      <p style="margin:0 0 6px 0;font-size:13px;"><b>Controle de Cartões</b>
      <span style="color:#6b7280;"> · ${rows.length} cartão(ões) · gerado em ${esc(fmtD(hoje))}</span></p>
      ${resumosHtml(rows)}
      <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11px;">
      <thead><tr>${CAMPOS.map(([, t]) => th(t)).join('')}</tr></thead>
      <tbody>${linhasHtml}</tbody>
      <tfoot><tr><td colspan="${CAMPOS.length}" style="padding:6px 8px;border:1px solid #c5ccd6;background:#e8edf4;font-weight:bold;">Total: ${rows.length} cartão(ões) · ${ativos} ativo(s)</td></tr></tfoot></table></div>`;
  }
  async function copiarOutlook() {
    const rows = linhas();
    if (!rows.length) { toast('Nada para copiar com os filtros atuais.'); return; }
    const html = montarHtmlOutlook(rows);
    const plano = CAMPOS.map(c => c[1]).join('\t') + '\n' +
      rows.map(c => CAMPOS.map(([k]) => (vazio(c[k]) ? '' : c[k])).join('\t')).join('\n');
    const ok = `${rows.length} cartão(ões) copiado(s). Cole no Outlook (Ctrl+V).`;
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plano], { type: 'text/plain' }),
        })]);
      } else {
        throw new Error('sem ClipboardItem');
      }
      toast(ok, 'ok');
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
      toast(copiou ? ok : 'Não foi possível copiar. Verifique a permissão da área de transferência.', copiou ? 'ok' : 'warn');
    }
  }
  function limparFiltros() {
    FILTROS.forEach(([k]) => SEL[k].clear());
    const b = $('#cart-busca'); if (b) b.value = '';
    const s = TF.get(GRID_ID);
    if (s) { s.filters = {}; s.sort = null; }
    if (typeof Pop !== 'undefined') Pop.close();
    fecharPops();
    render();
  }
  function injetarEstilos() {
    if (document.getElementById('cart-style')) return;
    const V = '[data-cart-view]';
    const st = document.createElement('style');
    st.id = 'cart-style';
    st.textContent = `
    /* cards */
    ${V} #cart-topo{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:0 0 8px}
    ${V} #cart-stats{display:flex !important;flex-wrap:wrap;gap:8px;margin:0 !important}
    ${V} .cart-card{display:flex;align-items:baseline;gap:8px;padding:6px 12px;border:1px solid var(--border,#dde2ea);
      border-radius:8px;background:var(--surface,#fff)}
    ${V} .cart-card-label{font-size:11px;opacity:.7}
    ${V} .cart-card-value{font-size:14px;line-height:1.3}

    /* barra de filtros */
    ${V} #cart-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;padding:8px;margin:0 0 8px;
      border:1px solid var(--border,#dde2ea);border-radius:10px;background:var(--surface,#fff)}
    ${V} #cart-busca{box-sizing:border-box;flex:2 1 180px;width:auto;height:28px;min-height:0;margin:0;
      padding:2px 8px;font-size:12px;border:1px solid var(--border,#cfd6df);border-radius:6px;background:var(--surface,#fff);color:inherit}
    ${V} .ms{position:relative;display:flex;flex-direction:column;gap:2px;flex:1 1 105px;min-width:0}
    ${V} .ms-lab{font-size:10px;font-weight:600;opacity:.7}
    ${V} .ms-btn{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;
      height:28px;min-height:0;margin:0;padding:2px 8px;border:1px solid var(--border,#cfd6df);border-radius:6px;
      background:var(--surface,#fff);color:inherit;font:inherit;font-size:12px;cursor:pointer;text-align:left}
    ${V} .ms-val{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    ${V} .ms.active .ms-btn{border-color:var(--primary,#2563eb);box-shadow:0 0 0 1px var(--primary,#2563eb) inset;font-weight:600}
    ${V} .ms-pop{display:none;position:fixed;z-index:1000;box-sizing:border-box;width:240px;padding:8px;
      border:1px solid var(--border,#cfd6df);border-radius:10px;background:var(--surface,#fff);color:var(--text,inherit);
      box-shadow:0 10px 30px rgba(0,0,0,.18)}
    ${V} .ms.open .ms-pop{display:block}
    ${V} .ms-q{width:100%;box-sizing:border-box;height:28px;min-height:0;margin:0 0 6px;padding:2px 8px;font-size:12px}
    ${V} .ms-actions{display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px}
    ${V} .ms-actions a{color:var(--primary,#2563eb);text-decoration:none;cursor:pointer}
    ${V} .ms-list{max-height:220px;overflow:auto}
    ${V} .ms-opt{display:flex;flex-direction:row;align-items:center;gap:8px;margin:0;padding:4px;border-radius:6px;font-size:12px;cursor:pointer}
    ${V} .ms-opt input{width:auto;height:auto;min-height:0;margin:0;padding:0}
    ${V} .ms-opt:hover{background:rgba(127,127,127,.12)}
    ${V} .ms-empty{padding:8px;font-size:12px;opacity:.6}
    ${V} #cart-limpar{flex:0 0 auto;width:auto;height:28px;min-height:0;margin:0;padding:0 6px;border:0;background:none;
      box-shadow:none;color:var(--primary,#14339a);font:inherit;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}
    ${V} #cart-limpar:hover{text-decoration:underline}
    ${V} .cart-actions{display:flex;gap:8px;flex-wrap:wrap;margin-left:auto}
    ${V} .cart-actions button{width:auto;height:32px;min-height:0;margin:0;padding:0 14px;border:1px solid var(--border,#cfd6df);
      border-radius:8px;background:var(--surface,#fff);color:inherit;box-shadow:none;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    ${V} .cart-actions button:hover{border-color:var(--primary,#14339a)}
    ${V} .cart-actions button.principal{border-color:var(--primary,#14339a);background:var(--primary,#14339a);color:#fff}
    ${V} .cart-actions button.principal:hover{filter:brightness(1.12)}
    /* grade */
    ${V} #cart-table .ag-cell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    ${V} #cart-table .ag-cell .badge,${V} #cart-table .ag-cell .pc-badge{font-size:11px;padding:1px 7px}
    ${V} #cart-table .ag-cell[col-id="acoes"]{display:flex;align-items:center;justify-content:flex-end;overflow:visible}
    ${V} #cart-table .cart-acoes{display:flex;gap:6px;justify-content:flex-end}
    ${V} #cart-table .cart-acoes button{width:auto;margin:0;padding:2px 10px;font-size:12px;line-height:1.4;min-height:0;height:auto;cursor:pointer}
    `;
    document.head.appendChild(st);
  }
  function montarBarra() {
    if ($('#cart-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'cart-bar';
    bar.innerHTML =
      `<input type="search" id="cart-busca" placeholder="Buscar numeração, código, nome…" autocomplete="off">` +
      FILTROS.map(msHtml).join('') +
      `<button type="button" id="cart-limpar">Limpar filtros</button>`;

    const tabela = $('#cart-table');
    let stats = $('#cart-stats');
    if (!stats) {
      stats = document.createElement('div');
      stats.id = 'cart-stats';
      tabela.insertAdjacentElement('beforebegin', stats);
    }
    let antiga = $('#fc-busca');
    while (antiga && antiga.parentElement && antiga.parentElement !== VIEW &&
      !antiga.parentElement.contains(stats) && !antiga.parentElement.contains(tabela)) antiga = antiga.parentElement;

    if (antiga) {
      antiga.insertAdjacentElement('beforebegin', bar);
      antiga.style.setProperty('display', 'none', 'important');
    } else {
      tabela.insertAdjacentElement('beforebegin', bar);
    }
    const topo = document.createElement('div');
    topo.id = 'cart-topo';
    const acoes = document.createElement('div');
    acoes.className = 'cart-actions';
    acoes.innerHTML = `<button type="button" id="cart-xlsx">Exportar Excel</button>
      <button type="button" id="cart-outlook">Copiar p/ Outlook</button>`;
    const novo = $('#btn-novo-cartao');
    if (!novo) {
      acoes.insertAdjacentHTML('beforeend', '<button type="button" id="btn-novo-cartao" class="principal">+ Novo cartão</button>');
    } else if (antiga && antiga.contains(novo)) {
      novo.classList.add('principal');
      acoes.append(novo);
    }
    stats.insertAdjacentElement('beforebegin', topo);
    topo.append(stats, acoes);
  }
  function ligarEventos() {
    const bar = $('#cart-bar');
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
      if (e.target.id === 'cart-busca') { render(); return; }
      if (e.target.classList.contains('ms-q')) {
        const t = norm(e.target.value);
        e.target.closest('.ms').querySelectorAll('.ms-opt').forEach(o => { o.style.display = !t || o.dataset.t.includes(t) ? '' : 'none'; });
      }
    });
    document.addEventListener('click', e => { if (!(VIEW && e.target.closest('.ms') && VIEW.contains(e.target))) fecharPops(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharPops(); });
    window.addEventListener('resize', fecharPops);
    window.addEventListener('scroll', e => {
      if (!(e.target && e.target.closest && e.target.closest('.ms-pop'))) fecharPops();
    }, true);
    $('#cart-limpar').addEventListener('click', limparFiltros);
    $('#cart-xlsx').addEventListener('click', exportarExcel);
    $('#cart-outlook').addEventListener('click', copiarOutlook);
    $('#btn-novo-cartao').addEventListener('click', () => openForm(null));
    TF.bind($('#cart-table'), GRID_ID);
    $('#cart-table').addEventListener('click', e => {
      const b = e.target.closest('[data-action]');
      if (b) {
        const c = DB.get(COL, b.dataset.id) || IDX.get(String(b.dataset.id));
        if (!c) return;
        if (b.dataset.action === 'excluir') { excluir(c); return; }
        openForm(c);
        return;
      }
      const rowEl = e.target.closest('.ag-row');
      if (!rowEl) return;
      const c = IDX.get(rowEl.getAttribute('row-id'));
      if (c) openForm(DB.get(COL, c.id) || c);
    });
  }
  function init() {
    if (typeof ROUTES === 'undefined' || typeof DB === 'undefined' || typeof TF === 'undefined') {
      console.error('cartoes.js: carregue-o depois do frota.js');
      return;
    }
    const tabela = $('#cart-table');
    if (!tabela) { console.error('cartoes.js: faltou o <div id="cart-table"> no HTML'); return; }
    if (!DB.state[COL]) DB.state[COL] = [];
    registrarChave();
    VIEW = $('#view-cartoes') || tabela.closest('section, [id^="view-"]') || tabela.parentElement;
    VIEW.setAttribute('data-cart-view', '');
    ROUTES.cartoes = { title: 'Controle de Cartões', sub: 'Cartões por contrato, conta gerencial e estado', render };
    injetarEstilos();
    montarBarra();
    ligarEventos();

    carregar()
      .catch(err => { console.error(err); toast('Não foi possível carregar os cartões: ' + err.message, 'err'); })
      .then(() => { if (location.hash === '#cartoes' && typeof route === 'function') route(); else render(); });
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  }
  if (typeof window !== 'undefined') window.FrotaCartoes = { render, linhas, exportarExcel, copiarOutlook, openForm };
})();