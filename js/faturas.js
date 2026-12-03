'use strict';
/* =========================================================================
   Storage de PDFs de faturas (bucket privado "faturas")
   Carregar DEPOIS de frota.js e ANTES de pagamentos.js.
   Referência gravada no registro: { path, nome, tamanho, mime, hash, enviadoEm }
   ========================================================================= */
function salvarBlob(blob, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const refArquivo = o => (o && o.arquivo && typeof o.arquivo === 'object' && o.arquivo.path) ? o.arquivo : null;

const FaturaStore = {
  BUCKET: 'faturas',

  bucket() {
    const sb = SupabaseAdapter.client();
    return sb && sb.storage && typeof sb.storage.from === 'function' ? sb.storage.from(this.BUCKET) : null;
  },
  disponivel() { return !!this.bucket(); },
  exigirBucket() {
    const bk = this.bucket();
    if (!bk) throw new Error('Storage do Supabase indisponível.');
    return bk;
  },
  async sha256(file) {
    const d = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
  },
  // O caminho é o hash do conteúdo: o mesmo PDF importado de novo não duplica
  async upload(file) {
    const bk = this.exigirBucket();
    const hash = await this.sha256(file);
    const ext = ((/\.(\w{2,5})$/.exec(file.name || '') || [])[1] || 'pdf').toLowerCase();
    const path = `pdfs/${hash}.${ext}`;
    const mime = file.type || 'application/pdf';
    const { error } = await bk.upload(path, file, { contentType: mime, upsert: false });
    const jaExiste = error && (/already exists|duplicate/i.test(error.message || '') || String(error.statusCode) === '409');
    if (error && !jaExiste) throw SupabaseAdapter.erro(error);
    return { path, nome: file.name, tamanho: file.size, mime, hash, enviadoEm: new Date().toISOString() };
  },
  // Para o importador: se o envio falhar, avisa e devolve null (a extração continua)
  async tentarUpload(file) {
    try {
      return await this.upload(file);
    } catch (err) {
      console.warn('Falha ao salvar o PDF', file && file.name, err);
      toast(`O PDF "${file && file.name}" não foi salvo: ${err.message}`, 'warn');
      return null;
    }
  },
  async blob(ref) {
    const { data, error } = await this.exigirBucket().download(ref.path);
    if (error) throw SupabaseAdapter.erro(error);
    return data;
  },
  async baixar(ref) {
    salvarBlob(await this.blob(ref), ref.nome || ref.path.split('/').pop());
  },
  async abrir(ref) {
    const w = window.open('', '_blank');   // abre antes do await para não ser bloqueado
    try {
      const { data, error } = await this.exigirBucket().createSignedUrl(ref.path, 300);
      if (error) throw SupabaseAdapter.erro(error);
      if (w) w.location = data.signedUrl; else window.open(data.signedUrl, '_blank');
    } catch (err) {
      if (w) w.close();
      toast('Não foi possível abrir o PDF: ' + err.message, 'err');
    }
  },
};

/* =========================================================================
   Tela "Faturas"
   ========================================================================= */
(function () {
  const GRID_ID = 'fat';
  const TIPOS = ['Locação', 'Multa', 'Avaria', 'Outros', 'Rastreador'];
  const TIPO_KIND = { 'Locação': 'info', 'Multa': 'warn', 'Avaria': 'danger', 'Outros': 'muted', 'Rastreador': 'ok' };
  const SIT = { vencida: 'Vencida', '7dias': 'Vence em 7 dias', avencer: 'A vencer', sem: 'Sem vencimento' };
  const SIT_ORDEM = Object.values(SIT);
  const SIT_KIND = { 'Vencida': 'danger', 'Vence em 7 dias': 'warn', 'A vencer': 'info', 'Sem vencimento': 'muted' };
  const FILTROS = [
    ['tipo', 'Tipo'], ['situacao', 'Situação'], ['locadora', 'Locadora'], ['placa', 'Placa'],
    ['condutor', 'Condutor'], ['status', 'Status da locação'],
  ];
  const ORDEM_FIXA = { tipo: TIPOS, situacao: SIT_ORDEM };
  const SEL = {};  
  FILTROS.forEach(([k]) => { SEL[k] = new Set(); });
  let IDX = new Map();  
  const vazio = v => v === '' || v == null;
  const txt = v => (vazio(v) ? '—' : esc(v));
  const digs = s => String(s || '').replace(/\D/g, '');
  const hasVal = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const isoDate = s => {
    if (!s) return '';
    const t = String(s).trim();
    const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
    return br ? `${br[3]}-${br[2]}-${br[1]}` : t.slice(0, 10);
  };
  const addDays = (iso, n) => toDate(new Date(new Date(iso + 'T00:00').getTime() + n * DAY));
  function coletar() {
    const rows = [];
    for (const l of DB.state.locacoes) {
      let n = 0;
      const base = {
        locId: l.id, contrato: l.contrato || '', condutor: l.condutor || '', status: l.status || '',
      };
      const boletosDe = numero => (l.boletos || []).filter(b => digs(b.faturaNumero) && digs(b.faturaNumero) === digs(numero));
      const add = (origem, tipo, numero, placa, locadora, vencimento, valor, descricao) => {
        const boletos = numero ? boletosDe(numero) : [];
        rows.push(Object.assign({}, base, {
          id: `${l.id}#${n++}`,
          origem, tipo, numero: numero || '', placa: placa || l.placa || '', locadora: locadora || l.locadora || '',
          vencimento: isoDate(vencimento), valorCents: hasVal(valor) ? toCents(valor) : null,
          boletos: boletos.length, descricao: descricao || '',
          // PDF salvo no Storage: o da própria fatura ou, na falta, o de um boleto dela
          arquivoRef: refArquivo(origem) || boletos.map(refArquivo).find(Boolean) || null,
        }));
      };
      const fl = l.faturaLocadora;
      if (fl || hasVal(l.valorTotalBoleto)) {
        add(fl || l, 'Locação', fl && fl.numero, (fl && fl.placa) || l.placa, (fl && fl.locadora) || l.locadora,
          (fl && fl.vencimento) || l.vencimento,
          (fl && hasVal(fl.valorTotal)) ? fl.valorTotal : l.valorTotalBoleto, fl && fl.descricao);
      }
      for (const o of (l.ocorrencias || [])) {
        if (!o.faturaNumero) continue;
        const tipo = TIPOS.includes(o.tipo) ? o.tipo : 'Multa';
        add(o, tipo, o.faturaNumero, o.placa || l.placa, l.locadora, o.vencimentoFatura, o.valor, o.descricao);
      }
      const rs = l.rastreador;
      if (rs && rs.faturaNumero) {
        add(rs, 'Rastreador', rs.faturaNumero, l.placa, rs.locadora || l.locadora, rs.vencimento, rs.valor, rs.descricao);
      }
    }
    return rows;
  }
  function situacaoDe(r, hoje, em7) {
    if (!r.vencimento) return 'sem';
    if (r.vencimento < hoje) return 'vencida';
    if (r.vencimento <= em7) return '7dias';
    return 'avencer';
  }
  function todasFaturas() {
    const hoje = toDate(new Date()), em7 = addDays(hoje, 7);
    return coletar().map(r => Object.assign(r, { situacao: SIT[situacaoDe(r, hoje, em7)] }));
  }
  const ordenarPorVencimento = (a, b) => {
    if (!a.vencimento && b.vencimento) return 1;
    if (a.vencimento && !b.vencimento) return -1;
    return (a.vencimento || '').localeCompare(b.vencimento || '') ||
      String(a.placa || '').localeCompare(String(b.placa || ''), 'pt-BR');
  };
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
  function popularFiltros(todas) {
    for (const [campo] of FILTROS) {
      const vals = ordenarOpcoes(campo, [...new Set(todas.map(r => String(r[campo] ?? '')).filter(Boolean))]);
      [...SEL[campo]].forEach(v => { if (!vals.includes(v)) SEL[campo].delete(v); });
      const root = $(`#view-faturas .ms[data-key="${campo}"]`);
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
  function fecharPops() { $$('#view-faturas .ms.open').forEach(m => m.classList.remove('open')); }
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
  function filtradas(todas) {
    const val = sel => { const el = $(sel); return el ? el.value : ''; };
    const q = norm(val('#fat-busca')), de = val('#fat-de'), ate = val('#fat-ate');
    return todas
      .filter(r =>
        FILTROS.every(([k]) => !SEL[k].size || SEL[k].has(String(r[k] ?? ''))) &&
        (!de || (r.vencimento && r.vencimento >= de)) &&
        (!ate || (r.vencimento && r.vencimento <= ate)) &&
        (!q || [r.placa, r.numero, r.locadora, r.contrato, r.condutor, r.tipo, r.descricao]
          .some(v => norm(v).includes(q))))
      .sort(ordenarPorVencimento);
  }
  const GRID_COLS = [
    { key: 'numero', label: 'Fatura', val: r => r.numero || '', td: r => `<b>${txt(r.numero)}</b>` },
    { key: 'tipo', label: 'Tipo', val: r => r.tipo || '', td: r => badge(r.tipo || '—', TIPO_KIND[r.tipo] || 'muted') },
    { key: 'placa', label: 'Placa', val: r => r.placa || '', td: r => `<b>${txt(r.placa)}</b>` },
    { key: 'locadora', label: 'Locadora', val: r => r.locadora || '', td: r => txt(r.locadora) },
    { key: 'vencimento', label: 'Vencimento', filter: false, val: r => r.vencimento || '',
      td: r => (r.vencimento ? esc(fmtD(r.vencimento)) : '—') },
    { key: 'valor', label: 'Valor', cls: 'num', filter: false, val: r => (r.valorCents == null ? -1 : r.valorCents),
      td: r => (r.valorCents == null ? '—' : `<b>${money(r.valorCents)}</b>`) },
    { key: 'contrato', label: 'Locação', val: r => r.contrato || '',
      td: r => `${txt(r.contrato)}${r.condutor ? ` <small class="muted">· ${esc(r.condutor)}</small>` : ''}` },
    { key: 'situacao', label: 'Situação', val: r => r.situacao || '',
      td: r => badge(r.situacao || '—', SIT_KIND[r.situacao] || 'muted') },
    { key: 'acoes', label: '', filter: false, sort: false, val: () => '',
      td: r => `<div class="fa-acoes">
        <button type="button" class="btn-secondary" data-fatura="${esc(r.id)}">Ver fatura</button>
        <button type="button" class="btn-secondary" data-ver="${esc(r.locId)}">Ver locação</button></div>` },
  ];
  function setupGrid(rows) {
    TF.setup(GRID_ID, {
      cols: GRID_COLS, rows, idOf: r => r.id, rerender: render,
      rowClass: 'clickable', 
      defaultSort: ordenarPorVencimento,
    });
  }
  function linhas(todas) {
    const f = filtradas(todas || todasFaturas());
    IDX = new Map(f.map(r => [String(r.id), r]));
    setupGrid(f);
    return TF.visible(GRID_ID);
  }
  function render() {
    if (!$('#view-faturas')) return;
    const todas = todasFaturas();
    popularFiltros(todas);
    const temDados = todas.length > 0;
    const rows = temDados ? linhas(todas) : [];
    const soma = lista => lista.reduce((a, r) => a + (r.valorCents || 0), 0);
    const vencidas = rows.filter(r => r.situacao === SIT.vencida);
    const em7 = rows.filter(r => r.situacao === SIT['7dias']);
    $('#fat-stats').innerHTML = [
      ['Faturas exibidas', rows.length],
      ['Valor total', money(soma(rows))],
      [`Vencidas (${vencidas.length})`, money(soma(vencidas))],
      [`Vencem em 7 dias (${em7.length})`, money(soma(em7))],
    ].map(([k, v]) => `<div class="fat-card"><span class="fat-card-label">${k}</span><b class="fat-card-value">${v}</b></div>`).join('');
    const host = $('#fat-table');
    if (!temDados) {
      host.innerHTML = `<div class="empty-state"><h3>Nenhuma fatura cadastrada</h3>
        <p>Importe os PDFs da locadora na tela de Locações, ou informe o número da fatura nas locações, multas e rastreador.</p></div>`;
      return;
    }
    TF.mount(host, GRID_ID);
  }
  function arquivoDe(r) {
    const o = r.origem || {};
    return o.pdfUrl || o.pdf || o.arquivo || o.url || o.link || o.dataUrl || '';
  }
  function verFatura(r) {
    if (r.arquivoRef) { FaturaStore.abrir(r.arquivoRef); return; }
    const arq = arquivoDe(r);
    if (typeof arq === 'string' && arq) { window.open(arq, '_blank', 'noopener'); return; }
    let dlg = document.getElementById('fa-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'fa-dialog';
      document.body.appendChild(dlg);
    }
    const linha = (k, v) => v ? `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>` : '';
    dlg.innerHTML = `<h3>Fatura ${esc(r.numero) || ''}</h3><dl>
      ${linha('Tipo', r.tipo)}${linha('Placa', r.placa)}${linha('Locadora', r.locadora)}
      ${linha('Vencimento', r.vencimento ? fmtD(r.vencimento) : '')}
      ${linha('Situação', r.situacao)}
      ${linha('Valor', r.valorCents == null ? '' : money(r.valorCents))}
      ${linha('Boletos', r.boletos ? String(r.boletos) : '')}
      ${linha('Descrição', r.descricao)}
      ${linha('Contrato', r.contrato)}${linha('Condutor', r.condutor)}</dl>
      <div class="fa-dlg-foot"><button type="button" class="btn-secondary" id="fa-dlg-ok">Fechar</button></div>`;
    dlg.querySelector('#fa-dlg-ok').onclick = () => dlg.close();
    dlg.showModal();
  }
  function abrirLocacao(id) {
    const l = DB.get('locacoes', id);
    if (l && typeof openLocacao === 'function') openLocacao(l);
    else if (typeof toast === 'function') toast('Locação não encontrada.', 'warn');
  }
  const KINDS = ['info', 'warn', 'danger', 'muted', 'ok'];
  const KIND_COR = { info: ['0B5394', 'E3F0FB'], warn: ['8A5A00', 'FFF4D6'], danger: ['A61B1B', 'FDE4E4'], muted: ['4A5568', 'ECEFF3'], ok: ['1B6E3C', 'E1F5E8'] };
  const kindOk = k => (KINDS.includes(k) ? k : 'muted');
  const kindTipo = r => kindOk(TIPO_KIND[r.tipo]);
  const kindSit = r => kindOk(SIT_KIND[r.situacao]);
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
  const serialExcel = iso => {
    const [y, m, d] = iso.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
  };
  const ST = { padrao: 0, cab: 1, txt: 2, valor: 4, titulo: 6, sub: 7, totRot: 8, tot: 9, kind: 10, data: 15 };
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
    const MONEY = 164, DATA = 165;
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
      xf(DATA, 0, 0, 1, al('center', 'top')),                
      xf(DATA, 0, 3, 1, al('center', 'top')),           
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
  function exportarExcel() {
    const rows = linhas();
    if (!rows.length) { if (typeof toast === 'function') toast('Nada para exportar com os filtros atuais.'); return; }
    const hoje = toDate(new Date());
    const HEAD = ['Fatura', 'Tipo', 'Placa', 'Locadora', 'Vencimento', 'Valor', 'Contrato', 'Condutor', 'Situação'];
    const WIDTHS = [16, 13, 11, 20, 13, 16, 18, 24, 17];
    const LAST = HEAD.length - 1, VAL = 5;           // F = valor, I = situação
    const HR = 4, FIRST = 5, LASTROW = FIRST + rows.length - 1, TOT = LASTROW + 1;
    const S = (ref, s, v) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
    const totalCents = rows.reduce((a, r) => a + (r.valorCents || 0), 0);
    let sd = '';
    sd += `<row r="1" ht="28" customHeight="1">${S('A1', ST.titulo, 'Faturas — lista de faturas cadastradas')}</row>`;
    sd += `<row r="2" ht="16" customHeight="1">${S('A2', ST.sub, `Gerado em ${fmtD(hoje)} · ${rows.length} fatura(s) conforme os filtros aplicados`)}</row>`;
    sd += `<row r="${HR}" ht="34" customHeight="1">${HEAD.map((h, i) => S(colL(i) + HR, ST.cab, h)).join('')}</row>`;
    rows.forEach((r, i) => {
      const n = FIRST + i, z = i % 2;
      const txtS = ST.txt + z, valS = ST.valor + z, dataS = ST.data + z;
      const c = i2 => colL(i2) + n;
      const cells = [
        S(c(0), txtS, r.numero),
        S(c(1), ST.kind + KINDS.indexOf(kindTipo(r)), r.tipo),
        S(c(2), txtS, r.placa),
        S(c(3), txtS, r.locadora),
        r.vencimento ? `<c r="${c(4)}" s="${dataS}"><v>${serialExcel(r.vencimento)}</v></c>` : S(c(4), dataS, ''),
        r.valorCents == null ? `<c r="${c(5)}" s="${valS}"/>` : `<c r="${c(5)}" s="${valS}"><v>${r.valorCents / 100}</v></c>`,
        S(c(6), txtS, r.contrato),
        S(c(7), txtS, r.condutor),
        S(c(8), ST.kind + KINDS.indexOf(kindSit(r)), r.situacao),];
      sd += `<row r="${n}">${cells.join('')}</row>`;
    });
    let tot = S('A' + TOT, ST.totRot, `Total (${rows.length} fatura(s))`);
    for (let c = 1; c < VAL; c++) tot += `<c r="${colL(c)}${TOT}" s="${ST.totRot}"/>`;
    tot += `<c r="${colL(VAL)}${TOT}" s="${ST.tot}"><f>SUM(${colL(VAL)}${FIRST}:${colL(VAL)}${LASTROW})</f><v>${totalCents / 100}</v></c>`;
    for (let c = VAL + 1; c <= LAST; c++) tot += `<c r="${colL(c)}${TOT}" s="${ST.totRot}"/>`;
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
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="Faturas" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Faturas'!$A$${HR}:$${colL(LAST)}$${LASTROW}</definedName></definedNames></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: xlStyles() },
      { name: 'xl/worksheets/sheet1.xml', data: sheet },
    ];
    salvarBlob(zipStore(files), `faturas-${hoje}.xlsx`);
    if (typeof toast === 'function') toast(`${rows.length} fatura(s) exportada(s) para Excel.`, 'ok');
  }
  function resumoPor(rows, campo) {
    const m = new Map();
    rows.forEach(r => {
      const k = vazio(r[campo]) ? 'Sem informação' : String(r[campo]);
      const o = m.get(k) || { valor: 0, qtd: 0 };
      o.valor += r.valorCents || 0;
      o.qtd += 1;
      m.set(k, o);
    });
    return [...m.entries()].sort((a, b) => b[1].valor - a[1].valor || a[0].localeCompare(b[0], 'pt-BR'));
  }
  function resumosHtml(rows) {
    if (!rows.length) return '';
    const th = (t, right) => `<th style="background:#1f3a5f;color:#ffffff;font-weight:bold;padding:5px 8px;border:1px solid #c5ccd6;font-size:11px;text-align:${right ? 'right' : 'left'};white-space:nowrap;">${esc(t)}</th>`;
    const td = (t, right, bold) => `<td style="padding:4px 8px;border:1px solid #d5dbe3;font-size:11px;${bold ? 'font-weight:bold;' : ''}${right ? 'text-align:right;white-space:nowrap;' : ''}">${t}</td>`;
    const totalValor = rows.reduce((a, r) => a + (r.valorCents || 0), 0);
    const bloco = (titulo, campo) => {
      const lista = resumoPor(rows, campo);
      return `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;">
        <thead><tr>${th(titulo)}${th('Qtd. de faturas', true)}${th('Valor', true)}</tr></thead><tbody>
        ${lista.map(([nome, o], i) => `<tr style="background:${i % 2 ? '#f6f8fb' : '#ffffff'};">${td(esc(nome))}${td(String(o.qtd), true)}${td(`<b>${esc(money(o.valor))}</b>`, true)}</tr>`).join('')}
        </tbody><tfoot><tr style="background:#e8edf4;">${td('Total', false, true)}${td(String(rows.length), true, true)}${td(esc(money(totalValor)), true, true)}</tr></tfoot></table>`;
    };
    const gap = '<td style="width:18px;"></td>';
    return `<p style="margin:10px 0 4px 0;font-size:12px;"><b>Resumo das faturas</b></p>
      <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr>
        <td style="vertical-align:top;">${bloco('Tipo', 'tipo')}</td>${gap}
        <td style="vertical-align:top;">${bloco('Locadora', 'locadora')}</td>${gap}
        <td style="vertical-align:top;">${bloco('Situação', 'situacao')}</td>
      </tr></table>
      <p style="margin:14px 0 4px 0;font-size:12px;"><b>Detalhamento por fatura</b></p>`;
  }
  function montarHtmlOutlook(rows) {
    const hoje = toDate(new Date());
    const th = (t, right) => `<th style="background:#1f3a5f;color:#ffffff;font-weight:bold;padding:6px 8px;border:1px solid #c5ccd6;text-align:${right ? 'right' : 'left'};white-space:nowrap;">${esc(t)}</th>`;
    const td = (t, o) => `<td style="padding:5px 8px;border:1px solid #d5dbe3;font-size:11px;vertical-align:top;${o && o.right ? 'text-align:right;white-space:nowrap;' : ''}${o && o.nowrap ? 'white-space:nowrap;' : ''}">${t}</td>`;
    const total = rows.reduce((a, r) => a + (r.valorCents || 0), 0);
    const cor = { info: ['#e3f0fb', '#0b5394'], warn: ['#fff4d6', '#8a5a00'], danger: ['#fde4e4', '#a61b1b'], muted: ['#eceff3', '#4a5568'], ok: ['#e1f5e8', '#1b6e3c'] };
    const pill = (texto, kind) => { const [bg, fg] = cor[kind]; return `<span style="background:${bg};color:${fg};font-weight:bold;padding:1px 6px;">${esc(texto || '—')}</span>`; };
    const HEAD = ['Fatura', 'Tipo', 'Placa', 'Locadora', 'Vencimento', 'Valor', 'Contrato', 'Condutor', 'Situação'];
    const linhasHtml = rows.map((r, i) => `<tr style="background:${i % 2 ? '#f6f8fb' : '#ffffff'};">
        ${td(`<b>${txt(r.numero)}</b>`, { nowrap: true })}
        ${td(pill(r.tipo, kindTipo(r)), { nowrap: true })}
        ${td(`<b>${txt(r.placa)}</b>`, { nowrap: true })}
        ${td(txt(r.locadora))}
        ${td(r.vencimento ? esc(fmtD(r.vencimento)) : '—', { nowrap: true })}
        ${td(r.valorCents == null ? '—' : `<b>${esc(money(r.valorCents))}</b>`, { right: true })}
        ${td(txt(r.contrato))}
        ${td(txt(r.condutor))}
        ${td(pill(r.situacao, kindSit(r)), { nowrap: true })}</tr>`).join('');
    return `<div style="font-family:Calibri,Arial,sans-serif;font-size:12px;color:#1a202c;">
      <p style="margin:0 0 6px 0;font-size:13px;"><b>Faturas — lista de faturas cadastradas</b>
      <span style="color:#6b7280;"> · ${rows.length} fatura(s) · gerado em ${esc(fmtD(hoje))}</span></p>
      ${resumosHtml(rows)}
      <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11px;">
      <thead><tr>${HEAD.map(t => th(t, t === 'Valor')).join('')}</tr></thead>
      <tbody>${linhasHtml}</tbody>
      <tfoot><tr><td colspan="5" style="padding:6px 8px;border:1px solid #c5ccd6;background:#e8edf4;font-weight:bold;">Total (${rows.length} fatura(s))</td>
      <td style="padding:6px 8px;border:1px solid #c5ccd6;background:#e8edf4;font-weight:bold;text-align:right;white-space:nowrap;">${esc(money(total))}</td>
      <td colspan="3" style="padding:6px 8px;border:1px solid #c5ccd6;background:#e8edf4;"></td></tr></tfoot></table></div>`;
  }
  async function copiarOutlook() {
    const rows = linhas();
    const aviso = (m, k) => { if (typeof toast === 'function') toast(m, k); };
    if (!rows.length) { aviso('Nada para copiar com os filtros atuais.'); return; }
    const html = montarHtmlOutlook(rows);
    const num = c => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));
    const plano = ['Fatura', 'Tipo', 'Placa', 'Locadora', 'Vencimento', 'Valor', 'Contrato', 'Condutor', 'Situação'].join('\t') + '\n' +
      rows.map(r => [r.numero, r.tipo, r.placa, r.locadora, r.vencimento ? fmtD(r.vencimento) : '',
        num(r.valorCents), r.contrato, r.condutor, r.situacao].map(v => (vazio(v) ? '' : v)).join('\t')).join('\n');
    const ok = `${rows.length} fatura(s) copiada(s). Cole no Outlook (Ctrl+V).`;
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
    ['#fat-busca', '#fat-de', '#fat-ate'].forEach(s => { const el = $(s); if (el) el.value = ''; });
    const s = TF.get(GRID_ID);  
    if (s) { s.filters = {}; s.sort = null; }
    if (typeof Pop !== 'undefined') Pop.close();
    fecharPops();
    render();
  }
  function injetarEstilos() {
    if (document.getElementById('fat-style')) return;
    const st = document.createElement('style');
    st.id = 'fat-style';
    st.textContent = `
    /* cards de valores */
    #view-faturas #fat-topo{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:0 0 8px}
    #view-faturas #fat-stats{display:flex !important;flex-wrap:wrap;gap:8px;margin:0 !important}
    #view-faturas .fat-card{display:flex;align-items:baseline;gap:8px;padding:6px 12px;border:1px solid var(--border,#dde2ea);
      border-radius:8px;background:var(--surface,#fff)}
    #view-faturas .fat-card-label{font-size:11px;opacity:.7}
    #view-faturas .fat-card-value{font-size:14px;line-height:1.3}
    /* barra de filtros */
    #view-faturas #fat-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;padding:8px;margin:0 0 8px;
      border:1px solid var(--border,#dde2ea);border-radius:10px;background:var(--surface,#fff)}
    #view-faturas #fat-busca{box-sizing:border-box;flex:2 1 180px;width:auto;height:28px;min-height:0;margin:0;
      padding:2px 8px;font-size:12px;border:1px solid var(--border,#cfd6df);border-radius:6px;background:var(--surface,#fff);color:inherit}
    #view-faturas .fat-data{display:flex;flex-direction:column;gap:2px;flex:0 1 128px;min-width:0}
    #view-faturas .fat-data input{box-sizing:border-box;width:100%;height:28px;min-height:0;margin:0;padding:2px 6px;font-size:12px;
      border:1px solid var(--border,#cfd6df);border-radius:6px;background:var(--surface,#fff);color:inherit}
    #view-faturas .fat-data input:not(:placeholder-shown):valid{border-color:var(--primary,#2563eb)}
    #view-faturas .ms{position:relative;display:flex;flex-direction:column;gap:2px;flex:1 1 105px;min-width:0}
    #view-faturas .ms-lab,#view-faturas .fat-data span{font-size:10px;font-weight:600;opacity:.7}
    #view-faturas .ms-btn{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;
      height:28px;min-height:0;margin:0;padding:2px 8px;border:1px solid var(--border,#cfd6df);border-radius:6px;
      background:var(--surface,#fff);color:inherit;font:inherit;font-size:12px;cursor:pointer;text-align:left}
    #view-faturas .ms-val{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #view-faturas .ms.active .ms-btn{border-color:var(--primary,#2563eb);box-shadow:0 0 0 1px var(--primary,#2563eb) inset;font-weight:600}
    #view-faturas .ms-pop{display:none;position:fixed;z-index:1000;box-sizing:border-box;width:240px;padding:8px;
      border:1px solid var(--border,#cfd6df);border-radius:10px;background:var(--surface,#fff);color:var(--text,inherit);
      box-shadow:0 10px 30px rgba(0,0,0,.18)}
    #view-faturas .ms.open .ms-pop{display:block}
    #view-faturas .ms-q{width:100%;box-sizing:border-box;height:28px;min-height:0;margin:0 0 6px;padding:2px 8px;font-size:12px}
    #view-faturas .ms-actions{display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px}
    #view-faturas .ms-actions a{color:var(--primary,#2563eb);text-decoration:none;cursor:pointer}
    #view-faturas .ms-list{max-height:220px;overflow:auto}
    #view-faturas .ms-opt{display:flex;flex-direction:row;align-items:center;gap:8px;margin:0;padding:4px;border-radius:6px;font-size:12px;cursor:pointer}
    #view-faturas .ms-opt input{width:auto;height:auto;min-height:0;margin:0;padding:0}
    #view-faturas .ms-opt:hover{background:rgba(127,127,127,.12)}
    #view-faturas .ms-empty{padding:8px;font-size:12px;opacity:.6}
    #view-faturas #fat-limpar{flex:0 0 auto;width:auto;height:28px;min-height:0;margin:0;padding:0 6px;border:0;background:none;
      box-shadow:none;color:var(--primary,#14339a);font:inherit;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}
    #view-faturas #fat-limpar:hover{text-decoration:underline}
    #view-faturas .fat-actions{display:flex;gap:8px;flex-wrap:wrap;margin-left:auto}
    #view-faturas .fat-actions button{width:auto;height:32px;min-height:0;margin:0;padding:0 14px;border:1px solid var(--border,#cfd6df);
      border-radius:8px;background:var(--surface,#fff);color:inherit;box-shadow:none;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    #view-faturas .fat-actions button:hover{border-color:var(--primary,#14339a)}
    #view-faturas .fat-actions button.principal{border-color:var(--primary,#14339a);background:var(--primary,#14339a);color:#fff}
    #view-faturas .fat-actions button.principal:hover{filter:brightness(1.12)}
    /* células da grade */
    #view-faturas #fat-table .ag-cell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #view-faturas #fat-table .ag-cell .badge,#view-faturas #fat-table .ag-cell .pc-badge{font-size:11px;padding:1px 7px}
    #view-faturas #fat-table .ag-cell[col-id="valor"],
    #view-faturas #fat-table .ag-cell.num{
      display:flex;align-items:center;justify-content:flex-end;text-align:right;
      padding-left:16px;padding-right:20px;font-variant-numeric:tabular-nums}
    #view-faturas #fat-table .ag-header-cell[col-id="valor"] .ag-header-cell-label,
    #view-faturas #fat-table .ag-header-cell.num .ag-header-cell-label{justify-content:flex-end;text-align:right}
    #view-faturas #fat-table .ag-header-cell[col-id="valor"],
    #view-faturas #fat-table .ag-header-cell.num{padding-left:16px;padding-right:20px}
    /* coluna de ações */
    #view-faturas #fat-table .ag-cell[col-id="acoes"]{display:flex;align-items:center;justify-content:flex-end;overflow:visible}
    #view-faturas #fat-table .fa-acoes{display:flex;gap:6px;justify-content:flex-end}
    #view-faturas #fat-table .fa-acoes button{width:auto;margin:0;padding:2px 10px;font-size:12px;line-height:1.4;min-height:0;height:auto;cursor:pointer}
    /* diálogo "Ver fatura" */
    #fa-dialog{border:1px solid #d5d9e2;border-radius:10px;padding:18px 20px;max-width:420px;width:92%}
    #fa-dialog::backdrop{background:rgba(0,0,0,.35)}
    #fa-dialog h3{margin:0 0 10px;font-size:16px}
    #fa-dialog dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:13px}
    #fa-dialog dt{color:#6b7280}
    #fa-dialog dd{margin:0;font-weight:600}
    #fa-dialog .fa-dlg-foot{margin-top:14px;text-align:right}
    `;
    document.head.appendChild(st);
  }
  function montarBarra() {
    const view = $('#view-faturas');
    if ($('#fat-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'fat-bar';
    bar.innerHTML =
      `<input type="search" id="fat-busca" placeholder="Buscar placa, fatura, locadora, contrato…" autocomplete="off">` +
      `<label class="fat-data"><span>Vencimento de</span><input type="date" id="fat-de"></label>` +
      `<label class="fat-data"><span>Vencimento até</span><input type="date" id="fat-ate"></label>` +
      FILTROS.map(msHtml).join('') +
      `<button type="button" id="fat-limpar">Limpar filtros</button>`;
    const tabela = $('#fat-table');
    let stats = $('#fat-stats');
    if (!stats) {                              
      stats = document.createElement('div');
      stats.id = 'fat-stats';
      tabela.insertAdjacentElement('beforebegin', stats);
    }
    stats.hidden = false;
    let antiga = view.querySelector('.pc-filter-bar');
    while (antiga && antiga.parentElement && antiga.parentElement !== view &&
      !antiga.parentElement.contains(stats) && !antiga.parentElement.contains(tabela)) antiga = antiga.parentElement;
    if (antiga) {
      antiga.insertAdjacentElement('beforebegin', bar);
      antiga.style.setProperty('display', 'none', 'important');
    } else {
      tabela.insertAdjacentElement('beforebegin', bar);
    }
    const topo = document.createElement('div');
    topo.id = 'fat-topo';
    const acoes = document.createElement('div');
    acoes.className = 'fat-actions';
    acoes.innerHTML = `<button type="button" id="fat-xlsx">Exportar Excel</button>
      <button type="button" id="fat-outlook" class="principal">Copiar p/ Outlook</button>`;
    stats.insertAdjacentElement('beforebegin', topo);
    topo.append(stats, acoes);
  }
  function ligarEventos() {
    const bar = $('#fat-bar');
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
      if (e.target.id === 'fat-de' || e.target.id === 'fat-ate') { render(); return; }
      const cb = e.target.closest('.ms-list input');
      if (!cb) return;
      const k = cb.closest('.ms').dataset.key;
      cb.checked ? SEL[k].add(cb.value) : SEL[k].delete(cb.value);
      render();
    });
    bar.addEventListener('input', e => {
      if (e.target.id === 'fat-busca') { render(); return; }
      if (e.target.classList.contains('ms-q')) {
        const t = norm(e.target.value);
        e.target.closest('.ms').querySelectorAll('.ms-opt').forEach(o => { o.style.display = !t || o.dataset.t.includes(t) ? '' : 'none'; });
      }
    });
    document.addEventListener('click', e => { if (!e.target.closest('#view-faturas .ms')) fecharPops(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharPops(); });
    window.addEventListener('resize', fecharPops);
    window.addEventListener('scroll', e => {
      if (!(e.target && e.target.closest && e.target.closest('.ms-pop'))) fecharPops();
    }, true);
    $('#fat-limpar').addEventListener('click', limparFiltros);
    $('#fat-xlsx').addEventListener('click', exportarExcel);
    $('#fat-outlook').addEventListener('click', copiarOutlook);
  }
  function init() {
    if (typeof ROUTES === 'undefined' || typeof DB === 'undefined' || typeof TF === 'undefined') {
      console.error('faturas.js: carregue-o depois do frota.js');
      return;
    }
    if (!$('#view-faturas')) { console.error('faturas.js: faltou a <section id="view-faturas"> no HTML'); return; }
    if (!$('#fat-table')) { console.error('faturas.js: faltou o <div id="fat-table"> no HTML'); return; }
    ROUTES.faturas = {
      title: 'Faturas',
      sub: 'Faturas de locação, multas, avarias e rastreador',
      render,
    };
    injetarEstilos();
    montarBarra();
    ligarEventos();
    TF.bind($('#fat-table'), GRID_ID);
    $('#fat-table').addEventListener('click', e => {
      const bf = e.target.closest('[data-fatura]');
      if (bf) { const r = IDX.get(bf.dataset.fatura); if (r) verFatura(r); return; }
      const bl = e.target.closest('[data-ver]');
      if (bl) { abrirLocacao(bl.dataset.ver); return; }
      const rowEl = e.target.closest('.ag-row');
      if (!rowEl) return;
      const r = IDX.get(rowEl.getAttribute('row-id'));
      if (r) abrirLocacao(r.locId);
    });
    const original = window.renderLocacoes;
    if (typeof original === 'function') {
      window.renderLocacoes = function () {
        const r = original.apply(this, arguments);
        if (!$('#view-faturas').hidden) render();
        return r;
      };
    }
    document.addEventListener('frota:locacoes-atualizadas', () => { if (!$('#view-faturas').hidden) render(); });
    if (location.hash === '#faturas' && typeof route === 'function') route();
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  }
  if (typeof window !== 'undefined') window.FrotaFaturas = { render, linhas, exportarExcel, copiarOutlook };
})();