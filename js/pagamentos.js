'use strict';
(function () {
  const TIPO_KIND = { 'Locação': 'info', 'Multa': 'warn', 'Avaria': 'danger', 'Outros': 'muted', 'Rastreador': 'ok' };
  const TIPOS = ['Locação', 'Multa', 'Avaria', 'Outros', 'Rastreador'];
  const GRID_ID = 'pag';
  const FILTROS = [
    ['vencimento', 'Vencimento'], ['status', 'Status'], ['tipo', 'Tipo de Fatura'], ['equipe', 'Equipe'],
    ['condutor', 'Condutor'], ['projeto', 'Projeto'], ['centroCusto', 'Centro de custo'],
    ['estado', 'Estado'], ['locadora', 'Locadora'],
  ];
  const SEL = {};
  const OPTS = {};
  FILTROS.forEach(([k]) => { SEL[k] = new Set(); OPTS[k] = new Map(); });

  const digs = s => String(s || '').replace(/\D/g, '');
  const hasVal = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const isoDate = s => {
    if (!s) return '';
    const t = String(s).trim();
    const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
    return br ? `${br[3]}-${br[2]}-${br[1]}` : t.slice(0, 10);
  };
  const addDays = (iso, n) => toDate(new Date(new Date(iso + 'T00:00').getTime() + n * DAY));
  const parts = arr => arr.filter(Boolean).join(' · ');
  const juntar = (base, original) => {
    const o = String(original || '').trim();
    if (!o || norm(base).includes(norm(o))) return base;
    return `${base} — ${o}`;
  };
  const numFmt = c => c == null ? '' : (c / 100).toFixed(2).replace('.', ',');
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesLabel = iso => iso ? `${MESES[Number(iso.slice(5, 7)) - 1]}/${iso.slice(0, 4)}` : 'Sem vencimento';
  const ordenarPorVenc = (a, b) => {
    if (!a.vencimento && b.vencimento) return 1;
    if (a.vencimento && !b.vencimento) return -1;
    return (a.vencimento || '').localeCompare(b.vencimento || '') || (a.placa || '').localeCompare(b.placa || '');
  };
  const FILE_KEYS = ['arquivo', 'pdf', 'pdfUrl', 'arquivoUrl', 'fileUrl', 'anexo', 'dataUrl', 'url', 'link'];
  function arquivoDe(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const ref = refArquivo(obj);                 // PDF salvo no Storage (faturas.js)
    if (ref) return 'storage:' + ref.path;
    for (const k of FILE_KEYS) {
      const v = obj[k];
      if (typeof v === 'string' && /^(https?:|data:|blob:|\/|\.\/)/i.test(v)) return v;
      if (v && typeof v === 'object') {
        const u = v.url || v.dataUrl || v.data || v.href;
        if (typeof u === 'string' && u) return u;
      }
    }
    return null;
  }
  function descritivo(tipo, l, ctx) {
    const veic = parts([l.modelo, l.placa]);
    const o = ctx.oc || {};
    if (tipo === 'Locação') {
      return juntar(parts([
        'Locação de veículo' + (veic ? ' ' + veic : ''),
        l.contrato ? 'Contrato ' + l.contrato : '',
        ctx.diarias ? `${ctx.diarias} diária(s)` + (hasVal(l.valorDiaria) ? ' × ' + moneyFromReais(l.valorDiaria) : '') : '',
        l.kmContratado ? 'Pacote ' + Number(l.kmContratado).toLocaleString('pt-BR') + ' km' : '',
      ]), ctx.original);
    }
    if (tipo === 'Multa') {
      const quando = o.dataInfracao ? fmtD(o.dataInfracao) + (o.horaInfracao ? ' ' + o.horaInfracao : '') : '';
      return juntar(parts([
        'Multa de trânsito' + (veic ? ' — ' + veic : ''),
        o.auto ? 'Auto ' + o.auto : '',
        o.codigo ? 'Cód. ' + o.codigo : '',
        quando ? 'Infração em ' + quando : '',
        o.localInfracao ? 'Local: ' + o.localInfracao : '',
      ]), o.descricao);
    }
    if (tipo === 'Avaria') {
      return juntar(parts([
        'Avaria no veículo' + (veic ? ' ' + veic : ''),
        o.dataInfracao ? 'Ocorrência em ' + fmtD(o.dataInfracao) : '',
      ]), o.descricao);
    }
    if (tipo === 'Rastreador') {
      const r = l.rastreador || {};
      return juntar(parts([
        'Serviço de rastreamento' + (veic ? ' — ' + veic : ''),
        r.fornecedor ? 'Fornecedor ' + r.fornecedor : '',
        r.identificador ? 'ID ' + r.identificador : '',
      ]), r.descricao);
    }
    return juntar(parts([
      'Outros débitos' + (veic ? ' — ' + veic : ''),
      o.dataInfracao ? 'Ocorrência em ' + fmtD(o.dataInfracao) : '',
    ]), o.descricao);
  }
  function coletar() {
    const now = new Date();
    const rows = [];
    for (const l of DB.state.locacoes) {
      const r = Calc.resumo(l, now);
      const base = {
        locId: l.id, contrato: l.contrato || '', placa: l.placa || '', equipe: l.equipe || '',
        condutor: l.condutor || '', projeto: l.projeto || '', centroCusto: l.centroCusto || '',
        estado: l.estado || '', locadora: l.locadora || '', status: l.status || '',
        totalPrevisto: r.total, valorTotal: r.temValorTotal ? r.valorTotalGeral : null,
      };
      const faturas = [];
      const fl = l.faturaLocadora;
      if (fl || hasVal(l.valorTotalBoleto)) {
        faturas.push({
          tipo: 'Locação', numero: fl ? fl.numero : '',
          descricao: descritivo('Locação', l, { diarias: r.diarias, original: fl ? fl.descricao : '' }),
          vencimento: isoDate((fl && fl.vencimento) || l.vencimento),
          valor: (fl && hasVal(fl.valorTotal)) ? fl.valorTotal : l.valorTotalBoleto,
          arquivo: arquivoDe(fl),
        });
      }
      for (const o of (l.ocorrencias || [])) {
        if (!o.faturaNumero) continue;
        const tipo = TIPOS.includes(o.tipo) ? o.tipo : 'Multa';
        faturas.push({
          tipo, numero: o.faturaNumero, descricao: descritivo(tipo, l, { oc: o }),
          vencimento: isoDate(o.vencimentoFatura), valor: o.valor, arquivo: arquivoDe(o),
        });
      }
      const rs = l.rastreador;
      if (rs && rs.faturaNumero) {
        faturas.push({
          tipo: 'Rastreador', numero: rs.faturaNumero, descricao: descritivo('Rastreador', l, {}),
          vencimento: isoDate(rs.vencimento), valor: rs.valor, arquivo: arquivoDe(rs),
        });
      }
      faturas.forEach((f, fi) => {
        const boletos = (l.boletos || []).filter(b => digs(b.faturaNumero) && digs(b.faturaNumero) === digs(f.numero));
        if (!boletos.length) {
          rows.push(Object.assign({}, base, f, {
            id: [l.id, f.tipo, f.numero || 'sn', fi, 0].join('|'),     // id estável para o AG Grid
            valorCents: hasVal(f.valor) ? toCents(f.valor) : null,
          }));
          return;
        }
        const total = hasVal(f.valor) ? toCents(f.valor) : null;
        boletos.forEach((b, bi) => {
          const cents = hasVal(b.valor) ? toCents(b.valor) : (total == null ? null : Math.round(total / boletos.length));
          rows.push(Object.assign({}, base, f, {
            id: [l.id, f.tipo, f.numero || 'sn', fi, bi + 1].join('|'),
            vencimento: isoDate(b.vencimento) || f.vencimento, valorCents: cents,
            arquivo: arquivoDe(b) || f.arquivo,
          }));
        });
      });
    }
    return rows.sort(ordenarPorVenc);
  }
  const labelOf = (campo, v) => campo === 'vencimento' ? (v ? fmtD(v) : 'Sem vencimento') : v;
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
  function preencherOpcoes(rows) {
    for (const [campo] of FILTROS) {
      let vals = [...new Set(rows.map(r => r[campo] || ''))];
      if (campo === 'tipo') vals = TIPOS.filter(t => vals.includes(t));
      else if (campo === 'vencimento') vals.sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b)));
      else vals = vals.filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR'));

      const map = new Map(vals.map(v => [v, labelOf(campo, v)]));
      OPTS[campo] = map;
      [...SEL[campo]].forEach(v => { if (!map.has(v)) SEL[campo].delete(v); });

      const root = $(`#view-pagamentos .ms[data-key="${campo}"]`);
      if (!root) continue;
      const list = root.querySelector('.ms-list');
      const sig = JSON.stringify(vals);
      if (list.dataset.sig !== sig) {
        list.dataset.sig = sig;
        list.innerHTML = vals.map(v =>
          `<label class="ms-opt" data-t="${esc(norm(map.get(v)))}"><input type="checkbox" value="${esc(v)}"><span>${esc(map.get(v))}</span></label>`).join('')
          || '<div class="ms-empty">Sem opções</div>';
      }
      list.querySelectorAll('input').forEach(cb => { cb.checked = SEL[campo].has(cb.value); });
      const n = SEL[campo].size;
      const val = root.querySelector('.ms-val');
      val.textContent = n === 0 ? 'Todos' : n === 1 ? map.get([...SEL[campo]][0]) : `${n} selecionados`;
      root.classList.toggle('active', n > 0);
    }
  }
  function filtrar(rows) {
    const busca = $('#fp-busca');
    const q = norm(busca ? busca.value : '');
    return rows.filter(r =>
      FILTROS.every(([k]) => !SEL[k].size || SEL[k].has(r[k] || '')) &&
      (!q || [r.placa, r.condutor, r.projeto, r.contrato, r.equipe, r.locadora, r.centroCusto, r.numero, r.descricao, r.tipo]
        .some(v => norm(v).includes(q))));
  }
  function fecharPops() { $$('#view-pagamentos .ms.open').forEach(m => m.classList.remove('open')); }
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
  function badgeVenc(iso) {
    if (!iso) return '';
    const hoje = toDate(new Date());
    if (iso < hoje) return ' ' + badge('Vencida', 'danger');
    if (iso <= addDays(hoje, 7)) return ' ' + badge('Vence em breve', 'warn');
    return '';
  }
  const PAG_COLS = [
    { key: 'mes', label: 'Mês', val: r => mesLabel(r.vencimento), sort: r => r.vencimento ? r.vencimento.slice(0, 7) : '',
      td: r => `<b>${esc(mesLabel(r.vencimento))}</b>` },
    { key: 'placa', label: 'Placa', val: r => r.placa, td: r => `<b>${esc(r.placa) || '—'}</b>` },
    { key: 'equipe', label: 'Equipe', val: r => r.equipe, td: r => esc(r.equipe) || '—' },
    { key: 'condutor', label: 'Condutor', val: r => r.condutor, td: r => esc(r.condutor) || '—' },
    { key: 'projeto', label: 'Projeto', val: r => r.projeto, td: r => esc(r.projeto) || '—' },
    { key: 'centroCusto', label: 'Centro de custo', val: r => r.centroCusto, td: r => esc(r.centroCusto) || '—' },
    { key: 'estado', label: 'Estado', val: r => r.estado, td: r => esc(r.estado) || '—' },
    { key: 'locadora', label: 'Locadora', val: r => r.locadora, td: r => esc(r.locadora) || '—' },
    { key: 'totalPrevisto', label: 'Valor Total Previsto', cls: 'num', filter: false, val: r => r.totalPrevisto,
      td: r => money(r.totalPrevisto) },
    { key: 'valorTotal', label: 'Valor Total', cls: 'num', filter: false, val: r => r.valorTotal,
      td: r => r.valorTotal == null ? '—' : `<b>${money(r.valorTotal)}</b>` },
    { key: 'status', label: 'Status', val: r => r.status, td: r => badge(r.status || '—', STATUS_LOC_KIND[r.status] || 'muted') },
    { key: 'tipo', label: 'Tipo de Fatura', val: r => r.tipo,
      td: r => `${badge(r.tipo, TIPO_KIND[r.tipo] || 'muted')}${r.numero ? `<div class="sub">Fatura ${esc(r.numero)}</div>` : ''}` },
    { key: 'descricao', label: 'Descrição', cls: 'desc', filter: false, val: r => r.descricao,
      td: r => `<div class="pg-desc" title="${esc(r.descricao)}">${esc(r.descricao) || '—'}</div>` },
    { key: 'vencimento', label: 'Vencimento', val: r => r.vencimento ? fmtD(r.vencimento) : '', sort: r => r.vencimento || '',
      td: r => `${esc(fmtD(r.vencimento))}${badgeVenc(r.vencimento)}` },
    { key: 'valorFatura', label: 'Valor Fatura', cls: 'num', filter: false, val: r => r.valorCents,
      td: r => `<b>${r.valorCents == null ? '—' : money(r.valorCents)}</b>` },
    { key: 'pdf', label: 'PDF', cls: 'actions', filter: false, nosort: true, val: r => r.arquivo ? 'Sim' : 'Não',
      td: r => r.arquivo
        ? `<button type="button" class="btn-secondary btn-sm" data-pdf="${esc(r.arquivo)}">PDF</button>`
        : '<span class="muted">—</span>' },
  ];
  function setupGrid(rows) {
    TF.setup(GRID_ID, {
      cols: PAG_COLS, rows, idOf: r => r.id, rerender: renderPagamentos,
      rowHeight: 44,
      rowClass: 'clickable',
      defaultSort: ordenarPorVenc,
    });
  }
  function linhasVisiveis() {
    setupGrid(filtrar(coletar()));
    return TF.visible(GRID_ID);
  }
  function renderPagamentos() {
    const todas = coletar();
    preencherOpcoes(todas);
    const host = $('#pag-table');
    let items = [];
    if (todas.length) {
      setupGrid(filtrar(todas));
      items = TF.visible(GRID_ID);
    }
    const hoje = toDate(new Date()), em7 = addDays(hoje, 7);
    const soma = arr => arr.reduce((a, r) => a + (r.valorCents || 0), 0);
    const vencidas = items.filter(r => r.vencimento && r.vencimento < hoje);
    const proximas = items.filter(r => r.vencimento && r.vencimento >= hoje && r.vencimento <= em7);
    $('#pag-stats').innerHTML = [
      ['Faturas / boletos exibidos', items.length],
      ['Total das faturas', money(soma(items))],
      ['Vencidas', `${vencidas.length} · ${money(soma(vencidas))}`],
      ['Vencem em 7 dias', `${proximas.length} · ${money(soma(proximas))}`],
    ].map(([k, v]) => `<div class="pag-card"><span class="pag-card-label">${k}</span><b class="pag-card-value">${v}</b></div>`).join('');
    if (!todas.length) {
      host.innerHTML = `<div class="empty-state"><h3>Nenhuma fatura cadastrada</h3>
        <p>Importe os PDFs da locadora na tela de Locações, ou informe o valor/número da fatura nas locações, multas e rastreador.</p></div>`;
      return;
    }
    TF.mount(host, GRID_ID);
  }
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
  // ZIP sem compressão. Aceita texto (XML do Excel) ou bytes (PDFs).
  function zipStore(files, mime) {
    const enc = new TextEncoder();
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const chunks = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = (f.data instanceof Uint8Array) ? f.data : enc.encode(f.data);
      const crc = crc32(data);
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
      { type: mime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const xe = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colL = i => String.fromCharCode(65 + i);
  const serial = iso => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    return m ? Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000) : null;
  };
  const XL_TIPO = ['0B5394/E3F0FB', '8A5A00/FFF4D6', 'A61B1B/FDE4E4', '4A5568/ECEFF3', '1B6E3C/E1F5E8'].map(s => s.split('/'));
  function xlStyles() {
    const fonts = [
      '<font><sz val="11"/><name val="Calibri"/></font>',
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
      '<font><b/><sz val="11"/><name val="Calibri"/></font>',
      '<font><b/><sz val="16"/><color rgb="FF1F3A5F"/><name val="Calibri"/></font>',
      '<font><i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font>',
      '<font><b/><sz val="11"/><color rgb="FFA61B1B"/><name val="Calibri"/></font>',
      ...XL_TIPO.map(([f]) => `<font><b/><sz val="10"/><color rgb="FF${f}"/><name val="Calibri"/></font>`),
    ];
    const solid = h => `<fill><patternFill patternType="solid"><fgColor rgb="FF${h}"/><bgColor indexed="64"/></patternFill></fill>`;
    const fills = [
      '<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>',
      solid('1F3A5F'), solid('F4F7FB'), solid('DDE5F0'), ...XL_TIPO.map(([, b]) => solid(b)),
    ];
    const side = n => `<${n} style="thin"><color rgb="FFD0D7E2"/></${n}>`;
    const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>',
      `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`];
    const MONEY = 164, DATE = 165;
    const al = (h, v, wrap) => `<alignment${h ? ` horizontal="${h}"` : ''} vertical="${v || 'top'}"${wrap ? ' wrapText="1"' : ''}/>`;
    const xf = (nf, font, fill, border, align) =>
      `<xf numFmtId="${nf}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`;
    const xfs = [
      xf(0, 0, 0, 0, ''),
      xf(0, 1, 2, 1, al('center', 'center', true)),
      xf(0, 0, 0, 1, al('left', 'top', false)),
      xf(0, 0, 3, 1, al('left', 'top', false)),
      xf(MONEY, 0, 0, 1, al('right', 'top')),
      xf(MONEY, 0, 3, 1, al('right', 'top')),
      xf(DATE, 0, 0, 1, al('center', 'top')),
      xf(DATE, 0, 3, 1, al('center', 'top')),
      xf(0, 3, 0, 0, al('left', 'center')),
      xf(0, 4, 0, 0, al('left', 'center')),
      xf(0, 2, 4, 1, al('right', 'center')),
      xf(MONEY, 2, 4, 1, al('right', 'center')),
      xf(0, 0, 0, 1, al('left', 'top', true)),
      xf(0, 0, 3, 1, al('left', 'top', true)),
      xf(MONEY, 2, 0, 1, al('right', 'top')),
      xf(MONEY, 2, 3, 1, al('right', 'top')),
      xf(DATE, 5, 0, 1, al('center', 'top')),
      xf(DATE, 5, 3, 1, al('center', 'top')),
      ...XL_TIPO.map((_, i) => xf(0, 6 + i, 5 + i, 1, al('center', 'top'))),
    ];
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="${fonts.length}">${fonts.join('')}</fonts>
<fills count="${fills.length}">${fills.join('')}</fills>
<borders count="${borders.length}">${borders.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  }
  function exportarExcel(prefixo) {
    const items = linhasVisiveis();
    if (!items.length) { toast('Nada para exportar com os filtros atuais.'); return; }
    const hoje = toDate(new Date());
    const HEAD = ['Placa', 'Equipe', 'Condutor', 'Projeto', 'Centro de custo', 'Estado', 'Locadora', 'Valor Total Previsto',
      'Valor Total', 'Status', 'Tipo de Fatura', 'Nº Fatura', 'Descrição', 'Vencimento', 'Valor Fatura'];
    const WIDTHS = [11, 16, 22, 20, 18, 9, 18, 17, 15, 14, 15, 14, 62, 13, 16];
    const LAST = HEAD.length - 1;
    const HR = 4, FIRST = 5, LASTROW = FIRST + items.length - 1, TOT = LASTROW + 1;
    const S = (ref, s, v) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
    const N = (ref, s, v) => v == null ? `<c r="${ref}" s="${s}"/>` : `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
    const reais = c => c == null ? null : Math.round(c) / 100;
    let rows = '';
    rows += `<row r="1" ht="28" customHeight="1">${S('A1', 8, 'Pagamentos — faturas e boletos por vencimento')}</row>`;
    rows += `<row r="2" ht="16" customHeight="1">${S('A2', 9, `Gerado em ${fmtD(hoje)} · ${items.length} registro(s) conforme os filtros aplicados`)}</row>`;
    rows += `<row r="${HR}" ht="34" customHeight="1">${HEAD.map((h, i) => S(colL(i) + HR, 1, h)).join('')}</row>`;
    items.forEach((r, i) => {
      const n = FIRST + i, z = i % 2;
      const txt = 2 + z, mon = 4 + z, dat = 6 + z, des = 12 + z, monB = 14 + z;
      const vencida = r.vencimento && r.vencimento < hoje;
      const ti = TIPOS.indexOf(r.tipo), tipoStyle = 18 + (ti < 0 ? 3 : ti);
      const sv = serial(r.vencimento);
      const cells = [
        S('A' + n, txt, r.placa), S('B' + n, txt, r.equipe), S('C' + n, txt, r.condutor), S('D' + n, txt, r.projeto),
        S('E' + n, txt, r.centroCusto), S('F' + n, txt, r.estado), S('G' + n, txt, r.locadora),
        N('H' + n, mon, reais(r.totalPrevisto)), N('I' + n, mon, reais(r.valorTotal)),
        S('J' + n, txt, r.status), S('K' + n, tipoStyle, r.tipo), S('L' + n, txt, r.numero),
        S('M' + n, des, r.descricao),
        sv == null ? `<c r="N${n}" s="${dat}"/>` : N('N' + n, vencida ? 16 + z : dat, sv),
        N('O' + n, monB, reais(r.valorCents)),
      ];
      rows += `<row r="${n}">${cells.join('')}</row>`;
    });
    const totalCents = items.reduce((a, r) => a + (r.valorCents || 0), 0);
    let tot = S('A' + TOT, 10, `Total (${items.length} registro${items.length === 1 ? '' : 's'})`);
    for (let c = 1; c < LAST; c++) tot += `<c r="${colL(c)}${TOT}" s="10"/>`;
    tot += `<c r="${colL(LAST)}${TOT}" s="11"><f>SUBTOTAL(109,${colL(LAST)}${FIRST}:${colL(LAST)}${LASTROW})</f><v>${totalCents / 100}</v></c>`;
    rows += `<row r="${TOT}" ht="22" customHeight="1">${tot}</row>`;
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${colL(LAST)}${TOT}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${HR}" topLeftCell="A${FIRST}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${FIRST}" sqref="A${FIRST}"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${WIDTHS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rows}</sheetData>
<autoFilter ref="A${HR}:${colL(LAST)}${LASTROW}"/>
<mergeCells count="3"><mergeCell ref="A1:${colL(LAST)}1"/><mergeCell ref="A2:${colL(LAST)}2"/><mergeCell ref="A${TOT}:${colL(LAST - 1)}${TOT}"/></mergeCells>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="Pagamentos" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Pagamentos!$A$${HR}:$${colL(LAST)}$${LASTROW}</definedName></definedNames></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: xlStyles() },
      { name: 'xl/worksheets/sheet1.xml', data: sheet },
    ];
    salvarBlob(zipStore(files), `${prefixo || 'pagamentos'}-${hoje}.xlsx`);
    toast(`${items.length} registro(s) exportado(s) para Excel.`, 'ok');
  }
  const slug = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');

  // "Baixar Faturas": respeita filtros e busca. 1 PDF baixa direto; vários vão em um ZIP.
  async function baixarFaturas() {
    const items = linhasVisiveis();
    if (!items.length) { toast('Nenhuma fatura nos filtros atuais.'); return; }
    const vistos = new Set(), arquivos = [];
    for (const r of items) {
      if (!r.arquivo || vistos.has(r.arquivo)) continue;   // mesmo PDF em várias linhas: baixa uma vez
      vistos.add(r.arquivo);
      const ext = /^data:application\/pdf/i.test(r.arquivo) || /\.pdf(\?|$)/i.test(r.arquivo) ? 'pdf'
        : ((/\.(\w{2,4})(\?|$)/.exec(r.arquivo) || [])[1] || 'pdf');
      arquivos.push({ url: r.arquivo, nome: `${slug(r.tipo)}_${slug(r.placa)}_fatura-${slug(r.numero || 'sem-numero')}.${ext}` });
    }
    if (!arquivos.length) {
      toast('As faturas filtradas não têm PDF anexado. Baixei a relação em Excel.', 'warn');
      exportarExcel('faturas');
      return;
    }
    toast(`Preparando ${arquivos.length} fatura(s)…`, 'ok');
    const prontos = [], falhasStorage = [], linksDiretos = [];
    for (const f of arquivos) {
      const noStorage = f.url.startsWith('storage:');
      try {
        let blob;
        if (noStorage) {
          blob = await FaturaStore.blob({ path: f.url.slice(8) });
        } else {
          const resp = await fetch(f.url);
          if (!resp.ok) throw new Error('HTTP ' + resp.status);
          blob = await resp.blob();
        }
        prontos.push({ nome: f.nome, blob });
      } catch (err) {
        console.warn('Falha ao obter', f.url, err);
        (noStorage ? falhasStorage : linksDiretos).push(f);
      }
    }
    if (prontos.length === 1) {
      salvarBlob(prontos[0].blob, prontos[0].nome);
    } else if (prontos.length > 1) {
      const usados = new Set();
      const unico = n => {
        let c = n, i = 2;
        while (usados.has(c)) c = n.replace(/(\.\w+)?$/, `_${i++}$1`);
        usados.add(c);
        return c;
      };
      const files = [];
      for (const p of prontos) files.push({ name: unico(p.nome), data: new Uint8Array(await p.blob.arrayBuffer()) });
      salvarBlob(zipStore(files, 'application/zip'), `faturas-${toDate(new Date())}.zip`);
    }
    // Links externos que o navegador não deixou ler via fetch (CORS): tenta download direto
    for (const f of linksDiretos) {
      const a = document.createElement('a');
      a.href = f.url; a.download = f.nome; a.target = '_blank'; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      await new Promise(res => setTimeout(res, 450));
    }
    const msg = [`${prontos.length} fatura(s) baixada(s)`];
    if (linksDiretos.length) msg.push(`${linksDiretos.length} enviada(s) por link direto`);
    if (falhasStorage.length) msg.push(`${falhasStorage.length} não puderam ser lidas do Storage`);
    toast(msg.join('; ') + '.', (linksDiretos.length || falhasStorage.length) ? 'warn' : 'ok');
  }
  const TIPO_COR = {
    'Locação': ['#e3f0fb', '#0b5394'], 'Multa': ['#fff4d6', '#8a5a00'], 'Avaria': ['#fde4e4', '#a61b1b'],
    'Outros': ['#eceff3', '#4a5568'], 'Rastreador': ['#e1f5e8', '#1b6e3c'],
  };
  function montarHtmlOutlook(items) {
    const hoje = toDate(new Date());
    const th = (t, right) => `<th style="background:#1f3a5f;color:#ffffff;font-weight:bold;padding:6px 8px;border:1px solid #c5ccd6;text-align:${right ? 'right' : 'left'};white-space:nowrap;">${esc(t)}</th>`;
    const td = (t, o = {}) => `<td style="padding:5px 8px;border:1px solid #d5dbe3;font-size:11px;vertical-align:top;${o.right ? 'text-align:right;white-space:nowrap;' : ''}${o.nowrap ? 'white-space:nowrap;' : ''}">${t}</td>`;
    const total = items.reduce((a, r) => a + (r.valorCents || 0), 0);
    const linhas = items.map((r, i) => {
      const zebra = i % 2 ? '#f6f8fb' : '#ffffff';
      const [bg, fg] = TIPO_COR[r.tipo] || TIPO_COR['Outros'];
      const vencida = r.vencimento && r.vencimento < hoje;
      const venc = r.vencimento
        ? `<span style="${vencida ? 'color:#a61b1b;font-weight:bold;' : ''}">${esc(fmtD(r.vencimento))}${vencida ? ' (vencida)' : ''}</span>` : '—';
      return `<tr style="background:${zebra};">
        ${td(`<b>${esc(r.placa) || '—'}</b>`, { nowrap: true })}${td(esc(r.equipe) || '—')}${td(esc(r.condutor) || '—')}
        ${td(esc(r.projeto) || '—')}${td(esc(r.centroCusto) || '—')}${td(esc(r.estado) || '—', { nowrap: true })}${td(esc(r.locadora) || '—')}
        ${td(esc(money(r.totalPrevisto)), { right: true })}${td(r.valorTotal == null ? '—' : esc(money(r.valorTotal)), { right: true })}
        ${td(esc(r.status) || '—', { nowrap: true })}
        ${td(`<span style="background:${bg};color:${fg};font-weight:bold;padding:1px 6px;">${esc(r.tipo)}</span>${r.numero ? `<br><span style="color:#6b7280;">Fatura ${esc(r.numero)}</span>` : ''}`, { nowrap: true })}
        ${td(venc, { nowrap: true })}
        ${td(`<b>${r.valorCents == null ? '—' : esc(money(r.valorCents))}</b>`, { right: true })}</tr>`;
    }).join('');
    return `<div style="font-family:Calibri,Arial,sans-serif;font-size:12px;color:#1a202c;">
      <p style="margin:0 0 6px 0;font-size:13px;"><b>Pagamentos — faturas e boletos por vencimento</b>
      <span style="color:#6b7280;"> · ${items.length} registro(s) · gerado em ${esc(fmtD(hoje))}</span></p>
      <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11px;">
      <thead><tr>${th('Placa')}${th('Equipe')}${th('Condutor')}${th('Projeto')}${th('Centro de custo')}${th('Estado')}${th('Locadora')}
      ${th('Valor Total Previsto', true)}${th('Valor Total', true)}${th('Status')}${th('Tipo de Fatura')}${th('Vencimento')}${th('Valor Fatura', true)}</tr></thead>
      <tbody>${linhas}</tbody>
      <tfoot><tr><td colspan="12" style="padding:6px 8px;border:1px solid #c5ccd6;background:#e8edf4;font-weight:bold;">Total (${items.length} registro${items.length === 1 ? '' : 's'})</td>
      <td style="padding:6px 8px;border:1px solid #c5ccd6;background:#e8edf4;font-weight:bold;text-align:right;white-space:nowrap;">${esc(money(total))}</td></tr></tfoot></table></div>`;
  }
  async function copiarOutlook() {
    const items = linhasVisiveis();
    if (!items.length) { toast('Nada para copiar com os filtros atuais.'); return; }
    const html = montarHtmlOutlook(items);
    const txt = ['Placa', 'Equipe', 'Condutor', 'Projeto', 'Centro de custo', 'Estado', 'Locadora', 'Valor Total Previsto', 'Valor Total',
      'Status', 'Tipo de Fatura', 'Nº Fatura', 'Vencimento', 'Valor Fatura'].join('\t') + '\n' +
      items.map(r => [r.placa, r.equipe, r.condutor, r.projeto, r.centroCusto, r.estado, r.locadora, numFmt(r.totalPrevisto),
        numFmt(r.valorTotal), r.status, r.tipo, r.numero, r.vencimento ? fmtD(r.vencimento) : '', numFmt(r.valorCents)].join('\t')).join('\n');
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([txt], { type: 'text/plain' }),
        })]);
      } else {
        throw new Error('sem ClipboardItem');
      }
      toast(`${items.length} registro(s) copiado(s). Cole no Outlook (Ctrl+V).`, 'ok');
    } catch (err) {
      const box = document.createElement('div');
      box.contentEditable = 'true';
      box.style.cssText = 'position:fixed;left:-99999px;top:0;background:#fff;';
      box.innerHTML = html;
      document.body.appendChild(box);
      const range = document.createRange(); range.selectNodeContents(box);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      sel.removeAllRanges(); box.remove();
      toast(ok ? `${items.length} registro(s) copiado(s). Cole no Outlook (Ctrl+V).` : 'Não foi possível copiar. Verifique a permissão da área de transferência.', ok ? 'ok' : 'warn');
    }
  }
  function injetarEstilos() {
    if (document.getElementById('pag-style')) return;
    const st = document.createElement('style');
    st.id = 'pag-style';
    st.textContent = `
    /* cards de valores + ações */
    #view-pagamentos #pag-topo{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:0 0 8px}
    #view-pagamentos #pag-stats{display:flex !important;flex-wrap:wrap;gap:8px;margin:0 !important}
    #view-pagamentos .pag-card{display:flex;align-items:baseline;gap:8px;padding:6px 12px;border:1px solid var(--border,#dde2ea);
      border-radius:8px;background:var(--surface,#fff)}
    #view-pagamentos .pag-card-label{font-size:11px;opacity:.7}
    #view-pagamentos .pag-card-value{font-size:14px;line-height:1.3}

    /* barra de filtros */
    #view-pagamentos #pag-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;padding:8px;margin:0 0 8px;
      border:1px solid var(--border,#dde2ea);border-radius:10px;background:var(--surface,#fff)}
    #view-pagamentos #fp-busca{box-sizing:border-box;flex:2 1 180px;width:auto;height:28px;min-height:0;margin:0;
      padding:2px 8px;font-size:12px;border:1px solid var(--border,#cfd6df);border-radius:6px;background:var(--surface,#fff);color:inherit}
    #view-pagamentos .ms{position:relative;display:flex;flex-direction:column;gap:2px;flex:1 1 105px;min-width:0}
    #view-pagamentos .ms-lab{font-size:10px;font-weight:600;opacity:.7}
    #view-pagamentos .ms-btn{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;
      height:28px;min-height:0;margin:0;padding:2px 8px;border:1px solid var(--border,#cfd6df);border-radius:6px;
      background:var(--surface,#fff);color:inherit;font:inherit;font-size:12px;cursor:pointer;text-align:left}
    #view-pagamentos .ms-val{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #view-pagamentos .ms.active .ms-btn{border-color:var(--primary,#2563eb);box-shadow:0 0 0 1px var(--primary,#2563eb) inset;font-weight:600}
    #view-pagamentos .ms-pop{display:none;position:fixed;z-index:1000;box-sizing:border-box;width:240px;padding:8px;
      border:1px solid var(--border,#cfd6df);border-radius:10px;background:var(--surface,#fff);color:var(--text,inherit);
      box-shadow:0 10px 30px rgba(0,0,0,.18)}
    #view-pagamentos .ms.open .ms-pop{display:block}
    #view-pagamentos .ms-q{width:100%;box-sizing:border-box;height:28px;min-height:0;margin:0 0 6px;padding:2px 8px;font-size:12px}
    #view-pagamentos .ms-actions{display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px}
    #view-pagamentos .ms-actions a{color:var(--primary,#2563eb);text-decoration:none;cursor:pointer}
    #view-pagamentos .ms-list{max-height:220px;overflow:auto}
    #view-pagamentos .ms-opt{display:flex;flex-direction:row;align-items:center;gap:8px;margin:0;padding:4px;border-radius:6px;font-size:12px;cursor:pointer}
    #view-pagamentos .ms-opt input{width:auto;height:auto;min-height:0;margin:0;padding:0}
    #view-pagamentos .ms-opt:hover{background:rgba(127,127,127,.12)}
    #view-pagamentos .ms-empty{padding:8px;font-size:12px;opacity:.6}
    #view-pagamentos #fp-limpar{flex:0 0 auto;width:auto;height:28px;min-height:0;margin:0;padding:0 6px;border:0;background:none;
      box-shadow:none;color:var(--primary,#14339a);font:inherit;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}
    #view-pagamentos #fp-limpar:hover{text-decoration:underline}
    #view-pagamentos .pag-actions{display:flex;gap:8px;flex-wrap:wrap;margin-left:auto}
    #view-pagamentos .pag-actions button{width:auto;height:32px;min-height:0;margin:0;padding:0 14px;border:1px solid var(--border,#cfd6df);
      border-radius:8px;background:var(--surface,#fff);color:inherit;box-shadow:none;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    #view-pagamentos .pag-actions button:hover{border-color:var(--primary,#14339a)}
    #view-pagamentos .pag-actions button.principal{border-color:var(--primary,#14339a);background:var(--primary,#14339a);color:#fff}
    #view-pagamentos .pag-actions button.principal:hover{filter:brightness(1.12)}

    /* AG Grid — células não invadem a coluna vizinha (descrição fica de fora: tem 2 linhas) */
    #view-pagamentos #pag-table .ag-cell:not(.desc){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

    /* AG Grid — colunas de valor alinhadas à direita */
    #view-pagamentos #pag-table .ag-cell[col-id="totalPrevisto"],
    #view-pagamentos #pag-table .ag-cell[col-id="valorTotal"],
    #view-pagamentos #pag-table .ag-cell[col-id="valorFatura"],
    #view-pagamentos #pag-table .ag-cell.num{
      display:flex;align-items:center;justify-content:flex-end;text-align:right;
      padding-left:16px;padding-right:20px;font-variant-numeric:tabular-nums}
    #view-pagamentos #pag-table .ag-header-cell[col-id="totalPrevisto"] .ag-header-cell-label,
    #view-pagamentos #pag-table .ag-header-cell[col-id="valorTotal"] .ag-header-cell-label,
    #view-pagamentos #pag-table .ag-header-cell[col-id="valorFatura"] .ag-header-cell-label,
    #view-pagamentos #pag-table .ag-header-cell.num .ag-header-cell-label{
      justify-content:flex-end;text-align:right}
    #view-pagamentos #pag-table .ag-header-cell[col-id="totalPrevisto"],
    #view-pagamentos #pag-table .ag-header-cell[col-id="valorTotal"],
    #view-pagamentos #pag-table .ag-header-cell[col-id="valorFatura"],
    #view-pagamentos #pag-table .ag-header-cell.num{padding-left:16px;padding-right:20px}

    /* AG Grid — descrição em até 2 linhas (texto completo no tooltip) */
    #pag-table .tf-grid .ag-cell.desc .cell-in{white-space:normal}
    #pag-table .tf-grid .pg-desc{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
      white-space:normal;min-width:220px;max-width:320px;font-size:12px;line-height:1.3;word-break:break-word}
    #pag-table .tf-grid .ag-cell .sub{margin-top:2px}
    `;
    document.head.appendChild(st);
  }

  function montarBarra() {
    if ($('#pag-bar')) return;
    const stats = $('#pag-stats'), tabela = $('#pag-table');
    const antiga = $('#view-pagamentos .pc-filter-bar');
    const bar = document.createElement('div');
    bar.id = 'pag-bar';
    bar.innerHTML =
      `<input type="search" id="fp-busca" placeholder="Buscar placa, condutor, fatura, descrição…">` +
      FILTROS.map(msHtml).join('') +
      `<button type="button" id="fp-limpar">Limpar filtros</button>`;
    const topo = document.createElement('div');
    topo.id = 'pag-topo';
    const acoes = document.createElement('div');
    acoes.className = 'pag-actions';
    acoes.innerHTML = `<button type="button" id="fp-xlsx">Exportar Excel</button>
      <button type="button" id="fp-baixar">Baixar Faturas</button>
      <button type="button" id="fp-outlook" class="principal">Copiar p/ Outlook</button>`;
    stats.insertAdjacentElement('beforebegin', topo);
    topo.append(stats, acoes);
    topo.insertAdjacentElement('afterend', bar);
    if (antiga && !antiga.contains(stats) && !antiga.contains(tabela) && !antiga.contains(bar)) {
      antiga.innerHTML = '';
      antiga.style.setProperty('display', 'none', 'important');
    }
  }
  function limpar() {
    FILTROS.forEach(([k]) => SEL[k].clear());
    $('#fp-busca').value = '';
    const s = TF.get(GRID_ID);
    s.filters = {}; s.sort = null;
    if (typeof Pop !== 'undefined') Pop.close();
    fecharPops();
    renderPagamentos();
  }
  function ligarEventos() {
    const bar = $('#pag-bar');
    bar.addEventListener('click', e => {
      const btn = e.target.closest('.ms-btn');
      if (btn) { abrirPop(btn.closest('.ms')); return; }
      const a = e.target.closest('[data-a]');
      if (a) {
        e.preventDefault();
        const root = a.closest('.ms'), k = root.dataset.key;
        if (a.dataset.a === 'none') SEL[k].clear();
        else root.querySelectorAll('.ms-opt').forEach(o => { if (o.style.display !== 'none') SEL[k].add(o.querySelector('input').value); });
        renderPagamentos();
      }
    });
    bar.addEventListener('change', e => {
      const cb = e.target.closest('.ms-list input');
      if (!cb) return;
      const k = cb.closest('.ms').dataset.key;
      cb.checked ? SEL[k].add(cb.value) : SEL[k].delete(cb.value);
      renderPagamentos();
    });
    bar.addEventListener('input', e => {
      if (e.target.id === 'fp-busca') { renderPagamentos(); return; }
      if (e.target.classList.contains('ms-q')) {
        const t = norm(e.target.value);
        e.target.closest('.ms').querySelectorAll('.ms-opt').forEach(o => { o.style.display = !t || o.dataset.t.includes(t) ? '' : 'none'; });
      }
    });
    document.addEventListener('click', e => { if (!e.target.closest('#view-pagamentos .ms')) fecharPops(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharPops(); });
    window.addEventListener('resize', fecharPops);
    window.addEventListener('scroll', e => {
      if (!(e.target && e.target.closest && e.target.closest('.ms-pop'))) fecharPops();
    }, true);
    $('#fp-limpar').addEventListener('click', limpar);
    $('#fp-xlsx').addEventListener('click', () => exportarExcel());
    $('#fp-baixar').addEventListener('click', baixarFaturas);
    $('#fp-outlook').addEventListener('click', copiarOutlook);
  }
  function initPagamentos() {
    if (typeof ROUTES === 'undefined' || typeof DB === 'undefined' || typeof TF === 'undefined') {
      console.error('frota.js precisa ser carregado antes de pagamentos.js');
      return;
    }
    if (typeof FaturaStore === 'undefined') {
      console.error('faturas.js precisa ser carregado antes de pagamentos.js');
      return;
    }
    ROUTES.pagamentos = {
      title: 'Pagamentos',
      sub: 'Faturas e boletos por vencimento',
      render: renderPagamentos,
    };
    injetarEstilos();
    montarBarra();
    ligarEventos();
    TF.bind($('#pag-table'), GRID_ID);
    $('#pag-table').addEventListener('click', e => {
      // Botão PDF da linha: abre o arquivo sem abrir a locação
      const pb = e.target.closest('[data-pdf]');
      if (pb) {
        e.stopPropagation();
        const u = pb.dataset.pdf;
        if (u.startsWith('storage:')) FaturaStore.abrir({ path: u.slice(8) });
        else window.open(u, '_blank');
        return;
      }
      const rowEl = e.target.closest('.ag-row');
      if (!rowEl) return;
      const c = TF.ctx[GRID_ID];
      const r = c && c.rows.find(x => String(x.id) === rowEl.getAttribute('row-id'));
      if (!r) return;
      const l = DB.get('locacoes', r.locId);
      if (l && typeof openLocacao === 'function') openLocacao(l);
    });

    route();
  }
  initPagamentos();
})();