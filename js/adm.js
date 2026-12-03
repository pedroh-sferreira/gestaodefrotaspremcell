'use strict';
(() => {
  const PERFIS = ['Diretoria', 'Locador', 'Solicitante'];
  const NIVEIS = ['nenhum', 'ver', 'editar'];
  const NIVEL_LABEL = { nenhum: 'Sem acesso', ver: 'Visualizar', editar: 'Editar' };
  const NIVEL_ORD = { nenhum: 0, ver: 1, editar: 2 };
  const STATUS = ['Ativo', 'Inativo'];
  const STATUS_KIND = { Ativo: 'ok', Inativo: 'muted' };
  const PERFIL_KIND = { Diretoria: 'danger', Locador: 'warn', Solicitante: 'ok' };
  const COL_U = 'usuarios', COL_P = 'perfis';
  const LS_USER = 'frota.usuarioAtual';
  const MOD_ADM = 'adm';
  const PADRAO = {
    Locador: { solicitacoes: 'editar', locacoes: 'editar', cartoes: 'ver', financeiro: 'ver', pagamentos: 'ver', faturas: 'ver' },
    Solicitante: { solicitacoes: 'editar', locacoes: 'ver' },
  };
  if (!DB.state[COL_U]) DB.state[COL_U] = [];
  if (!DB.state[COL_P]) DB.state[COL_P] = [];
  const carregar = async () => {
    DB.state[COL_U] = await DB.adapter.list(COL_U);
    DB.state[COL_P] = await DB.adapter.list(COL_P);
  };
  // chamadas administrativas (criar usuário, trocar senha, ativar/desativar, excluir) passam pela Edge Function
  const auth = () => {
    if (!window.AUTH) throw new Error('Módulo de autenticação não carregado (auth.js).');
    return window.AUTH;
  };
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const modulos = () => [...document.querySelectorAll('.pc-sidebar-link[data-route]')].map(a => ({
    id: a.dataset.route,
    nome: (a.querySelector('.pc-sidebar-link-text')?.textContent || a.dataset.route).trim(),
  }));
  const padraoDoPerfil = perfil => Object.fromEntries(modulos().map(m =>
    [m.id, perfil === 'Diretoria' ? 'editar' : ((PADRAO[perfil] || {})[m.id] || 'nenhum')]));
  function permsDoPerfil(perfil) {
    const doc = DB.state[COL_P].find(p => p.id === perfil);
    const perms = Object.assign(padraoDoPerfil(perfil), doc ? doc.permissoes : {});
    if (perfil === 'Diretoria') perms[MOD_ADM] = 'editar';
    return perms;
  }
  function permsDoUsuario(u) {
    const base = permsDoPerfil(u.perfil);
    return u.personalizado ? Object.assign(base, u.permissoes || {}) : base;
  }
  // usuário logado = o da sessão do Supabase (o banco também valida isso pela RLS)
  function usuarioAtual() {
    const id = (window.AUTH && window.AUTH.uid) || lsGet(LS_USER);
    const u = id && DB.state[COL_U].find(x => x.id === id);
    return u && u.status === 'Ativo' ? u : null;
  }
  function permissoes() {
    const u = usuarioAtual();
    if (u) return permsDoUsuario(u);
    const sel = $('#perfil');
    return permsDoPerfil(sel ? sel.value : 'Solicitante');
  }
  const pode = (mod, nivel = 'ver') => NIVEL_ORD[permissoes()[mod] || 'nenhum'] >= NIVEL_ORD[nivel];
  const diretoresAtivos = (excetoId) => DB.state[COL_U].filter(u => u.id !== excetoId && u.perfil === 'Diretoria' && u.status === 'Ativo');
  function aplicarAcesso() {
    const perms = permissoes();
    modulos().forEach(m => {
      const link = document.querySelector(`.pc-sidebar-link[data-route="${m.id}"]`);
      const nivel = perms[m.id] || 'nenhum';
      if (link) link.style.display = nivel === 'nenhum' ? 'none' : '';
      const view = document.getElementById('view-' + m.id);
      if (view) view.classList.toggle('pc-readonly', nivel === 'ver');
    });
    document.querySelectorAll('.pc-sidebar-section-label').forEach(lbl => {
      let el = lbl.nextElementSibling, algum = false;
      while (el && !el.classList.contains('pc-sidebar-section-label')) {
        if (el.matches('.pc-sidebar-link') && el.style.display !== 'none') algum = true;
        el = el.nextElementSibling;
      }
      lbl.style.display = algum ? '' : 'none';
    });
    garantirRotaPermitida();
  }
  function garantirRotaPermitida() {
    const atual = location.hash.replace('#', '');
    if (!atual || pode(atual)) return;
    const primeira = modulos().find(m => pode(m.id));
    toast('Seu perfil não tem acesso a esta tela.', 'err');
    location.hash = primeira ? '#' + primeira.id : '';
  }
  // mantém o seletor oculto #perfil (usado pelo frota.js) alinhado com o perfil do usuário logado
  function sincronizarPerfil() {
    const atual = usuarioAtual();
    const perfilSel = $('#perfil');
    if (!perfilSel) return;
    perfilSel.disabled = !!atual;
    if (atual && perfilSel.value !== atual.perfil) {
      perfilSel.value = atual.perfil;
      perfilSel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  function gridPermissoes(perms, desabilitado) {
    return `<div class="table-wrap"><table class="data-table adm-perm"><thead><tr><th>Módulo</th><th>Acesso</th></tr></thead><tbody>
      ${modulos().map(m => `<tr><td>${esc(m.nome)}</td><td>
        <select name="perm_${esc(m.id)}" class="inline" ${desabilitado ? 'disabled' : ''}>
          ${NIVEIS.map(n => `<option value="${n}" ${perms[m.id] === n ? 'selected' : ''}>${NIVEL_LABEL[n]}</option>`).join('')}
        </select></td></tr>`).join('')}
    </tbody></table></div>`;
  }
  function validate(d, others, original, senha) {
    const e = [], add = (f, m) => e.push({ field: f, msg: m });
    if (!d.nome) add('nome', 'Informe o nome.');
    if (!d.email) add('email', 'Informe o e-mail.');
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) add('email', 'E-mail inválido.');
    else if (others.some(o => o.id !== d.id && norm(o.email) === norm(d.email))) add('email', 'Já existe um usuário com este e-mail.');
    if (!d.login) add('login', 'Informe o login.');
    else if (!/^[a-zA-Z0-9._-]{3,}$/.test(d.login)) add('login', 'Use ao menos 3 caracteres (letras, números, ponto, hífen ou _).');
    else if (others.some(o => o.id !== d.id && norm(o.login) === norm(d.login))) add('login', 'Este login já está em uso.');
    if (!d.perfil) add('perfil', 'Selecione o perfil.');
    if (!d.status) add('status', 'Selecione o status.');
    if (!original && !senha) add('senha', 'Defina uma senha inicial.');
    if (senha && senha.length < 6) add('senha', 'A senha deve ter ao menos 6 caracteres.');
    // não deixar o sistema sem nenhuma Diretoria ativa
    const eraDiretorAtivo = original && original.perfil === 'Diretoria' && original.status === 'Ativo';
    const continuaDiretorAtivo = d.perfil === 'Diretoria' && d.status === 'Ativo';
    if (eraDiretorAtivo && !continuaDiretorAtivo && !diretoresAtivos(d.id).length)
      add('perfil', 'Este é o único usuário ativo da Diretoria. Cadastre outro antes de alterar.');
    return e;
  }
  function openForm(u) {
    const o = u || { status: 'Ativo', perfil: 'Solicitante' };
    const permsIniciais = u ? permsDoUsuario(u) : permsDoPerfil(o.perfil);
    const form = h(`<form novalidate autocomplete="off"><div class="err-box" hidden></div>
      <div class="form-grid">
        ${fld({ label: 'Nome', name: 'nome', value: o.nome, required: true })}
        ${fld({ label: 'E-mail (usado para entrar)', name: 'email', value: o.email, required: true })}
        ${fld({ label: 'Login (apelido)', name: 'login', value: o.login, required: true })}
        ${fld({ label: u ? 'Nova senha' : 'Senha inicial', name: 'senha', type: 'password', required: !u,
          attrs: `autocomplete="new-password" placeholder="${u ? 'Deixe em branco para manter' : 'Mínimo 6 caracteres'}"` })}
        ${fld({ label: 'Perfil', name: 'perfil', value: o.perfil, options: PERFIS, placeholder: false, required: true })}
        ${fld({ label: 'Status', name: 'status', value: o.status, options: STATUS, placeholder: false, required: true })}
      </div>
      <div class="adm-perm-box">
        <label class="check"><input type="checkbox" name="personalizado" ${o.personalizado ? 'checked' : ''}> Personalizar permissões deste usuário</label>
        <p class="adm-hint">Desmarcado: o usuário segue as permissões do perfil (aba “Permissões por perfil”).</p>
        <div class="adm-grid-host">${gridPermissoes(permsIniciais, !o.personalizado)}</div>
      </div>
    </form>`);
    liveClear(form);
    const chk = $('[name="personalizado"]', form), selPerfil = $('[name="perfil"]', form);
    const gridHost = $('.adm-grid-host', form);
    const lerGrid = () => Object.fromEntries(modulos().map(m => [m.id, $(`[name="perm_${m.id}"]`, form).value]));
    const redesenhar = perms => { gridHost.innerHTML = gridPermissoes(perms, !chk.checked); };
    chk.addEventListener('change', () => redesenhar(chk.checked ? lerGrid() : permsDoPerfil(selPerfil.value)));
    selPerfil.addEventListener('change', () => { if (!chk.checked) redesenhar(permsDoPerfil(selPerfil.value)); });
    const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
    footer.append(
      mkBtn('Cancelar', 'btn-secondary', () => m.close()),
      mkBtn('Salvar usuário', 'btn-accent', async () => {
        const d = collectForm(form);
        const senha = $('[name="senha"]', form).value;          // lida sem trim
        Object.keys(d).forEach(k => { if (k.startsWith('perm_')) delete d[k]; });
        delete d.senha;
        d.personalizado = chk.checked;
        d.permissoes = chk.checked ? lerGrid() : {};
        if (d.perfil === 'Diretoria' && d.personalizado) d.permissoes[MOD_ADM] = 'editar';
        d.id = u ? u.id : uid();
        d.login = String(d.login || '').trim().toLowerCase();
        d.email = String(d.email || '').trim().toLowerCase();
        const errs = validate(d, DB.state[COL_U], u, senha);
        if (errs.length) { showErrors(form, errs); return; }
        const item = Object.assign({}, u || { criadoEm: new Date().toISOString() }, d, { atualizadoEm: new Date().toISOString() });
        try {
          if (!u) {
            item.id = await auth().criarUsuario({
              nome: item.nome, email: item.email, login: item.login, senha,
              perfil: item.perfil, status: item.status,
              personalizado: item.personalizado, permissoes: item.permissoes,
            });
            DB.state[COL_U] = await DB.adapter.list(COL_U);
          } else {
            if (u.email !== item.email) await auth().alterarEmail(u.id, item.email);
            if (senha) await auth().redefinirSenha(u.id, senha);
            if (u.status !== item.status) await auth().definirAtivo(u.id, item.status === 'Ativo');
            await DB.save(COL_U, item);
          }
        } catch (err) { toast('Não foi possível salvar: ' + err.message, 'err'); return; }
        m.close(true); render(); sincronizarPerfil(); aplicarAcesso();
        toast(`Usuário ${item.nome} salvo.`, 'ok');
      })
    );
    const m = Modal.open({
      title: u ? `Usuário ${u.nome}` : 'Novo usuário', body: form, footer, width: 760,
      canClose: () => !form.dataset.dirty || confirm('Há alterações não salvas. Descartar?'),
    });
    form.addEventListener('input', () => { form.dataset.dirty = '1'; });
    $('input', form).focus();
  }
  async function excluir(u) {
    if (window.AUTH && u.id === window.AUTH.uid) { toast('Você não pode excluir o próprio usuário.', 'err'); return; }
    if (u.perfil === 'Diretoria' && u.status === 'Ativo' && !diretoresAtivos(u.id).length) {
      toast('Não é possível excluir o único usuário ativo da Diretoria.', 'err'); return;
    }
    if (!confirm(`Excluir o usuário ${u.nome}? O acesso dele ao sistema será removido.`)) return;
    try {
      await auth().excluirUsuario(u.id);
      DB.state[COL_U] = DB.state[COL_U].filter(x => x.id !== u.id);
    } catch (err) { toast('Não foi possível excluir: ' + err.message, 'err'); return; }
    render(); sincronizarPerfil(); aplicarAcesso();
    toast('Usuário excluído.', 'ok');
  }
  function filtrados() {
    const q = norm($('#fa-busca').value), pf = $('#fa-perfil').value, st = $('#fa-status').value;
    return DB.state[COL_U].filter(u =>
      (!pf || u.perfil === pf) && (!st || u.status === st) &&
      (!q || [u.nome, u.email, u.login, u.perfil].some(v => norm(v).includes(q))))
      .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
  }
  function renderStats(items) {
    const all = DB.state[COL_U];
    $('#adm-stats').innerHTML = [
      ['Usuários exibidos', items.length],
      ['Ativos', all.filter(u => u.status === 'Ativo').length],
      ...PERFIS.map(p => [p, all.filter(u => u.perfil === p && u.status === 'Ativo').length]),
      ['Total cadastrado', all.length],
    ].map(([k, v]) => `<div class="pc-stat-card"><div class="pc-stat-value">${v}</div><div class="pc-stat-label">${k}</div></div>`).join('');
  }
  function renderUsuarios() {
    const items = filtrados(), all = DB.state[COL_U];
    renderStats(items);
    const host = $('#adm-table');
    if (!all.length) {
      host.innerHTML = `<div class="empty-state"><h3>Nenhum usuário cadastrado</h3><p>Use “+ Novo usuário” para cadastrar o primeiro. Comece por um usuário da Diretoria.</p></div>`;
      return;
    }
    if (!items.length) { host.innerHTML = `<div class="empty-state"><h3>Nenhum resultado</h3><p>Ajuste os filtros para ver outros usuários.</p></div>`; return; }
    const atual = usuarioAtual();
    host.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr>
      <th>Nome</th><th>Login</th><th>E-mail</th><th>Perfil</th><th>Permissões</th><th>Status</th><th>Criado em</th><th></th></tr></thead><tbody>
      ${items.map(u => `<tr class="clickable" data-id="${esc(u.id)}" data-action="editar">
        <td><b>${esc(u.nome)}</b>${atual && atual.id === u.id ? ' <span class="adm-voce">você</span>' : ''}</td>
        <td>${esc(u.login)}</td><td>${esc(u.email)}</td>
        <td>${badge(u.perfil, PERFIL_KIND[u.perfil] || 'muted')}</td>
        <td>${u.personalizado ? badge('Personalizadas', 'warn') : 'Padrão do perfil'}</td>
        <td>${badge(u.status, STATUS_KIND[u.status] || 'muted')}</td>
        <td>${u.criadoEm ? esc(new Date(u.criadoEm).toLocaleDateString('pt-BR')) : '—'}</td>
        <td class="actions"><div class="btn-row">
          <button type="button" class="btn-sm" data-action="editar">Editar</button>
          <button type="button" class="btn-danger btn-sm" data-action="excluir">Excluir</button>
        </div></td></tr>`).join('')}
      </tbody></table></div>`;
  }
  function renderMatriz() {
    const mods = modulos();
    const perms = Object.fromEntries(PERFIS.map(p => [p, permsDoPerfil(p)]));
    $('#adm-matriz').innerHTML = `<div class="table-wrap"><table class="data-table adm-perm"><thead><tr>
      <th>Módulo</th>${PERFIS.map(p => `<th>${badge(p, PERFIL_KIND[p])}</th>`).join('')}</tr></thead><tbody>
      ${mods.map(m => `<tr><td><b>${esc(m.nome)}</b></td>${PERFIS.map(p => {
        const travado = p === 'Diretoria' && m.id === MOD_ADM;
        return `<td><select class="inline" data-perfil="${p}" data-mod="${esc(m.id)}" ${travado ? 'disabled title="A Diretoria sempre administra o sistema"' : ''}>
          ${NIVEIS.map(n => `<option value="${n}" ${perms[p][m.id] === n ? 'selected' : ''}>${NIVEL_LABEL[n]}</option>`).join('')}
        </select></td>`;
      }).join('')}</tr>`).join('')}
    </tbody></table></div>`;
  }
  async function salvarMatriz() {
    const novo = Object.fromEntries(PERFIS.map(p => [p, {}]));
    document.querySelectorAll('#adm-matriz select[data-perfil]').forEach(s => { novo[s.dataset.perfil][s.dataset.mod] = s.value; });
    novo.Diretoria[MOD_ADM] = 'editar';
    try {
      for (const p of PERFIS) {
        const atual = DB.state[COL_P].find(x => x.id === p);
        await DB.save(COL_P, Object.assign({}, atual || { id: p, criadoEm: new Date().toISOString() },
          { permissoes: novo[p], atualizadoEm: new Date().toISOString() }));
      }
    } catch (err) { toast('Não foi possível salvar: ' + err.message, 'err'); return; }
    aplicarAcesso(); renderUsuarios();
    toast('Permissões dos perfis salvas.', 'ok');
  }
  async function restaurarMatriz() {
    if (!confirm('Restaurar as permissões padrão dos três perfis?')) return;
    try {
      for (const p of PERFIS) {
        const atual = DB.state[COL_P].find(x => x.id === p);
        await DB.save(COL_P, Object.assign({}, atual || { id: p, criadoEm: new Date().toISOString() },
          { permissoes: padraoDoPerfil(p), atualizadoEm: new Date().toISOString() }));
      }
    } catch (err) { toast('Não foi possível restaurar: ' + err.message, 'err'); return; }
    renderMatriz(); aplicarAcesso();
    toast('Permissões padrão restauradas.', 'ok');
  }
  function mostrarAba(aba) {
    $('#adm-usuarios').hidden = aba !== 'usuarios';
    $('#adm-perfis').hidden = aba !== 'perfis';
    document.querySelectorAll('[data-adm-tab]').forEach(b => {
      const ativo = b.dataset.admTab === aba;
      b.classList.toggle('btn-accent', ativo);
      b.classList.toggle('btn-secondary', !ativo);
    });
  }
  function render() {
    if (!$('#adm-table')) return;
    if (!pode(MOD_ADM)) {
      $('#adm-stats').innerHTML = '';
      $('#adm-table').innerHTML = `<div class="empty-state"><h3>Acesso restrito</h3><p>Somente a Diretoria pode administrar usuários.</p></div>`;
      return;
    }
    renderUsuarios();
    renderMatriz();
    const soLeitura = !pode(MOD_ADM, 'editar');
    $('#view-adm').classList.toggle('pc-readonly', soLeitura);
  }
  function exportCsv() {
    const items = filtrados();
    if (!items.length) { toast('Nada para exportar.'); return; }
    const cols = [['Nome', 'nome'], ['Login', 'login'], ['E-mail', 'email'], ['Perfil', 'perfil'], ['Status', 'status']];
    const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.map(c => cell(c[0])).concat(cell('Permissões')).join(';')]
      .concat(items.map(i => cols.map(c => cell(i[c[1]])).concat(cell(i.personalizado ? 'Personalizadas' : 'Padrão do perfil')).join(';')))
      .join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `usuarios-${toDate(new Date())}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function setup() {
    $('#fa-perfil').innerHTML = optionsHtml(PERFIS, '', 'Todos');
    $('#fa-status').innerHTML = optionsHtml(STATUS, '', 'Todos');
    ['fa-busca', 'fa-perfil', 'fa-status'].forEach(id => $('#' + id).addEventListener('input', renderUsuarios));
    $('#fa-limpar').addEventListener('click', () => {
      ['fa-busca', 'fa-perfil', 'fa-status'].forEach(id => { $('#' + id).value = ''; });
      renderUsuarios();
    });
    $('#fa-csv').addEventListener('click', exportCsv);
    $('#btn-novo-usuario').addEventListener('click', () => {
      if (!pode(MOD_ADM, 'editar')) return toast('Sem permissão para criar usuários.', 'err');
      openForm(null);
    });
    $('#adm-table').addEventListener('click', e => {
      const b = e.target.closest('[data-action]'); if (!b) return;
      const tr = b.closest('tr'); const u = tr && DB.get(COL_U, tr.dataset.id); if (!u) return;
      if (!pode(MOD_ADM, 'editar')) return toast('Sem permissão para alterar usuários.', 'err');
      if (b.dataset.action === 'excluir') return excluir(u);
      openForm(u);
    });
    document.querySelectorAll('[data-adm-tab]').forEach(b => b.addEventListener('click', () => mostrarAba(b.dataset.admTab)));
    $('#adm-salvar-matriz').addEventListener('click', salvarMatriz);
    $('#adm-restaurar-matriz').addEventListener('click', restaurarMatriz);
    const perfilSel = $('#perfil');
    if (perfilSel) perfilSel.addEventListener('change', () => { if (!usuarioAtual()) aplicarAcesso(); });
    window.addEventListener('hashchange', garantirRotaPermitida);
    mostrarAba('usuarios');
  }
  ROUTES[MOD_ADM] = { title: 'Administração', sub: 'Usuários, perfis e permissões de acesso', render };
  window.ADM = { pode, permissoes, usuarioAtual, aplicar: aplicarAcesso };
  setup();
  carregar().then(() => {
    sincronizarPerfil();
    aplicarAcesso();
    if (location.hash === '#' + MOD_ADM) route(); else render();
  }).catch(err => { console.error(err); toast('Não foi possível carregar usuários e perfis: ' + err.message, 'err'); });
})();