function renderSolicitacoes() {
  const host = $('#sol-table');
  if (!DB.state.solicitacoes.length) {
    host.innerHTML = `<div class="empty-state"><h3>Nenhuma solicitação</h3>
      <p>Use “Solicitar Aluguel de Veículo” para abrir uma nova solicitação e enviá-la para análise da Diretoria.</p></div>`;
    return;
  }
  TF.setup('sol', {
    cols: SOL_COLS, rows: DB.state.solicitacoes, idOf: s => s.id, rerender: renderSolicitacoes,
    rowHeight: 40,
    defaultSort: (a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''),
  });
  TF.mount(host, 'sol');
}
function validateSolicitacao(d, orig) {
  const e = [], add = (f, m) => e.push({ field: f, msg: m });
  const req = [['localRetirada', 'Informe o local de retirada.'], ['dtRetirada', 'Informe data e hora da retirada.'],
    ['localDevolucao', 'Informe o local de devolução.'], ['dtDevolucao', 'Informe data e hora da devolução.'],
    ['tipoVeiculo', 'Selecione o tipo de veículo.'], ['pacoteKm', 'Selecione o pacote de KM.'],
    ['equipe', 'Informe a equipe.'],
    ['projeto', 'Selecione a conta gerencial.'],
    ['centroCusto', 'Selecione o centro de custo.'],
    ['condutor', 'Informe o nome do condutor.'], ['responsavelPagamento', 'Selecione o responsável pelo pagamento.']];
  req.forEach(([f, m]) => { if (d[f] === '' || d[f] == null) add(f, m); });
  const r = parseDT(d.dtRetirada), v = parseDT(d.dtDevolucao);
  if (r && r < parseDT(toDate(new Date())) && !(orig && orig.dtRetirada === d.dtRetirada)) add('dtRetirada', 'A retirada não pode ser em data passada.');
  if (r && v && v <= r) add('dtDevolucao', 'A devolução deve ser posterior à retirada.');
  if (d.tipoVeiculo === CONFIG.GRUPO_ESPECIAL) {
    if (!d.tipoRef) add('tipoRef', 'Informe se a referência é Site, DU ou Número da PO.');
    if (!d.refValor) add('refValor', 'Informe a identificação (Site / DU / PO).');
  }
  if (d.responsavelPagamento === 'Terceiro') {
    if (!d.alinhamentoDesconto) add('alinhamentoDesconto', 'Informe se o desconto foi alinhado.');
    if (d.alinhamentoDesconto === 'Sim') {
      if (!d.quandoDescontar) add('quandoDescontar', 'Descreva quando o desconto será feito.');
      if (!d.dataDesconto) add('dataDesconto', 'Informe a data do desconto.');
    }
  }
  return e;
}
/* ===== Municípios (API de Localidades do IBGE) ===== */
const Municipios = {
  URL: 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome',
  CACHE_KEY: 'municipios-v1',
  lista: null, promessa: null,
  carregar() {
    if (this.lista) return Promise.resolve(this.lista);
    if (this.promessa) return this.promessa;
    // cache local: evita baixar ~5.570 municípios a cada abertura
    try {
      const c = JSON.parse(store.get(this.CACHE_KEY, 'null'));
      if (Array.isArray(c) && c.length > 5000) return Promise.resolve(this.montar(c));
    } catch (e) { /* ignora */ }
    this.promessa = fetch(this.URL)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(data => {
        const rotulos = data.map(m => {
          const uf = m.microrregiao?.mesorregiao?.UF?.sigla || m['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla || '';
          return uf ? `${m.nome} - ${uf}` : m.nome;
        });
        store.set(this.CACHE_KEY, JSON.stringify(rotulos));
        return this.montar(rotulos);
      })
      .catch(err => { console.warn('IBGE municípios:', err); this.promessa = null; return []; });
    return this.promessa;
  },
  montar(rotulos) { return (this.lista = rotulos.map(r => ({ r, n: norm(r) }))); },
  buscar(q, max = 30) {
    const t = norm(q);
    if (!this.lista || t.length < 2) return [];
    const ini = [], meio = [];
    for (const m of this.lista) {
      if (m.n.startsWith(t)) ini.push(m.r);
      else if (m.n.includes(t)) meio.push(m.r);
      if (ini.length >= max) break;
    }
    return ini.concat(meio).slice(0, max);
  },
  // Liga o autocomplete aos campos (texto livre continua permitido, ex.: "Aeroporto de Salvador")
    vincular(form, nomes) {
    this.carregar();
    if (!window.EQUIPES || !EQUIPES.criarCombo) { console.warn('equipes.js precisa carregar antes dos municípios'); return; }
    nomes.forEach(nome => {
      const inp = $(`[name="${nome}"]`, form);
      if (!inp) return;
      inp.setAttribute('autocomplete', 'off');
      inp.placeholder = 'Digite o município… (ex.: Salvador - BA)';
      EQUIPES.criarCombo(inp, async txt => {
        await this.carregar();
        if (norm(txt).length < 2) return { lista: [], aviso: 'Digite ao menos 2 letras do município.' };
        return {
          lista: this.buscar(txt),
          aviso: this.lista && this.lista.length
            ? 'Nenhum município encontrado. Você pode digitar livremente (ex.: Aeroporto de Salvador).'
            : 'Não foi possível carregar os municípios. Digite manualmente.',
        };
      });
    });
  },
};

function openSolicitacaoForm(sol = null) {
  if (Perm.somenteLeitura('solicitacoes')) return Perm.bloquear();
  const editando = !!sol;
  if (editando && !podeEditarSolicitacao(sol)) { toast('Esta solicitação não pode mais ser editada.', 'err'); return; }
  const v = sol || {};
  const CAMPOS_COND = ['tipoRef', 'refValor', 'alinhamentoDesconto', 'quandoDescontar', 'dataDesconto'];
  const form = h(`<form novalidate autocomplete="off" class="sol-form">
    <div class="err-box" hidden></div>
    ${editando ? `<aside class="rule-note"><b>Editando ${esc(sol.numero)}.</b> Ao salvar, a solicitação volta para <b>Em análise</b> e precisa ser aprovada novamente pela Diretoria.${sol.locacaoId ? '<br>A locação vinculada só será atualizada após a nova aprovação.' : ''}${sol.status === 'Reprovada' && sol.motivoReprovacao ? `<br>Motivo da reprovação: ${esc(sol.motivoReprovacao)}` : ''}</aside>` : ''}

    <section class="sol-sec">
      <h3 class="sol-sec-title"><span class="sol-step">1</span>Retirada e devolução</h3>
      <div class="sol-grid">
        ${fld({ label: 'Local de Retirada', name: 'localRetirada', value: v.localRetirada, required: true, cls: 'c6' })}
        ${fld({ label: 'Data e Hora de Retirada', name: 'dtRetirada', type: 'datetime-local', value: v.dtRetirada, required: true, cls: 'c6' })}
        ${fld({ label: 'Local de Devolução', name: 'localDevolucao', value: v.localDevolucao, required: true, cls: 'c6' })}
        ${fld({ label: 'Data e Hora de Devolução', name: 'dtDevolucao', type: 'datetime-local', value: v.dtDevolucao, required: true, cls: 'c6' })}
        <div class="sol-aviso" data-aviso="entrega" role="alert" hidden></div>
      </div>
    </section>

    <section class="sol-sec">
      <h3 class="sol-sec-title"><span class="sol-step">2</span>Veículo</h3>
      <div class="sol-grid">
        ${fld({ label: 'Tipo de Veículo', name: 'tipoVeiculo', value: v.tipoVeiculo, options: CONFIG.TIPOS_VEICULO, required: true, cls: 'c6' })}
        ${fld({ label: 'Pacote de KM', name: 'pacoteKm', value: v.pacoteKm, required: true, cls: 'c6',
          options: CONFIG.PACOTES_KM.map(k => ({ value: k, label: k.toLocaleString('pt-BR') + ' km' })),
          hint: '<span id="km-hint"></span>' })}
        <div class="sol-grid" data-cond="especial" hidden>
          ${fld({ label: 'Referência (Grupo Especial 4x4)', name: 'tipoRef', value: v.tipoRef, options: CONFIG.REFS_ESPECIAL, required: true, cls: 'c6' })}
          ${fld({ label: 'Identificação', name: 'refValor', value: v.refValor, required: true, cls: 'c6' })}
        </div>
      </div>
    </section>

    <section class="sol-sec">
      <h3 class="sol-sec-title"><span class="sol-step">3</span>Alocação de custo</h3>
      <div class="sol-grid">
        ${fld({ label: 'Conta Gerencial', name: 'projeto', value: v.projeto, options: withLegacy(CONFIG.CONTAS_GERENCIAIS, v.projeto), required: true, cls: 'c4' })}
        ${fld({ label: 'Centro de Custo', name: 'centroCusto', value: v.centroCusto, options: withLegacy(CONFIG.CENTROS_CUSTO, v.centroCusto), required: true, cls: 'c4' })}
        ${fld({ label: 'Equipe', name: 'equipe', value: v.equipe, required: true, cls: 'c4' })}
      </div>
    </section>

    <section class="sol-sec">
      <h3 class="sol-sec-title"><span class="sol-step">4</span>Condutor e pagamento</h3>
      <div class="sol-grid">
        ${fld({ label: 'Nome do Condutor', name: 'condutor', value: v.condutor, required: true, cls: 'c6' })}
        ${fld({ label: 'Responsável pelo Pagamento', name: 'responsavelPagamento', value: v.responsavelPagamento, options: CONFIG.RESPONSAVEIS, required: true, cls: 'c6' })}
        <div class="sol-grid" data-cond="alinhamento" hidden>
          ${fld({ label: 'Alinhamento de Desconto', name: 'alinhamentoDesconto', value: v.alinhamentoDesconto, options: ['Sim', 'Não'], required: true, hint: 'Desconto já alinhado com o terceiro?', cls: 'c6' })}
        </div>
        <div class="sol-grid" data-cond="desconto" hidden>
          ${fld({ label: 'Como Descontar', name: 'quandoDescontar', value: v.quandoDescontar, hint: 'Ex.: no fechamento do mês', cls: 'c8' })}
          ${fld({ label: 'Data do Desconto', name: 'dataDesconto', type: 'date', value: v.dataDesconto, cls: 'c4' })}
        </div>
      </div>
    </section>
  </form>`);
  liveClear(form);
  Municipios.vincular(form, ['localRetirada', 'localDevolucao']);

  const setCond = (name, show) => {
    const el = $(`[data-cond="${name}"]`, form);
    el.hidden = !show;
    $$('input,select,textarea', el).forEach(i => { i.disabled = !show; if (!show) i.value = ''; });
  };
  const refLabels = { 'Site': 'Site (código ou nome)', 'DU': 'DU (código)', 'Número da PO': 'Número da PO' };
  const update = () => {
    const d = collectForm(form);
    setCond('especial', d.tipoVeiculo === CONFIG.GRUPO_ESPECIAL);
    setCond('alinhamento', d.responsavelPagamento === 'Terceiro');
    setCond('desconto', (d.responsavelPagamento === 'Terceiro' && d.alinhamentoDesconto === 'Sim') || d.responsavelPagamento === 'Ambos');
    $('[data-field="refValor"] .fld-label', form).firstChild.textContent = refLabels[d.tipoRef] || 'Identificação';
    $('#km-hint', form).textContent = d.tipoVeiculo
      ? `Excedente: ${moneyFromReais(Calc.tarifaKm(d.tipoVeiculo))} por km`
      : 'Escolha o tipo de veículo';
    const ret = norm(d.localRetirada), dev = norm(d.localDevolucao);
    const av = $('[data-aviso="entrega"]', form);
    const diferente = !!ret && !!dev && ret !== dev;
    av.hidden = !diferente;
    if (diferente) av.innerHTML = `⚠ <b>Atenção:</b> o local de devolução (${esc(d.localDevolucao)}) é diferente do local de retirada (${esc(d.localRetirada)}). A entrega do veículo em outro município <b>gerará um valor adicional</b>.`;
  };
  form.addEventListener('change', update);
  update();

  let enviando = false;
  const send = mkBtn(editando ? 'Salvar e reenviar para aprovação' : 'Enviar Para Análise da Diretoria', 'btn-accent', async () => {
    if (enviando) return;
    const d = collectForm(form);
    const errs = validateSolicitacao(d, sol);
    if (errs.length) { showErrors(form, errs); return; }
    if (norm(d.localRetirada) !== norm(d.localDevolucao) &&
      !confirm('A devolução em município diferente da retirada gerará um valor adicional. Deseja continuar?')) return;
    enviando = true; send.disabled = true;

    if (editando) {
      try {
        await DB.load();
        const atual = DB.get('solicitacoes', sol.id);
        if (!atual) throw new Error('Solicitação não encontrada.');
        if (locacaoEncerrada(atual)) throw new Error('A locação desta solicitação já foi encerrada.');
        const versaoAprovada = atual.status === 'Aprovada'
          ? Object.assign({}, atual, { versaoAprovada: null })
          : atual.versaoAprovada || null;
        const base = Object.assign({}, atual);
        CAMPOS_COND.forEach(k => { delete base[k]; });
        await DB.save('solicitacoes', Object.assign(base, d, {
          status: 'Em análise', motivoReprovacao: '', decididaEm: '', editadaEm: new Date().toISOString(), versaoAprovada,
        }));
      } catch (err) {
        toast('Não foi possível salvar: ' + err.message, 'err');
        enviando = false; send.disabled = false;
        return;
      }
      m.close(true); renderSolicitacoes();
      toast(`Solicitação ${sol.numero} atualizada e reenviada para aprovação.`, 'ok');
      return;
    }

    // Nova solicitação: se outra pessoa gravou o mesmo número, recarrega e tenta o próximo
    let s = null;
    for (let tentativa = 0; tentativa < 4 && !s; tentativa++) {
      const novo = Object.assign({
        id: uid(), numero: DB.nextNumber('solicitacoes', 'numero', 'SOL'), status: 'Em análise',
        criadoEm: new Date().toISOString(), locacaoId: null,
        criadoPorId: USUARIO_ATUAL ? USUARIO_ATUAL.id : null, criadoPorNome: nomeDoUsuario(USUARIO_ATUAL),
      }, d);
      try { await DB.save('solicitacoes', novo); s = novo; }
      catch (err) {
        if (err && err.code === '23505' && tentativa < 3) { try { await DB.load(); } catch (e2) { /* ignora */ } continue; }
        toast('Não foi possível salvar: ' + err.message, 'err');
        enviando = false; send.disabled = false;
        return;
      }
    }
    m.close(true); renderSolicitacoes(); toast(`Solicitação ${s.numero} enviada para análise da Diretoria.`, 'ok');
  });

  const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
  footer.append(mkBtn('Cancelar', 'btn-secondary', () => m.close()), send);
  const m = Modal.open({
    title: editando ? `Editar solicitação ${sol.numero}` : 'Solicitar Aluguel de Veículo',
    body: form, footer, width: 760,
    canClose: () => !form.dataset.dirty || confirm('Descartar as alterações desta solicitação?'),
  });
  form.addEventListener('input', () => { form.dataset.dirty = '1'; });
  $('input', form).focus();
}
function kvHtml(pairs) { return `<dl class="kv">${pairs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v === '' || v == null ? '—' : v}</dd></div>`).join('')}</dl>`; }
function solicitacaoPairs(s) {
  return [
    ['Nº', esc(s.numero)], ['Status', badge(s.status, STATUS_SOL_KIND[s.status] || 'muted')],
    ['Local de retirada', esc(s.localRetirada)], ['Data e hora de retirada', esc(fmtDT(s.dtRetirada))],
    ['Local de devolução', esc(s.localDevolucao)], ['Data e hora de devolução', esc(fmtDT(s.dtDevolucao))],
    ['Tipo de veículo', esc(s.tipoVeiculo)], ...(s.tipoVeiculo === CONFIG.GRUPO_ESPECIAL ? [[s.tipoRef || 'Referência', esc(s.refValor)]] : []),
    ['Pacote de KM', fmtKm(s.pacoteKm)], ['Valor por KM excedido', moneyFromReais(Calc.tarifaKm(s.tipoVeiculo))],
    ['Equipe', esc(s.equipe)],
    ['Condutor', esc(s.condutor)], ['Responsável pelo pagamento', esc(s.responsavelPagamento)],
    ['Conta Gerencial', esc(s.projeto)], ['Centro de Custo', esc(s.centroCusto)],
    ...(s.responsavelPagamento === 'Terceiro' ? [['Alinhamento de desconto', esc(s.alinhamentoDesconto)]] : []),
    ...(s.quandoDescontar || s.dataDesconto ? [['Quando descontar', esc(s.quandoDescontar)], ['Data do desconto', esc(fmtD(s.dataDesconto))]] : []),
    ['Solicitada em', esc(fmtDT(s.criadoEm ? toDateTime(new Date(s.criadoEm)) : ''))],
    ...(s.editadaEm ? [['Editada em', esc(fmtDT(toDateTime(new Date(s.editadaEm))))]] : []),
    ...(s.status === 'Reprovada' ? [['Motivo da reprovação', esc(s.motivoReprovacao)]] : []),
    
  ];
}
function openSolicitacaoDetalhe(s) {
  const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
  if (podeEditarSolicitacao(s)) footer.append(mkBtn('Editar', 'btn-secondary', () => { m.close(true); openSolicitacaoForm(s); }));
  footer.append(mkBtn('Fechar', 'btn-secondary', () => m.close()));
  const m = Modal.open({ title: `Solicitação ${s.numero}`, body: kvHtml(solicitacaoPairs(s)), footer, width: 720 });
}
// Leva para a locação somente o que mudou desde a última aprovação
function atualizarLocacaoComSolicitacao(loc, s) {
  const d = clone(loc);
  const antes = s.versaoAprovada || {};
  const mudou = k => String(antes[k] ?? '') !== String(s[k] ?? '');

  if (mudou('equipe')) d.equipe = s.equipe || '';
  if (mudou('condutor')) d.condutor = s.condutor;
  if (mudou('projeto')) d.projeto = s.projeto || '';
  if (mudou('centroCusto')) d.centroCusto = s.centroCusto || '';
  if (mudou('tipoVeiculo')) d.categoria = s.tipoVeiculo;
  if (mudou('pacoteKm')) d.kmContratado = Number(s.pacoteKm);
  if (mudou('dtRetirada')) d.inicioContrato = s.dtRetirada;
  if (mudou('dtDevolucao')) d.dataDevolucaoPrevista = s.dtDevolucao;
  if (mudou('dtRetirada') || mudou('dtDevolucao')) {
    d.diariasContratadas = Math.max(1, ceilDays(parseDT(s.dtRetirada), parseDT(s.dtDevolucao)));
  }
  if (mudou('responsavelPagamento')) {
    d.origem = Object.assign({}, d.origem, { responsavelPagamento: s.responsavelPagamento });
  }

  if (mudou('condutor') || mudou('equipe')) {
    d.condutores = d.condutores || [];
    const ativo = d.condutores.find(c => !c.fim);
    // Antes da retirada, só corrige o registro; depois, mantém o histórico
    if (!d.retiradaReal && ativo) Object.assign(ativo, { nome: d.condutor, equipe: d.equipe });
    else syncCondutores(d, loc);
  }
  return d;
}

async function aprovarSolicitacao(s) {
  if (Perm.somenteLeitura()) return Perm.bloquear();
  const aviso = s.locacaoId ? 'A locação vinculada será atualizada.' : 'Uma locação será criada com status “Aguardando retirada”.';
  if (!confirm(`Aprovar a solicitação ${s.numero}? ${aviso}`)) return;
  // Confere o estado mais recente: outra pessoa pode já ter decidido esta solicitação
  try {
    await DB.load();
    const atual = DB.get('solicitacoes', s.id);
    if (!atual) { toast('Solicitação não encontrada.', 'err'); renderSolicitacoes(); return; }
    if (atual.status !== 'Em análise') { toast(`Esta solicitação já foi ${atual.status.toLowerCase()}.`, 'err'); renderSolicitacoes(); return; }
    s = atual;
  } catch (err) { toast('Não foi possível atualizar os dados: ' + err.message, 'err'); return; }

  const existente = s.locacaoId && DB.get('locacoes', s.locacaoId);
  if (existente && locacaoEncerrada(s)) { toast('A locação vinculada já foi encerrada.', 'err'); return; }

  let final;
  if (existente) {
    final = atualizarLocacaoComSolicitacao(existente, s);
  } else {
    const ini = parseDT(s.dtRetirada), fim = parseDT(s.dtDevolucao);
    final = newLocacao({
      contrato: '',
      solicitacaoId: s.id,
      equipe: s.equipe || '', condutor: s.condutor,
      projeto: s.projeto || '', centroCusto: s.centroCusto || '',
      categoria: s.tipoVeiculo, kmContratado: Number(s.pacoteKm),
      diariasContratadas: (ini && fim && fim > ini) ? Math.max(1, ceilDays(ini, fim)) : null,
      inicioContrato: s.dtRetirada, dataDevolucaoPrevista: s.dtDevolucao,
      condutores: [{ id: uid(), nome: s.condutor, equipe: s.equipe || '', inicio: String(s.dtRetirada).slice(0, 10), fim: '', obs: 'Condutor indicado na solicitação' }],
      origem: { responsavelPagamento: s.responsavelPagamento },
    });
  }

  try {
    await DB.save('locacoes', final);
    await DB.save('solicitacoes', Object.assign({}, s, {
      status: 'Aprovada', locacaoId: final.id, decididaEm: new Date().toISOString(), versaoAprovada: null,
    }));
  } catch (err) { toast('Não foi possível aprovar: ' + err.message, 'err'); return; }
  renderSolicitacoes(); renderLocacoes();
  toast(`Solicitação ${s.numero} aprovada. ${existente ? 'Locação atualizada.' : 'Locação criada — informe o contrato.'}`, 'ok');
}
function reprovarSolicitacao(s) {
  if (Perm.somenteLeitura()) return Perm.bloquear();
  const form = h(`<form novalidate><div class="err-box" hidden></div>${fld({ label: 'Motivo da reprovação', name: 'motivo', type: 'textarea', required: true, full: true })}</form>`);
  liveClear(form);
  const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
  footer.append(mkBtn('Cancelar', 'btn-secondary', () => m.close()), mkBtn('Reprovar', 'btn-danger', async () => {
    const d = collectForm(form);
    if (!d.motivo) { showErrors(form, [{ field: 'motivo', msg: 'Informe o motivo.' }]); return; }
    try { await DB.save('solicitacoes', Object.assign({}, s, { status: 'Reprovada', motivoReprovacao: d.motivo, decididaEm: new Date().toISOString() })); }
    catch (err) { toast('Não foi possível salvar: ' + err.message, 'err'); return; }
    m.close(true); renderSolicitacoes(); toast('Solicitação reprovada.', 'ok');
  }));
  const m = Modal.open({ title: `Reprovar ${s.numero}`, body: form, footer, width: 480 });
}
const LOC_COLS = [
  { key: 'contrato', label: 'Contrato', val: x => x.l.contrato,
    td: x => x.l.contrato ? `<b>${esc(x.l.contrato)}</b>` : badge('Informar contrato', 'warn') },
  { key: 'placa', label: 'Placa', val: x => x.l.placa, td: x => esc(x.l.placa) || '—' },
  { key: 'status', label: 'Status', val: x => x.l.status, td: x => badge(x.l.status, STATUS_LOC_KIND[x.l.status] || 'muted') },
  { key: 'prazo', label: 'Prazo', val: x => x.atraso ? 'Em atraso' : 'No prazo',
    td: x => x.atraso ? badge('Em atraso', 'danger') : '<span class="muted">No prazo</span>' },
  { key: 'equipe', label: 'Equipe', val: x => x.l.equipe, td: x => esc(x.l.equipe) || '—' },
  { key: 'condutor', label: 'Condutor', val: x => x.l.condutor, td: x => esc(x.l.condutor) || '—' },
  { key: 'retirada', label: 'Retirada real', val: x => fmtD(x.l.retiradaReal), sort: x => x.l.retiradaReal || '', td: x => esc(fmtDT(x.l.retiradaReal)) },
  { key: 'devolucao', label: 'Devolução real', val: x => fmtD(x.l.devolucaoReal), sort: x => x.l.devolucaoReal || '', td: x => esc(fmtDT(x.l.devolucaoReal)) },
  { key: 'vencPrevisto', label: 'Vencimento Previsto', val: x => fmtD(x.r.vencimentoPrevisto), sort: x => x.r.vencimentoPrevisto || '', td: x => esc(fmtD(x.r.vencimentoPrevisto)) },
  { key: 'projeto', label: 'Conta Gerencial', val: x => x.l.projeto, td: x => esc(x.l.projeto) || '—' },
  { key: 'centroCusto', label: 'Centro de custo', val: x => x.l.centroCusto, td: x => esc(x.l.centroCusto) || '—' },
  { key: 'estado', label: 'Estado', val: x => x.l.estado, td: x => esc(x.l.estado) || '—' },
  { key: 'locadora', label: 'Locadora', val: x => x.l.locadora, td: x => esc(x.l.locadora) || '—' },
  { key: 'categoria', label: 'Categoria', val: x => x.l.categoria, td: x => esc(x.l.categoria) || '—' },
  { key: 'modelo', label: 'Modelo', val: x => x.l.modelo, td: x => esc(x.l.modelo) || '—' },
  { key: 'km', label: 'KM utilizado / contratado', cls: 'num', filter: false, val: x => x.r.kmUtilizado, sort: x => x.r.kmUtilizado,
    td: x => `${x.r.kmUtilizado == null ? '—' : fmtInt(x.r.kmUtilizado)} / ${fmtInt(x.l.kmContratado)}${x.r.kmExcedente > 0 ? ' ' + badge('+' + fmtInt(x.r.kmExcedente) + ' km', 'warn') : ''}` },
  { key: 'valorTotal', label: 'Valor Total', cls: 'num', filter: false, val: x => x.r.temValorTotal ? x.r.valorTotalGeral : null, sort: x => x.r.temValorTotal ? x.r.valorTotalGeral : null,
    td: x => x.r.temValorTotal ? `<b>${money(x.r.valorTotalGeral)}</b>` : '—' },
  { key: 'previsto', label: 'Valor Total Previsto', cls: 'num', filter: false, val: x => x.r.total, td: x => `<b>${money(x.r.total)}</b>` },
  { key: 'acoes', label: '', cls: 'actions', filter: false, nosort: true, val: () => '',
    td: () => `<div class="btn-row">
      <button type="button" class="btn-secondary btn-sm" data-action="faturas">Faturas</button>
      <button type="button" class="btn-sm" data-action="abrir">Detalhes</button></div>` },
];
function renderLocacoes() {
  const now = new Date();
  const all = DB.state.locacoes.map(l => ({ l, r: Calc.resumo(l, now), atraso: Calc.emAtraso(l, now) }));
  const host = $('#loc-table');
  if (!all.length) {
    $('#loc-stats').innerHTML = '';
    host.innerHTML = `<div class="empty-state"><h3>Nenhuma locação cadastrada</h3>
      <p>As locações são criadas quando a Diretoria aprova uma solicitação, ou você pode cadastrar uma manualmente.</p>
      <div class="btn-row" style="justify-content:center">${Perm.podeEditar() ? `<button type="button" class="btn-accent" data-action="nova">+ Nova locação</button>
      <button type="button" class="btn-secondary" data-action="seed">Carregar dados de exemplo</button>` : ''}</div></div>`;  
    return;
  }
  TF.setup('loc', {
    cols: LOC_COLS, rows: all, idOf: x => x.l.id, rerender: renderLocacoes,
    rowHeight: 28,
    rowClass: 'clickable',
    defaultSort: (a, b) => (b.l.criadoEm || '').localeCompare(a.l.criadoEm || ''),
  });
  const items = TF.visible('loc');
  const ativas = items.filter(({ l }) => l.status !== 'Cancelado');
  const totalPrevisto = ativas.reduce((a, { r }) => a + r.total, 0);
  const comValorTotal = ativas.filter(({ r }) => r.temValorTotal);
  const totalGeral = comValorTotal.reduce((a, { r }) => a + r.valorTotalGeral, 0);
    $('#loc-stats').innerHTML = [
    ['Locações exibidas', items.length],
    ['Em uso', items.filter(({ l }) => l.status === 'Em uso').length],
    ['Em atraso', items.filter(x => x.atraso).length],
    ['Manutenção atrasada', items.filter(({ r, l }) => r.statusManut === 'Atrasada' && l.status === 'Em uso').length],
    ['Valor Total (exibidas)', money(totalGeral)],
    ['Valor Total Previsto (exibidas)', money(totalPrevisto)],
  ].map(([k, v]) => `<div class="fin-card"><span class="fin-card-label">${k}</span><b class="fin-card-value">${v}</b></div>`).join('');
  TF.mount(host, 'loc');
}
function deriveStatus(d) {
  if (d.devolucaoReal && ['Aguardando retirada', 'Em uso'].includes(d.status) && d.retiradaReal) return 'Devolvido';
  if (d.retiradaReal && d.status === 'Aguardando retirada') return 'Em uso';
  return d.status;
}
function validateLocacao(d, others) {
  const e = [], add = (f, m) => e.push({ field: f, msg: m });
  const ativo = d.status === 'Em uso' || d.status === 'Devolvido';
  if (!d.contrato) add('contrato', 'Informe o número do contrato.');
  else if (others.some(o => o.id !== d.id && o.contrato && norm(o.contrato) === norm(d.contrato))) add('contrato', 'Já existe uma locação com este contrato.');
  if (d.placa) { if (!PLACA_RE.test(d.placa)) add('placa', 'Placa inválida (use ABC1234 ou ABC1D23).'); }
  else if (ativo) add('placa', 'Informe a placa do veículo.');
  if (!d.status) add('status', 'Selecione o status.');
  if (!d.condutor) add('condutor', 'Informe o condutor.');
  if (!d.categoria) add('categoria', 'Selecione a categoria.');
  if (d.anoFabricacao != null && (d.anoFabricacao < 1990 || d.anoFabricacao > new Date().getFullYear() + 1)) add('anoFabricacao', 'Ano de fabricação inválido.');
  for (const [f, label] of [['capacidadeTanque', 'A capacidade do tanque'], ['valorDiaria', 'O valor da diária'], ['kmContratado', 'O KM contratado'], ['kmSaida', 'O KM de saída'], ['kmAtual', 'O KM atual'], ['kmManutencao', 'O KM de manutenção'], ['valorTotalBoleto', 'O valor da fatura da locadora']]) {
    if (d[f] != null && d[f] < 0) add(f, `${label} não pode ser negativo.`);
  }
  if (d.diariasContratadas == null || !Number.isInteger(d.diariasContratadas) || d.diariasContratadas < 1) add('diariasContratadas', 'Informe a quantidade de diárias contratadas (número inteiro, mínimo 1).');
  if (ativo && !(d.valorDiaria > 0)) add('valorDiaria', 'Informe o valor da diária (necessário para os cálculos).');
  if (!(d.kmContratado > 0)) add('kmContratado', 'Informe o KM contratado.');
  const ret = parseDT(d.retiradaReal), dev = parseDT(d.devolucaoReal);
  if (d.status === 'Em uso' && !ret) add('retiradaReal', 'Informe a retirada real para um veículo em uso.');
  if (d.status === 'Devolvido' && !dev) add('devolucaoReal', 'Informe a devolução real.');
  if (dev && !ret) add('retiradaReal', 'Informe a retirada real antes de registrar a devolução.');
  if (ret && dev && dev < ret) add('devolucaoReal', 'A devolução real não pode ser anterior à retirada real.');
  if (d.kmAtual != null && d.kmSaida == null) add('kmSaida', 'Informe o KM de saída para calcular o KM utilizado.');
  if (d.kmAtual != null && d.kmSaida != null && d.kmAtual < d.kmSaida) add('kmAtual', 'O KM atual não pode ser menor que o KM de saída.');
  if (d.kmAtual != null && !d.dataKmAtual) add('dataKmAtual', 'Informe a data da leitura do KM atual.');
  return e;
}
function syncCondutores(d, original) {
  const nome = (d.condutor || '').trim();
  if (!nome) return;
  const hoje = toDate(new Date());
  const equipe = (d.equipe || '').trim();
  const ativo = (d.condutores || []).find(c => !c.fim);
  if (ativo && norm(ativo.nome) === norm(nome)) {
    if (!ativo.equipe && equipe) ativo.equipe = equipe;   // condutor atual sem equipe: usa a equipe da locação
    return;
  }
  if (ativo) ativo.fim = hoje;
  const ini = String(d.retiradaReal || d.inicioContrato || hoje).slice(0, 10);
  const jaExiste = (d.condutores || []).some(c => norm(c.nome) === norm(nome) && !c.fim);
  if (!jaExiste) d.condutores.push({ id: uid(), nome, equipe, inicio: original && original.condutor ? hoje : ini, fim: '', obs: '' });
}
function locacaoFormHtml(l) {
  const yr = new Date().getFullYear();
  const vemDaSolicitacao = !!l.solicitacaoId;
  const hintSol = vemDaSolicitacao ? '' : '';
  return `<form novalidate autocomplete="off" class="loc-form">
    <div class="err-box" hidden></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-bottom:10px">
      <div class="pc-stat-card"><div class="pc-stat-value sm" data-out="cardFatura">—</div><div class="pc-stat-label">Valor Total</div></div>
      <div class="pc-stat-card"><div class="pc-stat-value sm" data-out="cardTotal">—</div><div class="pc-stat-label">Valor Total Previsto</div></div>
    </div>

    <div class="acc-bar">
      <button type="button" class="btn-secondary btn-sm" data-acc="open">Expandir tudo</button>
      <button type="button" class="btn-secondary btn-sm" data-acc="close">Recolher tudo</button>
    </div>

    <details class="sec-acc" open>
      <summary>Informações Básicas do Veículo / Condutor</summary>
      <div class="sec-body"><div class="form-grid">
        ${fld({ label: 'Contrato', name: 'contrato', value: l.contrato, required: true })}
        ${fld({ label: 'Placa do Veículo', name: 'placa', value: l.placa, attrs: 'maxlength="8" style="text-transform:uppercase"' })}
        ${fld({ label: 'Status', name: 'status', value: l.status, options: CONFIG.STATUS_LOCACAO, placeholder: false, required: true })}
        ${fld({ label: 'Equipe', name: 'equipe', value: l.equipe, hint: hintSol })}
        ${fld({ label: 'Condutor', name: 'condutor', value: l.condutor, required: true, hint: hintSol })}
        ${fld({ label: 'Conta Gerencial', name: 'projeto', value: l.projeto, options: withLegacy(CONFIG.CONTAS_GERENCIAIS, l.projeto) })}
        ${fld({ label: 'Centro de Custo', name: 'centroCusto', value: l.centroCusto, options: withLegacy(CONFIG.CENTROS_CUSTO, l.centroCusto) })}
        ${fld({ label: 'Estado', name: 'estado', value: l.estado, options: CONFIG.UFS })}
        ${fld({ label: 'Locadora', name: 'locadora', value: l.locadora })}
        ${fld({ label: 'Ano de Fabricação', name: 'anoFabricacao', type: 'number', value: l.anoFabricacao ?? '', attrs: `min="1990" max="${yr + 1}" step="1"` })}
        ${fld({ label: 'Categoria', name: 'categoria', value: l.categoria, options: CONFIG.TIPOS_VEICULO, required: true })}
        ${fld({ label: 'Modelo', name: 'modelo', value: l.modelo })}
        ${fld({ label: 'Capacidade do Tanque (L)', name: 'capacidadeTanque', type: 'number', value: l.capacidadeTanque ?? '', attrs: 'min="0" step="1"' })}
      </div></div>
    </details>

    <details class="sec-acc">
      <summary>Informação do KM</summary>
      <div class="sec-body"><div class="form-grid">
        ${fld({ label: 'KM Contratado', name: 'kmContratado', type: 'number', value: l.kmContratado ?? '', attrs: 'min="0" step="1" list="dl-pacotes"', required: true })}
        <datalist id="dl-pacotes">${CONFIG.PACOTES_KM.map(k => `<option value="${k}">`).join('')}</datalist>
        ${fld({ label: 'KM de Saída', name: 'kmSaida', type: 'number', value: l.kmSaida ?? '', attrs: 'min="0" step="1"' })}
        ${fld({ label: 'KM de Manutenção', name: 'kmManutencao', type: 'number', value: l.kmManutencao ?? '', attrs: 'min="0" step="1"' })}
        ${fld({ label: 'Data KM Atual', name: 'dataKmAtual', type: 'date', value: l.dataKmAtual })}
        ${fld({ label: 'KM Atual', name: 'kmAtual', type: 'number', value: l.kmAtual ?? '', attrs: 'min="0" step="1"' })}
        ${outFld('KM Utilizado', 'kmUtilizado')}
        ${outFld('Valor do Excesso de KM', 'excessoKm')}
      </div></div>
    </details>

    <details class="sec-acc">
      <summary>Informação de Manutenção</summary>
      <div class="sec-body"><div class="form-grid">
        ${outFld('Status de Manutenção', 'statusManut')}
        ${fld({ label: 'Manutenção realizada?', name: 'manutencaoRealizada', value: l.manutencaoRealizada, options: ['Não', 'Sim'], placeholder: false })}
        ${fld({ label: 'Próxima Revisão', name: 'proximaRevisao', type: 'date', value: l.proximaRevisao })}
        ${fld({ label: 'Agendamento de Manutenção', name: 'agendamentoManutencao', type: 'date', value: l.agendamentoManutencao })}
        ${fld({ label: `Cobrar ${CONFIG.PERC_MANUTENCAO}% da diária?`, name: 'aplicarCobrancaManutencao', value: l.aplicarCobrancaManutencao, options: ['Não', 'Sim'], placeholder: false })}
      </div></div>
    </details>

    <details class="sec-acc">
      <summary>Informações da Locação e Valores</summary>
      <div class="sec-body"><div class="form-grid">
        ${fld({ label: 'Quantidade de Diárias Contratadas', name: 'diariasContratadas', type: 'number', value: l.diariasContratadas ?? '', attrs: 'min="1" step="1"', required: true })}
        ${fld({ label: 'Data e Hora de Retirada Real', name: 'retiradaReal', type: 'datetime-local', value: l.retiradaReal })}
        ${fld({ label: 'Data e Hora de Devolução Real', name: 'devolucaoReal', type: 'datetime-local', value: l.devolucaoReal })}
        ${fld({ label: 'Valor da Diária (R$)', name: 'valorDiaria', type: 'number', value: l.valorDiaria ?? '', attrs: 'min="0" step="0.01"' })}
        ${outFld('Devolução Limite', 'prazoFinal')}
        ${outFld('Dias Utilizados', 'diasLocacao')}
        ${outFld('Dias de Atraso', 'diasAtraso')}
        ${outFld('Valor Locação', 'valorLocacao')}
        ${outFld('Rastreador', 'rastreadorValor')}
        ${outFld('Valor Total da Locação', 'totalLocacao')}
        ${outFld('Adicional por Atraso', 'atraso')}
        ${outFld('Seguro de Terceiros RCFA', 'rcfa')}
        ${outFld('Proteção do Carro', 'protecao')}
        ${outFld('Telemetria', 'telemetria')}
        ${outFld(`Taxa de Aluguel (${CONFIG.PERC_TAXA_ALUGUEL}%)`, 'taxaAluguel')}
        ${outFld('Vencimento Previsto', 'vencimentoPrevisto')}
        ${fld({ label: 'Vencimento', name: 'vencimento', type: 'date', value: l.vencimento })}
        ${fld({ label: 'Valor da Fatura da Locadora (R$)', name: 'valorTotalBoleto', type: 'number', value: l.valorTotalBoleto ?? '', attrs: 'min="0" step="0.01"' })}
        ${outFld('Valor Total Previsto', 'valorTotal', 'big', true)}
      </div></div>
    </details>
  </form>`;
}
function openLocacao(loc) {
  const original = loc && DB.get('locacoes', loc.id);
  const draft = loc ? clone(loc) : newLocacao();
  if (!draft.rastreador) draft.rastreador = { possui: 'Não', identificador: '', fornecedor: '', valor: null, status: '' };
  if (draft.diariasContratadas == null) {
    const sug = Calc.diariasContratadas(draft);
    if (sug > 0) draft.diariasContratadas = sug;
  }
  const form = h(locacaoFormHtml(draft));
  liveClear(form);
  form.addEventListener('click', e => {
    const b = e.target.closest('[data-acc]');
    if (!b) return;
    const abrir = b.dataset.acc === 'open';
    $$('details.sec-acc', form).forEach(d => { d.open = abrir; });
  });
  const ctx = { draft, form, original, dirty: false, modal: null };
  ctx.collect = () => {
    const d = collectForm(form);
    d.placa = (d.placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    Object.assign(draft, d);
    return draft;
  };
  ctx.markDirty = () => { ctx.dirty = true; };
    ctx.refresh = () => {
    const d = ctx.collect(), now = new Date(), r = Calc.resumo(d, now);
    const set = (k, v, html) => { const el = $(`[data-out="${k}"]`, form); if (el) { if (html) el.innerHTML = v; else el.textContent = v; } };
    set('kmUtilizado', fmtKm(r.kmUtilizado));
    set('excessoKm', money(r.valorKm));
    $('[data-out="excessoKm"]', form).classList.toggle('warn', r.kmExcedente > 0);
    set('statusManut', badge(r.statusManut, MANUT_KIND[r.statusManut]), true);
    set('prazoFinal', r.prazoFinal ? fmtDT(toDateTime(r.prazoFinal)) : '—');
    set('diasLocacao', r.diasUtilizados ? String(r.diasUtilizados) : '—');
    set('diasAtraso', String(r.diasAtraso));
    $('[data-out="diasAtraso"]', form).classList.toggle('warn', r.diasAtraso > 0);
    set('diariaEco', moneyFromReais(d.valorDiaria));
    set('valorLocacao', money(r.valorLocacao));
    set('rastreadorValor', money(r.rastreador));
    set('totalLocacao', money(r.totalLocacao));
    set('atraso', money(r.valorAtraso));
    $('[data-out="atraso"]', form).classList.toggle('warn', r.diasAtraso > 0);
    set('rcfa', money(r.rcfa));
    set('protecao', money(r.protecao));
    set('telemetria', money(r.telemetria));
    set('taxaAluguel', money(r.taxaAluguel));
    set('vencimentoPrevisto', r.vencimentoPrevisto ? fmtD(r.vencimentoPrevisto) : '—');
    set('valorTotal', money(r.total));
    set('cardFatura', r.temValorTotal ? money(r.valorTotalGeral) : '—');
    set('cardTotal', money(r.total));
  };
  form.addEventListener('input', () => { ctx.markDirty(); ctx.refresh(); });
  form.addEventListener('change', e => {
    if (e.target.name === 'kmAtual' && e.target.value !== '' && !$('[name="dataKmAtual"]', form).value) $('[name="dataKmAtual"]', form).value = toDate(new Date());
    ctx.markDirty();
    ctx.refresh();
  });
  ctx.refresh();
  const subs = [
    ['Ver Cálculo', 'btn-secondary', () => openCalculo(ctx)],
    ['Faturas', 'btn-secondary', () => openFaturas(ctx.collect())],
    ['Histórico de Condutores', 'btn-secondary', () => openHistorico(ctx)],
    ['Rastreador', 'btn-secondary', () => openRastreador(ctx)],
    ['Multas, Avarias e Outros', 'btn-secondary', () => openOcorrencias(ctx)],
    ['Ver Solicitação de Locações', 'btn-secondary', () => {
      const s = draft.solicitacaoId && DB.get('solicitacoes', draft.solicitacaoId);
      if (s) openSolicitacaoDetalhe(s); else toast('Esta locação foi cadastrada manualmente, sem solicitação vinculada.');
    }],
  ];
  const footer = h('<div style="display:flex;flex-wrap:wrap;gap:6px 12px;width:100%;align-items:center;justify-content:space-between"></div>');
  const left = h('<div class="btn-row"></div>'), right = h('<div class="btn-row" style="margin-left:auto"></div>');
  subs.forEach(([t, c, fn]) => left.appendChild(mkBtn(t, c + ' btn-sm', fn)));
  right.append(mkBtn('Cancelar', 'btn-secondary', () => ctx.modal.close()));
  if (Perm.podeEditar()) right.append(mkBtn('Salvar locação', 'btn-accent', () => salvarLocacao(ctx)));
  footer.append(left, right);
  ctx.modal = Modal.open({ title: loc ? `Locação ${ctLabel(draft.contrato)}` : 'Nova locação', body: form, footer, width: 980,
    canClose: () => !ctx.dirty || confirm('Há alterações não salvas. Descartar?') });
}
async function salvarLocacao(ctx) {
  if (Perm.somenteLeitura()) return Perm.bloquear();
  const d = ctx.collect();
  d.status = deriveStatus(d);
  $('[name="status"]', ctx.form).value = d.status;
  // Atualiza a lista do banco antes de validar, para pegar contratos criados por outras pessoas
  try { await DB.load(); } catch (e) { /* segue com os dados em memória */ }
  const errs = validateLocacao(d, DB.state.locacoes);
  if (errs.length) { showErrors(ctx.form, errs); return; }
  syncCondutores(d, ctx.original);
  try { await DB.save('locacoes', d); } catch (err) {
    if (err && err.code === '23505') { showErrors(ctx.form, [{ field: 'contrato', msg: 'Já existe uma locação com este contrato.' }]); return; }
    toast('Não foi possível salvar: ' + err.message, 'err'); return;
  }
  ctx.dirty = false; ctx.modal.close(true);
  renderLocacoes(); toast(`Locação ${d.contrato} salva.`, 'ok');
}
function openCalculo(ctx) {
  const d = ctx.collect(), r = Calc.resumo(d, new Date());
  const row = (label, detail, value, cls = '') => `<tr class="${cls}"><td>${label}${detail ? `<div class="d">${detail}</div>` : ''}</td><td class="v">${value}</td></tr>`;
  const grp = t => `<tr class="group"><td colspan="2">${t}</td></tr>`;
  const html = `<table class="calc-table"><tbody>
    ${grp('Locação')}
    ${row('Valor da locação', `${r.diarias} diária(s) contratada(s) × ${money(r.diaria)}`, money(r.valorLocacao))}
    ${row('Rastreador', d.rastreador.possui === 'Sim' ? esc(d.rastreador.fornecedor || d.rastreador.identificador) : 'Sem rastreador', money(r.rastreador))}
    ${row('Valor total da locação', '', money(r.totalLocacao), 'subtotal')}
    ${grp('Extras e Taxa de Aluguel')}
    ${row('Seguro de terceiros RCFA', `${r.diarias} diária(s) × ${moneyFromReais(CONFIG.EXTRAS_DIARIA.rcfa)}`, money(r.rcfa))}
    ${row('Proteção do Carro', `${r.diarias} diária(s) × ${moneyFromReais(CONFIG.EXTRAS_DIARIA.protecao)}`, money(r.protecao))}
    ${row('Telemetria', `${r.diarias} diária(s) × ${moneyFromReais(CONFIG.EXTRAS_DIARIA.telemetria)}`, money(r.telemetria))}
    ${row(`Taxa de Aluguel (${CONFIG.PERC_TAXA_ALUGUEL}%)`, `${CONFIG.PERC_TAXA_ALUGUEL}% × (locação ${money(r.valorLocacao)} + RCFA + Proteção + Telemetria = ${money(r.baseTaxa)})`, money(r.taxaAluguel))}
    ${row('Total de extras e taxa', '', money(r.extrasTotal), 'subtotal')}
    ${grp('KM excedido')}
    ${row('KM excedido', r.kmUtilizado == null ? 'KM de saída ou KM atual não informado' : `${fmtInt(r.kmUtilizado)} km usados − ${fmtInt(d.kmContratado)} contratados = ${fmtInt(r.kmExcedente)} km × ${money(r.tarifaKm)}`, money(r.valorKm))}
    ${grp('Atraso na devolução')}
    ${row('Adicional por atraso',
      !d.retiradaReal || !r.diarias
        ? 'Informe a retirada real e a quantidade de diárias contratadas'
        : `Retirada real ${esc(fmtDT(d.retiradaReal))} + ${r.diarias} diária(s) = limite ${esc(fmtDT(toDateTime(r.prazoFinal)))} · ${d.devolucaoReal ? 'devolvido em ' + esc(fmtDT(d.devolucaoReal)) : 'ainda não devolvido (considerando agora)'} · ${r.diasUtilizados} dia(s) utilizados → ${r.diasAtraso} dia(s) de atraso × ${money(r.diaria)}${r.atrasoProjetado ? ' (projeção até agora)' : ''}`,
      money(r.valorAtraso))}
    ${grp('Manutenção')}
    ${row(`Manutenção fora do KM (${CONFIG.PERC_MANUTENCAO}% da diária)`,
      r.statusManut === 'Atrasada' ? `Valor possível: ${money(r.manutSugerido)} — ${d.aplicarCobrancaManutencao === 'Sim' ? 'cobrança aplicada' : 'cobrança NÃO aplicada'}` : `Status: ${esc(r.statusManut)} — sem cobrança`, money(r.manutAplicado))}
    ${grp('Multas, avarias e outros')}
    ${row('Multas', '', money(r.oc.Multa))}${row('Avarias', '', money(r.oc.Avaria))}${row('Outros', '', money(r.oc.Outros))}
    ${row('Total de ocorrências', '', money(r.ocorrenciasTotal), 'subtotal')}
    <tr class="total"><td>VALOR TOTAL PREVISTO</td><td class="v">${money(r.total)}</td></tr>
    ${grp('Valor Total (fatura + rastreador + multas)')}
    ${row('Fatura da locadora', r.temFatura ? 'Valor total da fatura/duplicata da locadora' : 'Não informada — importe o PDF da locadora ou digite o valor', r.temFatura ? money(r.valorFatura) : '—')}
    ${row('Rastreador', d.rastreador.possui === 'Sim' ? 'Valor do rastreador no período' : 'Sem rastreador', money(r.rastreador))}
    ${row('Multas', '', money(r.multas))}
    <tr class="total"><td>VALOR TOTAL</td><td class="v">${money(r.valorTotalGeral)}</td></tr>
    ${grp('Informativo (não soma no total)')}
    ${row('Ocorrências enviadas para desconto', '', money(r.enviadoDesconto))}
    ${row('Desvios (exceto cancelados)', '', money(r.desvios))}
    ${row('Vencimento', '', esc(fmtD(d.vencimento)))}
  </tbody></table>`;
  const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
  footer.append(mkBtn('Fechar', 'btn-secondary', () => m.close()));
  const m = Modal.open({ title: `Cálculo — ${ctLabel(d.contrato) === 'sem contrato' ? 'locação' : d.contrato}`, body: html, footer, width: 660 });
}
function coletarFaturas(placa, fallbackLoc) {
  const nP = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const p = nP(placa);
  const salvas = p ? DB.state.locacoes.filter(x => nP(x.placa) === p) : [];
  const locs = fallbackLoc ? salvas.filter(x => x.id !== fallbackLoc.id).concat([fallbackLoc]) : salvas;
  const digs = s => String(s || '').replace(/\D/g, '');
  const rows = [];
  for (const l of locs) {
    const boletosDe = num => (l.boletos || []).filter(b => digs(b.faturaNumero) && digs(b.faturaNumero) === digs(num));
    const fl = l.faturaLocadora;
    if (fl || (l.valorTotalBoleto != null && l.valorTotalBoleto !== '')) {
      rows.push({
        tipo: 'Locação', contrato: l.contrato, numero: fl ? fl.numero : '',
        descricao: fl ? fl.descricao : 'Fatura informada manualmente',
        vencimento: (fl && fl.vencimento) || l.vencimento,
        valor: (fl && fl.valorTotal != null) ? fl.valorTotal : l.valorTotalBoleto,
        boletos: boletosDe(fl && fl.numero),
      });
    }
    for (const o of (l.ocorrencias || [])) {
      if (!o.faturaNumero) continue;
      rows.push({
        tipo: o.tipo || 'Multa', contrato: l.contrato, numero: o.faturaNumero, descricao: o.descricao,
        vencimento: o.vencimentoFatura, valor: o.valor, boletos: boletosDe(o.faturaNumero),
      });
    }
    const r = l.rastreador;
    if (r && r.faturaNumero) {
      rows.push({
        tipo: 'Rastreador', contrato: l.contrato, numero: r.faturaNumero, descricao: r.descricao,
        vencimento: r.vencimento, valor: r.valor, boletos: boletosDe(r.faturaNumero),
      });
    }
  }
  return rows.sort((a, b) => String(b.vencimento || '').localeCompare(String(a.vencimento || '')));
}
function openFaturas(loc) {
  const rows = coletarFaturas(loc.placa, loc);
  const total = rows.reduce((a, r) => a + toCents(r.valor), 0);
  const kind = { 'Locação': 'info', 'Multa': 'warn', 'Avaria': 'danger', 'Outros': 'muted', 'Rastreador': 'ok' };
  const body = rows.length
    ? `<div class="table-wrap plain"><table class="data-table"><thead><tr>
        <th>Tipo</th><th>Fatura</th><th>Contrato</th><th>Descrição</th><th>Vencimento</th><th class="num">Valor</th><th>Boleto</th></tr></thead><tbody>
        ${rows.map(r => `<tr>
          <td>${badge(r.tipo, kind[r.tipo] || 'muted')}</td>
          <td><b>${esc(r.numero) || '—'}</b></td>
          <td>${esc(r.contrato) || '—'}</td>
          <td class="wrap">${esc(r.descricao) || '—'}</td>
          <td>${esc(fmtD(r.vencimento))}</td>
          <td class="num"><b>${r.valor == null || r.valor === '' ? '—' : moneyFromReais(r.valor)}</b></td>
          <td class="wrap" style="font-size:11px;line-height:1.25;max-width:260px;word-break:break-all">${r.boletos.length
            ? r.boletos.map(b => esc([b.vencimento ? 'venc. ' + fmtD(b.vencimento) : '', b.linhaDigitavel].filter(Boolean).join(' · ') || 'anexado')).join('<br>')
            : '—'}</td>
        </tr>`).join('')}
        </tbody><tfoot><tr><td colspan="5">Total (${rows.length} fatura${rows.length === 1 ? '' : 's'})</td><td class="num">${money(total)}</td><td></td></tr></tfoot></table></div>`
    : `<div class="empty-state"><h3>Nenhuma fatura para esta placa</h3>
        <p>Use “Importar PDFs” para trazer as faturas da locadora, ou informe o valor da fatura na locação.</p></div>`;
  const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
  footer.append(mkBtn('Fechar', 'btn-secondary', () => m.close()));
  const m = Modal.open({ title: `Faturas — ${loc.placa || ctLabel(loc.contrato)}`, body, footer, width: 860 });
}
function openHistorico(ctx) {
  const d = ctx.draft;
  if (!Array.isArray(d.condutores)) d.condutores = [];
  let editId = null;
  const body = h('<div></div>');
  const normalizar = () => {
    const abertos = d.condutores.filter(c => !c.fim).sort((a, b) => (a.inicio || '').localeCompare(b.inicio || ''));
    for (let i = 0; i < abertos.length - 1; i++) abertos[i].fim = abertos[i + 1].inicio || abertos[i].inicio || '';
    const atual = abertos[abertos.length - 1];
    if (atual) {
      d.condutor = atual.nome;
      const inp = $('[name="condutor"]', ctx.form);
      if (inp) inp.value = atual.nome;
      if (atual.equipe) {
        d.equipe = atual.equipe;
        const inpEq = $('[name="equipe"]', ctx.form);
        if (inpEq) inpEq.value = atual.equipe;
      }
    }
  };
  const paint = () => {
    const list = [...d.condutores].sort((a, b) => (b.inicio || '').localeCompare(a.inicio || ''));
    const ed = editId ? (d.condutores.find(c => c.id === editId) || {}) : {};
    body.innerHTML = `
      <div class="sub-title">Condutores</div>
      ${list.length ? `<div class="table-wrap plain"><table class="data-table"><thead><tr><th>Condutor</th><th>Equipe</th><th>Início</th><th>Fim</th><th>Observação</th><th></th></tr></thead><tbody>
        ${list.map(c => `<tr><td><b>${esc(c.nome)}</b> ${c.fim ? '' : badge('Atual', 'ok')}</td><td>${esc(c.equipe) || '—'}</td><td>${esc(fmtD(c.inicio))}</td><td>${esc(fmtD(c.fim))}</td>
          <td class="wrap">${esc(c.obs) || '—'}</td>
          <td class="actions"><div class="btn-row">
            <button type="button" class="btn-secondary btn-sm" data-edit="${c.id}">Editar</button>
            <button type="button" class="btn-danger btn-sm" data-del="${c.id}">Remover</button>
          </div></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Nenhum condutor registrado.</p>'}
      <div class="sub-title">${editId ? 'Editar condutor' : 'Adicionar condutor'}</div>
      <form novalidate><div class="err-box" hidden></div><div class="form-grid">
        ${fld({ label: 'Nome do condutor', name: 'nome', value: ed.nome || '', required: true })}
        ${fld({ label: 'Equipe', name: 'equipe', value: editId ? (ed.equipe || '') : (d.equipe || '') })}
        ${fld({ label: 'Início', name: 'inicio', type: 'date', value: ed.inicio || '', required: true })}
        ${fld({ label: 'Fim', name: 'fim', type: 'date', value: ed.fim || '' })}
        ${fld({ label: 'Observação', name: 'obs', value: ed.obs || '', full: true })}
      </div><div class="btn-row" style="margin-top:8px">
        <button type="button" class="btn-accent btn-sm" data-save>${editId ? 'Salvar alterações' : 'Adicionar'}</button>
        ${editId ? '<button type="button" class="btn-secondary btn-sm" data-cancel>Cancelar edição</button>' : ''}
      </div></form>`;
    liveClear($('form', body));
  };
  body.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.edit) {
      editId = t.dataset.edit; paint();
      const f = $('form', body); if (f) { f.scrollIntoView({ block: 'center', behavior: 'smooth' }); const i = $('input', f); if (i) i.focus({ preventScroll: true }); }
      return;
    }
    if (t.dataset.cancel !== undefined) { editId = null; paint(); return; }
    if (t.dataset.del) {
      if (confirm('Remover este registro do histórico?')) {
        d.condutores = d.condutores.filter(c => c.id !== t.dataset.del);
        if (editId === t.dataset.del) editId = null;
        normalizar(); ctx.markDirty(); paint();
      }
      return;
    }
    if (t.dataset.save !== undefined) {
      const form = $('form', body), v = collectForm(form), errs = [];
      if (!v.nome) errs.push({ field: 'nome', msg: 'Informe o nome.' });
      if (!v.inicio) errs.push({ field: 'inicio', msg: 'Informe o início.' });
      if (v.inicio && v.fim && v.fim < v.inicio) errs.push({ field: 'fim', msg: 'O fim não pode ser anterior ao início.' });
      if (errs.length) { showErrors(form, errs); return; }
      if (editId) {
        const c = d.condutores.find(x => x.id === editId);
        if (c) Object.assign(c, { nome: v.nome, equipe: (v.equipe || '').trim(), inicio: v.inicio, fim: v.fim || '', obs: v.obs || '' });
      } else {
        d.condutores.push({ id: uid(), nome: v.nome, equipe: (v.equipe || '').trim(), inicio: v.inicio, fim: v.fim || '', obs: v.obs || '' });
      }
      editId = null;
      normalizar();
      ctx.markDirty(); paint();
    }
  });

  paint();
  const footer = h('<div style="width:100%"><div class="fld-hint" style="margin-bottom:6px;font-size:11px;opacity:.8">As alterações são gravadas ao salvar a locação. Ao adicionar um condutor sem data de fim, o condutor anterior é encerrado na data de início do novo e o novo passa a ser o condutor atual.</div><div class="btn-row" style="justify-content:flex-end"></div></div>');
  $('.btn-row', footer).append(mkBtn('Fechar', 'btn-secondary', () => m.close()));
  const m = Modal.open({ title: `Histórico de Condutores — ${ctLabel(d.contrato)}`, body, footer, width: 780 });
}
function openRastreador(ctx) {
  const r = Object.assign({ possui: 'Não', identificador: '', fornecedor: '', valor: null, status: '' }, ctx.draft.rastreador);
  const form = h(`<form novalidate><div class="err-box" hidden></div><div class="form-grid">
    ${fld({ label: 'Possui rastreador?', name: 'possui', value: r.possui, options: ['Sim', 'Não'], placeholder: false })}
    <div class="form-grid full" data-cond="rast">
      ${fld({ label: 'Identificador (ID / IMEI)', name: 'identificador', value: r.identificador, required: true })}
      ${fld({ label: 'Fornecedor', name: 'fornecedor', value: r.fornecedor })}
      ${fld({ label: 'Status', name: 'status', value: r.status, options: CONFIG.STATUS_RASTREADOR })}
      ${fld({ label: 'Valor do rastreador no período (R$)', name: 'valor', type: 'number', value: r.valor ?? '', attrs: 'min="0" step="0.01"', required: true, hint: 'Somado ao “Valor total da locação” e ao card “Valor Total”.' })}
    </div></div></form>`);
  liveClear(form);
  const upd = () => { const on = $('[name="possui"]', form).value === 'Sim'; const c = $('[data-cond="rast"]', form); c.hidden = !on; $$('input,select', c).forEach(i => i.disabled = !on); };
  form.addEventListener('change', upd); upd();
  const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
  footer.append(mkBtn('Cancelar', 'btn-secondary', () => m.close()), mkBtn('Aplicar', 'btn-accent', () => {
    const v = collectForm(form), errs = [];
    if (v.possui === 'Sim') {
      if (!v.identificador) errs.push({ field: 'identificador', msg: 'Informe o identificador.' });
      if (v.valor == null || v.valor < 0) errs.push({ field: 'valor', msg: 'Informe um valor válido (pode ser 0,00).' });
    }
    if (errs.length) { showErrors(form, errs); return; }
    ctx.draft.rastreador = v.possui === 'Sim'
      ? { possui: 'Sim', identificador: v.identificador, fornecedor: v.fornecedor || '', valor: v.valor, status: v.status || '' }
      : { possui: 'Não', identificador: '', fornecedor: '', valor: null, status: '' };
    ctx.markDirty(); ctx.refresh(); m.close(true);
  }));
  const m = Modal.open({ title: 'Rastreador', body: form, footer, width: 520 });
}
function openOcorrencias(ctx) {
  const d = ctx.draft;
  let editOc = null, editDv = null;
  const body = h('<div></div>');
  const ocForm = o => `<form novalidate data-form="oc"><div class="err-box" hidden></div><div class="form-grid">
    ${fld({ label: 'Placa', name: 'placa', value: o.placa || d.placa, attrs: 'maxlength="8" style="text-transform:uppercase"' })}
    ${fld({ label: 'Tipo', name: 'tipo', value: o.tipo, options: CONFIG.TIPOS_OCORRENCIA, required: true })}
    ${fld({ label: 'Data da Infração', name: 'dataInfracao', type: 'date', value: o.dataInfracao, required: true })}
    ${fld({ label: 'Hora da Infração', name: 'horaInfracao', type: 'time', value: o.horaInfracao })}
    ${fld({ label: 'Auto da Infração', name: 'auto', value: o.auto })}
    ${fld({ label: 'Código da Infração', name: 'codigo', value: o.codigo })}
    ${fld({ label: 'Valor da Infração (R$)', name: 'valor', type: 'number', value: o.valor ?? '', attrs: 'min="0" step="0.01"', required: true })}
    ${fld({ label: 'Identificação da Multa', name: 'identificacao', value: o.identificacao || 'Pendente', options: CONFIG.IDENTIFICACOES, placeholder: false })}
    ${fld({ label: 'Envio para Descontos', name: 'envioDesconto', value: o.envioDesconto || 'Não', options: ['Não', 'Sim'], placeholder: false, hint: 'Só pode ser “Sim” com o condutor identificado.' })}
    ${fld({ label: 'Descrição', name: 'descricao', type: 'textarea', value: o.descricao, full: true, required: true })}
  </div><div class="btn-row" style="margin-top:8px">
    <button type="button" class="btn-accent btn-sm" data-save-oc>${o.id ? 'Salvar alterações' : 'Adicionar'}</button>
    ${o.id ? '<button type="button" class="btn-secondary btn-sm" data-cancel-oc>Cancelar edição</button>' : ''}</div></form>`;
  const dvForm = v => `<form novalidate data-form="dv"><div class="err-box" hidden></div><div class="form-grid">
    ${fld({ label: 'Emissão', name: 'emissao', type: 'date', value: v.emissao, required: true })}
    ${fld({ label: 'Vencimento', name: 'vencimento', type: 'date', value: v.vencimento, required: true })}
    ${fld({ label: 'Valor do Desvio (R$)', name: 'valor', type: 'number', value: v.valor ?? '', attrs: 'min="0" step="0.01"', required: true })}
    ${fld({ label: 'Status', name: 'status', value: v.status || 'Em aberto', options: CONFIG.STATUS_DESVIO, placeholder: false })}
    ${fld({ label: 'Descrição', name: 'descricao', value: v.descricao, full: true, required: true })}
  </div><div class="btn-row" style="margin-top:8px">
    <button type="button" class="btn-accent btn-sm" data-save-dv>${v.id ? 'Salvar alterações' : 'Adicionar'}</button>
    ${v.id ? '<button type="button" class="btn-secondary btn-sm" data-cancel-dv>Cancelar edição</button>' : ''}</div></form>`;
  const paint = () => {
    const r = Calc.resumo(d);
    const ocs = [...d.ocorrencias].sort((a, b) => (b.dataInfracao || '').localeCompare(a.dataInfracao || ''));
    const dvs = [...d.desvios].sort((a, b) => (b.emissao || '').localeCompare(a.emissao || ''));
    body.innerHTML = `
      <div class="sub-title">Multas, Avarias e Outros</div>
      ${ocs.length ? `<div class="table-wrap plain"><table class="data-table"><thead><tr>
        <th>Placa</th><th>Data</th><th>Hora</th><th>Auto</th><th>Descrição</th><th class="num">Valor</th><th>Tipo</th><th>Código</th><th>Identificação</th><th>Desconto</th><th></th></tr></thead><tbody>
        ${ocs.map(o => `<tr><td>${esc(o.placa) || '—'}</td><td>${esc(fmtD(o.dataInfracao))}</td><td>${esc(o.horaInfracao) || '—'}</td><td>${esc(o.auto) || '—'}</td>
          <td class="wrap">${esc(o.descricao)}</td><td class="num"><b>${moneyFromReais(o.valor)}</b></td><td>${badge(o.tipo, o.tipo === 'Multa' ? 'warn' : o.tipo === 'Avaria' ? 'danger' : 'muted')}</td>
          <td>${esc(o.codigo) || '—'}</td><td>${esc(o.identificacao)}</td><td>${o.envioDesconto === 'Sim' ? badge('Enviado', 'ok') : badge('Não', 'muted')}</td>
          <td class="actions"><div class="btn-row">
            <button type="button" class="btn-secondary btn-sm" data-oc-ver="${o.id}">Ver Multa</button>
            <button type="button" class="btn-secondary btn-sm" data-oc-termo="${o.id}">Termo de Ciência</button>
            <button type="button" class="btn-secondary btn-sm" data-oc-edit="${o.id}">Editar</button>
            <button type="button" class="btn-danger btn-sm" data-oc-del="${o.id}">Excluir</button></div></td></tr>`).join('')}
        </tbody><tfoot><tr><td colspan="5">Total (multas ${money(r.oc.Multa)} · avarias ${money(r.oc.Avaria)} · outros ${money(r.oc.Outros)})</td><td class="num">${money(r.ocorrenciasTotal)}</td><td colspan="5"></td></tr></tfoot></table></div>`
        : '<p class="muted">Nenhuma multa, avaria ou outro registro.</p>'}
      <div class="sub-title">${editOc ? 'Editar registro' : 'Novo registro'}</div>${ocForm(editOc || {})}
      <div class="sub-title">Desvios</div>
      ${dvs.length ? `<div class="table-wrap plain"><table class="data-table"><thead><tr><th>Emissão</th><th>Vencimento</th><th class="num">Valor</th><th>Descrição</th><th>Status</th><th></th></tr></thead><tbody>
        ${dvs.map(v => `<tr><td>${esc(fmtD(v.emissao))}</td><td>${esc(fmtD(v.vencimento))}</td><td class="num"><b>${moneyFromReais(v.valor)}</b></td><td class="wrap">${esc(v.descricao)}</td>
          <td>${badge(v.status, v.status === 'Pago' ? 'ok' : v.status === 'Cancelado' ? 'muted' : 'warn')}</td>
          <td class="actions"><div class="btn-row"><button type="button" class="btn-secondary btn-sm" data-dv-edit="${v.id}">Editar</button>
            <button type="button" class="btn-danger btn-sm" data-dv-del="${v.id}">Excluir</button></div></td></tr>`).join('')}
        </tbody><tfoot><tr><td colspan="2">Total (exceto cancelados)</td><td class="num">${money(r.desvios)}</td><td colspan="3"></td></tr></tfoot></table></div>` : '<p class="muted">Nenhum desvio registrado.</p>'}
      <div class="sub-title">${editDv ? 'Editar desvio' : 'Novo desvio'}</div>${dvForm(editDv || {})}`;
    $$('form', body).forEach(liveClear);
  };
  const validateOc = v => {
    const e = [], add = (f, m) => e.push({ field: f, msg: m });
    v.placa = (v.placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!v.tipo) add('tipo', 'Selecione o tipo.');
    if (!v.dataInfracao) add('dataInfracao', 'Informe a data.');
    if (!v.descricao) add('descricao', 'Informe a descrição.');
    if (v.valor == null || !(v.valor > 0)) add('valor', 'Informe um valor maior que zero.');
    if (v.placa && !PLACA_RE.test(v.placa)) add('placa', 'Placa inválida.');
    if (v.tipo === 'Multa') {
      if (!v.horaInfracao) add('horaInfracao', 'Informe a hora da infração.');
      if (!v.auto) add('auto', 'Informe o auto de infração.');
      if (!v.codigo) add('codigo', 'Informe o código da infração.');
    }
    if (v.envioDesconto === 'Sim' && v.identificacao !== 'Condutor identificado') add('envioDesconto', 'Identifique o condutor antes de enviar para desconto.');
    return e;
  };
  const foraDoPeriodo = v => {
    const dt = parseDT(v.dataInfracao + 'T' + (v.horaInfracao || '00:00'));
    const ini = parseDT(d.retiradaReal), fim = parseDT(d.devolucaoReal) || new Date(Date.now() + DAY);
    return !!(dt && ini && (dt < parseDT(String(d.retiradaReal).slice(0, 10)) || dt > fim));
  };
  body.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    const ds = t.dataset;
    if (ds.ocEdit) { editOc = d.ocorrencias.find(o => o.id === ds.ocEdit); paint(); return; }
    if (ds.cancelOc !== undefined) { editOc = null; paint(); return; }
    if (ds.ocDel) { if (confirm('Excluir este registro?')) { d.ocorrencias = d.ocorrencias.filter(o => o.id !== ds.ocDel); ctx.markDirty(); ctx.refresh(); paint(); } return; }
    if (ds.ocVer) { openVerMulta(ctx, d.ocorrencias.find(o => o.id === ds.ocVer)); return; }
    if (ds.ocTermo) { imprimirTermo(d, d.ocorrencias.find(o => o.id === ds.ocTermo)); return; }
    if (ds.saveOc !== undefined) {
      const form = $('[data-form="oc"]', body), v = collectForm(form), errs = validateOc(v);
      if (errs.length) { showErrors(form, errs); return; }
      if (v.tipo === 'Multa' && foraDoPeriodo(v) && !confirm('A infração está fora do período da locação (retirada real → devolução). Registrar mesmo assim?')) return;
      if (editOc) Object.assign(editOc, v); else d.ocorrencias.push(Object.assign({ id: uid() }, v));
      editOc = null; ctx.markDirty(); ctx.refresh(); paint(); return;
    }
    if (ds.dvEdit) { editDv = d.desvios.find(x => x.id === ds.dvEdit); paint(); return; }
    if (ds.cancelDv !== undefined) { editDv = null; paint(); return; }
    if (ds.dvDel) { if (confirm('Excluir este desvio?')) { d.desvios = d.desvios.filter(x => x.id !== ds.dvDel); ctx.markDirty(); paint(); } return; }
    if (ds.saveDv !== undefined) {
      const form = $('[data-form="dv"]', body), v = collectForm(form), errs = [];
      if (!v.emissao) errs.push({ field: 'emissao', msg: 'Informe a emissão.' });
      if (!v.vencimento) errs.push({ field: 'vencimento', msg: 'Informe o vencimento.' });
      if (v.emissao && v.vencimento && v.vencimento < v.emissao) errs.push({ field: 'vencimento', msg: 'O vencimento não pode ser anterior à emissão.' });
      if (v.valor == null || !(v.valor > 0)) errs.push({ field: 'valor', msg: 'Informe um valor maior que zero.' });
      if (!v.descricao) errs.push({ field: 'descricao', msg: 'Informe a descrição.' });
      if (errs.length) { showErrors(form, errs); return; }
      if (editDv) Object.assign(editDv, v); else d.desvios.push(Object.assign({ id: uid() }, v));
      editDv = null; ctx.markDirty(); paint();
    }
  });
  paint();
  const footer = h('<div style="width:100%"><div class="fld-hint" style="margin-bottom:6px;font-size:11px;opacity:.8">As alterações são gravadas ao salvar a locação. Desvios não entram no valor total.</div><div class="btn-row" style="justify-content:flex-end"></div></div>');
  $('.btn-row', footer).append(mkBtn('Fechar', 'btn-secondary', () => m.close()));
  const m = Modal.open({ title: `Multas, Avarias e Outros — ${ctLabel(d.contrato)}`, body, footer, width: 960 });
}
function openVerMulta(ctx, o) {
  if (!o) return;
  const d = ctx.draft;
  const dtStr = o.dataInfracao ? o.dataInfracao + 'T' + (o.horaInfracao || '00:00') : '';
  const body = kvHtml([
    ['Tipo', badge(o.tipo, o.tipo === 'Multa' ? 'warn' : o.tipo === 'Avaria' ? 'danger' : 'muted')], ['Valor', `<b>${moneyFromReais(o.valor)}</b>`],
    ['Placa', esc(o.placa)], ['Contrato', esc(d.contrato)],
    ['Data da infração', esc(fmtD(o.dataInfracao))], ['Hora da infração', esc(o.horaInfracao)],
    ['Auto da infração', esc(o.auto)], ['Código da infração', esc(o.codigo)],
    ['Local da infração', esc(o.localInfracao)],
    ['Fatura / Duplicata', esc(o.faturaNumero)], ['Vencimento da fatura', esc(fmtD(o.vencimentoFatura))],
    ['Condutor na data da infração', esc(condutorNaData(d, dtStr))], ['Identificação da multa', esc(o.identificacao)],
    ['Envio para descontos', esc(o.envioDesconto)], ['Descrição', esc(o.descricao)],
  ]);
  const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
  footer.append(mkBtn('Termo de Ciência', 'btn-secondary', () => imprimirTermo(d, o)), mkBtn('Fechar', 'btn-accent', () => m.close()));
  const m = Modal.open({ title: `${o.tipo} — ${o.auto || o.codigo || 'registro'}`, body, footer, width: 680 });
}
function imprimirTermo(d, o) {
  if (!o) return;
  const dtStr = o.dataInfracao ? o.dataInfracao + 'T' + (o.horaInfracao || '00:00') : '';
  const condutor = condutorNaData(d, dtStr);
  const linhas = [
    ['Contrato', d.contrato], ['Placa do veículo', o.placa || d.placa], ['Modelo', d.modelo],
    ['Tipo de ocorrência', o.tipo], ['Data e hora', `${fmtD(o.dataInfracao)} ${o.horaInfracao || ''}`],
    ['Auto da infração', o.auto], ['Código da infração', o.codigo], ['Local da infração', o.localInfracao], ['Descrição', o.descricao],
    ['Valor', moneyFromReais(o.valor)], ['Encaminhado para desconto', o.envioDesconto],
  ];
  printHtml('Termo de Ciência', `<h1>TERMO DE CIÊNCIA</h1><div class="sub">${esc(o.tipo)} vinculada à locação ${esc(ctLabel(d.contrato))}</div>
    <p>Eu, <b>${esc(condutor)}</b>, condutor do veículo abaixo identificado na data da ocorrência, declaro estar ciente do registro a seguir
    e do valor correspondente, bem como de que este poderá ser descontado conforme as regras de responsabilidade pelo pagamento da locação.</p>
    <table>${linhas.map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(v || '—')}</td></tr>`).join('')}</table>
    <p>Data: ____ / ____ / ________</p>
    <div class="sign"><div>${esc(condutor)}<br>Condutor</div><div>Responsável Premcell</div></div>`);
}
async function seedExemplos() {
  if (Perm.somenteLeitura()) return Perm.bloquear();
  if (DB.adapter === SupabaseAdapter && !confirm('Isto vai gravar dados de EXEMPLO no banco de dados real, visíveis para todos os usuários. Continuar?')) return;
  const now = new Date(), ago = n => new Date(now.getTime() - n * DAY), ahead = n => new Date(now.getTime() + n * DAY), yr = now.getFullYear();
  const l1 = newLocacao({
    contrato: `LOC-${yr}-0001`, placa: 'ABC1D23', status: 'Em uso', equipe: 'Infra Norte', condutor: 'Carlos Mendes',
    retiradaReal: toDateTime(ago(10)), projeto: 'IMP_NE1', centroCusto: 'BA/SE', estado: 'BA', locadora: 'Localiza',
    anoFabricacao: yr - 1, categoria: 'Sedã', modelo: 'Corolla XEi', capacidadeTanque: 50, valorDiaria: 150,
    diariasContratadas: 7,
    kmContratado: 1000, kmSaida: 10000, kmManutencao: 11200, dataKmAtual: toDate(now), kmAtual: 11350,
    inicioContrato: toDateTime(ago(10)), dataDevolucaoPrevista: toDateTime(ago(3)), vencimento: toDate(ahead(15)), proximaRevisao: toDate(ahead(5)),
    rastreador: { possui: 'Sim', identificador: 'TRK-88421', fornecedor: 'Sascar', valor: 90, status: 'Ativo' },
    condutores: [{ id: uid(), nome: 'Carlos Mendes', equipe: 'Infra Norte', inicio: toDate(ago(10)), fim: '', obs: '' }],
    ocorrencias: [
      { id: uid(), placa: 'ABC1D23', tipo: 'Multa', dataInfracao: toDate(ago(6)), horaInfracao: '14:32', auto: 'A123456789', codigo: '74550', valor: 195.23, identificacao: 'Condutor identificado', envioDesconto: 'Sim', descricao: 'Excesso de velocidade até 20% acima do limite', faturaNumero: 'BULF-12345', vencimentoFatura: toDate(ahead(10)) },
      { id: uid(), placa: 'ABC1D23', tipo: 'Avaria', dataInfracao: toDate(ago(2)), horaInfracao: '', auto: '', codigo: '', valor: 800, identificacao: 'Pendente', envioDesconto: 'Não', descricao: 'Para-choque traseiro amassado' },
    ],
  });
  const l2 = newLocacao({
    contrato: `LOC-${yr}-0002`, placa: 'QRS4T56', status: 'Em uso', equipe: 'Campo Sul', condutor: 'Marina Souza',
    retiradaReal: toDateTime(ago(5)), projeto: 'INFRA', centroCusto: 'SP', estado: 'SE', locadora: 'Movida',
    anoFabricacao: yr, categoria: 'Grupo Especial 4x4', modelo: 'Hilux SRV 4x4', capacidadeTanque: 80, valorDiaria: 320,
    diariasContratadas: 15,
    kmContratado: 2000, kmSaida: 50000, kmManutencao: 55000, dataKmAtual: toDate(now), kmAtual: 52500,
    inicioContrato: toDateTime(ago(5)), dataDevolucaoPrevista: toDateTime(ahead(10)), vencimento: toDate(ahead(20)),
    condutores: [{ id: uid(), nome: 'Marina Souza', equipe: 'Campo Sul', inicio: toDate(ago(5)), fim: '', obs: '' }],
  });
  const s1 = { id: uid(), numero: `SOL-${yr}-0001`, status: 'Em análise', criadoEm: now.toISOString(), locacaoId: null,
    localRetirada: 'Aeroporto de Salvador', dtRetirada: toDateTime(ahead(2)), localDevolucao: 'Aeroporto de Salvador', dtDevolucao: toDateTime(ahead(9)),
    tipoVeiculo: 'Pick-Up com Ar', pacoteKm: 3000, equipe: 'Infra Norte', projeto: 'IMP_NE1', centroCusto: 'BA/SE',
    condutor: 'Rafael Lima', responsavelPagamento: 'Premcell' };
  try {
    await DB.save('locacoes', l1); await DB.save('locacoes', l2); await DB.save('solicitacoes', s1);
  } catch (err) { toast('Não foi possível gravar os exemplos: ' + err.message, 'err'); return; }
  renderLocacoes(); renderSolicitacoes(); toast('Dados de exemplo carregados.', 'ok');
}
const ROUTES = {
  solicitacoes: { title: 'Solicitações de Aluguel', sub: 'Peça um veículo e acompanhe a análise da Diretoria', render: () => renderSolicitacoes() },
  locacoes: { title: 'Locações', sub: 'Contratos, KM, manutenção, valores, multas e desvios', render: () => renderLocacoes() },
};
function route() {
  const key = ROUTES[location.hash.slice(1)] ? location.hash.slice(1) : 'solicitacoes';
  Pop.close();
  Object.keys(ROUTES).forEach(k => { $(`#view-${k}`).hidden = k !== key; });
  $$('[data-route]').forEach(a => a.classList.toggle('active', a.dataset.route === key));
  $('#page-title').textContent = ROUTES[key].title;
  $('#page-subtitle').textContent = ROUTES[key].sub;
  ROUTES[key].render();
}
const store = {
  get(k, def) { try { return localStorage.getItem('frotas-ui:' + k) || def; } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem('frotas-ui:' + k, v); } catch (e) { /* ignora */ } },
};
function applyTheme(t) {
  $('#app').dataset.theme = t;
  $$('[data-theme-btn]').forEach(b => b.classList.toggle('active', b.dataset.themeBtn === t));
  store.set('theme', t);
  setTimeout(syncTfVars, 50);
}
function removerFiltrosAntigos() {
  ['sol-filtro-status', 'f-busca', 'f-status', 'f-cat', 'f-atraso'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const wrap = el.closest('label, .filter-field, .fld');
    (wrap || el).remove();
  });
  $$('.filters, .filter-bar, .toolbar-filters').forEach(x => { if (!x.children.length) x.remove(); });
}
function compactarBarras() {
  [['#btn-nova-locacao', '#loc-table'], ['#btn-nova-solicitacao', '#sol-table']].forEach(([btnSel, tableSel]) => {
    const btn = $(btnSel), table = $(tableSel);
    if (!btn || !table) return;
    let el = btn.parentElement, last = null;
    while (el && !el.contains(table)) { el.classList.add('tb-compact'); last = el; el = el.parentElement; }
    if (last) last.classList.add('tb-outer');
  });
}
/* ===== Usuário logado ===== */
async function obterUsuarioLogado() {
  try {
    if (window.AUTH && window.AUTH.user) return window.AUTH.user;
    const sb = SupabaseAdapter.client();
    if (!sb || !sb.auth) return null;
    if (typeof sb.auth.getSession === 'function') {
      const r = await sb.auth.getSession();
      if (r && r.data && r.data.session && r.data.session.user) return r.data.session.user;
    }
    if (typeof sb.auth.getUser === 'function') {
      const r = await sb.auth.getUser();
      if (r && r.data && r.data.user) return r.data.user;
    }
  } catch (e) { console.warn('usuário:', e); }
  return null;
}

