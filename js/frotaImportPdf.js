'use strict';
(function () {
  const CFG = {
    PDFJS: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    PDFJS_WORKER: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
    TESSERACT: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
    OCR_FALLBACK: false,
    MIN_CHARS_TEXTO: 25,
    TOL_VALOR: 0.01,
    DEBUG: true,
    TIPOS_GUARDADOS: ['fatura', 'faturaMulta', 'faturaRastreador', 'boleto', 'contratoFechado', 'contratoAberto', 'resumoCarros', 'resumoSubst', 'multa'],
    EXIGIDOS: {
      locacao: ['numero', 'valorTotal', 'vencimento', 'placa'],
      multa: ['numero', 'valorTotal', 'vencimento', 'placa', 'ait'],
      rastreador: ['numero', 'valorTotal', 'vencimento'],
    },
    MOSTRAR_BOLETOS_AVULSOS: true,
    CAMPOS: {
      locadora: 'locadora',
      contrato: 'contrato',
      vencimento: 'vencimento',
      kmSaida: 'kmSaida',
      kmAtual: 'kmAtual',
      dataKmAtual: 'dataKmAtual',
      kmTotalRodado: 'kmTotalRodado',
      valorLocacao: null,
      valorTotal: 'valorTotalBoleto',
    },
  };
  const stripAcc = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const U = s => stripAcc(s).toUpperCase();
  const brl = s => { if (s == null) return null; const n = Number(String(s).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const kmNum = s => { const n = Number(String(s).replace(/\./g, '')); return Number.isFinite(n) ? n : null; };
  const dmy = s => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
  const dmyHm = (d, hm) => { const iso = dmy(d); return iso ? (hm ? `${iso}T${hm}` : iso) : null; };
  const r2 = n => Math.round(n * 100) / 100;
  const PLACA_G = /\b[A-Z]{3}\d[A-Z0-9]\d{2}\b/g;
  const placasEm = text => Array.from(new Set(U(text).match(PLACA_G) || []));
  const normPlaca = p => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const normAlnum = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const digs = s => String(s || '').replace(/\D/g, '');
  const fmtBRL = n => (n == null ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n));
  const fmtDataBR = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'; };
  const parseData = s => { if (!s) return null; const d = new Date(String(s).length === 10 ? s + 'T00:00' : s); return isNaN(d) ? null : d; };
  const novoId = () => (typeof uid === 'function' ? uid() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  const RE_LINHA = /\d{5}[.\s]?\d{5}\s+\d{5}[.\s]?\d{6}\s+\d{5}[.\s]?\d{6}\s+\d\s+\d{14}/;
  function classificarPagina(lines) {
    const T = U(lines.join('\n'));
    const flat = T.replace(/\s+/g, ' ');
    const ehFatura = /FATURA\s*\/\s*DUPLICATA/.test(T);
    const ehBoleto = /FICHA DE COMPENSACAO|PAGAVEL EM QUALQUER BANCO|RECIBO DO (PAGADOR|SACADO)/.test(T) || RE_LINHA.test(flat);
    if (ehBoleto && !ehFatura && !/DESCRICAO\s+VALOR/.test(T)) return 'boleto';
    if (ehFatura) return /MULTA DE TRANSITO/.test(T) ? 'faturaMulta' : 'fatura';
    if (/FATURA\s*NFE/.test(T) && /TELEMETRIA|RASTREA/.test(T)) return 'faturaRastreador';
    if (/RESUMO DE CARROS UTILIZADOS/.test(T)) return 'resumoCarros';
    if (/RESUMO DE SUBSTITUICOES/.test(T)) return 'resumoSubst';
    if (/CONTRATO DE ALUGUEL DE CARROS/.test(T)) return /\bFECHADO\b/.test(T) ? 'contratoFechado' : 'contratoAberto';
    if (/AUTO DE INFRACAO|NOTIFICACAO DE (AUTUACAO|PENALIDADE)|\bAIT\b|CODIGO DA INFRACAO/.test(T)) return 'multa';
    if (ehBoleto) return 'boleto';
    if (/CARTEIRA NACIONAL DE HABILITACAO|PERMISO DE CONDUCCION|REPUBLICA FEDERATIVA DO BRASIL/.test(T)) return 'cnh';
    if (/ADICAO DE CONDUTOR|^OUTLOOK/m.test(T)) return 'email';
    return 'outro';
  }
  const ANCORAS = ['fatura', 'faturaMulta', 'faturaRastreador'];
  function ancoraDe(docs, d) {
    const mesmas = docs.filter(x => x.arquivo === d.arquivo && ANCORAS.includes(x.tipo) && x !== d);
    let ant = null, prox = null;
    for (const x of mesmas) {
      if (x.pagina < d.pagina && (!ant || x.pagina > ant.pagina)) ant = x;
      if (x.pagina > d.pagina && (!prox || x.pagina < prox.pagina)) prox = x;
    }
    return ant || prox || null;
  }
  // Número do contrato da locadora: 4 letras + 6 a 9 números (ex.: AGCF007939 ou AGCF007939010)
  const RE_CONTRATO = /\b(?:N[°ºo]\.?\s*|CONTRATO\s+)([A-Z]{4}\d{6,9})\b/;
  const RE_FATURA_REF = /\b([A-Z]{4,6})\s?-\s?(\d{5,8})\b/;
  function parseFatura(lines) {
    const text = lines.join('\n');
    const d = { placas: [] };
    let m = text.match(/FATURA\s*\/\s*DUPLICATA\s*N[º°o]?\.?\s*:?\s*([A-Z]{2,}\s*-\s*\d+)/i);
    d.numero = m ? m[1].replace(/\s+/g, '') : null;
    if (!d.numero) { m = text.match(/Fatura\s+(\d{4,})/i); d.numero = m ? m[1] : null; }
    m = lines.slice(0, 12).join('\n').match(/([A-ZÀ-Ú][A-ZÀ-Ú0-9 .&'-]*?\s(?:S\/A|S\.A\.?|LTDA|EIRELI))(?![A-Z])/);
    d.locadora = m ? m[1].trim() : null;
    m = text.match(/CNPJ\s*[-:]?\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/);
    d.cnpjLocadora = m ? m[1] : null;
    m = text.match(/CONTRATO\s+([A-Z]{4}\d{6,9})\b/);
    d.contrato = m ? m[1] : null;
    m = text.match(/DATA DE EMISS[ÃA]O:?\s*(\d{2}\/\d{2}\/\d{4})/i);
    d.emissao = m ? dmy(m[1]) : null;
    const iDesc = lines.findIndex(l => /DESCRI[ÇC][ÃA]O\s+VALOR/i.test(l));
    const iVenc = lines.findIndex(l => /VENCIMENTO\s+CONDI/i.test(l));
    const itens = [];
    if (iDesc >= 0) {
      const fim = iVenc > iDesc ? iVenc : iDesc + 6;
      let pend = [];
      for (const l of lines.slice(iDesc + 1, fim)) {
        const mm = l.match(/^(.*?)\s*R\$\s*([\d.]+,\d{2})\s*$/);
        if (mm) {
          const desc = (mm[1].trim() || pend.join(' ')).trim();
          if (desc) itens.push({ descricao: desc, valor: brl(mm[2]) });
          pend = [];
        } else pend.push(l.trim());
      }
    }
    d.itens = itens;
    d.descricao = itens.map(i => i.descricao).join(' | ') || null;
    d.valor = itens.length ? r2(itens.reduce((a, i) => a + (i.valor || 0), 0)) : null;
    if (iVenc >= 0) {
      for (const l of lines.slice(iVenc + 1, iVenc + 4)) {
        const mm = l.match(/(\d{2}\/\d{2}\/\d{4})\s+(.*?)\s*R\$\s*([\d.]+,\d{2})/);
        if (mm) { d.vencimento = dmy(mm[1]); d.condicaoPagamento = mm[2].trim() || null; d.valorTotal = brl(mm[3]); break; }
      }
    }
    if (!d.vencimento) { m = text.match(/VENCIMENTO[\s\S]{0,80}?(\d{2}\/\d{2}\/\d{4})/i); d.vencimento = m ? dmy(m[1]) : null; }
    if (d.valorTotal == null) { m = text.match(/VALOR TOTAL[\s\S]{0,120}?R\$\s*([\d.]+,\d{2})/i); d.valorTotal = m ? brl(m[1]) : null; }
    return d;
  }
  function parseFaturaMulta(lines) {
    const d = parseFatura(lines);
    const text = lines.join('\n');
    d.textoNorm = normAlnum(text);
    const iL = lines.findIndex(l => /RESSARCIMENTO DE DESPESA/.test(U(l)));
    let placas = [];
    if (iL >= 0) {
      let jL = lines.findIndex((l, k) => k >= iL && /PLACA\(S\)/.test(U(l)));
      let fim = jL >= 0 ? jL : Math.min(lines.length - 1, iL + 8);
      if (jL >= 0 && !placasEm(lines[jL]).length && lines[jL + 1]) fim = jL + 1;
      const desc = lines.slice(iL, fim + 1)
        .filter(l => !/VENCIMENTO\s+CONDI|^\d{2}\/\d{2}\/\d{4}\s.*R\$|VALOR TOTAL/.test(U(l)))
        .join(' ')
        .replace(/R\$\s*[\d.]+,\d{2}/g, ' ')
        .replace(/\s+/g, ' ').trim();
      if (desc) d.descricao = desc;
      const mp = /PLACA\(S\)\s*:?\s*(.*)$/.exec(U(desc));
      if (mp) placas = placasEm(mp[1]);
    }
    d.placas = placas.length ? placas : placasEm(text);
    d.aitNumero = acharNumeroAit(lines);
    return d;
  }
  function parseFaturaRastreador(lines) {
    const d = parseFatura(lines);
    const text = lines.join('\n');
    const m = text.match(/FATURA\s*NFE\s*N[º°o]?\.?\s*:?\s*([A-Z]{2,}\s*-\s*\d+)/i);
    d.numero = m ? m[1].replace(/\s+/g, '') : d.numero;
    const c = U(d.descricao || '').match(/\b([A-Z]{4}\d{6,})\b/);
    d.contratoLocadora = c ? c[1] : null;
    d.placas = [];
    return d;
  }
  function parseContrato(lines) {
    const text = lines.join('\n');
    const d = { placas: placasEm(text) };
    let m = text.match(RE_CONTRATO);
    d.contrato = m ? m[1] : ((text.match(/\b([A-Z]{4}\d{6,9})\b/) || [])[1] || null);
    m = text.match(/N[°º]\s*([A-Z]{4}\d{6,})\b/);
    d.contratoNumero = m ? m[1] : ((text.match(/\b([A-Z]{4}\d{9})\b/) || [])[1] || null);
    m = text.match(RE_FATURA_REF);
    d.faturaRef = m ? `${m[1]}-${m[2]}` : null;
    m = text.match(/Ve[íi]culo:\s*([A-Z]{3}\d[A-Z0-9]\d{2})\s+(.+?)(?=\s+Custo\b|$)/m);
    d.placa = m ? m[1] : null; d.modelo = m ? m[2].trim() : null;
    m = text.match(/Grupo Cobrado:\s*(.+?)(?=\s+Danos\b|\s+Sa[íi]da|$)/m);
    d.grupoCobrado = m ? m[1].trim() : null;
    m = text.match(/Sa[íi]da\s*\/\s*Vig[êe]ncia Seguro:\s*(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})[^\n]*?Km:\s*([\d.]+)/);
    if (m) { d.saida = dmyHm(m[1], m[2]); d.kmSaida = kmNum(m[3]); }
    m = text.match(/Retorno\s*\/\s*Vig[êe]ncia Seguro:\s*(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})[^\n]*?Km:\s*([\d.]+)/);
    if (m) { d.retorno = dmyHm(m[1], m[2]); d.kmRetorno = kmNum(m[3]); }
    m = text.match(/KM Utilizado:\s*([\d.]+)/i);
    d.kmUtilizado = m ? kmNum(m[1]) : null;
    m = text.match(/TOTAL GERAL\s+([\d.]*\d,\d{2})/i);
    d.totalGeral = m ? brl(m[1]) : null;
    return d;
  }
  const RE_ROW_CARROS = /\b([A-Z]{3}\d[A-Z0-9]\d{2})\s+(.+?)\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})\s+\d+\s+\d+\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/;
  const RE_ROW_SUBST = /\b([A-Z]{3}\d[A-Z0-9]\d{2})\s+(.+?)\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?=\s|$)/;
  const rowFrom = m => ({ placa: m[1], modelo: m[2].trim(), saida: dmyHm(m[3], m[4]), retorno: dmyHm(m[5], m[6]), kmInicial: kmNum(m[7]), kmFinal: kmNum(m[8]), kmRodado: kmNum(m[9]) });
  function parseResumoCarros(lines) {
    const text = lines.join('\n');
    const d = { placas: placasEm(text), rows: [] };
    const m0 = text.match(RE_CONTRATO); d.contrato = m0 ? m0[1] : null;
    for (const l of lines) { const m = l.match(RE_ROW_CARROS); if (m) d.rows.push(rowFrom(m)); }
    let m = text.match(/Km Total Rodado:?\s*([\d.]+)/i);
    d.kmTotalRodado = m ? kmNum(m[1]) : null;
    m = text.match(/Franquia Mensal de Km:?\s*-?\s*([\d.]+)/i);
    d.franquiaKm = m ? kmNum(m[1]) : null;
    m = text.match(/(\d{2}\/\d{2}\/\d{4})\s+a\s+(\d{2}\/\d{2}\/\d{4})/);
    if (m) d.periodo = { inicio: dmy(m[1]), fim: dmy(m[2]) };
    d.semExcedente = /Sem\s+cobran[çc]a/i.test(text);
    return d;
  }
  function parseResumoSubst(lines) {
    const text = lines.join('\n');
    const d = { placas: placasEm(text), rows: [] };
    const m0 = text.match(RE_CONTRATO); d.contrato = m0 ? m0[1] : null;
    for (const l of lines) { const m = l.match(RE_ROW_SUBST); if (m) d.rows.push(rowFrom(m)); }
    return d;
  }
  function parseBoleto(lines) {
    const text = lines.join('\n');
    const flat = text.replace(/\s+/g, ' ');
    const flatU = U(flat);
    const d = { placas: placasEm(text) };
    let m = text.match(/Fatura\s+(\d{4,})/i);
    d.numeroDigitos = m ? m[1] : null;
    m = flatU.match(/N[O°º.]*\s*DO DOCUMENTO\s*:?\s*([A-Z0-9][A-Z0-9./-]{3,})/);
    d.numeroDoc = m ? m[1] : null;
    m = flat.match(/(\d{5}[.\s]?\d{5}\s+\d{5}[.\s]?\d{6}\s+\d{5}[.\s]?\d{6}\s+\d\s+\d{14})/);
    d.linhaDigitavel = m ? m[1].replace(/\s+/g, ' ').trim() : null;
    m = flatU.match(/NOSSO\s*NUMERO\s*:?\s*([\d./-]{5,})/);
    d.nossoNumero = m ? m[1] : null;
    m = flatU.match(/VENCIMENTO\s*:?\s*(\d{2}\/\d{2}\/\d{4})/);
    if (!m) { const v = valorDoCampo(lines, /VENCIMENTO/); m = v && /(\d{2}\/\d{2}\/\d{4})/.exec(v); }
    d.vencimento = m ? dmy(m[1]) : null;
    m = flatU.match(/(?:\(=\)\s*)?VALOR (?:DO DOCUMENTO|COBRADO)\s*:?\s*(?:R\$\s*)?([\d.]+,\d{2})/);
    if (!m) { const v = valorDoCampo(lines, /VALOR DO DOCUMENTO/); m = v && /([\d.]+,\d{2})/.exec(v); }
    d.valor = m ? brl(m[1]) : null;
    m = flat.match(/Benefici[áa]rio\s*:?\s*(.+?)(?=\s+(?:CNPJ|CPF|Ag[êe]ncia|Vencimento|Data)\b|$)/i);
    d.beneficiario = m ? m[1].trim() : null;
    m = flatU.match(/\b([A-Z]{4}\d{6,9})\b/);
    d.contratoRef = m ? m[1] : null;
    if (/MULTA DE TRANSITO|RESSARCIMENTO[^.]{0,40}MULTA|\bAIT\b/.test(flatU)) d.categoria = 'Multa';
    else if (/RASTREA|TELEMETRIA/.test(flatU)) d.categoria = 'Rastreador';
    else d.categoria = 'Locação';
    return d;
  }
  function valorDoCampo(lines, reLabel) {
    for (let i = 0; i < lines.length; i++) {
      const m = reLabel.exec(U(lines[i]));
      if (!m) continue;
      let v = lines[i].slice(m.index + m[0].length).replace(/^[\s:.\-–]+/, '').trim();
      if (!v && lines[i + 1]) v = lines[i + 1].trim();
      if (v) return v;
    }
    return null;
  }
  const primeiroValor = (lines, labels) => { for (const re of labels) { const v = valorDoCampo(lines, re); if (v) return v; } return null; };
  const RE_TOKEN_AIT = /\b(?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{5,19}\b/g;
  const RE_PLACA_UNICA = /^[A-Z]{3}\d[A-Z0-9]\d{2}$/;
  const RE_DATA_HIFEN = /^\d{2}-\d{2}-\d{4}$/;

  function tokenAit(s) {
    const u = U(s).replace(/\([^)]*\)/g, ' ');
    const toks = u.match(RE_TOKEN_AIT) || [];
    return toks.find(t => !RE_PLACA_UNICA.test(t) && !RE_DATA_HIFEN.test(t)) || null;
  }
  function acharNumeroAit(lines) {
    const rotulos = [
      { re: /N(?:UMERO|[O°º.]+)\s*DO\s*AIT/, linhas: 3 },
      { re: /AUTO DE INFRACAO\s*(?:N[O°º.]*)?\s*[:\-]/, linhas: 3 },
      { re: /\bAIT\b/, linhas: 1 },
    ];
    for (const { re, linhas } of rotulos) {
      for (let i = 0; i < lines.length; i++) {
        const m = re.exec(U(lines[i]));
        if (!m) continue;
        let t = tokenAit(lines[i].slice(m.index + m[0].length));
        if (t) return t;
        for (let k = 1; k <= linhas && lines[i + k] != null; k++) {
          t = tokenAit(lines[i + k]);
          if (t) return t;
        }
      }
    }
    return null;
  }
  function parseMulta(lines) {
    const text = lines.join('\n');
    const d = {};
    const vp = valorDoCampo(lines, /PLACA(?: DO VEICULO)?/);
    const pl = vp ? placasEm(vp) : [];
    d.placas = pl.length ? pl : placasEm(text);
    d.numero = acharNumeroAit(lines);
    if (!d.numero && CFG.DEBUG) {
      console.warn('[frotaImportPdf] número do AIT não encontrado. Linhas com "AIT":',
        lines.map((l, i) => [i, l]).filter(([, l]) => /\bAIT\b|AUTO DE INFRA/.test(U(l))));
    }
    const vC = primeiroValor(lines, [/CODIGO DA INFRACAO/, /COD\.?\s*(?:DA )?INFRACAO/, /ENQUADRAMENTO/]);
    const tC = vC ? (vC.match(/\d{3,5}(?:-\d{1,2})?/) || [])[0] : null;
    d.codigo = tC || null;
    let local = primeiroValor(lines, [/LOCAL DA INFRACAO/, /LOCAL DO FATO/, /^LOCAL\b/]);
    if (!local) {
      const l = lines.find(x => /^(?:[A-Z]{2}|BR)[- ]?\d{3}\b/.test(U(x).trim()));
      if (l) local = l.trim();
    }
    d.local = local ? local.replace(/\s+/g, ' ') : null;
    let data = null, hora = null;
    const vD = primeiroValor(lines, [/DATA\s*\/\s*HORA(?: DA INFRACAO)?/, /DATA E HORA(?: DA INFRACAO)?/, /DATA DA INFRACAO/]);
    if (vD) {
      const m = /(\d{2}\/\d{2}\/\d{4})(?:\s*(?:AS|-|,)?\s*(\d{2}:\d{2}))?/i.exec(vD);
      if (m) { data = dmy(m[1]); hora = m[2] || null; }
    }
    if (!hora) {
      const vH = valorDoCampo(lines, /\bHORA(?: DA INFRACAO)?\b/);
      const mh = vH && /\d{2}:\d{2}/.exec(vH);
      if (mh) hora = mh[0];
    }
    if (!data) {
      const m = /(\d{2}\/\d{2}\/\d{4})\s*(?:AS|-|,)?\s*(\d{2}:\d{2})?/i.exec(text);
      if (m) { data = dmy(m[1]); hora = hora || m[2] || null; }
    }
    d.dataInfracao = data; d.horaInfracao = hora;
    return d;
  }
  function parsePagina(tipo, lines) {
    switch (tipo) {
      case 'fatura': return parseFatura(lines);
      case 'faturaMulta': return parseFaturaMulta(lines);
      case 'faturaRastreador': return parseFaturaRastreador(lines);
      case 'contratoFechado': case 'contratoAberto': return parseContrato(lines);
      case 'resumoCarros': return parseResumoCarros(lines);
      case 'resumoSubst': return parseResumoSubst(lines);
      case 'boleto': return parseBoleto(lines);
      case 'multa': return parseMulta(lines);
      default: return {};
    }
  }
  const preenchido = v => v != null && v !== '' && !(typeof v === 'number' && !Number.isFinite(v));
  const camposDoItem = {
    locacao: g => {
      const f = g.fatura || {};
      return { numero: f.numero, valorTotal: f.valorTotal, vencimento: f.vencimento, placa: g.placa, kmTotalRodado: g.kmTotalRodado };
    },
    multa: it => {
      const f = it.fatura || {}, a = it.ait || {};
      return { numero: f.numero, valorTotal: f.valorTotal, vencimento: f.vencimento, placa: it.placa, ait: a.numero, dataInfracao: a.dataInfracao };
    },
    rastreador: it => {
      const f = it.fatura || {};
      return { numero: f.numero, valorTotal: f.valorTotal, vencimento: f.vencimento, placa: it.placa };
    },
  };
  function camposFaltando(tipo, item) {
    if (!item || !item.fatura) return ['fatura (página de fatura não encontrada)'];
    const v = camposDoItem[tipo](item);
    return (CFG.EXIGIDOS[tipo] || []).filter(c => !preenchido(v[c]));
  }
  const atendeExigidos = (tipo, item) => camposFaltando(tipo, item).length === 0;
  function consolidarMultas(docs) {
    const fats = docs.filter(d => d.tipo === 'faturaMulta');
    const aits = [];
    for (const d of docs.filter(x => x.tipo === 'multa')) {
      const x = d.dados;
      if (!x.numero && !x.codigo && !x.dataInfracao) continue;
      const n = normAlnum(x.numero);
      const chave = n || [(x.placas || [])[0], x.dataInfracao, x.horaInfracao].join('|');
      let a = aits.find(y => y.chave === chave);
      if (!a) { a = { chave, numeroN: n, numero: null, codigo: null, local: null, dataInfracao: null, horaInfracao: null, placas: [], ancoras: [], arquivo: d.arquivo, pagina: d.pagina, usado: false }; aits.push(a); }
      for (const k of ['numero', 'codigo', 'local', 'dataInfracao', 'horaInfracao']) if (!a[k] && x[k]) a[k] = x[k];
      a.placas = Array.from(new Set(a.placas.concat(x.placas || [])));
      const anc = ancoraDe(docs, d);
      if (anc && !a.ancoras.includes(anc)) a.ancoras.push(anc);
    }
    const montar = (f, a, ambigua) => {
      const avisos = [];
      const aitNum = (a && a.numero) || (f && f.dados.aitNumero) || null;
      const placa = (f && (f.dados.placas || [])[0]) || (a && a.placas[0]) || null;
      if (!f) avisos.push('AIT sem fatura de ressarcimento correspondente: valor, vencimento e fatura não identificados (não será importada).');
      if (!a) avisos.push('Fatura de multa sem página de AIT correspondente: código, local e data/hora da infração não identificados.');
      if (f && f.dados.valorTotal == null) avisos.push('Valor total da fatura de multa não identificado.');
      if (a && !a.dataInfracao) avisos.push('Data da infração não identificada: a multa será atribuída ao condutor atual da locação (aquele sem data de fim), se houver.');
      if (ambigua) avisos.push('Há mais de uma multa para esta placa e o pareamento fatura × AIT foi feito por proximidade das páginas. Confira antes de importar.');
      if (!placa) avisos.push('Placa não identificada.');
      return {
        placa, avisos, boletos: [], docFatura: f || null,
        arquivos: Array.from(new Set([f && f.arquivo, a && a.arquivo].filter(Boolean))),
        fatura: f ? {
          numero: f.dados.numero, valorTotal: f.dados.valorTotal, vencimento: f.dados.vencimento,
          descricao: f.dados.descricao, contratoLocadora: f.dados.contrato, locadora: f.dados.locadora, emissao: f.dados.emissao,
        } : null,
        ait: (a || aitNum) ? {
          numero: aitNum, codigo: a ? a.codigo : null, local: a ? a.local : null,
          dataInfracao: a ? a.dataInfracao : null, horaInfracao: a ? a.horaInfracao : null,
        } : null,
      };
    };
    const itens = [];
    for (const f of fats) {
      const fp = f.dados.placas || [];
      const cands = aits.filter(a => !a.usado && (a.placas.some(p => fp.includes(p)) || a.ancoras.includes(f)));
      let a = cands.find(c => c.numeroN && f.dados.textoNorm && f.dados.textoNorm.includes(c.numeroN));
      let ambigua = false;
      if (!a && cands.length) {
        a = cands.find(c => c.ancoras.includes(f));
        if (!a) {
          const mesmo = cands.filter(c => c.arquivo === f.arquivo)
            .sort((x, y) => Math.abs(x.pagina - f.pagina) - Math.abs(y.pagina - f.pagina));
          a = mesmo[0] || cands[0];
          ambigua = cands.length > 1;
        }
      }
      if (a) a.usado = true;
      itens.push(montar(f, a, ambigua));
    }
    for (const a of aits.filter(x => !x.usado)) itens.push(montar(null, a, false));
    return itens;
  }
  const dataHoraMulta = a => (a && a.dataInfracao) ? a.dataInfracao + 'T' + (a.horaInfracao || '00:00') : '';
  function escolherLocacao(placa, dtStr, locs) {
    const p = normPlaca(placa);
    if (!p) return null;
    const cand = locs.filter(l => normPlaca(l.placa) === p);
    if (!cand.length) return null;
    const dt = parseData(dtStr);
    if (dt) {
      const dentro = cand.find(l => {
        const ini = parseData(String(l.retiradaReal || l.inicioContrato || '').slice(0, 10));
        const fim = l.devolucaoReal ? parseData(l.devolucaoReal)
          : (l.status === 'Em uso' ? new Date(Date.now() + 86400000) : parseData(l.dataDevolucaoPrevista));
        return ini && dt >= ini && (!fim || dt <= fim);
      });
      if (dentro) return dentro;
    }
    return cand[0];
  }
  const semValor = v => v == null || String(v).trim() === '';
  const fimDoDia = s => { if (semValor(s)) return null; const t = String(s).trim(); return parseData(t.length === 10 ? t + 'T23:59:59' : t); };
  const porInicioDesc = (a, b) => String(b.inicio || '').localeCompare(String(a.inicio || ''));

  function resolverCondutor(loc, dtStr) {
    if (!loc) return { nome: null, criterio: null };
    const lista = (loc.condutores || []).filter(c => c && c.nome && !semValor(c.inicio));
    const d = parseData(dtStr);
    if (d) {
      const hits = lista.filter(c => {
        const ini = parseData(c.inicio), fim = fimDoDia(c.fim);
        return ini && d >= ini && (!fim || d <= fim);
      }).sort(porInicioDesc);
      if (hits.length) return { nome: hits[0].nome, criterio: 'periodo' };
    }
    const atuais = lista.filter(c => semValor(c.fim)).sort(porInicioDesc);
    if (atuais.length) return { nome: atuais[0].nome, criterio: 'atual' };

    return { nome: null, criterio: null };
  }

  function condutorDoPeriodo(loc, dtStr) {
    return resolverCondutor(loc, dtStr).nome;
  }

  function aplicarMultaNaLocacao(loc, it, refs) {
    const next = JSON.parse(JSON.stringify(loc));

    next.ocorrencias = next.ocorrencias || [];

    const f = it.fatura || {}, a = it.ait || {};
    const res = resolverCondutor(next, dataHoraMulta(a));
    const condutor = res.nome;
    const reg = {
      placa: normPlaca(it.placa) || next.placa, tipo: 'Multa',
      dataInfracao: a.dataInfracao || '', horaInfracao: a.horaInfracao || '',
      auto: a.numero || '', codigo: a.codigo || '', valor: f.valorTotal,
      identificacao: condutor ? 'Condutor identificado' : 'Pendente', envioDesconto: 'Não',
      descricao: f.descricao || 'Ressarcimento de despesa - multa de trânsito',
      localInfracao: a.local || '', condutor: condutor || '',
      condutorCriterio: res.criterio || '',     // 'periodo' | 'atual' | ''
      faturaNumero: f.numero || '', vencimentoFatura: f.vencimento || '',
      origemImportacao: 'pdf', importadoEm: new Date().toISOString(),
    };
    const ref = refs && it.docFatura && refs.get(it.docFatura.arquivo);
    if (ref) reg.arquivo = ref;
    const nAuto = normAlnum(reg.auto);
    const existente = next.ocorrencias.find(o => o.tipo === 'Multa' &&
      ((nAuto && normAlnum(o.auto) === nAuto) || (reg.faturaNumero && o.faturaNumero === reg.faturaNumero)));
    if (existente) {
      const manter = { id: existente.id, envioDesconto: existente.envioDesconto };
      if (existente.identificacao && existente.identificacao !== 'Pendente') manter.identificacao = existente.identificacao;
      Object.assign(existente, reg, manter);
    } else {
      next.ocorrencias.push(Object.assign({ id: novoId() }, reg));
    }
    anexarBoletos(next, it.boletos, refs);
    return { next, condutor, criterio: res.criterio, atualizada: !!existente };
  }
  function consolidarRastreadores(docs) {
    const contratos = docs.filter(d => d.tipo === 'contratoFechado' || d.tipo === 'contratoAberto');
    return docs.filter(d => d.tipo === 'faturaRastreador').map(f => {
      const x = f.dados, avisos = [];
      const bate = c => c.dados.contratoNumero && c.dados.contratoNumero === x.contratoLocadora;
      const ref = contratos.find(c => c.tipo === 'contratoFechado' && bate(c)) || contratos.find(bate) || null;
      const placa = ref ? (ref.dados.placa || (ref.dados.placas || [])[0] || null) : null;
      if (!x.numero) avisos.push('Número da FATURA NFE não identificado.');
      if (x.valorTotal == null) avisos.push('VALOR TOTAL da fatura não identificado (não será importada).');
      if (!x.contratoLocadora) avisos.push('Contrato da locadora não encontrado na descrição.');
      if (!placa) avisos.push('Placa não identificada (o contrato de aluguel não está nos PDFs): escolha a locação manualmente.');
      return {
        placa, contratoLocadora: x.contratoLocadora, modelo: ref ? ref.dados.modelo : null, avisos, boletos: [], docFatura: f,
        arquivos: [f.arquivo],
        fatura: { numero: x.numero, descricao: x.descricao, vencimento: x.vencimento, valorTotal: x.valorTotal, locadora: x.locadora, emissao: x.emissao },
      };
    });
  }
  function acharLocacaoRastreador(it, locs) {
    const p = normPlaca(it.placa);
    if (p) { const l = locs.find(x => normPlaca(x.placa) === p); if (l) return l; }
    const c = normAlnum(it.contratoLocadora);
    return (c && locs.find(x => x.faturaLocadora && normAlnum(x.faturaLocadora.contratoLocadora) === c)) || null;
  }
  function aplicarRastreadorNaLocacao(loc, it, refs) {
    const next = JSON.parse(JSON.stringify(loc));
    const f = it.fatura || {}, antes = next.rastreador || {};
    const ref = refs && it.docFatura && refs.get(it.docFatura.arquivo);
    next.rastreador = Object.assign({}, antes, {
      possui: 'Sim', faturaNumero: f.numero || '', descricao: f.descricao || '', vencimento: f.vencimento || '',
      valor: f.valorTotal, contratoLocadora: it.contratoLocadora || '', locadora: f.locadora || '',
      origemImportacao: 'pdf', importadoEm: new Date().toISOString(), arquivos: it.arquivos || [],
      arquivo: ref || antes.arquivo || undefined,
    });
    anexarBoletos(next, it.boletos, refs);
    return { next, substituiu: !!(antes.faturaNumero && antes.faturaNumero !== f.numero) };
  }
  const chaveBoleto = b => normAlnum(b.linhaDigitavel) || normAlnum(b.nossoNumero) || [normAlnum(b.faturaNumero), b.valor, b.vencimento].join('|');
  function registroBoleto(doc, origem, faturaNumero) {
    const x = doc.dados;
    return {
      id: novoId(), origem, categoria: x.categoria || '', faturaNumero: faturaNumero || x.numeroDigitos || '',
      numeroDocumento: x.numeroDoc || '', linhaDigitavel: x.linhaDigitavel || '', nossoNumero: x.nossoNumero || '',
      vencimento: x.vencimento || '', valor: x.valor, beneficiario: x.beneficiario || '',
      arquivo: doc.arquivo, pagina: doc.pagina,
      origemImportacao: 'pdf', importadoEm: new Date().toISOString(),
    };
  }
  function casaNumero(b, numeroFatura) {
    const f = digs(numeroFatura);
    if (!f) return false;
    for (const n of [digs(b.numeroDigitos), digs(b.numeroDoc)]) {
      if (n && n.length >= 4 && (f === n || f.endsWith(n) || n.endsWith(f))) return true;
    }
    return false;
  }
  function casaValorVenc(b, valorTotal, vencimento) {
    return b.valor != null && valorTotal != null && Math.abs(b.valor - valorTotal) <= CFG.TOL_VALOR && !!b.vencimento && b.vencimento === vencimento;
  }
  function consolidarBoletos(docs, grupos, multas, rastreadores) {
    const alvos = [];
    grupos.forEach(g => { if (g.fatura) alvos.push({ alvo: g, doc: g.docFatura, origem: 'Fatura de locação', numero: g.fatura.numero, valor: g.fatura.valorTotal, venc: g.fatura.vencimento }); });
    multas.forEach(it => { if (it.fatura) alvos.push({ alvo: it, doc: it.docFatura, origem: 'Multa', numero: it.fatura.numero, valor: it.fatura.valorTotal, venc: it.fatura.vencimento }); });
    rastreadores.forEach(it => { if (it.fatura) alvos.push({ alvo: it, doc: it.docFatura, origem: 'Rastreador', numero: it.fatura.numero, valor: it.fatura.valorTotal, venc: it.fatura.vencimento }); });
    const soltos = [];
    for (const doc of docs.filter(d => d.tipo === 'boleto')) {
      const b = doc.dados;
      if (!b.numeroDigitos && !b.numeroDoc && !b.linhaDigitavel && b.valor == null) continue;
      const anc = ancoraDe(docs, doc);
      const alvo = alvos.find(a => casaNumero(b, a.numero))
        || alvos.find(a => casaValorVenc(b, a.valor, a.venc))
        || alvos.find(a => anc && a.doc === anc && (b.valor == null || a.valor == null || Math.abs(b.valor - a.valor) <= CFG.TOL_VALOR));
      if (alvo) {
        const reg = registroBoleto(doc, alvo.origem, alvo.numero);
        if (!alvo.alvo.boletos.some(x => chaveBoleto(x) === chaveBoleto(reg))) alvo.alvo.boletos.push(reg);
      } else {
        const reg = registroBoleto(doc, 'Avulso', '');
        reg.placa = (b.placas || [])[0] || null;
        reg.contratoRef = b.contratoRef || null;
        if (!soltos.some(x => chaveBoleto(x) === chaveBoleto(reg))) soltos.push(reg);
      }
    }
    return soltos;
  }
  function acharLocacaoBoleto(b, locs) {
    const num = b.faturaNumero || b.numeroDocumento;
    const fake = { numeroDigitos: b.faturaNumero, numeroDoc: b.numeroDocumento };
    for (const l of locs) {
      if (l.faturaLocadora && (casaNumero(fake, l.faturaLocadora.numero) || casaValorVenc(b, l.faturaLocadora.valorTotal, l.faturaLocadora.vencimento))) return l;
      if (l.rastreador && (casaNumero(fake, l.rastreador.faturaNumero) || casaValorVenc(b, l.rastreador.valor, l.rastreador.vencimento))) return l;
      if ((l.ocorrencias || []).some(o => o.tipo === 'Multa' && (casaNumero(fake, o.faturaNumero) || casaValorVenc(b, o.valor, o.vencimentoFatura)))) return l;
    }
    const c = normAlnum(b.contratoRef);
    if (c) {
      const l = locs.find(x => (x.faturaLocadora && normAlnum(x.faturaLocadora.contratoLocadora) === c) ||
        (x.rastreador && normAlnum(x.rastreador.contratoLocadora) === c) || normAlnum(x.contrato) === c);
      if (l) return l;
    }
    if (b.placa) return locs.find(l => normPlaca(l.placa) === normPlaca(b.placa)) || null;
    return null;
  }
  function anexarBoletos(next, lista, refs) {
    if (!lista || !lista.length) return 0;
    next.boletos = next.boletos || [];
    let n = 0;
    for (const b of lista) {
      const copia = Object.assign({}, b); delete copia.placa; delete copia.contratoRef;
      const nomeArq = typeof b.arquivo === 'string' ? b.arquivo : (b.arquivoNome || '');
      copia.arquivoNome = nomeArq;
      const ref = refs && refs.get(nomeArq);
      if (ref) copia.arquivo = ref; else delete copia.arquivo;   // não apaga um PDF já salvo
      const ex = next.boletos.find(x => chaveBoleto(x) === chaveBoleto(copia));
      if (ex) Object.assign(ex, copia, { id: ex.id });
      else { next.boletos.push(copia); n++; }
    }
    return n;
  }
  function consolidar(docs) {
    const mapa = new Map();
    const grupo = k => { if (!mapa.has(k)) mapa.set(k, { chave: k, docs: [] }); return mapa.get(k); };
    const comContrato = ['fatura', 'contratoFechado', 'contratoAberto', 'resumoCarros', 'resumoSubst'];
    const resto = [];
    for (const d of docs) {
      if (comContrato.includes(d.tipo) && d.dados.contrato) grupo(d.dados.contrato).docs.push(d);
      else resto.push(d);
    }
    for (const d of resto.filter(x => comContrato.includes(x.tipo))) {
      const num = d.dados.numero || d.dados.faturaRef;
      let alvo = num && Array.from(mapa.values()).find(g => g.docs.some(x => (x.dados.faturaRef === num || x.dados.numero === num) && x !== d));
      if (!alvo && d.tipo !== 'fatura') {
        const anc = ancoraDe(docs, d);
        if (anc && anc.tipo === 'fatura') alvo = Array.from(mapa.values()).find(g => g.docs.includes(anc));
      }
      (alvo || grupo('doc:' + d.arquivo + ':' + d.pagina)).docs.push(d);
    }
    const grupos = Array.from(mapa.values());
    const tiposContrato = ['contratoFechado', 'contratoAberto', 'resumoCarros', 'resumoSubst'];
    const out = grupos.map(g => {
      const pick = t => (g.docs.find(d => d.tipo === t) || {}).dados || null;
      const fatDoc = g.docs.find(d => d.tipo === 'fatura') || null;
      const fat = pick('fatura'), cf = pick('contratoFechado'), rc = pick('resumoCarros'), rs = pick('resumoSubst');
      const placas = Array.from(new Set(g.docs.flatMap(d => d.dados.placas || [])));
      const ultima = arr => (arr && arr.length ? arr[arr.length - 1] : null);
      const rowFinal = ultima(rc && rc.rows) || ultima(rs && rs.rows);
      let placa = (rc && ultima(rc.rows) && ultima(rc.rows).placa) || (cf && cf.placa) || (rs && ultima(rs.rows) && ultima(rs.rows).placa) || placas[0] || null;
      if (!placa && fatDoc) {
        const sec = docs.find(x => (tiposContrato.includes(x.tipo) || x.tipo === 'boleto') &&
          ancoraDe(docs, x) === fatDoc && (x.dados.placas || []).length);
        if (sec) { placa = sec.dados.placas[0]; if (!placas.includes(placa)) placas.push(placa); }
      }
      const kmInicial = rowFinal ? rowFinal.kmInicial : (cf ? cf.kmSaida : null);
      const kmFinal = rowFinal ? rowFinal.kmFinal : (cf ? cf.kmRetorno : null);
      const kmTotalRodado = (rc && rc.kmTotalRodado != null) ? rc.kmTotalRodado : (rowFinal ? rowFinal.kmRodado : (cf ? cf.kmUtilizado : null));
      const contrato = (g.docs.find(d => d.dados.contrato) || { dados: {} }).dados.contrato || null;
      const totalContrato = cf ? cf.totalGeral : null;
      const r = {
        chave: g.chave, contrato, placa, placas, boletos: [], docFatura: fatDoc,
        modelo: (rowFinal && rowFinal.modelo) || (cf && cf.modelo) || null,
        grupoCobrado: cf ? cf.grupoCobrado : null,
        fatura: fat ? {
          numero: fat.numero, locadora: fat.locadora, cnpjLocadora: fat.cnpjLocadora, descricao: fat.descricao,
          itens: fat.itens,
          valor: fat.valor,
          valorLocacao: fat.valor,
          valorTotal: fat.valorTotal,
          totalContrato,
          diferencaContrato: (fat.valorTotal != null && totalContrato != null) ? r2(fat.valorTotal - totalContrato) : null,
          vencimento: fat.vencimento,
          condicaoPagamento: fat.condicaoPagamento, emissao: fat.emissao,
        } : null,
        kmTotalRodado, kmInicial, kmFinal,
        dataRetorno: (rowFinal && rowFinal.retorno) || (cf && cf.retorno) || null,
        periodo: rc ? rc.periodo || null : null,
        totalGeralContrato: totalContrato,
        anexos: g.docs.map(d => ({ arquivo: d.arquivo, pagina: d.pagina, tipo: d.tipo })), avisos: [],
      };
      if (!r.placa) r.avisos.push('Não foi possível identificar a placa do veículo neste contrato.');
      if (!fat) r.avisos.push('Nenhuma página de fatura/duplicata encontrada para este contrato.');
      if (fat && fat.valorTotal == null) r.avisos.push('Valor total da fatura não identificado.');
      if (fat && r.totalGeralContrato != null && fat.valorTotal != null && Math.abs(fat.valorTotal - r.totalGeralContrato) > CFG.TOL_VALOR) {
        r.avisos.push(`Valor total da fatura (${fmtBRL(fat.valorTotal)}) difere do TOTAL GERAL do contrato (${fmtBRL(r.totalGeralContrato)}): diferença de ${fmtBRL(r2(Math.abs(fat.valorTotal - r.totalGeralContrato)))}.`);
      }
      if (rowFinal && rowFinal.kmFinal != null && rowFinal.kmInicial != null && kmTotalRodado != null && (rowFinal.kmFinal - rowFinal.kmInicial) !== kmTotalRodado) {
        r.avisos.push(`Km Total Rodado (${kmTotalRodado}) não bate com KM final − inicial (${rowFinal.kmFinal - rowFinal.kmInicial}).`);
      }
      if (kmTotalRodado == null) r.avisos.push('Km Total Rodado não identificado (falta o "Resumo de Carros Utilizados").');
      return r;
    });
    const multasTodas = consolidarMultas(docs);
    const rastreadoresTodos = consolidarRastreadores(docs);
    const motivos = [];
    const filtrar = (tipo, arr, rotulo) => arr.filter(it => {
      const falta = camposFaltando(tipo, it);
      if (!falta.length) return true;
      const id = (it.fatura && it.fatura.numero) || it.contrato || it.placa || '?';
      motivos.push(`${rotulo} ${id}: falta ${falta.join(', ')}`);
      return false;
    });
    const gruposOk = filtrar('locacao', out, 'Locação');
    const multasOk = filtrar('multa', multasTodas, 'Multa');
    const rastreadoresOk = filtrar('rastreador', rastreadoresTodos, 'Rastreador');
    const soltosTodos = consolidarBoletos(docs, gruposOk, multasOk, rastreadoresOk);
    const boletosSoltos = CFG.MOSTRAR_BOLETOS_AVULSOS ? soltosTodos : [];
    if (!CFG.MOSTRAR_BOLETOS_AVULSOS && soltosTodos.length) {
      soltosTodos.forEach(b => motivos.push(`Boleto ${b.faturaNumero || b.numeroDocumento || b.arquivo + ' pág. ' + b.pagina}: não casou com nenhuma fatura (ative CFG.MOSTRAR_BOLETOS_AVULSOS para anexá-lo manualmente)`));
    }
    const descartados = {
      locacoes: out.length - gruposOk.length,
      multas: multasTodas.length - multasOk.length,
      rastreadores: rastreadoresTodos.length - rastreadoresOk.length,
      boletos: soltosTodos.length - boletosSoltos.length,
      motivos,
    };
    descartados.total = descartados.locacoes + descartados.multas + descartados.rastreadores + descartados.boletos;
    if (CFG.DEBUG) {
      console.log('[frotaImportPdf] resultado', { locacoes: gruposOk, multas: multasOk, rastreadores: rastreadoresOk, boletosSoltos });
      if (motivos.length) console.warn('[frotaImportPdf] itens descartados:', motivos);
    }
    return { grupos: gruposOk, multas: multasOk, rastreadores: rastreadoresOk, boletosSoltos, descartados };
  }
  function acharLocacao(g, locacoes) {
    const alvos = [g.placa].concat(g.placas).filter(Boolean).map(normPlaca);
    for (const p of alvos) {
      const l = locacoes.find(x => normPlaca(x.placa) === p);
      if (l) return { loc: l, placaUsada: p, principal: p === normPlaca(g.placa) };
    }
    return null;
  }
  const _loads = new Map();
  function loadOnce(src) {
    if (!_loads.has(src)) _loads.set(src, new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = src;
      s.onload = res; s.onerror = () => { _loads.delete(src); rej(new Error('Falha ao carregar ' + src)); };
      document.head.appendChild(s);
    }));
    return _loads.get(src);
  }
  async function getPdfjs() {
    if (!window.pdfjsLib) await loadOnce(CFG.PDFJS);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = CFG.PDFJS_WORKER;
    return window.pdfjsLib;
  }
  function buildLines(items) {
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find(r => Math.abs(r.y - y) <= 2.5);
      if (!row) { row = { y, parts: [] }; rows.push(row); }
      row.parts.push({ x, w: it.width || 0, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    return rows.map(r => {
      r.parts.sort((a, b) => a.x - b.x);
      let out = '', end = null;
      for (const p of r.parts) { if (out && (end === null || p.x - end > 1)) out += ' '; out += p.s; end = p.x + p.w; }
      return out.replace(/\s+/g, ' ').trim();
    }).filter(Boolean);
  }
  async function ocrPage(page) {
    await loadOnce(CFG.TESSERACT);
    const vp = page.getViewport({ scale: 2 });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    const { data } = await window.Tesseract.recognize(c, 'por');
    return data.text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  }
  async function lerPdf(file) {
    const pdfjs = await getPdfjs();
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const docs = []; let ignoradas = 0; const log = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      let lines = buildLines((await page.getTextContent()).items);
      if (CFG.OCR_FALLBACK && lines.join('').length < CFG.MIN_CHARS_TEXTO) {
        try { lines = await ocrPage(page); } catch (e) { console.warn('OCR falhou', e); }
      }
      const tipo = classificarPagina(lines);
      log.push({ arquivo: file.name, pagina: i, tipo, caracteres: lines.join('').length, inicio: lines.slice(0, 2).join(' | ').slice(0, 70) });
      if (!CFG.TIPOS_GUARDADOS.includes(tipo)) { ignoradas++; continue; }
      docs.push({ arquivo: file.name, pagina: i, tipo, dados: parsePagina(tipo, lines) });
    }
    if (CFG.DEBUG) { console.log('[frotaImportPdf] classificação das páginas de ' + file.name); console.table(log); }
    return { docs, paginas: pdf.numPages, ignoradas };
  }
  async function lerFaturaRastreador(file) {
    const { docs } = await lerPdf(file);
    const d = docs.find(x => x.tipo === 'faturaRastreador');
    return d ? d.dados : null;
  }
  const livre = v => v === '' || v == null;
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function aplicarNaLocacao(loc, g, opts) {
    opts = opts || {};
    const C = CFG.CAMPOS;
    const next = JSON.parse(JSON.stringify(loc));
    const f = g.fatura;
    const refs = opts.refs;
    const refFatura = refs && g.docFatura && refs.get(g.docFatura.arquivo);
    next.faturaLocadora = Object.assign({}, f, {
      contratoLocadora: g.contrato, placa: g.placa, importadoEm: new Date().toISOString(),
      arquivos: Array.from(new Set(g.anexos.map(a => a.arquivo))),
      arquivo: refFatura || (loc.faturaLocadora && loc.faturaLocadora.arquivo) || undefined,
    });
    const gravar = (chave, valor, forcar) => {
      const campo = C[chave];
      if (!campo || valor == null || valor === '') return false;
      if (!forcar && !opts.sobrescrever && !livre(next[campo])) return false;
      next[campo] = valor;
      return true;
    };
    gravar('kmTotalRodado', g.kmTotalRodado, true);
    if (f) {
      gravar('valorLocacao', f.valorLocacao, true);
      gravar('valorTotal', f.valorTotal, true);
      gravar('locadora', f.locadora, false);
      gravar('vencimento', f.vencimento, false);
    }
    if (opts.atualizarKm && g.kmInicial != null && g.kmFinal != null) {
      gravar('kmSaida', g.kmInicial, false);
      if (gravar('kmAtual', g.kmFinal, false) && g.dataRetorno) gravar('dataKmAtual', String(g.dataRetorno).slice(0, 10), true);
    }
    anexarBoletos(next, g.boletos, opts.refs);
    return next;
  }
  // Aplica o contrato do PDF na locação.
  // Retorna: 'aplicado' | 'igual' | 'mantido' | 'conflito' | 'sem-contrato'
  function aplicarContratoNaLocacao(next, g, opts) {
    opts = opts || {};
    const campo = CFG.CAMPOS.contrato;
    const novo = String(g.contrato || '').trim();
    if (!campo || !novo) return 'sem-contrato';
    const atual = String(next[campo] || '').trim();
    if (atual && normAlnum(atual) === normAlnum(novo)) return 'igual';
    if (atual && !opts.sobrescreverContrato) return 'mantido';   // já tem contrato e o usuário não pediu para trocar
    const outros = opts.locacoes || [];
    if (outros.some(o => o.id !== next.id && normAlnum(o[campo]) === normAlnum(novo))) return 'conflito';   // já existe em outra locação
    next[campo] = novo;
    return 'aplicado';
  }
  function previaContrato(g, loc) {
    const pdf = String(g.contrato || '').trim();
    if (!pdf) return '<span class="muted">contrato não identificado no PDF</span>';
    if (!loc) return `<b>${esc(pdf)}</b> <span class="muted">(sem locação vinculada)</span>`;
    const atual = String(loc.contrato || '').trim();
    if (!atual) return `<b>${esc(pdf)}</b> <span class="muted">(a locação está sem contrato: será preenchido)</span>`;
    if (normAlnum(atual) === normAlnum(pdf)) return `<b>${esc(pdf)}</b> <span class="muted">(igual ao do sistema)</span>`;
    return `<b>${esc(pdf)}</b> <span class="muted">(no sistema: ${esc(atual)}. Só será trocado se "Sobrescrever o contrato" estiver marcado)</span>`;
  }
  const camposAlterados = (antes, depois) =>
    Object.keys(depois).filter(k => k !== 'faturaLocadora' && !igual(antes[k], depois[k]));
  function atualizarTela() {
    try { if (typeof renderLocacoes === 'function') renderLocacoes(); } catch (e) { console.warn('renderLocacoes falhou', e); }
    try { document.dispatchEvent(new CustomEvent('frota:locacoes-atualizadas')); } catch (e) { /* ignora */ }
  }
  const hasUi = () => typeof document !== 'undefined' && typeof DB !== 'undefined' && typeof Modal !== 'undefined';
  const boletosResumo = lista => (lista && lista.length)
    ? lista.map(b => esc([b.categoria, b.vencimento ? 'venc. ' + fmtDataBR(b.vencimento) : '', b.valor == null ? '' : fmtBRL(b.valor), b.linhaDigitavel || ''].filter(Boolean).join(' · ') || 'boleto identificado')).join('<br>')
    : '';
  function cardHtml(g, i, locs) {
    const f = g.fatura || {};
    const match = acharLocacao(g, locs);
    const opts = ['<option value="">— não vincular —</option>'].concat(locs.map(l =>
      `<option value="${esc(l.id)}" ${match && match.loc.id === l.id ? 'selected' : ''}>${esc(l.contrato)} · ${esc(l.placa || 'sem placa')} · ${esc(l.condutor || '')}</option>`)).join('');
    const jaImportada = match && match.loc.faturaLocadora && f.numero && match.loc.faturaLocadora.numero === f.numero;
    const avisos = g.avisos.concat(jaImportada ? ['Esta fatura já foi importada nesta locação; importar de novo substitui os dados (marque "Sobrescrever campos já preenchidos" para trocar também Locadora, Vencimento e KM).'] : [])
      .concat(match && !match.principal ? [`A locação foi encontrada por uma placa anterior do contrato (${match.placaUsada}); o veículo final é ${g.placa}.`] : []);
    return `<fieldset class="sec" data-card="${i}"><legend>${esc(g.placa || 'Placa não identificada')} · contrato ${esc(g.contrato || '—')}</legend>
      <div class="btn-row" style="align-items:center;margin-bottom:10px">
        <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" data-use ${match && g.fatura ? 'checked' : ''}> Importar</label>
        <label style="flex-direction:row;align-items:center;gap:8px;font-size:12px">Vincular à locação <select data-loc class="inline">${opts}</select></label>
        ${match ? badge('Placa encontrada no sistema', 'ok') : badge('Sem locação com esta placa', 'warn')}
      </div>
      ${kvHtml([
        ['Contrato (PDF)', `<span data-contrato-info>${previaContrato(g, match && match.loc)}</span>`],
        ['Fatura / Duplicata', esc(f.numero)],
        ['Locadora', esc(f.locadora)],
        ['Descrição', esc(f.descricao)],
        ['Valor locação', f.valorLocacao == null ? '' : esc(fmtBRL(f.valorLocacao))],
        ['Valor Total', f.valorTotal == null ? '' : `<b>${esc(fmtBRL(f.valorTotal))}</b>`],
        ['Total do contrato (referência)', f.totalContrato == null ? '' : esc(fmtBRL(f.totalContrato))],
        ['Vencimento', f.vencimento ? esc(fmtDataBR(f.vencimento)) : ''],
        ['Km total rodado', g.kmTotalRodado == null ? '' : esc(g.kmTotalRodado.toLocaleString('pt-BR') + ' km')],
        ['Veículo', esc([g.placa, g.modelo].filter(Boolean).join(' · '))],
        ['Boleto(s) a anexar', boletosResumo(g.boletos)],
      ])}
      ${avisos.map(a => `<div class="rule-note">⚠ ${esc(a)}</div>`).join('')}
    </fieldset>`;
  }
  function previaCondutor(it, loc) {
    const dt = dataHoraMulta(it.ait);
    const r = loc ? resolverCondutor(loc, dt) : { nome: null, criterio: null };
    let condutor;
    if (r.nome) {
      condutor = `<b>${esc(r.nome)}</b>` + (r.criterio === 'atual'
        ? ' <span class="muted">(condutor atual: nenhum condutor do histórico cobre a data da infração' + (dt ? '' : ', que não foi identificada') + ')</span>'
        : ' <span class="muted">(condutor no período da infração)</span>');
    } else {
      condutor = loc ? '<span class="muted">nenhum condutor do histórico cobre esta data e não há condutor atual (sem data de fim)</span>' : '<span class="muted">sem locação vinculada</span>';
    }
    return {
      condutor,
      ident: r.nome ? badge('Condutor identificado', 'ok') : badge('Pendente', 'warn'),
    };
  }
  function cardMultaHtml(it, j, locs) {
    const f = it.fatura || {}, a = it.ait || {};
    const loc = escolherLocacao(it.placa, dataHoraMulta(a), locs);
    const opts = ['<option value="">— não vincular —</option>'].concat(locs.map(l =>
      `<option value="${esc(l.id)}" ${loc && loc.id === l.id ? 'selected' : ''}>${esc(l.contrato)} · ${esc(l.placa || 'sem placa')} · ${esc(l.condutor || '')}</option>`)).join('');
    const importavel = !!(it.fatura && f.valorTotal != null);
    const pv = previaCondutor(it, loc);
    return `<fieldset class="sec" data-card-m="${j}"><legend>Multa · ${esc(it.placa || 'placa não identificada')} · AIT ${esc(a.numero || '—')}</legend>
      <div class="btn-row" style="align-items:center;margin-bottom:10px">
        <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" data-use-m ${loc && importavel ? 'checked' : ''} ${importavel ? '' : 'disabled'}> Importar</label>
        <label style="flex-direction:row;align-items:center;gap:8px;font-size:12px">Enviar para a locação <select data-loc-m class="inline">${opts}</select></label>
        ${loc ? badge('Placa encontrada no sistema', 'ok') : badge('Sem locação com esta placa', 'warn')}
      </div>
      ${kvHtml([
        ['Fatura / Duplicata', esc(f.numero)],
        ['Descrição', esc(f.descricao)],
        ['Valor Total', f.valorTotal == null ? '' : `<b>${esc(fmtBRL(f.valorTotal))}</b>`],
        ['Vencimento', f.vencimento ? esc(fmtDataBR(f.vencimento)) : ''],
        ['Código da infração', esc(a.codigo)],
        ['Placa do veículo', esc(it.placa)],
        ['Local da infração', esc(a.local)],
        ['Data/hora da infração', a.dataInfracao ? esc(fmtDataBR(a.dataInfracao) + (a.horaInfracao ? ' ' + a.horaInfracao : '')) : ''],
        ['Número do AIT', esc(a.numero)],
        ['Condutor da multa', `<span data-cond-m>${pv.condutor}</span>`],
        ['Identificação da multa', `<span data-ident-m>${pv.ident}</span>`],
        ['Boleto(s) a anexar', boletosResumo(it.boletos)],
      ])}
      ${it.avisos.map(x => `<div class="rule-note">⚠ ${esc(x)}</div>`).join('')}
    </fieldset>`;
  }
  function cardRastreadorHtml(it, k, locs) {
    const f = it.fatura || {};
    const loc = acharLocacaoRastreador(it, locs);
    const opts = ['<option value="">— não vincular —</option>'].concat(locs.map(l =>
      `<option value="${esc(l.id)}" ${loc && loc.id === l.id ? 'selected' : ''}>${esc(l.contrato)} · ${esc(l.placa || 'sem placa')} · ${esc(l.condutor || '')}</option>`)).join('');
    const importavel = f.valorTotal != null;
    const ant = loc && loc.rastreador && loc.rastreador.faturaNumero;
    const avisos = it.avisos.concat(ant && ant !== f.numero ? [`A locação já tem a fatura de rastreador ${ant}; ela será substituída por ${f.numero || 'esta'}.`] : []);
    return `<fieldset class="sec" data-card-r="${k}"><legend>Rastreador · ${esc(it.placa || 'placa não identificada')} · ${esc(f.numero || '—')}</legend>
      <div class="btn-row" style="align-items:center;margin-bottom:10px">
        <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" data-use-r ${loc && importavel ? 'checked' : ''} ${importavel ? '' : 'disabled'}> Importar</label>
        <label style="flex-direction:row;align-items:center;gap:8px;font-size:12px">Enviar para a locação <select data-loc-r class="inline">${opts}</select></label>
        ${loc ? badge('Locação encontrada', 'ok') : badge('Sem locação vinculada', 'warn')}
      </div>
      ${kvHtml([
        ['Fatura NFE', esc(f.numero)],
        ['Descrição', esc(f.descricao)],
        ['Vencimento', f.vencimento ? esc(fmtDataBR(f.vencimento)) : ''],
        ['Valor Total', f.valorTotal == null ? '' : `<b>${esc(fmtBRL(f.valorTotal))}</b>`],
        ['Contrato da locadora', esc(it.contratoLocadora)],
        ['Veículo', esc([it.placa, it.modelo].filter(Boolean).join(' · '))],
        ['Boleto(s) a anexar', boletosResumo(it.boletos)],
      ])}
      ${avisos.map(x => `<div class="rule-note">⚠ ${esc(x)}</div>`).join('')}
    </fieldset>`;
  }
  function cardBoletoHtml(b, n, locs) {
    const loc = acharLocacaoBoleto(b, locs);
    const opts = ['<option value="">— não anexar —</option>'].concat(locs.map(l =>
      `<option value="${esc(l.id)}" ${loc && loc.id === l.id ? 'selected' : ''}>${esc(l.contrato)} · ${esc(l.placa || 'sem placa')} · ${esc(l.condutor || '')}</option>`)).join('');
    return `<fieldset class="sec" data-card-b="${n}"><legend>Boleto de ${esc((b.categoria || 'locação').toLowerCase())} · ${esc(b.faturaNumero || b.numeroDocumento || b.arquivo)} (pág. ${esc(b.pagina)})</legend>
      <div class="btn-row" style="align-items:center;margin-bottom:10px">
        <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" data-use-b ${loc ? 'checked' : ''}> Anexar</label>
        <label style="flex-direction:row;align-items:center;gap:8px;font-size:12px">Anexar à locação <select data-loc-b class="inline">${opts}</select></label>
        ${loc ? badge('Locação identificada', 'ok') : badge('Escolha a locação', 'warn')}
      </div>
      ${kvHtml([
        ['Tipo do boleto', esc(b.categoria)],
        ['Nº da fatura / documento', esc(b.faturaNumero || b.numeroDocumento)],
        ['Valor', b.valor == null ? '' : `<b>${esc(fmtBRL(b.valor))}</b>`],
        ['Vencimento', b.vencimento ? esc(fmtDataBR(b.vencimento)) : ''],
        ['Linha digitável', esc(b.linhaDigitavel)],
        ['Nosso número', esc(b.nossoNumero)],
        ['Beneficiário', esc(b.beneficiario)],
        ['Contrato citado', esc(b.contratoRef)],
        ['Placa citada', esc(b.placa)],
      ])}
      <div class="rule-note">⚠ ${loc ? 'Este boleto não tem fatura nos PDFs enviados, mas foi ligado a uma fatura já importada no sistema. Confira a locação.' : 'Este boleto não casou com nenhuma fatura dos PDFs nem do sistema. Escolha a locação para anexá-lo.'}</div>
    </fieldset>`;
  }
  // Envia ao bucket só os PDFs pedidos. Devolve Map(nomeDoArquivo -> ref { path, nome, ... }).
  async function subirPdfs(nomes, files) {
    const refs = new Map();
    if (!nomes.size) return refs;
    if (typeof FaturaStore === 'undefined' || !FaturaStore.disponivel()) {
      toast('Storage indisponível: os PDFs não serão salvos.', 'warn');
      return refs;
    }
    for (const nome of nomes) {
      const file = files && files.get(nome);
      if (!file) continue;
      const ref = await FaturaStore.tentarUpload(file);   // null se falhar; a importação continua
      if (ref) refs.set(nome, ref);
    }
    return refs;
  }
  function injetarEstiloAbas() {
    if (document.getElementById('imp-tabs-style')) return;
    const st = document.createElement('style');
    st.id = 'imp-tabs-style';
    st.textContent = `
      .imp-tabs{display:flex;gap:4px;margin:0 0 10px;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)}
      #modal-root .imp-tabs button.imp-tab{background:transparent !important;color:inherit !important;border:1px solid transparent !important;
        border-bottom:0 !important;border-radius:8px 8px 0 0 !important;height:32px !important;padding:0 16px !important;
        font-size:12.5px !important;font-weight:600 !important;cursor:pointer;opacity:.65;margin-bottom:-1px}
      #modal-root .imp-tabs button.imp-tab:hover{opacity:1}
      #modal-root .imp-tabs button.imp-tab.on{opacity:1;background:color-mix(in srgb,currentColor 9%,transparent) !important;
        border-color:color-mix(in srgb,currentColor 22%,transparent) !important;box-shadow:inset 0 -2px 0 var(--primary,#2563eb)}
      [data-painel][hidden]{display:none !important}
    `;
    document.head.appendChild(st);
  }
  function abrirPreview(res, info) {
    injetarEstiloAbas();
    const locs = DB.state.locacoes;
    const body = h('<div></div>');
    const d = res.descartados || { total: 0, motivos: [] };
    const resumo = `${info.arquivos} arquivo(s), ${info.paginas} página(s) lidas` + (info.ignoradas ? `; ${info.ignoradas} ignorada(s) (CNH, e-mail ou sem tipo reconhecido)` : '') + '.';
    const descarte = d.total
      ? `${d.total} item(ns) descartado(s) por não conter a informação exigida` +
        ` (${[d.locacoes && `${d.locacoes} locação(ões)`, d.multas && `${d.multas} multa(s)`, d.rastreadores && `${d.rastreadores} rastreador(es)`, d.boletos && `${d.boletos} boleto(s) avulso(s)`].filter(Boolean).join(', ')}).`
      : '';

    // Separa cada item em "placa encontrada" ou "não encontrada", guardando o índice original
    const marca = (arr, achou) => arr.map((x, i) => ({ x, i, achou: achou(x) }));
    const G = marca(res.grupos, g => !!acharLocacao(g, locs));
    const M = marca(res.multas, it => !!escolherLocacao(it.placa, dataHoraMulta(it.ait), locs));
    const R = marca(res.rastreadores, it => !!acharLocacaoRastreador(it, locs));
    const B = marca(res.boletosSoltos, b => !!acharLocacaoBoleto(b, locs));
    const painel = achados => {
      const gs = G.filter(o => o.achou === achados), ms = M.filter(o => o.achou === achados),
        rs = R.filter(o => o.achou === achados), bs = B.filter(o => o.achou === achados);
      const total = gs.length + ms.length + rs.length + bs.length;
      if (!total) return { total, html: '<p class="muted">Nenhum item nesta aba.</p>' };
      const nota = achados
        ? 'Já existe locação no sistema com a placa destes itens. Eles vêm marcados para importar.'
        : 'Nenhuma locação do sistema tem a placa destes itens. Para importar, escolha a locação no campo "Vincular" e marque "Importar".';
      const sub = (t, lista, fn) => lista.length ? `<div class="sub-title">${t} (${lista.length})</div>${lista.map(fn).join('')}` : '';
      return { total, html: `<p class="muted">${nota}</p>
        ${sub('Faturas de locação', gs, o => cardHtml(o.x, o.i, locs))}
        ${sub('Multas', ms, o => cardMultaHtml(o.x, o.i, locs))}
        ${sub('Rastreadores', rs, o => cardRastreadorHtml(o.x, o.i, locs))}
        ${sub('Boletos sem fatura neste PDF', bs, o => cardBoletoHtml(o.x, o.i, locs))}` };
    };
    const pOk = painel(true), pNao = painel(false);
    const abaInicial = (pOk.total || !pNao.total) ? 'ok' : 'nao';   // abre na aba que tem itens
    const abasHtml = `<div class="imp-tabs" role="tablist">
        <button type="button" class="imp-tab ${abaInicial === 'ok' ? 'on' : ''}" role="tab" data-tab="ok">Placas encontradas (${pOk.total})</button>
        <button type="button" class="imp-tab ${abaInicial === 'nao' ? 'on' : ''}" role="tab" data-tab="nao">Placas não encontradas (${pNao.total})</button>
      </div>
      <div data-painel="ok" ${abaInicial === 'ok' ? '' : 'hidden'}>${pOk.html}</div>
      <div data-painel="nao" ${abaInicial === 'nao' ? '' : 'hidden'}>${pNao.html}</div>`;

    body.innerHTML = `<p class="muted">${esc(resumo)}${descarte ? '<br>' + esc(descarte) : ''}</p>
      ${(d.motivos || []).map(x => `<div class="rule-note">⚠ Descartado — ${esc(x)}</div>`).join('')}
      ${info.erros.map(e => `<div class="rule-note">⚠ ${esc(e)}</div>`).join('')}
      ${res.grupos.length ? `<div class="btn-row" style="margin-bottom:12px;flex-direction:column;align-items:flex-start;gap:4px">
        <label style="flex-direction:row;align-items:center;gap:6px;font-size:12px"><input type="checkbox" id="imp-km" checked> Atualizar KM de saída/atual com os dados do contrato</label>
        <label style="flex-direction:row;align-items:center;gap:6px;font-size:12px"><input type="checkbox" id="imp-over"> Sobrescrever campos já preenchidos (Locadora, Vencimento, KM)</label>
        <label style="flex-direction:row;align-items:center;gap:6px;font-size:12px"><input type="checkbox" id="imp-over-ct"> Sobrescrever o contrato já cadastrado no sistema pelo contrato do PDF</label>
      </div>` : ''}
      ${abasHtml}`;

    body.addEventListener('click', e => {
      const t = e.target.closest('[data-tab]');
      if (!t) return;
      $$('[data-tab]', body).forEach(b => { const on = b === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      $$('[data-painel]', body).forEach(pn => { pn.hidden = pn.dataset.painel !== t.dataset.tab; });
    });
    body.addEventListener('change', e => {
      const selM = e.target.closest('[data-loc-m]');
      if (selM) {
        const card = selM.closest('[data-card-m]');
        const it = res.multas[Number(card.dataset.cardM)];
        const pv = previaCondutor(it, DB.get('locacoes', selM.value));
        $('[data-cond-m]', card).innerHTML = pv.condutor;
        $('[data-ident-m]', card).innerHTML = pv.ident;
        return;
      }
      const selG = e.target.closest('[data-loc]');
      if (selG) {
        const card = selG.closest('[data-card]');
        const g = res.grupos[Number(card.dataset.card)];
        const alvo = $('[data-contrato-info]', card);
        if (alvo) alvo.innerHTML = previaContrato(g, DB.get('locacoes', selG.value));
      }
    });

    const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
    footer.append(
      mkBtn('Cancelar', 'btn-secondary', () => m.close()),
      mkBtn('Aplicar selecionados', 'btn-accent', async () => {
        const kmEl = $('#imp-km', body), overEl = $('#imp-over', body), overCtEl = $('#imp-over-ct', body);
        const opts = {
          atualizarKm: !!(kmEl && kmEl.checked),
          sobrescrever: !!(overEl && overEl.checked),
          sobrescreverContrato: !!(overCtEl && overCtEl.checked),
          locacoes: DB.state.locacoes,
        };

        // --- Upload dos PDFs apenas dos cards marcados ---
        const nomes = new Set();
        const pedir = (doc, boletos) => {
          if (doc && doc.arquivo) nomes.add(doc.arquivo);
          (boletos || []).forEach(b => b.arquivo && nomes.add(b.arquivo));
        };
        $$('[data-card]', body).forEach(card => {
          if ($('[data-use]', card).checked && $('[data-loc]', card).value) {
            const g = res.grupos[Number(card.dataset.card)]; pedir(g.docFatura, g.boletos);
          }
        });
        $$('[data-card-m]', body).forEach(card => {
          const c = $('[data-use-m]', card);
          if (c && c.checked && $('[data-loc-m]', card).value) {
            const it = res.multas[Number(card.dataset.cardM)]; pedir(it.docFatura, it.boletos);
          }
        });
        $$('[data-card-r]', body).forEach(card => {
          const c = $('[data-use-r]', card);
          if (c && c.checked && $('[data-loc-r]', card).value) {
            const it = res.rastreadores[Number(card.dataset.cardR)]; pedir(it.docFatura, it.boletos);
          }
        });
        $$('[data-card-b]', body).forEach(card => {
          const c = $('[data-use-b]', card);
          if (c && c.checked && $('[data-loc-b]', card).value) pedir(null, [res.boletosSoltos[Number(card.dataset.cardB)]]);
        });
        const refs = await subirPdfs(nomes, info.files);
        opts.refs = refs;

        let n = 0, nm = 0, nmAtual = 0, nr = 0, nrTroca = 0, nb = 0, nCtAplic = 0;
        const naoPersistiu = [], semCondutor = [], aoCondutorAtual = [], ctMantidos = [], ctConflito = [];
        for (const card of $$('[data-card]', body)) {
          if (!$('[data-use]', card).checked) continue;
          const g = res.grupos[Number(card.dataset.card)];
          const loc = DB.get('locacoes', $('[data-loc]', card).value);
          if (!g.fatura || !loc) continue;
          try {
            const depois = aplicarNaLocacao(loc, g, opts);   // já leva opts.refs
            const stC = aplicarContratoNaLocacao(depois, g, opts);
            if (stC === 'aplicado') nCtAplic++;
            else if (stC === 'mantido') ctMantidos.push(`${loc.contrato} → PDF ${g.contrato}`);
            else if (stC === 'conflito') ctConflito.push(`${g.contrato} (já usado em outra locação; tentativa em ${loc.contrato || loc.placa})`);
            const mudou = camposAlterados(loc, depois);
            await DB.save('locacoes', depois);
            n++; nb += g.boletos.length;
            const salvo = DB.get('locacoes', depois.id != null ? depois.id : loc.id);
            if (salvo && typeof salvo.then !== 'function') {
              const perdidos = mudou.filter(k => !igual(salvo[k], depois[k]));
              if (perdidos.length) naoPersistiu.push(`${loc.contrato}: ${perdidos.join(', ')}`);
            }
          } catch (err) { toast('Não foi possível salvar ' + loc.contrato + ': ' + err.message, 'err'); }
        }
        for (const card of $$('[data-card-m]', body)) {
          const chk = $('[data-use-m]', card);
          if (!chk || !chk.checked) continue;
          const it = res.multas[Number(card.dataset.cardM)];
          const loc = DB.get('locacoes', $('[data-loc-m]', card).value);
          if (!loc || !it.fatura || it.fatura.valorTotal == null) continue;
          try {
            const r = aplicarMultaNaLocacao(loc, it, refs);
            await DB.save('locacoes', r.next);
            nm++; nb += it.boletos.length; if (r.atualizada) nmAtual++;
            const ref = `${loc.contrato} (AIT ${(it.ait && it.ait.numero) || '—'})`;
            if (!r.condutor) semCondutor.push(ref);
            else if (r.criterio === 'atual') aoCondutorAtual.push(`${ref} → ${r.condutor}`);
          } catch (err) { toast('Não foi possível salvar a multa em ' + loc.contrato + ': ' + err.message, 'err'); }
        }
        for (const card of $$('[data-card-r]', body)) {
          const chk = $('[data-use-r]', card);
          if (!chk || !chk.checked) continue;
          const it = res.rastreadores[Number(card.dataset.cardR)];
          const loc = DB.get('locacoes', $('[data-loc-r]', card).value);
          if (!loc || !it.fatura || it.fatura.valorTotal == null) continue;
          try {
            const r = aplicarRastreadorNaLocacao(loc, it, refs);
            await DB.save('locacoes', r.next);
            nr++; nb += it.boletos.length; if (r.substituiu) nrTroca++;
          } catch (err) { toast('Não foi possível salvar o rastreador em ' + loc.contrato + ': ' + err.message, 'err'); }
        }
        let nbAvulsos = 0;
        for (const card of $$('[data-card-b]', body)) {
          const chk = $('[data-use-b]', card);
          if (!chk || !chk.checked) continue;
          const b = res.boletosSoltos[Number(card.dataset.cardB)];
          const loc = DB.get('locacoes', $('[data-loc-b]', card).value);
          if (!loc) continue;
          try {
            const next = JSON.parse(JSON.stringify(loc));
            anexarBoletos(next, [b], refs);   // boleto avulso
            await DB.save('locacoes', next);
            nbAvulsos++;
          } catch (err) { toast('Não foi possível anexar o boleto em ' + loc.contrato + ': ' + err.message, 'err'); }
        }
        m.close(true);
        atualizarTela();
        if (naoPersistiu.length) toast('Importado, mas o sistema não guardou estes campos (confira o nome em CFG.CAMPOS): ' + naoPersistiu.join(' | '), 'err');
        else if (!n && !nm && !nr && !nbAvulsos) toast('Nada foi importado: marque "Importar" e escolha a locação.');
        else {
          const partes = [];
          if (n) partes.push(`${n} fatura(s) importada(s)`);
          if (nCtAplic) partes.push(`${nCtAplic} contrato(s) atualizado(s)`);
          if (nm) partes.push(`${nm} multa(s) importada(s)` + (nmAtual ? ` (${nmAtual} já existia e foi atualizada)` : ''));
          if (nr) partes.push(`${nr} fatura(s) de rastreador importada(s)` + (nrTroca ? ` (${nrTroca} substituiu a anterior)` : ''));
          if (nb + nbAvulsos) partes.push(`${nb + nbAvulsos} boleto(s) anexado(s) à locação`);
          toast(partes.join(' · ') + '.', 'ok');
        }
        if (ctMantidos.length) toast('Contrato do sistema mantido (diferente do PDF). Marque "Sobrescrever o contrato" para trocar: ' + ctMantidos.join(', '));
        if (ctConflito.length) toast('Contrato NÃO alterado porque já existe em outra locação: ' + ctConflito.join(', '), 'err');
        if (aoCondutorAtual.length) toast('Multa(s) atribuída(s) ao condutor atual (nenhum condutor do histórico cobria a data da infração): ' + aoCondutorAtual.join(', '));
        if (semCondutor.length) toast('Multa(s) sem condutor no histórico e sem condutor atual (ficaram "Pendente"): ' + semCondutor.join(', '));
      }));
    const m = Modal.open({ title: 'Importar PDFs da locadora', body, footer, width: 980 });
  }
  async function importar(files) {
    const btn = document.getElementById('btn-importar-pdf');
    const docs = [], erros = []; let paginas = 0, ignoradas = 0;
    btn.disabled = true;
    try {
      for (let i = 0; i < files.length; i++) {
        btn.textContent = `Lendo ${i + 1}/${files.length}…`;
        try { const r = await lerPdf(files[i]); docs.push(...r.docs); paginas += r.paginas; ignoradas += r.ignoradas; }
        catch (e) { console.error(e); erros.push(`${files[i].name}: ${e.message}`); }
      }
    } finally { btn.disabled = false; btn.textContent = 'Importar PDFs'; }
    if (!docs.length) { toast(erros.length ? erros[0] : 'Nenhuma página reconhecida nos PDFs enviados (se forem imagens, ligue CFG.OCR_FALLBACK).', 'err'); return; }

    const res = consolidar(docs);
    const total = res.grupos.length + res.multas.length + res.rastreadores.length + res.boletosSoltos.length;
    if (!total) {
      const mot = (res.descartados.motivos || []).join(' | ');
      toast('Nenhuma fatura com todas as informações exigidas foi encontrada' +
        (res.descartados.total ? ` (${res.descartados.total} item(ns) descartado(s)). ` : '. ') + mot, 'err');
      return;
    }
    abrirPreview(res, { arquivos: files.length, paginas, ignoradas, erros,
      files: new Map(files.map(f => [f.name, f])) });
  }

  function initUi() {
    if (!hasUi()) { console.error('frotaImportPdf.js: carregue-o depois do frota.js'); return; }
    const bar = document.querySelector('#view-locacoes .pc-filter-bar');
    if (!bar) return;
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/pdf,.pdf', multiple: true, hidden: true });
    const btn = h('<button type="button" class="btn-secondary" id="btn-importar-pdf">Importar PDFs</button>');
    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', () => { const fs = Array.from(input.files); input.value = ''; if (fs.length) importar(fs); });
    const novo = document.getElementById('btn-nova-locacao');
    bar.insertBefore(btn, novo || null);
    bar.appendChild(input);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initUi); else initUi();
  }
  const api = {
    CFG, classificarPagina, parsePagina, parseFatura, parseFaturaMulta, parseFaturaRastreador, parseMulta, parseBoleto, parseContrato, parseResumoCarros, parseResumoSubst,
    consolidar, consolidarMultas, consolidarRastreadores, consolidarBoletos, acharLocacao, acharLocacaoRastreador, acharLocacaoBoleto, escolherLocacao, condutorDoPeriodo, resolverCondutor,
    aplicarContratoNaLocacao, aplicarNaLocacao, aplicarMultaNaLocacao, aplicarRastreadorNaLocacao, anexarBoletos, lerFaturaRastreador,
    abrirPreview, atendeExigidos, camposFaltando, ancoraDe, camposAlterados, buildLines, brl, acharNumeroAit,
  };
  if (typeof window !== 'undefined') window.FrotaImportPdf = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();