'use strict';
/* equipes.js — autocomplete de Equipe e Condutor usando a API de integração */
(() => {
  // ===== CONFIGURAÇÃO (só mexa aqui) =====
  const URL_API = 'https://premcellos-production.up.railway.app/api/integracao/equipes';
  const API_KEY = '9bbc8965a161413a14d5fc2446761fe7b7525447fda29da2';
  const NOME_CABECALHO = 'x-api-key';   // nome do cabeçalho onde a key vai
  const PREFIXO = '';                    // se for "Bearer", use 'Bearer ' e NOME_CABECALHO = 'Authorization'
  const MAX_ITENS = 60;                  // máximo de opções mostradas na lista
  // =======================================

  const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const pick = (o, chaves) => {
    for (const k of chaves) if (o && o[k] != null && o[k] !== '') return o[k];
    return '';
  };

  /* ---------- leitura da API ---------- */
  function extrairLista(r) {
    if (Array.isArray(r)) return r;
    if (r && typeof r === 'object') {
    for (const k of ['dados', 'data', 'equipes', 'items', 'results', 'rows', 'content']) if (Array.isArray(r[k])) return r[k];    }
    return [];
  }
  const nomeMembro = m => typeof m === 'string'
    ? m.trim()
    : String(pick(m, ['nome', 'name', 'colaborador', 'nomeCompleto', 'nome_completo', 'fullName', 'label']) || '').trim();

  function normalizar(r) {
    return extrairLista(r).map(e => {
      if (typeof e === 'string') return { nome: e.trim(), membros: [] };
      const nome = String(pick(e, ['equipe', 'nome', 'name', 'descricao', 'titulo', 'label']) || '').trim();
      const brutos = pick(e, ['recursos', 'membros', 'colaboradores', 'integrantes', 'members', 'pessoas', 'usuarios', 'funcionarios']);
      const membros = [...new Set((Array.isArray(brutos) ? brutos : []).map(nomeMembro).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'pt-BR'));
      return { nome, membros };
    }).filter(e => e.nome).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  let cache = null, promessa = null, bruto = null;
  function carregar() {
    if (cache) return Promise.resolve(cache);
    if (promessa) return promessa;
    if (!API_KEY || API_KEY === 'COLE_AQUI_A_SUA_KEY') return Promise.reject(new Error('Informe a KEY no equipes.js'));
    promessa = fetch(URL_API, { headers: { Accept: 'application/json', [NOME_CABECALHO]: PREFIXO + API_KEY } })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(j => { bruto = j; cache = normalizar(j); return cache; })
      .finally(() => { promessa = null; });
    return promessa;
  }

  /* ---------- estilo da lista ---------- */
  const st = document.createElement('style');
  st.textContent = `
    .eq-box{position:absolute;left:0;z-index:60;min-width:100%;width:max-content;max-width:min(340px,90vw);
      max-height:220px;overflow:auto;background:var(--tf-bg,#fff);color:var(--tf-fg,inherit);
      border:1px solid color-mix(in srgb,var(--tf-fg,#000) 25%,transparent);border-radius:6px;
      box-shadow:0 8px 24px rgba(0,0,0,.3);font-size:12px;line-height:1.3;text-transform:none;font-weight:400}
    .eq-item{padding:5px 8px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .eq-item.on,.eq-item:hover{background:color-mix(in srgb,var(--tf-fg,#000) 12%,transparent)}
    .eq-msg{padding:6px 8px;opacity:.7;white-space:normal}`;
  document.head.appendChild(st);

  /* ---------- filtro ---------- */
  function filtrar(lista, texto) {
    const t = norm(texto);
    // se o campo já tem exatamente um item da lista, mostra todos (para a pessoa poder trocar)
    if (!t || lista.some(v => norm(v) === t)) return lista.slice();
    const ini = [], meio = [];
    for (const v of lista) { const n = norm(v); if (n.startsWith(t)) ini.push(v); else if (n.includes(t)) meio.push(v); }
    return ini.concat(meio);
  }

  /* ---------- caixa de opções (combobox) ---------- */
  function criarCombo(input, obterOpcoes, aoEscolher) {
    const host = input.closest('label') || input.parentElement;
    host.style.position = 'relative';
    const box = document.createElement('div');
    box.className = 'eq-box'; box.hidden = true; box.setAttribute('role', 'listbox');
    host.appendChild(box);
    let itens = [], ativo = -1, ticket = 0, silencio = false;

    const fechar = () => { box.hidden = true; ativo = -1; ticket++; };
    const marcar = i => {
      ativo = i;
      const els = [...box.querySelectorAll('.eq-item')];
      els.forEach((el, k) => el.classList.toggle('on', k === i));
      if (els[i]) els[i].scrollIntoView({ block: 'nearest' });
    };
    const escolher = i => {
      const v = itens[i]; if (v == null) return;
      input.value = v; fechar();
      silencio = true;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      silencio = false;
      if (aoEscolher) aoEscolher(v);
    };
    const desenhar = ({ lista, aviso }) => {
      box.innerHTML = '';
      itens = lista.slice(0, MAX_ITENS); ativo = -1;
      if (!itens.length) {
        const m = document.createElement('div'); m.className = 'eq-msg'; m.textContent = aviso || 'Sem opções.';
        box.appendChild(m); return;
      }
      itens.forEach((v, i) => {
        const d = document.createElement('div');
        d.className = 'eq-item'; d.dataset.i = i; d.textContent = v; d.title = v; d.setAttribute('role', 'option');
        box.appendChild(d);
      });
      if (lista.length > MAX_ITENS) {
        const m = document.createElement('div'); m.className = 'eq-msg';
        m.textContent = `+${lista.length - MAX_ITENS} opções… continue digitando para filtrar.`;
        box.appendChild(m);
      }
    };
    const abrir = async () => {
      if (input.disabled || input.readOnly) return;
      const meu = ++ticket;
      box.style.top = (input.offsetTop + input.offsetHeight + 2) + 'px';
      box.hidden = false;
      try { if (typeof syncTfVars === 'function') syncTfVars(); } catch (e) { /* ignora */ }
      box.innerHTML = '<div class="eq-msg">Carregando…</div>';
      let r;
      try { r = await obterOpcoes(input.value); }
      catch (e) { r = { lista: [], aviso: 'Não foi possível carregar da API. Você pode digitar manualmente.' }; }
      if (meu !== ticket || box.hidden) return;
      desenhar(r);
    };

    input.addEventListener('focus', abrir);
    input.addEventListener('click', () => { if (box.hidden) abrir(); });
    input.addEventListener('input', () => { if (!silencio) abrir(); });
    input.addEventListener('blur', fechar);
    input.addEventListener('keydown', e => {
      if (box.hidden) { if (e.key === 'ArrowDown') { e.preventDefault(); abrir(); } return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); if (itens.length) marcar((ativo + 1) % itens.length); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (itens.length) marcar((ativo - 1 + itens.length) % itens.length); }
      else if (e.key === 'Enter') { if (ativo >= 0) { e.preventDefault(); escolher(ativo); } else fechar(); }
      else if (e.key === 'Escape') { e.stopPropagation(); fechar(); }   // não deixa o Esc fechar o modal junto
      else if (e.key === 'Tab') fechar();
    });
    box.addEventListener('mousedown', e => {
      e.preventDefault();   // mantém o foco no campo
      const it = e.target.closest('.eq-item');
      if (it) escolher(Number(it.dataset.i));
    });
  }

  /* ---------- liga nos formulários ---------- */
  function ligar(form) {
    if (form.dataset.eq) return;
    const eq = form.querySelector('input[name="equipe"]');
    if (!eq) return;
    const cond = form.querySelector('input[name="condutor"], input[name="nome"]');
    form.dataset.eq = '1';

    carregar().catch(err => {
      console.error('equipes.js:', err);
      if (typeof toast === 'function') toast('Equipes: ' + err.message, 'err');
    });

    criarCombo(eq, async txt => {
      const eqs = await carregar();
      return {
        lista: filtrar(eqs.map(e => e.nome), txt),
        aviso: eqs.length ? 'Nenhuma equipe encontrada. Você pode digitar livremente.' : 'A API não retornou equipes.',
      };
    }, () => { if (cond && !cond.value && !cond.disabled) cond.focus(); });   // escolheu a equipe → vai para o condutor

    if (cond) criarCombo(cond, async txt => {
      const eqs = await carregar();
      const equipe = eqs.find(e => norm(e.nome) === norm(eq.value));
      if (!equipe) return { lista: [], aviso: 'Escolha a equipe na lista para ver os membros. Você também pode digitar o nome.' };
      if (!equipe.membros.length) return { lista: [], aviso: 'Esta equipe não tem membros na API. Digite o nome.' };
      return { lista: filtrar(equipe.membros, txt), aviso: 'Ninguém com esse nome nesta equipe. Você pode digitar livremente.' };
    });
  }

  function varrer(no) {
    if (!no || no.nodeType !== 1) return;
    if (no.matches('form')) ligar(no);
    else no.querySelectorAll('form').forEach(ligar);
  }

  function iniciar() {
    const alvo = document.getElementById('modal-root') || document.body;
    new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(varrer))).observe(alvo, { childList: true, subtree: true });
    varrer(alvo);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();

  // ajuda para testar no console (F12)
  window.EQUIPES = { carregar, criarCombo, get bruto() { return bruto; } };
})();