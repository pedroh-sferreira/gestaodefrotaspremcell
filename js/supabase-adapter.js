'use strict';
/* supabase-adapter.js — persiste nas tabelas frota_* (id text, dados jsonb) */
(() => {
  const sb = () => {
    if (!window.sb) throw new Error('Sessão não iniciada (auth.js não carregou ou você não está logado).');
    return window.sb;
  };

  // coleção do app -> tabela no Supabase + coluna própria de cada tabela
  const TABELAS = {
    solicitacoes: { tabela: 'frota_solicitacoes', extra: i => ({ numero: i.numero != null ? String(i.numero) : null }) },
    locacoes:     { tabela: 'frota_locacoes',     extra: i => ({ contrato: i.contrato || null }) },
    cartoes:      { tabela: 'frota_cartoes',      extra: i => ({ chave: String(i.numeracao || i.codigo || i.id) }) },
    usuarios:     { tabela: 'frota_usuarios',     extra: i => ({ chave: String(i.login || i.email || i.id) }) },
    perfis:       { tabela: 'frota_perfis',       extra: i => ({ chave: String(i.nome || i.id) }) },
  };

  function erro(e) {
    const msg = (e && e.message) || String(e);
    const c = e && e.code;
    let out = msg;
    if (c === '23505') {
      if (/contrato/i.test(msg)) out = 'Já existe uma locação com este contrato.';
      else if (/numero/i.test(msg)) out = 'Já existe uma solicitação com este número. Recarregue a página e tente de novo.';
      else if (/chave/i.test(msg)) out = 'Já existe um registro com esta chave.';
      else out = 'Registro duplicado.';
    } else if (c === '23502') {
      out = 'Campo obrigatório vazio no banco: ' + msg;
    } else if (c === '42501' || /row-level security/i.test(msg)) {
      out = 'Você não tem permissão para esta operação (verifique as policies/RLS).';
    } else if (/Failed to fetch|NetworkError/i.test(msg)) {
      out = 'Sem conexão com o servidor.';
    }
    const err = new Error(out);
    err.code = c;
    return err;
  }
  const ok = ({ error }) => { if (error) throw erro(error); };

  async function buscarTudo(tabela) {
    const out = [], TAM = 500;
    for (let de = 0; ; de += TAM) {
      const { data, error } = await sb().from(tabela)
        .select('id, dados, criado_em')
        .order('criado_em', { ascending: false }).order('id')
        .range(de, de + TAM - 1);
      if (error) throw erro(error);
      out.push(...data);
      if (data.length < TAM) break;
    }
    return out;
  }

  const SupabaseAdapter = {
    async list(col) {
      const def = TABELAS[col];
      if (!def) { console.warn('SupabaseAdapter: coleção desconhecida', col); return []; }
      const rows = await buscarTudo(def.tabela);
      return rows.map(r => Object.assign({ criadoEm: r.criado_em }, r.dados, { id: r.id }));
    },

    async upsert(col, item) {
      const def = TABELAS[col];
      if (!def) throw new Error('Coleção desconhecida: ' + col);
      if (!item || !item.id) throw new Error('Item sem id.');
      const { id, ...dados } = item;
      const linha = Object.assign(
        { id: String(id), dados, atualizado_em: new Date().toISOString() },
        def.extra(item)
      );
      ok(await sb().from(def.tabela).upsert(linha, { onConflict: 'id' }));
      return item;
    },

    async remove(col, id) {
      const def = TABELAS[col];
      if (!def) throw new Error('Coleção desconhecida: ' + col);
      if (col === 'usuarios' && window.AUTH && window.AUTH.excluirUsuario) {
        await window.AUTH.excluirUsuario(id);
        return;
      }
      ok(await sb().from(def.tabela).delete().eq('id', String(id)));
    },
  };

  window.SupabaseAdapter = SupabaseAdapter;

  // Carregado depois do frota.js: troca o adaptador e recarrega os dados
  if (typeof DB !== 'undefined') {
    DB.adapter = SupabaseAdapter;
    DB.load()
      .then(() => { if (typeof route === 'function') route(); })
      .catch(err => {
        console.error(err);
        if (typeof toast === 'function') toast('Erro ao carregar os dados: ' + err.message, 'err');
      });
  } else {
    console.warn('SupabaseAdapter: DB não encontrado. Carregue o frota.js ANTES do supabase-adapter.js.');
  }
})();