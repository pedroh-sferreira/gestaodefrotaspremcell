'use strict';
(() => {
  const cfg = window.FROTA_SUPABASE || {};
  const LS_USER = 'frota.usuarioAtual';
  const irLogin = () => location.replace('index.html');
  const limpar = () => { try { localStorage.removeItem(LS_USER); } catch (e) { /* ignora */ } };

  if (!cfg.url || !cfg.anonKey || /SEU-PROJETO|SUA-CHAVE/.test(cfg.url + cfg.anonKey)) {
    console.error('auth.js: preencha url e anonKey no config.js');
    alert('Configure o arquivo config.js com a URL e a chave anon do Supabase.');
    return;
  }

  // Biblioteca do Supabase não carregou (CDN bloqueado, 404 ou ordem errada dos scripts)
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    console.error('auth.js: supabase-js não carregou. Verifique a ordem dos <script> e a aba Network.');
    alert('Não foi possível carregar a biblioteca do Supabase. Verifique a conexão/bloqueios e recarregue a página.');
    return;
  }

  // Guarda síncrona: sem sessão salva pelo Supabase, volta para o login
  const ref = new URL(cfg.url).hostname.split('.')[0];
  let bruto = null;
  try { bruto = JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`) || 'null'); } catch (e) { bruto = null; }
  const uid = bruto && bruto.user && bruto.user.id;
  if (!uid) { limpar(); irLogin(); return; }
  try { localStorage.setItem(LS_USER, uid); } catch (e) { /* ignora */ }

  const sb = window.supabase.createClient(cfg.url, cfg.anonKey);
  window.sb = sb;

  async function sair() {
    try { await sb.auth.signOut(); } catch (e) { /* ignora */ }
    limpar();
    irLogin();
  }

  // Chamadas à Edge Function "admin-usuarios" (só a Diretoria consegue)
  async function chamar(body) {
    const { data, error } = await sb.functions.invoke('admin-usuarios', { body });
    if (error) {
      let msg = error.message || 'Falha ao chamar o servidor.';
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* ignora */ }
      throw new Error(msg);
    }
    if (data && data.error) throw new Error(data.error);
    return data;
  }
  function pintarCabecalho(eu) {
    const nome = document.getElementById('auth-nome');
    const perfil = document.getElementById('auth-perfil');
    const btn = document.getElementById('btn-sair');
    if (nome) nome.textContent = eu.nome;
    if (perfil) perfil.textContent = eu.perfil;
    if (btn) btn.addEventListener('click', sair);
  }
  window.AUTH = {
    sb,
    uid,
    sair,
    criarUsuario: async d => (await chamar(Object.assign({ action: 'criar' }, d))).id,
    redefinirSenha: (id, senha) => chamar({ action: 'senha', id, senha }),
    alterarEmail: (id, email) => chamar({ action: 'email', id, email }),
    definirAtivo: (id, ativo) => chamar({ action: 'ativo', id, ativo }),
    excluirUsuario: id => chamar({ action: 'excluir', id }),
  };
    let _pronto;
  window.AUTH.pronto = new Promise(r => { _pronto = r; });
  window.AUTH.eu = null;
  window.AUTH.canEdit = (modulo) => {
    const eu = window.AUTH.eu;
    if (!eu) return false;
    if (eu.perfil === 'Diretoria') return true;
    // demais perfis: usa a regra do adm.js (padrão do perfil + personalizadas)
    if (window.ADM && typeof window.ADM.pode === 'function') return window.ADM.pode(modulo, 'editar');
    const p = eu.permissoes;
    return !!p && p[modulo] === 'editar';
  };

  (async () => {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { limpar(); irLogin(); return; }
    const { data: row, error } = await sb.from('frota_usuarios')
      .select('dados').eq('id', session.user.id).maybeSingle();
    if (error) { console.error('auth.js: não foi possível ler o cadastro', error); _pronto(); return; }
    const eu = row && row.dados;
    if (!eu || (eu.status && eu.status !== 'Ativo')) {
      alert(!eu ? 'Seu usuário ainda não foi liberado no sistema. Fale com a Diretoria.' : 'Usuário inativo. Fale com a Diretoria.');
      await sair();
      return;
    }
    window.AUTH.eu = eu;
    _pronto();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => pintarCabecalho(eu));
    else pintarCabecalho(eu);
  })();

  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') { limpar(); irLogin(); } });
})();