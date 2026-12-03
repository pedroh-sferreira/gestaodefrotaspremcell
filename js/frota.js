'use strict';
const CONFIG = {
  TIPOS_VEICULO: ['RET', 'Sedã', 'Pick-Up com Ar', 'Grupo Especial 4x4'],
  GRUPO_ESPECIAL: 'Grupo Especial 4x4',
  TARIFA_KM: { normal: 1.00, especial: 2.00 },
  PERC_MANUTENCAO: 60,
  EXTRAS_DIARIA: { rcfa: 0.01, protecao: 8.95, telemetria: 1.49 },
  PERC_TAXA_ALUGUEL: 12,
  TOLERANCIA_ATRASO_MIN: 0,
  PACOTES_KM: [1000, 2000, 3000, 4000, 5000],
  REFS_ESPECIAL: ['Site', 'DU', 'Número da PO'],
  RESPONSAVEIS: ['Premcell', 'Terceiro', 'Ambos'],
  CONTAS_GERENCIAIS: ['INFRA', 'IMP_NE1', 'IMP_NE2', 'IMP_CO', 'IMP_SO', 'IMP_SP', 'IMP_MG', 'IMP_NO', 'SURVEY'],
  CENTROS_CUSTO: ['SP TIM', 'SPI', 'NE1', 'NE2', 'BA', 'MG', 'CO', 'SO', 'NO'],
  STATUS_SOLICITACAO: ['Em análise', 'Aprovada', 'Reprovada'],
  STATUS_LOCACAO: ['Aguardando retirada', 'Em uso', 'Devolvido', 'Cancelado'],
  TIPOS_OCORRENCIA: ['Multa', 'Avaria', 'Outros'],
  IDENTIFICACOES: ['Pendente', 'Condutor identificado', 'Condutor indicado à locadora'],
  STATUS_DESVIO: ['Em aberto', 'Pago', 'Cancelado'],
  STATUS_RASTREADOR: ['Ativo', 'Inativo', 'Em instalação'],
  UFS: ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'],
};
const PLACA_RE = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;
const DAY = 86400000;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const clone = o => (typeof structuredClone === 'function') ? structuredClone(o) : JSON.parse(JSON.stringify(o));
const h = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const withLegacy = (list, value) => (value && !list.includes(value)) ? list.concat([value]) : list;
const ctLabel = c => c || 'sem contrato';
const toCents = v => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const money = cents => BRL.format((cents || 0) / 100);
const moneyFromReais = v => money(toCents(v));
const fmtInt = n => (n === null || n === undefined || n === '' || !Number.isFinite(Number(n))) ? '—' : Number(n).toLocaleString('pt-BR');
const fmtKm = n => (n === null || n === undefined || !Number.isFinite(Number(n))) ? '—' : Number(n).toLocaleString('pt-BR') + ' km';
const parseDT = s => { if (!s) return null; const d = new Date(String(s).length === 10 ? s + 'T00:00' : s); return isNaN(d) ? null : d; };
const fmtDT = s => { const d = parseDT(s); return d ? d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'; };
const fmtD = s => { const d = parseDT(s); return d ? d.toLocaleDateString('pt-BR') : '—'; };
const p2 = n => String(n).padStart(2, '0');
const toDate = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const toDateTime = d => `${toDate(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
const ceilDays = (a, b) => Math.ceil((b - a) / DAY - 1e-9);

const VENCIMENTO_CFG = {
  DIAS: [15, 25],
  PRAZO_MIN_DIAS: 15,
};

// Recebe "2026-10-26T14:30" ou "2026-10-26" e devolve "2026-11-15" (ou '' se inválido)
function calcularVencimentoPrevisto(devolucaoReal, cfg = VENCIMENTO_CFG) {
  if (!devolucaoReal) return '';
  const [a, m, d] = String(devolucaoReal).slice(0, 10).split('-').map(Number);
  if (!a || !m || !d) return '';
  const emissao = new Date(a, m - 1, d);
  const limite = new Date(a, m - 1, d + cfg.PRAZO_MIN_DIAS);
  const dias = [...cfg.DIAS].sort((x, y) => x - y);
  for (let mes = 0; mes < 3; mes++) {
    for (const dia of dias) {
      const venc = new Date(emissao.getFullYear(), emissao.getMonth() + mes, dia);
      if (venc >= limite) {
        return `${venc.getFullYear()}-${String(venc.getMonth() + 1).padStart(2, '0')}-${String(venc.getDate()).padStart(2, '0')}`;
      }
    }
  }
  return '';
}

const Calc = {
  tarifaKm(categoria) { return categoria === CONFIG.GRUPO_ESPECIAL ? CONFIG.TARIFA_KM.especial : CONFIG.TARIFA_KM.normal; },
  diariasContratadas(l) {
    const n = Number(l.diariasContratadas);
    if (l.diariasContratadas !== null && l.diariasContratadas !== undefined && l.diariasContratadas !== '' && Number.isFinite(n) && n > 0) return Math.floor(n);
    const i = parseDT(l.inicioContrato || l.retiradaReal), f = parseDT(l.dataDevolucaoPrevista);
    if (i && f && f > i) return Math.max(1, ceilDays(i, f));
    return 0;
  },
  prazoFinal(l) {
    const i = parseDT(l.retiradaReal), n = this.diariasContratadas(l);
    if (!i || !n) return null;
    return new Date(i.getTime() + n * DAY);
  },
  diasLocacao(l, now = new Date()) {
    const i = parseDT(l.retiradaReal);
    if (!i) return 0;
    const f = parseDT(l.devolucaoReal) || (l.status === 'Em uso' ? now : null);
    if (!f || f < i) return 0;
    return Math.max(1, ceilDays(i, f));
  },
  diasAtraso(l, now = new Date()) {
    const prazo = this.prazoFinal(l);
    if (!prazo) return 0;
    const ref = parseDT(l.devolucaoReal) || (l.status === 'Em uso' ? now : null);
    if (!ref) return 0;
    if ((ref - prazo) <= CONFIG.TOLERANCIA_ATRASO_MIN * 60000) return 0;
    return Math.max(0, ceilDays(prazo, ref));
  },
  kmUtilizado(l) {
    if (l.kmSaida == null || l.kmAtual == null) return null;
    return Math.max(0, l.kmAtual - l.kmSaida);
  },
  kmExcedente(l) {
    const u = this.kmUtilizado(l);
    if (u == null || l.kmContratado == null) return 0;
    return Math.max(0, u - l.kmContratado);
  },
  statusManutencao(l) {
    if (l.manutencaoRealizada === 'Sim') return 'Realizada';
    if (l.kmAtual != null && l.kmManutencao != null && l.kmAtual > l.kmManutencao) return 'Atrasada';
    if (l.agendamentoManutencao) return 'Agendada';
    return 'Em dia';
  },
  emAtraso(l, now = new Date()) {
    return l.status === 'Em uso' && this.diasAtraso(l, now) > 0;
  },
  vencimentoPrevisto(l) { return calcularVencimentoPrevisto(l.devolucaoReal); },
  resumo(l, now = new Date()) {
    const diaria = toCents(l.valorDiaria);
    const diarias = this.diariasContratadas(l);
    const valorLocacao = diarias * diaria;
    const r = l.rastreador || {};
    const rastreador = r.possui === 'Sim' ? toCents(r.valor) : 0;
    const totalLocacao = valorLocacao + rastreador;
    const rcfa = diarias * toCents(CONFIG.EXTRAS_DIARIA.rcfa);
    const protecao = diarias * toCents(CONFIG.EXTRAS_DIARIA.protecao);
    const telemetria = diarias * toCents(CONFIG.EXTRAS_DIARIA.telemetria);
    const baseTaxa = valorLocacao + rcfa + protecao + telemetria;
    const taxaAluguel = Math.round(baseTaxa * CONFIG.PERC_TAXA_ALUGUEL / 100);
    const extrasTotal = rcfa + protecao + telemetria + taxaAluguel;
    const kmUtilizado = this.kmUtilizado(l);
    const kmExcedente = this.kmExcedente(l);
    const tarifaKm = toCents(this.tarifaKm(l.categoria));
    const valorKm = Math.round(kmExcedente * tarifaKm);
    const devolvido = parseDT(l.devolucaoReal);
    const prazoFinal = this.prazoFinal(l);
    const diasUtilizados = this.diasLocacao(l, now);
    const diasAtraso = this.diasAtraso(l, now);
    const valorAtraso = diasAtraso * diaria;
    const statusManut = this.statusManutencao(l);
    const manutSugerido = statusManut === 'Atrasada' ? Math.round(diaria * CONFIG.PERC_MANUTENCAO / 100) : 0;
    const manutAplicado = l.aplicarCobrancaManutencao === 'Sim' ? manutSugerido : 0;
    const oc = { Multa: 0, Avaria: 0, Outros: 0 };
    let enviadoDesconto = 0;
    for (const o of (l.ocorrencias || [])) {
      const v = toCents(o.valor);
      oc[o.tipo] = (oc[o.tipo] || 0) + v;
      if (o.envioDesconto === 'Sim') enviadoDesconto += v;
    }
    const ocorrenciasTotal = oc.Multa + oc.Avaria + oc.Outros;
    const desvios = (l.desvios || []).filter(d => d.status !== 'Cancelado').reduce((a, d) => a + toCents(d.valor), 0);
    const total = totalLocacao + extrasTotal + valorKm + valorAtraso + manutAplicado + ocorrenciasTotal;
    const temFatura = l.valorTotalBoleto != null && l.valorTotalBoleto !== '';
    const valorFatura = temFatura ? toCents(l.valorTotalBoleto) : null;
    const multas = oc.Multa;
    const valorTotalGeral = (valorFatura || 0) + rastreador + multas;
    const temValorTotal = temFatura || rastreador > 0 || multas > 0;
    return {
      diaria, diarias, valorLocacao, rastreador, totalLocacao,
      rcfa, protecao, telemetria, baseTaxa, taxaAluguel, extrasTotal,
      kmUtilizado, kmExcedente, tarifaKm, valorKm,
      prazoFinal, diasUtilizados, diasAtraso, valorAtraso, atrasoProjetado: diasAtraso > 0 && !devolvido,
      statusManut, manutSugerido, manutAplicado,
      oc, ocorrenciasTotal, enviadoDesconto, desvios, total,
      temFatura, valorFatura,
      multas, valorTotalGeral, temValorTotal,
      vencimentoPrevisto: this.vencimentoPrevisto(l),
    };
  },
};

/* =========================================================================
   Persistência
   - SupabaseAdapter: grava no banco (tabelas frota_solicitacoes e frota_locacoes)
   - LocalAdapter: fallback em localStorage (só usado se não houver login/Supabase)
   ========================================================================= */
const LocalAdapter = {
  nome: 'local',
  prefix: 'frotas:',
  async list(col) { try { return JSON.parse(localStorage.getItem(this.prefix + col) || '[]'); } catch (e) { return []; } },
  async upsert(col, item) {
    const all = await this.list(col);
    const i = all.findIndex(x => x.id === item.id);
    if (i >= 0) all[i] = item; else all.push(item);
    localStorage.setItem(this.prefix + col, JSON.stringify(all));
    return item;
  },
  async remove(col, id) {
    const all = (await this.list(col)).filter(x => x.id !== id);
    localStorage.setItem(this.prefix + col, JSON.stringify(all));
  },
};
const SupabaseAdapter = {
  nome: 'supabase',
  // coluna "chave" de cada coleção (tem índice único no banco)
  KEY: { solicitacoes: 'numero', locacoes: 'contrato' },
  table(col) { return 'frota_' + col; },
  client() { return window.sb || (window.AUTH && window.AUTH.sb) || null; },
  erro(error) {
    const e = new Error(error && error.code === '23505'
      ? 'Já existe um registro com este número/contrato.'
      : (error && error.message) || 'Falha ao acessar o banco de dados.');
    e.code = error && error.code;
    e.original = error;
    return e;
  },
  async list(col) {
    const sb = this.client(), out = [], PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await sb.from(this.table(col)).select('id,dados')
        .order('criado_em', { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE - 1);
      if (error) throw this.erro(error);
      for (const r of data) out.push(Object.assign({}, r.dados, { id: r.id }));
      if (data.length < PAGE) break;
    }
    return out;
  },
  async upsert(col, item) {
    const sb = this.client();
    const key = this.KEY[col];
    const row = { id: item.id, dados: item, atualizado_em: new Date().toISOString() };
    row[key] = item[key] ? String(item[key]).trim() : null;
    const { error } = await sb.from(this.table(col)).upsert(row, { onConflict: 'id' });
    if (error) throw this.erro(error);
    return item;
  },
  async remove(col, id) {
    const { error } = await this.client().from(this.table(col)).delete().eq('id', id);
    if (error) throw this.erro(error);
  },
};
const Perm = {
  modulo: () => (location.hash.slice(1) === 'locacoes' ? 'locacoes' : 'solicitacoes'),
  somenteLeitura(modulo) {
    const A = window.AUTH;
    if (!A || typeof A.canEdit !== 'function') return true;
    return !A.canEdit(modulo || this.modulo());
  },
  podeEditar(modulo) { return !this.somenteLeitura(modulo); },
  bloquear() { toast('Seu acesso é somente para visualização.', 'err'); },
};
const DB = {
  _adapter: null,
  get adapter() {
    return this._adapter || ((window.sb && typeof window.sb.from === 'function') ? SupabaseAdapter : LocalAdapter);
  },
  set adapter(v) { this._adapter = v; },
  state: { solicitacoes: [], locacoes: [] },
  async load() { for (const c of Object.keys(this.state)) this.state[c] = await this.adapter.list(c); },
  get(col, id) { return this.state[col].find(x => x.id === id) || null; },
  async save(col, item) {
    if (Perm.somenteLeitura()) { Perm.bloquear(); throw new Error('Acesso somente para visualização.'); }
    await this.adapter.upsert(col, clone(item));
    const arr = this.state[col];
    const i = arr.findIndex(x => x.id === item.id);
    if (i >= 0) arr[i] = clone(item); else arr.push(clone(item));
    return item;
  },
  async remove(col, id) {
    if (Perm.somenteLeitura()) { Perm.bloquear(); throw new Error('Acesso somente para visualização.'); }
    await this.adapter.remove(col, id);
    this.state[col] = this.state[col].filter(x => x.id !== id);
  },
  nextNumber(col, field, prefix) {
    const year = new Date().getFullYear();
    const re = new RegExp('^' + prefix + '-' + year + '-(\\d+)$');
    const max = this.state[col].reduce((m, x) => { const r = re.exec(x[field] || ''); return r ? Math.max(m, Number(r[1])) : m; }, 0);
    return `${prefix}-${year}-${String(max + 1).padStart(4, '0')}`;
  },
  // Uso único (console): copia para o banco o que estava salvo no navegador (localStorage)
  async importarLocal() {
    if (Perm.somenteLeitura()) throw new Error('Acesso somente para visualização.');
    if (this.adapter !== SupabaseAdapter) throw new Error('Supabase não está ativo.');
    let n = 0;
    for (const c of Object.keys(this.state)) {
      for (const item of await LocalAdapter.list(c)) { await SupabaseAdapter.upsert(c, item); n++; }
    }
    await this.load();
    toast(`${n} registro(s) importado(s) do navegador para o banco.`, 'ok');
    route();
    return n;
  },
};
// Mantém as telas atualizadas quando outra pessoa altera dados (Supabase Realtime)
function iniciarRealtime() {
  const sb = SupabaseAdapter.client();
  if (DB.adapter !== SupabaseAdapter || !sb || typeof sb.channel !== 'function') return;
  let t = null;
  const recarregar = () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      try { await DB.load(); if (!$('.pc-modal-overlay')) route(); } catch (e) { console.error('realtime:', e); }
    }, 500);
  };
  try {
    sb.channel('frota-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'frota_solicitacoes' }, recarregar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'frota_locacoes' }, recarregar)
      .subscribe();
  } catch (e) { console.warn('realtime indisponível:', e); }
}
function toast(msg, type = '') {
  const el = h(`<div class="toast ${type}">${esc(msg)}</div>`);
  $('#toast-root').appendChild(el);
  setTimeout(() => el.remove(), 4500);
}
function injectCompactStyles() {
  if (document.getElementById('compact-modal-style')) return;
  const st = document.createElement('style');
  st.id = 'compact-modal-style';
  st.textContent = `
      /* ===== Popover: fonte e busca ===== */
    .tf-pop, .tf-pop *{font-family:var(--tf-font,inherit)}
    .tf-pop-search{padding:6px 10px;border-bottom:1px solid color-mix(in srgb,var(--tf-fg,#000) 14%,transparent)}
    .tf-pop .tf-pop-search input[type=search]{
      width:100% !important;height:28px !important;min-height:0 !important;box-sizing:border-box !important;
      padding:3px 8px !important;margin:0 !important;font-size:12.5px !important;
      border:1px solid color-mix(in srgb,var(--tf-fg,#000) 25%,transparent) !important;border-radius:6px !important;
      background:transparent !important;color:inherit !important;box-shadow:none !important}
    .tf-pop .tf-pop-search input[type=search]:focus{outline:2px solid #2563eb;outline-offset:0}
    .tf-pop-list label[hidden]{display:none}
    .tf-pop-foot{padding:4px 10px;font-size:10.5px;opacity:.6;border-top:1px solid color-mix(in srgb,var(--tf-fg,#000) 14%,transparent)}
    .tf-pop-head button{font-family:inherit}
    /* ===== Barra de ações compacta (Importar PDFs / Nova locação) ===== */
    .tb-compact{min-height:0 !important;height:auto !important;padding-top:6px !important;padding-bottom:6px !important;margin-top:0 !important;margin-bottom:0 !important}
    .tb-compact.tb-outer{margin-bottom:8px !important}
    /* ===== Tabelas ===== */
    .tf-bar{display:flex;align-items:center;gap:8px;margin:0 0 6px;font-size:12px;min-height:26px}
    .tf-bar > span:first-child{opacity:.7}
    .tf-chip{padding:1px 8px;border-radius:999px;font-size:11px;background:color-mix(in srgb,#2563eb 22%,transparent);color:inherit}
    .tf-wrap{max-height:calc(100vh - 260px);overflow:auto;border-radius:8px}
    table.tf-table,.pc-modal-card table.data-table{width:100%;border-collapse:separate;border-spacing:0;font-size:12.5px;line-height:1.3}
    table.tf-table th,.pc-modal-card table.data-table th{padding:5px 8px !important;font-size:11.5px;font-weight:600;text-align:left;white-space:nowrap;background:color-mix(in srgb,currentColor 8%,var(--tf-bg,transparent));border-bottom:1px solid color-mix(in srgb,currentColor 18%,transparent)}
    table.tf-table th{position:sticky;top:0;z-index:2}
    table.tf-table td,.pc-modal-card table.data-table td{padding:3px 8px !important;white-space:nowrap;vertical-align:middle;border-bottom:1px solid color-mix(in srgb,currentColor 9%,transparent)}
    table.tf-table td.wrap,.pc-modal-card table.data-table td.wrap{white-space:normal;min-width:140px}
    table.tf-table tbody tr:nth-child(even) td,.pc-modal-card table.data-table tbody tr:nth-child(even) td{background:color-mix(in srgb,currentColor 3.5%,transparent)}
    table.tf-table tbody tr:hover td,.pc-modal-card table.data-table tbody tr:hover td{background:color-mix(in srgb,currentColor 9%,transparent)}
    table.tf-table tbody tr.clickable{cursor:pointer}
    table.tf-table .num,.pc-modal-card table.data-table .num{text-align:right;font-variant-numeric:tabular-nums}
    table.tf-table td .sub{font-size:11px;opacity:.65;line-height:1.2}
    table.tf-table .badge,.pc-modal-card .badge{padding:1px 7px;font-size:11px;line-height:1.45}
    table.tf-table .btn-sm,.pc-modal-card table.data-table .btn-sm{padding:2px 8px !important;font-size:11.5px !important;height:24px;min-height:0;line-height:1.1}
    table.tf-table td.actions{width:1%}
    table.tf-table td.actions .btn-row,.pc-modal-card table.data-table td.actions .btn-row{gap:4px;flex-wrap:nowrap}
    table.tf-table .tf-empty{text-align:center;padding:18px 8px !important;opacity:.7}
    .pc-modal-card table.data-table tfoot td{font-weight:600}
    #loc-stats .pc-stat-card{padding:8px 12px}
    #loc-stats .pc-stat-value{font-size:18px}
    #loc-stats .pc-stat-value.sm{font-size:16px}
    #loc-stats .pc-stat-label{font-size:11.5px}
    /* ===== AG Grid: mesmo visual da tabela anterior ===== */
    .tf-grid{width:100%;max-height:none;overflow:hidden;border-radius:8px;font-family:var(--tf-font,inherit);color:var(--tf-fg,inherit)}
    .tf-grid .ag-root-wrapper{border:0 !important;border-radius:8px !important;background:transparent !important;font-family:var(--tf-font,inherit) !important;color:var(--tf-fg,inherit) !important}
    .tf-grid .ag-root,.tf-grid .ag-body,.tf-grid .ag-body-viewport,.tf-grid .ag-center-cols-viewport,.tf-grid .ag-center-cols-container,.tf-grid .ag-body-horizontal-scroll{background:transparent !important}
    .tf-grid .ag-header{background:color-mix(in srgb,currentColor 8%,var(--tf-bg,transparent)) !important;border-bottom:1px solid color-mix(in srgb,currentColor 18%,transparent) !important}
    .tf-grid .ag-header-row{background:transparent !important}
    .tf-grid .ag-header-cell{padding:0 8px !important;font-size:11.5px !important;font-weight:600 !important;white-space:nowrap;background:transparent !important;color:var(--tf-fg,inherit) !important;border:0 !important}
    .tf-grid .ag-header-cell::after,.tf-grid .ag-header-cell-resize{display:none !important}
    .tf-grid .ag-header-cell-comp-wrapper{width:100%}
    .tf-grid .ag-row{background:transparent !important;color:var(--tf-fg,inherit) !important;border:0 !important;border-bottom:1px solid color-mix(in srgb,currentColor 9%,transparent) !important}
    .tf-grid .ag-row-odd{background:color-mix(in srgb,currentColor 3.5%,transparent) !important}
    .tf-grid .ag-row.ag-row-hover{background:color-mix(in srgb,currentColor 9%,transparent) !important}
    .tf-grid .ag-row.clickable{cursor:pointer}
    .tf-grid .ag-cell{display:flex;align-items:center;padding:0 8px !important;font-size:12.5px !important;line-height:1.3 !important;white-space:nowrap;border:0 !important;color:var(--tf-fg,inherit) !important;user-select:text}
    .tf-grid .ag-cell.ag-cell-focus,.tf-grid .ag-cell:focus-within{outline:none !important;border:0 !important}
    .tf-grid .cell-in{width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis}
    .tf-grid .ag-cell.num .cell-in{text-align:right;font-variant-numeric:tabular-nums}
    .tf-grid .sub{font-size:11px;opacity:.65;line-height:1.2}
    .tf-grid .badge{padding:1px 7px;font-size:11px;line-height:1.45}
    .tf-grid .btn-sm{padding:2px 8px !important;font-size:11.5px !important;height:24px;min-height:0;line-height:1.1}
    .tf-grid .ag-cell.actions .btn-row{display:flex;gap:4px;flex-wrap:nowrap}
    .tf-grid .ag-overlay-no-rows-center,.tf-grid .tf-empty{text-align:center;padding:18px 8px;opacity:.7;font-size:12.5px;color:var(--tf-fg,inherit)}
    .tf-grid .ag-overlay-wrapper{background:transparent !important}
    /* ===== Filtro no cabeçalho da coluna ===== */
    .tf-grid .th-in{display:flex;align-items:center;gap:2px;line-height:1;width:100%;height:100%}
    .tf-grid .ag-header-cell.num .th-in{justify-content:flex-end}
    .tf-grid .th-in .th-lbl{cursor:pointer;user-select:none;line-height:1.2}
    .tf-grid .th-in .th-lbl:hover{text-decoration:underline}
    /* Alta especificidade + !important para vencer o estilo global de <button> do app */
    .tf-grid .ag-header-cell .th-in > button.th-fb{
      all:unset !important;
      box-sizing:border-box !important;
      display:inline-flex !important;
      align-items:center !important;
      justify-content:center !important;
      flex:none !important;
      width:18px !important;
      height:18px !important;
      min-width:0 !important;
      min-height:0 !important;
      padding:0 !important;
      margin:0 !important;
      border:0 !important;
      border-radius:4px !important;
      background:transparent !important;
      box-shadow:none !important;
      color:inherit !important;
      font-size:10px !important;
      font-weight:400 !important;
      line-height:1 !important;
      cursor:pointer !important;
      opacity:.55 !important;
      transform:none !important;
    }
    .tf-grid .ag-header-cell .th-in > button.th-fb:hover{
      opacity:1 !important;
      background:color-mix(in srgb,currentColor 15%,transparent) !important;
    }
    .tf-grid .ag-header-cell .th-in > button.th-fb:focus-visible{outline:2px solid #2563eb !important;outline-offset:1px}
    .tf-grid .ag-header-cell .th-in > button.th-fb.on{
      opacity:1 !important;
      background:#2563eb !important;
      color:#fff !important;
    }
    .tf-pop{position:fixed;z-index:10000;width:236px;max-width:94vw;background:var(--tf-bg,#fff);color:var(--tf-fg,inherit);border:1px solid color-mix(in srgb,var(--tf-fg,#000) 22%,transparent);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.35);font-size:12.5px;overflow:hidden}
    .tf-pop-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 10px;border-bottom:1px solid color-mix(in srgb,var(--tf-fg,#000) 14%,transparent)}
    .tf-pop-head button{all:unset;cursor:pointer;font-size:11.5px;color:#60a5fa;padding:1px 4px;border-radius:4px}
    .tf-pop-head button:hover{text-decoration:underline}
    .tf-pop-list{max-height:260px;overflow:auto;padding:4px 0}
    .tf-pop-list label{display:flex;align-items:center;gap:8px;padding:3px 10px;cursor:pointer;line-height:1.25}
    .tf-pop-list label:hover{background:color-mix(in srgb,var(--tf-fg,#000) 9%,transparent)}
    .tf-pop-list input{margin:0;width:14px;height:14px;flex:none}
    .tf-pop-list span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    /* ===== Modais ===== */
    .pc-modal-card{max-height:92vh !important;display:flex;flex-direction:column}
    .pc-modal-card .pc-modal-header{padding:8px 14px !important;min-height:0;flex:none}
    .pc-modal-card .modal-title{font-size:15px !important;margin:0 !important;font-weight:600}
    .pc-modal-card .pc-modal-header .btn-sm{padding:2px 8px !important;font-size:12px !important;line-height:1.2;height:26px;min-height:0}
    .pc-modal-card .pc-modal-content{padding:12px 14px !important;overflow:auto;flex:1;min-height:0}
    .pc-modal-card .modal-footer{padding:8px 14px !important;flex:none}
    .pc-modal-card .btn-row{gap:6px;flex-wrap:wrap}
    .pc-modal-card .btn-sm,.pc-modal-card .modal-footer button{padding:4px 10px !important;font-size:12.5px !important;height:28px;min-height:0;line-height:1.1}
    .pc-modal-card .err-box{padding:6px 10px;font-size:12px;margin:0 0 8px;border-radius:6px}
    .pc-modal-card .form-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px 10px;align-items:end}
    .pc-modal-card .form-grid.full,.pc-modal-card .fld.full,.pc-modal-card div.full{grid-column:1/-1}
    .pc-modal-card .fld{display:flex;flex-direction:column;gap:2px;min-width:0;margin:0}
    .pc-modal-card .fld-label{font-size:11px;line-height:1.2;min-height:0;margin:0;font-weight:600}
    .pc-modal-card .fld input,
    .pc-modal-card .fld select,
    .pc-modal-card .fld textarea{width:100%;height:28px;min-height:28px;padding:3px 7px;font-size:12.5px;line-height:1.2;border-radius:5px;box-sizing:border-box}
    .pc-modal-card .fld textarea{height:auto;min-height:48px;resize:vertical}
    .pc-modal-card .fld-hint{font-size:10.5px;line-height:1.25;margin:0;opacity:.8}
    .pc-modal-card .fld-err{font-size:10.5px;line-height:1.2;margin:0}
    .pc-modal-card .fld-err:empty{display:none}
    .pc-modal-card .calc-out{min-height:28px;padding:3px 7px;font-size:12.5px;display:flex;align-items:center;box-sizing:border-box;border-radius:5px}
    .pc-modal-card .calc-out.big{font-size:15px;min-height:32px}
    .pc-modal-card fieldset.sec{padding:8px 10px 10px;margin:0 0 10px}
    .pc-modal-card fieldset.sec legend{font-size:12.5px;padding:0 6px;font-weight:600}
    .pc-modal-card .pc-stat-card{padding:6px 10px}
    .pc-modal-card .pc-stat-value.sm{font-size:15px}
    .pc-modal-card .pc-stat-label{font-size:11px}
    .pc-modal-card .sub-title{font-size:12.5px;font-weight:600;margin:12px 0 6px}
    .pc-modal-card .sub-title:first-child{margin-top:0}
    .pc-modal-card .kv{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px 16px;margin:0}
    .pc-modal-card .kv > div{display:flex;flex-direction:column;gap:0;min-width:0}
    .pc-modal-card .kv dt{font-size:10.5px;opacity:.7;margin:0}
    .pc-modal-card .kv dd{font-size:12.5px;margin:0;word-break:break-word}
    .pc-modal-card .calc-table{width:100%;border-collapse:collapse;font-size:12.5px}
    .pc-modal-card .calc-table td{padding:3px 8px;vertical-align:top}
    .pc-modal-card .calc-table .d{font-size:11px;opacity:.7;line-height:1.25}
    .pc-modal-card .calc-table tr.group td{padding:8px 8px 2px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.03em;opacity:.8}
    .pc-modal-card .calc-table tr.total td{padding:6px 8px;font-weight:700}
    .pc-modal-card p{margin:0 0 6px}
  `;
  document.head.appendChild(st);
}
function injectModalOverrides() {
  const old = document.getElementById('modal-override-style');
  if (old) old.remove();
  const st = document.createElement('style');
  st.id = 'modal-override-style';
  st.textContent = `
    #modal-root [hidden]{display:none !important}

    /* Casca */
    #modal-root .pc-modal-overlay{padding:8px !important}
    #modal-root .pc-modal-card{padding:0 !important;gap:0 !important;border-radius:10px !important;max-height:94vh !important;display:flex !important;flex-direction:column !important}
    #modal-root .pc-modal-header{padding:6px 12px !important;margin:0 !important;min-height:0 !important;flex:none !important}
    #modal-root .modal-title{font-size:14px !important;line-height:1.2 !important;margin:0 !important}
    #modal-root .pc-modal-header button{width:24px !important;height:24px !important;min-height:0 !important;padding:0 !important;font-size:11px !important}
    #modal-root .pc-modal-content{padding:8px 12px !important;margin:0 !important;flex:1 !important;min-height:0 !important;overflow:auto !important}
    #modal-root .modal-footer{padding:6px 12px !important;margin:0 !important;min-height:0 !important;flex:none !important}

    /* Botões */
    #modal-root .pc-modal-card button:not(.th-fb){height:26px !important;min-height:0 !important;padding:0 10px !important;font-size:12px !important;line-height:1 !important;border-radius:6px !important;white-space:nowrap}
    #modal-root .btn-row{gap:6px !important;flex-wrap:wrap}
    #modal-root form > .btn-row{margin-top:4px !important}

    /* Formulário: grid denso, sem esticar linha por causa de hint */
    #modal-root .form-grid{display:grid !important;grid-template-columns:repeat(auto-fill,minmax(130px,1fr)) !important;gap:4px 8px !important;align-items:start !important;margin:0 !important;padding:0 !important}
    #modal-root .form-grid.full,#modal-root .fld.full,#modal-root div.full{grid-column:1/-1 !important}
    #modal-root .fld{display:flex !important;flex-direction:column !important;gap:1px !important;margin:0 !important;padding:0 !important;min-width:0 !important}
    #modal-root .fld-label{font-size:11px !important;line-height:1.1 !important;margin:0 !important;font-weight:600 !important}
    #modal-root .fld input,#modal-root .fld select{height:26px !important;min-height:0 !important;padding:0 6px !important;font-size:12px !important;border-radius:5px !important;box-sizing:border-box !important;width:100% !important;margin:0 !important}
    #modal-root .fld textarea{height:26px !important;min-height:26px !important;padding:4px 6px !important;font-size:12px !important;border-radius:5px !important;box-sizing:border-box !important;width:100% !important;margin:0 !important;resize:vertical}
    #modal-root .calc-out{height:26px !important;min-height:0 !important;padding:0 6px !important;font-size:12px !important;display:flex !important;align-items:center !important;box-sizing:border-box !important}
    #modal-root .calc-out.big{height:30px !important;font-size:13px !important}

    /* Hint em UMA linha (texto completo no tooltip) e erro só ocupa espaço se existir */
    #modal-root .fld-hint{font-size:10px !important;line-height:1.1 !important;margin:0 !important;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #modal-root .fld-err{font-size:10px !important;line-height:1.1 !important;margin:0 !important}
    #modal-root .fld-err:empty{display:none !important}
    #modal-root .err-box{padding:4px 8px !important;margin:0 0 6px !important;font-size:12px !important}

    /* Títulos e seções */
    #modal-root .sub-title{font-family:inherit !important;font-size:12px !important;font-weight:600 !important;text-transform:none !important;letter-spacing:0 !important;margin:8px 0 3px !important}
    #modal-root .sub-title:first-child{margin-top:0 !important}
    #modal-root fieldset.sec{padding:4px 8px 6px !important;margin:0 0 6px !important;border-radius:8px !important}
    #modal-root fieldset.sec legend{font-family:inherit !important;font-size:11.5px !important;font-weight:700 !important;text-transform:none !important;letter-spacing:0 !important;padding:0 4px !important;line-height:1.1 !important}
    #modal-root .pc-modal-card p{margin:0 0 3px !important;font-size:12px !important}
    #modal-root .empty-state{padding:10px !important}
    #modal-root .empty-state h3{margin:0 0 2px !important;font-size:13px !important}

    /* Cards de valor */
    #modal-root .pc-stat-card{padding:4px 10px !important;border-radius:8px !important}
    #modal-root .pc-stat-value,#modal-root .pc-stat-value.sm{font-size:14px !important;line-height:1.2 !important;margin:0 !important}
    #modal-root .pc-stat-label{font-size:10.5px !important;line-height:1.1 !important;margin:0 !important}

    /* Tabelas */
    #modal-root .table-wrap{margin:0 0 4px !important;padding:0 !important}
    #modal-root table.data-table{margin:0 !important;font-size:12px !important;line-height:1.25 !important}
    #modal-root table.data-table th{padding:3px 8px !important;font-size:11px !important;text-transform:none !important;letter-spacing:0 !important}
    #modal-root table.data-table td{padding:2px 8px !important}
    #modal-root table.data-table .btn-sm{height:22px !important;padding:0 8px !important;font-size:11px !important}
    #modal-root dl.kv{gap:4px 16px !important;margin:0 !important}
    #modal-root dl.kv dt{font-size:10.5px !important;margin:0 !important}
    #modal-root dl.kv dd{font-size:12px !important;margin:0 !important}
    #modal-root .calc-table td{padding:2px 8px !important;font-size:12px !important}
  `;
  document.head.appendChild(st);
}
function injectFinLookStyles() {
  if (document.getElementById('fin-look-style')) return;
  const st = document.createElement('style');
  st.id = 'fin-look-style';
  st.textContent = `
    /* ===== Cards de valores (Locações) ===== */
    #loc-stats{display:flex !important;flex-wrap:wrap;gap:8px;margin:0 0 8px !important}
    #loc-stats .fin-card{display:flex;align-items:baseline;gap:8px;padding:6px 12px;border:1px solid var(--border,#dde2ea);
      border-radius:8px;background:var(--surface,#fff)}
    #loc-stats .fin-card-label{font-size:11px;opacity:.7}
    #loc-stats .fin-card-value{font-size:14px;line-height:1.3}
    
    /* ===== Aviso de entrega em outro município ===== */
    .sol-aviso{grid-column:1/-1;margin:6px 0 0;padding:8px 12px;border-radius:8px;font-size:12px;line-height:1.35;
      border:1px solid #d97706;background:color-mix(in srgb,#d97706 14%,transparent);color:inherit}
    .sol-aviso[hidden]{display:none !important}

    /* ===== Botões da barra de ações (Nova locação, Nova solicitação, Importar PDFs…) ===== */
    #view-locacoes .tb-compact button,
    #view-solicitacoes .tb-compact button,
    #view-locacoes .tb-compact button:hover,
    #view-solicitacoes .tb-compact button:hover{border-color:var(--primary,#14339a)}
    #btn-nova-locacao,#btn-nova-solicitacao{
      border-color:var(--primary,#14339a);background:var(--primary,#14339a);color:#fff}
    #btn-nova-locacao:hover,#btn-nova-solicitacao:hover{filter:brightness(1.12)}

    /* "Limpar filtros" da barra da tabela vira link, como na Financeira */
    .tf-bar button[data-tf-clear]{all:unset;cursor:pointer;font-size:12px;font-weight:600;
      color:var(--primary,#14339a);padding:0 6px;white-space:nowrap}
    .tf-bar button[data-tf-clear]:hover{text-decoration:underline}

    /* ===== Grid: colunas numéricas alinhadas à direita, sem sobrepor a coluna vizinha ===== */
    #view-locacoes .tf-grid .ag-cell,
    #view-solicitacoes .tf-grid .ag-cell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #view-locacoes .tf-grid .ag-cell.num,
    #view-solicitacoes .tf-grid .ag-cell.num{
      display:flex;align-items:center;justify-content:flex-end;text-align:right;
      padding-left:16px !important;padding-right:20px !important;font-variant-numeric:tabular-nums}
    #view-locacoes .tf-grid .ag-header-cell.num,
    #view-solicitacoes .tf-grid .ag-header-cell.num{padding-left:16px !important;padding-right:20px !important}
    #view-locacoes .tf-grid .ag-header-cell.num .th-in,
    #view-solicitacoes .tf-grid .ag-header-cell.num .th-in{justify-content:flex-end;text-align:right}
    
    /* ===== Seções do modal de locação (sanfona) ===== */
    #modal-root .acc-bar{display:flex;justify-content:flex-end;gap:6px;margin:0 0 6px}
    #modal-root details.sec-acc{border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:8px;margin:0 0 6px;overflow:hidden}
    #modal-root details.sec-acc > summary{display:flex;align-items:center;gap:8px;padding:6px 10px;cursor:pointer;list-style:none;
      font-size:12.5px;font-weight:700;user-select:none;background:color-mix(in srgb,currentColor 6%,transparent)}
    #modal-root details.sec-acc > summary::-webkit-details-marker{display:none}
    #modal-root details.sec-acc > summary::before{content:'▸';display:inline-block;font-size:11px;transition:transform .15s}
    #modal-root details.sec-acc[open] > summary::before{transform:rotate(90deg)}
    #modal-root details.sec-acc > summary:hover{background:color-mix(in srgb,currentColor 10%,transparent)}
    #modal-root details.sec-acc > .sec-body{padding:8px 10px 10px}
  `;
  document.head.appendChild(st);
}
const COMPACT_RULES = [
  ['.pc-modal-overlay', 'padding:10px'],
  ['.pc-modal-card', 'padding:0;gap:0;border-radius:12px;max-height:94vh'],
  ['.pc-modal-header', 'padding:6px 12px;margin:0;min-height:0;gap:8px'],
  ['.pc-modal-header .modal-title', 'font-size:14px;line-height:1.2;margin:0;font-weight:600'],
  ['.pc-modal-header button', 'width:24px;height:24px;min-width:0;min-height:0;padding:0;font-size:11px;line-height:1;border-radius:6px'],
  ['.pc-modal-content', 'padding:8px 12px;margin:0'],
  ['.modal-footer', 'padding:6px 12px;margin:0;min-height:0'],
  ['.modal-footer button, .pc-modal-content button', 'height:26px;min-height:0;padding:0 10px;font-size:12px;line-height:1;border-radius:6px'],
  ['.btn-row', 'gap:6px'],
  ['.form-grid', 'gap:6px 10px;margin:0;grid-template-columns:repeat(auto-fill,minmax(140px,1fr))'],
  ['.fld', 'gap:2px;margin:0;padding:0'],
  ['.fld-label', 'font-size:11px;line-height:1.2;margin:0'],
  ['.fld input, .fld select', 'height:28px;min-height:0;padding:2px 8px;font-size:12.5px;line-height:1.2;border-radius:6px;box-sizing:border-box;margin:0'],
  ['.fld textarea', 'min-height:44px;padding:4px 8px;font-size:12.5px;border-radius:6px;margin:0'],
  ['.calc-out', 'height:28px;min-height:0;padding:0 8px;font-size:12.5px;box-sizing:border-box'],
  ['.calc-out.big', 'height:32px;font-size:14px'],
  ['.fld-hint, .fld-err', 'font-size:10.5px;line-height:1.2;margin:0'],
  ['fieldset.sec', 'padding:4px 10px 8px;margin:0 0 8px'],
  ['fieldset.sec legend', 'font-family:inherit;font-size:11.5px;font-weight:700;text-transform:none;letter-spacing:0;padding:0 6px;line-height:1.2'],
  ['.sub-title', 'font-size:12.5px;margin:8px 0 4px'],
  ['.pc-stat-card', 'padding:5px 12px'],
  ['.pc-stat-value', 'font-size:15px;line-height:1.2;margin:0'],
  ['.pc-stat-label', 'font-size:11px;line-height:1.2;margin:0'],
  ['.table-wrap', 'margin:0;padding:0;border-radius:8px'],
  ['table.data-table', 'margin:0;font-size:12px;line-height:1.25;border-spacing:0'],
  ['table.data-table th', 'padding:4px 8px;font-size:11px;text-transform:none;letter-spacing:0;line-height:1.2'],
  ['table.data-table td', 'padding:3px 8px;line-height:1.25'],
  ['table.data-table tfoot td', 'padding:4px 8px;border-bottom:0'],
  ['table.data-table .badge', 'padding:0 7px;font-size:10.5px;line-height:1.5'],
  ['table.data-table .btn-sm', 'height:22px;padding:0 8px;font-size:11px'],
  ['.empty-state', 'padding:12px 10px'],
  ['.empty-state h3', 'margin:0 0 4px;font-size:14px'],
  ['dl.kv', 'gap:4px 16px;margin:0'],
  ['dl.kv dd', 'font-size:12.5px;margin:0'],
  ['dl.kv dt', 'font-size:10.5px;margin:0'],
  ['.calc-table td', 'padding:2px 8px;font-size:12.5px'],
];

function compactModal(root) {
  const S = (el, css) => css.split(';').forEach(p => {
    const i = p.indexOf(':');
    if (i > 0) el.style.setProperty(p.slice(0, i).trim(), p.slice(i + 1).trim(), 'important');
  });

  for (const [sel, css] of COMPACT_RULES) root.querySelectorAll(sel).forEach(el => S(el, css));
  root.querySelectorAll('.pc-modal-card').forEach(card => S(card, 'zoom:.88;max-height:calc(94vh / .88)'));
  root.querySelectorAll('.sub-title, fieldset.sec legend').forEach(el =>
    S(el, 'font-family:inherit;text-transform:none;letter-spacing:0;font-size:12.5px;font-weight:600;margin:8px 0 4px'));
  root.querySelectorAll('.sub-title:first-child').forEach(el => S(el, 'margin-top:0'));
  root.querySelectorAll('textarea').forEach(t => { t.rows = 1; S(t, 'height:30px;min-height:30px;padding:4px 8px'); });
  root.querySelectorAll('.pc-modal-content button, .modal-footer button').forEach(b => {
    if (b.classList.contains('th-fb')) return;
    S(b, 'height:26px;min-height:0;padding:0 10px;font-size:12px;line-height:1;width:auto');
  });
  root.querySelectorAll('.fld-hint').forEach(el => S(el, 'font-size:10px;line-height:1.15;margin:0;opacity:.7'));
  root.querySelectorAll('.pc-modal-content > form > .btn-row, .pc-modal-content > form > div:not(.form-grid):not(.err-box)').forEach(el =>
    S(el, 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 6px;font-size:11px'));
}
function aplicarSomenteLeitura(root) {
  if (!Perm.somenteLeitura()) return;
  $$('input,select,textarea', root).forEach(i => { if (!i.disabled) { i.dataset.ro = '1'; i.disabled = true; } });
  // formulários de adicionar/editar (histórico, ocorrências, desvios) somem junto com o título
  $$('[data-save],[data-save-oc],[data-save-dv]', root).forEach(b => {
    const f = b.closest('form');
    if (f) { const t = f.previousElementSibling; if (t && t.classList.contains('sub-title')) t.hidden = true; f.hidden = true; }
  });
  $$('[data-edit],[data-del],[data-oc-edit],[data-oc-del],[data-dv-edit],[data-dv-del],[data-cancel],[data-cancel-oc],[data-cancel-dv]', root)
    .forEach(b => { b.hidden = true; });
  $$('.modal-footer button', root).forEach(b => {
    if (/^(Salvar|Aplicar|Enviar|Reprovar|Aprovar|Adicionar)/i.test(b.textContent.trim())) b.hidden = true;
  });
}
function watchCompact(ov) {
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; compactModal(ov); aplicarSomenteLeitura(ov); });
  }).observe(ov, { childList: true, subtree: true });
  compactModal(ov);
  aplicarSomenteLeitura(ov);
}
function solidBg(el) {
  while (el) {
    const c = getComputedStyle(el).backgroundColor;
    if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
    el = el.parentElement;
  }
  return '#ffffff';
}
function syncTfVars() {
  const app = $('#app') || document.body, root = document.documentElement;
  root.style.setProperty('--tf-bg', solidBg($('.tf-wrap') || app));
  root.style.setProperty('--tf-fg', getComputedStyle(app).color);
  root.style.setProperty('--tf-font', getComputedStyle(app).fontFamily);
}
const Pop = {
  el: null, key: null,
  close() { if (this.el) { this.el.remove(); this.el = null; this.key = null; } },
  toggle(btn, id, key) { if (this.el && this.key === id + ':' + key) return this.close(); this.open(btn, id, key); },
  open(btn, id, key) {
    this.close();
    const c = TF.ctx[id], col = c && c.cols.find(x => x.key === key);
    if (!col) return;
    const vals = [...new Set(TF.rowsExcept(id, key).map(r => TF.valOf(col, r)))]
      .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    const cur = TF.get(id).filters[key];
    const el = h(`<div class="tf-pop" role="dialog" aria-label="Filtro ${esc(col.label)}">
      <div class="tf-pop-head"><b>${esc(col.label)}</b><span><button type="button" data-all>Todos</button><button type="button" data-none>Nenhum</button></span></div>
      <div class="tf-pop-search"><input type="search" placeholder="Digite para buscar…" aria-label="Buscar valores" autocomplete="off"></div>
      <div class="tf-pop-list">${vals.length ? vals.map(v => `<label><input type="checkbox" value="${esc(v)}" ${(!cur || cur.has(v)) ? 'checked' : ''}><span title="${esc(v)}">${esc(v)}</span></label>`).join('') : '<div style="padding:8px 10px;opacity:.7">Sem valores</div>'}</div>
      <div class="tf-pop-foot">Enter = selecionar só os resultados da busca</div>
    </div>`);
    const boxes = () => $$('.tf-pop-list input[type=checkbox]', el);
    const visBoxes = () => boxes().filter(b => !b.closest('label').hidden);
    const commit = () => {
      const checked = boxes().filter(b => b.checked).map(b => b.value);
      const f = TF.get(id).filters;
      if (checked.length === boxes().length) delete f[key]; else f[key] = new Set(checked);
      c.rerender();
    };
    const q = $('.tf-pop-search input', el);
    q.addEventListener('input', () => {
      const t = norm(q.value);
      $$('.tf-pop-list label', el).forEach(l => { l.hidden = !!t && !norm($('span', l).textContent).includes(t); });
    });
    q.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const vis = visBoxes();
      if (!vis.length) return;
      boxes().forEach(b => { b.checked = false; });
      vis.forEach(b => { b.checked = true; });
      commit();
    });
    el.addEventListener('change', commit);
    $('[data-all]', el).addEventListener('click', () => { visBoxes().forEach(b => b.checked = true); commit(); });
    $('[data-none]', el).addEventListener('click', () => { visBoxes().forEach(b => b.checked = false); commit(); });
    document.body.appendChild(el);
    syncTfVars();
    const r = btn.getBoundingClientRect();
    el.style.left = Math.max(6, Math.min(r.left, window.innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = Math.min(r.bottom + 4, window.innerHeight - el.offsetHeight - 8) + 'px';
    this.el = el; this.key = id + ':' + key;
    q.focus({ preventScroll: true });
  },
};
class TFHeader {
  init(p) {
    const { id, col } = p.column.getColDef().headerComponentParams || p;
    const s = TF.get(id);
    const on = !!s.filters[col.key];
    const so = s.sort && s.sort.key === col.key ? (s.sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
    this.g = h(`<div class="th-in">
      <span class="th-lbl" ${col.nosort ? '' : `data-tf-sort="${col.key}" title="Ordenar"`}>${esc(col.label)}${so}</span>
      ${col.filter === false ? '' : `<button type="button" class="th-fb ${on ? 'on' : ''}" data-tf-filter="${col.key}" aria-label="Filtrar ${esc(col.label)}" title="Filtrar">▾</button>`}
    </div>`);
  }
  getGui() { return this.g; }
  refresh() { return false; }
}
class TFNoRows {
  init() { this.g = h('<div class="tf-empty">Nenhum resultado para os filtros aplicados.</div>'); }
  getGui() { return this.g; }
}
function tfTheme() {
  if (typeof agGrid === 'undefined' || !agGrid.themeQuartz || !agGrid.themeQuartz.withParams) return undefined;
  return agGrid.themeQuartz.withParams({
    fontFamily: 'inherit',
    fontSize: 12.5,
    headerFontSize: 11.5,
    headerFontWeight: 600,
    backgroundColor: 'transparent',
    foregroundColor: 'var(--tf-fg)',
    headerBackgroundColor: 'color-mix(in srgb, currentColor 8%, var(--tf-bg, transparent))',
    headerTextColor: 'var(--tf-fg)',
    oddRowBackgroundColor: 'color-mix(in srgb, currentColor 3.5%, transparent)',
    rowHoverColor: 'color-mix(in srgb, currentColor 9%, transparent)',
    borderColor: 'color-mix(in srgb, currentColor 9%, transparent)',
    rowBorder: { style: 'solid', width: 1, color: 'color-mix(in srgb, currentColor 9%, transparent)' },
    columnBorder: false,
    wrapperBorder: false,
    wrapperBorderRadius: 8,
    cellHorizontalPadding: 8,
    headerHeight: 30,
    rowHeight: 28,
  });
}
const TF = {
  st: {}, ctx: {}, grids: {}, lastMount: 0,
  get(id) { return this.st[id] || (this.st[id] = { filters: {}, sort: null }); },
  setup(id, cfg) { this.ctx[id] = cfg; },
  valOf(col, row) { const v = col.val(row); return (v === '' || v == null) ? '(vazio)' : String(v); },
  passes(id, row, skipKey) {
    const f = this.get(id).filters, cols = this.ctx[id].cols;
    for (const k in f) {
      if (k === skipKey) continue;
      const col = cols.find(c => c.key === k);
      if (col && !f[k].has(this.valOf(col, row))) return false;
    }
    return true;
  },
  rowsExcept(id, skipKey) { return this.ctx[id].rows.filter(r => this.passes(id, r, skipKey)); },
  activeCount(id) { return Object.keys(this.get(id).filters).length; },
  visible(id) {
    const c = this.ctx[id], s = this.get(id).sort;
    const out = this.rowsExcept(id, null);
    const cmp = (g, dir) => (a, b) => {
      const x = g(a), y = g(b), nx = x == null || x === '', ny = y == null || y === '';
      if (nx && ny) return 0; if (nx) return 1; if (ny) return -1;
      const r = (typeof x === 'number' && typeof y === 'number') ? x - y : String(x).localeCompare(String(y), 'pt-BR', { numeric: true });
      return dir === 'desc' ? -r : r;
    };
    const col = s && c.cols.find(x => x.key === s.key);
    if (col) return out.sort(cmp(col.sort || col.val, s.dir));
    return c.defaultSort ? out.sort(c.defaultSort) : out;
  },
  toggleSort(id, key) {
    const s = this.get(id);
    if (!s.sort || s.sort.key !== key) s.sort = { key, dir: 'asc' };
    else if (s.sort.dir === 'asc') s.sort.dir = 'desc';
    else s.sort = null;
    this.ctx[id].rerender();
  },
  bar(id, rows) {
    const c = this.ctx[id], n = this.activeCount(id), total = c.rows.length;
    return `<div class="tf-bar"><span>${rows.length} de ${total} registro${total === 1 ? '' : 's'}</span>
      ${n ? `<span class="tf-chip">${n} filtro${n === 1 ? '' : 's'} ativo${n === 1 ? '' : 's'}</span><button type="button" class="btn-secondary btn-sm" data-tf-clear>Limpar filtros</button>` : ''}</div>`;
  },
  colDefs(id) {
    return this.ctx[id].cols.map(col => ({
      colId: col.key,
      headerName: col.label,
      headerComponent: TFHeader,
      headerComponentParams: { id, col },
      headerClass: col.cls || '',
      cellClass: col.cls || '',
      sortable: false, resizable: false, suppressMovable: true, suppressHeaderMenuButton: true,
      minWidth: Math.max(col.label ? 60 : 56, Math.round((col.label || '').length * 7 + 44)),
      cellRenderer: p => `<div class="cell-in">${p.data ? col.td(p.data) : ''}</div>`,
    }));
  },
  fit(g) {
    if (!g || !g.api) return;
    try {
      g.api.autoSizeAllColumns();
      const cols = g.api.getColumns() || [];
      const total = cols.reduce((a, x) => a + x.getActualWidth(), 0);
      if (g.el.clientWidth > 0 && total < g.el.clientWidth) g.api.sizeColumnsToFit();
    } catch (e) { }
  },
  mount(host, id) {
    if (typeof agGrid === 'undefined') {
      host.innerHTML = `<div class="empty-state"><h3>AG Grid não carregado</h3><p>Inclua o script do ag-grid-community antes do app.js.</p></div>`;
      return;
    }
    const c = this.ctx[id], rows = this.visible(id);
    let g = this.grids[id];
    if (g && !host.contains(g.el)) { try { g.api.destroy(); } catch (e) { /* ignora */ } g = this.grids[id] = null; }

    this.lastMount = Date.now();
    if (!g) {
      host.innerHTML = '<div class="tf-barhost"></div><div class="tf-wrap tf-grid"></div>';
      const el = $('.tf-grid', host);
      const opts = {
        columnDefs: this.colDefs(id),
        rowData: rows,
        getRowId: p => String(this.ctx[id].idOf(p.data)),
        rowHeight: c.rowHeight || 28,
        headerHeight: 30,
        rowClass: c.rowClass || '',
        defaultColDef: { sortable: false, resizable: false, suppressHeaderMenuButton: true },
        suppressCellFocus: true,
        enableCellTextSelection: true,
        suppressMovableColumns: true,
        suppressColumnVirtualisation: true,
        suppressDragLeaveHidesColumns: true,
        animateRows: false,
        noRowsOverlayComponent: TFNoRows,
        onFirstDataRendered: () => this.fit(this.grids[id]),
      };
      const theme = tfTheme();
      if (theme) opts.theme = theme;
      const api = agGrid.createGrid(el, opts);
      g = this.grids[id] = { api, el };
    } else {
      g.api.setGridOption('rowData', rows);
    }
    $('.tf-barhost', host).innerHTML = this.bar(id, rows);
    const alturaGrid = Math.max(
      550,
      Math.min(760, window.innerHeight - 330)
    );
    g.el.style.height = `${alturaGrid}px`;
    g.api.refreshHeader();
    g.api.refreshCells({ force: true });
    requestAnimationFrame(() => this.fit(g));
    syncTfVars();
  },
  bind(host, id) {
    host.addEventListener('click', e => {
      const fb = e.target.closest('[data-tf-filter]');
      if (fb) { e.stopImmediatePropagation(); Pop.toggle(fb, id, fb.dataset.tfFilter); return; }
      const sb = e.target.closest('[data-tf-sort]');
      if (sb) { e.stopImmediatePropagation(); this.toggleSort(id, sb.dataset.tfSort); return; }
      if (e.target.closest('[data-tf-clear]')) {
        e.stopImmediatePropagation(); this.get(id).filters = {}; Pop.close(); this.ctx[id].rerender();
      }
    });
  },
};
const Modal = (() => {
  const stack = [];
  const sync = () => { document.body.style.overflow = stack.length ? 'hidden' : ''; };
  function open({ title, body = '', footer = '', width, canClose, onClose }) {
    const ov = h(`<div class="pc-modal-overlay">
      <div class="pc-modal-card" role="dialog" aria-modal="true" aria-label="${esc(title)}" ${width ? `style="width:min(${width}px,96vw)"` : ''}>
        <div class="pc-modal-header"><h2 class="modal-title">${esc(title)}</h2>
          <button type="button" class="btn-secondary btn-sm" data-modal-close aria-label="Fechar">✕</button></div>
        <div class="pc-modal-content"></div>
        <div class="modal-footer"></div>
      </div></div>`);
    const bodyEl = $('.pc-modal-content', ov), footEl = $('.modal-footer', ov);
    const put = (el, v) => { if (typeof v === 'string') el.innerHTML = v; else if (v) el.appendChild(v); };
    put(bodyEl, body); put(footEl, footer);
    const m = {
      el: ov, body: bodyEl, footer: footEl,
      close(force) {
        if (!force && canClose && !canClose()) return false;
        ov.remove();
        const i = stack.indexOf(m); if (i >= 0) stack.splice(i, 1);
        sync(); if (onClose) onClose();
        return true;
      },
    };
    ov.addEventListener('click', e => { if (e.target.closest('[data-modal-close]')) m.close(); });
    $('#modal-root').appendChild(ov);
    watchCompact(ov);
    stack.push(m); sync();
    return m;
  }
  const closeTop = () => { if (stack.length) stack[stack.length - 1].close(); };
  return { open, closeTop };
})();
function optionsHtml(list, selected, placeholder = 'Selecione…') {
  const opts = list.map(op => {
    const v = typeof op === 'object' ? op.value : op, t = typeof op === 'object' ? op.label : op;
    return `<option value="${esc(v)}" ${String(v) === String(selected ?? '') ? 'selected' : ''}>${esc(t)}</option>`;
  }).join('');
  return (placeholder === false ? '' : `<option value="">${esc(placeholder)}</option>`) + opts;
}
function fld({ label, name, type = 'text', value = '', options, full, hint, required, attrs = '', placeholder, cls = '' }) {
  let control;
  if (options) control = `<select name="${name}" ${attrs}>${optionsHtml(options, value, placeholder)}</select>`;
  else if (type === 'textarea') control = `<textarea name="${name}" rows="2" ${attrs}>${esc(value)}</textarea>`;
  else control = `<input type="${type}" name="${name}" value="${esc(value)}" ${attrs}>`;
  return `<label class="fld ${full ? 'full' : ''} ${cls}" data-field="${name}">
    <span class="fld-label">${esc(label)}${required ? ' <b class="req">*</b>' : ''}</span>${control}
    ${hint ? `<span class="fld-hint" title="${esc(String(hint).replace(/<[^>]+>/g, ''))}">${hint}</span>` : ''}<span class="fld-err"></span></label>`;
}
const outFld = (label, key, extra = '', full = false) =>
  `<div class="fld ${full ? 'full' : ''}"><span class="fld-label">${esc(label)}</span><div class="calc-out ${extra}" data-out="${key}">—</div></div>`;
function collectForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || (el.disabled && !el.dataset.ro)) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'number') out[el.name] = el.value === '' ? null : Number(el.value);
    else out[el.name] = el.value.trim();
  }
  return out;
}
function clearErrors(form) {
  $$('.fld.invalid', form).forEach(f => { f.classList.remove('invalid'); $('.fld-err', f).textContent = ''; });
  const box = $('.err-box', form); if (box) box.hidden = true;
}
function showErrors(form, errors) {
  clearErrors(form);
  let first = null;
  for (const e of errors) {
    const f = $(`[data-field="${e.field}"]`, form);
    if (f) {
      f.classList.add('invalid'); $('.fld-err', f).textContent = e.msg; first = first || f;
      const det = f.closest('details');   // se o campo está numa seção recolhida, abre ela
      if (det) det.open = true;
    }
  }
  const box = $('.err-box', form);
  if (box) { box.hidden = false; box.textContent = `Corrija ${errors.length} ${errors.length === 1 ? 'campo' : 'campos'} antes de continuar.`; }
  if (first) { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); const c = $('input,select,textarea', first); if (c) c.focus({ preventScroll: true }); }
  else if (box) box.scrollIntoView({ block: 'nearest' });
}
function liveClear(form) {
  form.addEventListener('input', e => {
    const f = e.target.closest('.fld.invalid');
    if (f) { f.classList.remove('invalid'); $('.fld-err', f).textContent = ''; }
  });
}
const mkBtn = (label, cls, onClick, type = 'button') => { const b = h(`<button type="${type}" class="${cls}">${esc(label)}</button>`); if (onClick) b.addEventListener('click', onClick); return b; };
function badge(text, kind) { return `<span class="badge b-${kind}">${esc(text)}</span>`; }
const STATUS_LOC_KIND = { 'Aguardando retirada': 'info', 'Em uso': 'ok', 'Devolvido': 'muted', 'Cancelado': 'muted' };
const STATUS_SOL_KIND = { 'Em análise': 'warn', 'Aprovada': 'ok', 'Reprovada': 'danger' };
const MANUT_KIND = { 'Em dia': 'ok', 'Agendada': 'info', 'Realizada': 'muted', 'Atrasada': 'danger' };
function printHtml(title, bodyHtml) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const d = f.contentDocument;
  d.open();
  d.write(`<!doctype html><html lang="pt-br"><head><meta charset="utf-8"><title>${esc(title)}</title>
    <style>body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:40px;line-height:1.55;font-size:14px}
    h1{font-size:20px;text-align:center;margin:0 0 4px}.sub{text-align:center;color:#555;margin-bottom:28px}
    table{width:100%;border-collapse:collapse;margin:16px 0}td{border:1px solid #bbb;padding:7px 10px;vertical-align:top}td.k{width:34%;background:#f2f2f2;font-weight:bold}
    .sign{display:flex;gap:40px;margin-top:70px}.sign div{flex:1;border-top:1px solid #000;padding-top:6px;text-align:center;font-size:12px}</style>
    </head><body>${bodyHtml}</body></html>`);
  d.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); }, 150);
  setTimeout(() => f.remove(), 60000);
}
function newLocacao(p = {}) {
  return Object.assign({
    id: uid(), contrato: '', solicitacaoId: null,
    placa: '', status: 'Aguardando retirada', equipe: '', condutor: '', retiradaReal: '', devolucaoReal: '',
    projeto: '',   // exibido na tela como "Conta Gerencial" (chave mantida por compatibilidade com as demais telas)
    centroCusto: '', estado: '', locadora: '', anoFabricacao: null, categoria: '', modelo: '',
    capacidadeTanque: null, valorDiaria: null,
    diariasContratadas: null,   // quantidade de diárias contratadas (preenchida pelo usuário)
    kmContratado: null, kmSaida: null, kmManutencao: null, dataKmAtual: '', kmAtual: null,
    manutencaoRealizada: 'Não', aplicarCobrancaManutencao: 'Não', proximaRevisao: '', agendamentoManutencao: '',
    inicioContrato: '', dataDevolucaoPrevista: '', vencimento: '',
    valorTotalBoleto: null,   // VALOR TOTAL da fatura/duplicata da locadora (preenchido pela importação de PDF)
    rastreador: { possui: 'Não', identificador: '', fornecedor: '', valor: null, status: '' },
    condutores: [], ocorrencias: [], desvios: [], origem: null,
    criadoEm: new Date().toISOString(),
  }, p);
}
function condutorNaData(l, dateStr) {
  const d = parseDT(dateStr);
  if (d) {
    const hit = (l.condutores || []).find(c => {
      const ini = parseDT(c.inicio), fim = c.fim ? parseDT(c.fim + 'T23:59') : null;
      return ini && d >= ini && (!fim || d <= fim);
    });
    if (hit) return hit.nome;
  }
  return l.condutor || '—';
}

const perfil = () => $('#perfil').value;
let USUARIO_ATUAL = null;   // preenchido no init()
const donoSolicitacao = s => !s.criadoPorId || (!!USUARIO_ATUAL && s.criadoPorId === USUARIO_ATUAL.id);
const locacaoEncerrada = s => {
const l = s.locacaoId && DB.get('locacoes', s.locacaoId);
return !!l && ['Devolvido', 'Cancelado'].includes(l.status);
};
const podeEditarSolicitacao = s => !locacaoEncerrada(s) && Perm.podeEditar('solicitacoes') && donoSolicitacao(s);
const SOL_COLS = [
  { key: 'numero', label: 'Nº', val: s => s.numero, td: s => `<b>${esc(s.numero)}</b>` },
  { key: 'status', label: 'Status', val: s => s.status, td: s => badge(s.status, STATUS_SOL_KIND[s.status] || 'muted') },
  { key: 'equipe', label: 'Equipe', val: s => s.equipe, td: s => esc(s.equipe) || '—' },
  { key: 'projeto', label: 'Conta Gerencial', val: s => s.projeto, td: s => esc(s.projeto) || '—' },
  { key: 'centroCusto', label: 'Centro de custo', val: s => s.centroCusto, td: s => esc(s.centroCusto) || '—' },
  { key: 'condutor', label: 'Condutor', val: s => s.condutor, td: s => esc(s.condutor) },
  { key: 'tipoVeiculo', label: 'Tipo de veículo', val: s => s.tipoVeiculo, td: s => esc(s.tipoVeiculo) },
  { key: 'retirada', label: 'Retirada', val: s => fmtD(s.dtRetirada), sort: s => s.dtRetirada || '',
    td: s => `${esc(fmtDT(s.dtRetirada))}<div class="sub">${esc(s.localRetirada)}</div>` },
  { key: 'devolucao', label: 'Devolução', val: s => fmtD(s.dtDevolucao), sort: s => s.dtDevolucao || '',
    td: s => `${esc(fmtDT(s.dtDevolucao))}<div class="sub">${esc(s.localDevolucao)}</div>` },
  { key: 'pacoteKm', label: 'Pacote KM', cls: 'num', val: s => fmtInt(s.pacoteKm), sort: s => s.pacoteKm, td: s => fmtInt(s.pacoteKm) },
  { key: 'resp', label: 'Responsável pgto.', val: s => s.responsavelPagamento, td: s => esc(s.responsavelPagamento) },
  { key: 'acoes', label: '', cls: 'actions', filter: false, nosort: true, val: () => '',
  td: s => `<div class="btn-row">
    <button type="button" class="btn-secondary btn-sm" data-action="ver">Detalhes</button>
    ${podeEditarSolicitacao(s) ? `<button type="button" class="btn-secondary btn-sm" data-action="editar">Editar</button>` : ''}
    ${s.status === 'Em análise' && perfil() === 'Diretoria' && Perm.podeEditar() ? `
      <button type="button" class="btn-success btn-sm" data-action="aprovar">Aprovar</button>
      <button type="button" class="btn-danger btn-sm" data-action="reprovar">Reprovar</button>` : ''}
    ${s.status === 'Aprovada' && s.locacaoId ? `<button type="button" class="btn-sm" data-action="abrir-loc">Abrir locação</button>` : ''}
  </div>` },
];