function nomeDoUsuario(u) {
  if (!u) return '';
  const m = u.user_metadata || {};
  return m.full_name || m.name || m.nome || u.email || '';
}

async function mostrarUsuarioLogado(tentativa = 0) {
  try {
    const nome = nomeDoUsuario(await obterUsuarioLogado());
    if (nome) {
      // acha o <select> "Usuário" pela opção "— usar perfil —"
      const sel = $$('select').find(s =>
        Array.from(s.options).some(o => o.dataset.logado || /usar perfil/i.test(o.textContent)));
      if (sel) {
        const op = Array.from(sel.options).find(o => o.dataset.logado || /usar perfil/i.test(o.textContent));
        op.dataset.logado = '1';
        op.textContent = nome;          // só o texto muda; o value continua o mesmo
        // reaplica algumas vezes, caso outro script recarregue as opções
        if (tentativa < 3) setTimeout(() => mostrarUsuarioLogado(tentativa + 1), 1500);
        return;
      }
    }
  } catch (e) { console.warn('usuário:', e); }
  if (tentativa < 10) setTimeout(() => mostrarUsuarioLogado(tentativa + 1), 500);
}
function aplicarPermissaoTela() {
  const set = (sel, mod) => { const b = $(sel); if (b) b.hidden = Perm.somenteLeitura(mod); };
  set('#btn-nova-locacao', 'locacoes');
  set('#btn-nova-solicitacao', 'solicitacoes');
}
function init() {
  injectCompactStyles();
  removerFiltrosAntigos();
  injectModalOverrides();
  injectFinLookStyles();
  compactarBarras();
  mostrarUsuarioLogado();
  applyTheme(store.get('theme', 'dark'));
  $$('[data-theme-btn]').forEach(b => b.addEventListener('click', () => applyTheme(b.dataset.themeBtn)));
  $('#perfil').value = store.get('perfil', 'Solicitante');
  $('#perfil').addEventListener('change', () => { store.set('perfil', $('#perfil').value); renderSolicitacoes(); });
  const sb = $('#sidebar');
  sb.classList.toggle('collapsed', store.get('sidebar', window.innerWidth < 900 ? '1' : '0') === '1');
  $('#sidebar-toggle').addEventListener('click', () => { sb.classList.toggle('collapsed'); store.set('sidebar', sb.classList.contains('collapsed') ? '1' : '0'); });
  TF.bind($('#sol-table'), 'sol');
  TF.bind($('#loc-table'), 'loc');
  document.addEventListener('mousedown', e => {
    if (Pop.el && !e.target.closest('.tf-pop') && !e.target.closest('[data-tf-filter]')) Pop.close();
  });
  window.addEventListener('scroll', e => {
    if (!Pop.el || Date.now() - TF.lastMount < 300) return;
    if (e.target && e.target.nodeType === 1 && e.target.closest('.tf-pop')) return;
    Pop.close();
  }, true);
  window.addEventListener('resize', () => {
    Pop.close();
    Object.values(TF.grids).forEach(g => g && TF.fit(g));
  });
  $('#btn-nova-solicitacao').addEventListener('click', () => openSolicitacaoForm());
  $('#sol-table').addEventListener('click', e => {
    const b = e.target.closest('[data-action]'); if (!b) return;
    const rowEl = b.closest('.ag-row'); if (!rowEl) return;
    const s = DB.get('solicitacoes', rowEl.getAttribute('row-id')); if (!s) return;
    if (b.dataset.action === 'ver') openSolicitacaoDetalhe(s);
    if (b.dataset.action === 'editar') openSolicitacaoForm(s);
    if (b.dataset.action === 'aprovar') aprovarSolicitacao(s);
    if (b.dataset.action === 'reprovar') reprovarSolicitacao(s);
    if (b.dataset.action === 'abrir-loc') { const l = DB.get('locacoes', s.locacaoId); if (l) openLocacao(l); else toast('Locação não encontrada.', 'err'); }
  });
  $('#btn-nova-locacao').addEventListener('click', () => openLocacao(null));
  $('#loc-table').addEventListener('click', e => {
    const rowEl = e.target.closest('.ag-row');
    const b = e.target.closest('[data-action]');
    let action = b ? b.dataset.action : null;
    if (!action && rowEl && rowEl.classList.contains('clickable')) action = 'abrir';   // clique na linha
    if (!action) return;
    if (action === 'nova') return openLocacao(null);
    if (action === 'seed') return seedExemplos();
    const l = rowEl && DB.get('locacoes', rowEl.getAttribute('row-id'));
    if (!l) return;
    if (action === 'faturas') return openFaturas(l);
    openLocacao(l);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (Pop.el) Pop.close(); else Modal.closeTop();
  });
    window.addEventListener('hashchange', route);
  const authPronto = (window.AUTH && window.AUTH.pronto) || Promise.resolve();
  Promise.all([DB.load(), authPronto])
    .then(() => obterUsuarioLogado())
    .then(u => { USUARIO_ATUAL = u; aplicarPermissaoTela(); route(); iniciarRealtime(); })
    .catch(err => { console.error(err); toast('Erro ao carregar os dados: ' + err.message, 'err'); aplicarPermissaoTela(); route(); });
}
if (typeof document !== 'undefined') init();
if (typeof module !== 'undefined' && module.exports) module.exports = { Calc, CONFIG, toCents, validateLocacao, validateSolicitacao, deriveStatus, condutorNaData };