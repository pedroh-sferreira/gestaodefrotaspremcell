function openRastreador(ctx) {
  const r = Object.assign({ possui: 'Não', faturaNumero: '', descricao: '', vencimento: '', valor: null }, ctx.draft.rastreador);
  const podeImportar = !!(window.FrotaImportPdf && window.FrotaImportPdf.lerFaturaRastreador);
  const old = document.getElementById('rast-style'); if (old) old.remove();
  const st = document.createElement('style');
  st.id = 'rast-style';
  st.textContent = `
    #modal-root .rast-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 8px;align-items:end;margin:0;padding:0}
    #modal-root .rast-grid .fld{width:100%;min-width:0}
    #modal-root .rast-grid [data-cond]{display:contents}
    #modal-root .rast-grid .rast-imp{grid-column:span 2;display:flex;align-items:center;gap:8px;min-width:0}
    #modal-root .rast-grid .rast-imp button{flex:none}
    #modal-root .rast-grid .rast-full{grid-column:1 / -1}
    #modal-root .rast-grid .fld-hint:empty,
    #modal-root .rast-grid .rast-msg:empty{display:none}
    #modal-root .rast-grid .rast-msg{font-size:10.5px;line-height:1.2;opacity:.75;margin:0;white-space:normal}
  `;
  document.head.appendChild(st);
  const form = h(`<form novalidate><div class="err-box" hidden></div>
    <section class="rast-grid">
      ${fld({ label: 'Possui rastreador?', name: 'possui', value: r.possui, options: ['Sim', 'Não'], placeholder: false })}
      <section data-cond="rast">
        ${podeImportar ? `<div class="rast-imp">
          <button type="button" class="btn-secondary btn-sm" data-import-pdf title="Preenche Fatura NFE, Descrição, Vencimento e Valor Total a partir do PDF da locadora">Importar PDF da fatura</button>
          <input type="file" accept="application/pdf,.pdf" hidden data-pdf-file>
          <span class="rast-msg" data-import-msg></span>
        </div>` : '<div style="grid-column:span 2"></div>'}
        ${fld({ label: 'Fatura NFE', name: 'faturaNumero', value: r.faturaNumero })}
        ${fld({ label: 'Vencimento', name: 'vencimento', type: 'date', value: r.vencimento })}
        ${fld({ label: 'Valor Total (R$)', name: 'valor', type: 'number', value: r.valor ?? '', required: true, attrs: 'min="0" step="0.01" title="Somado ao Valor total da locação"' })}
        ${fld({ label: 'Descrição', name: 'descricao', type: 'textarea', value: r.descricao, full: true, attrs: 'data-tall rows="3"' })}
      </section>
    </section></form>`);
  $('[data-field="descricao"]', form).classList.add('rast-full');
  liveClear(form);
  const upd = () => {
    const on = $('[name="possui"]', form).value === 'Sim', c = $('[data-cond="rast"]', form);
    c.hidden = !on;
    $$('input,select,textarea', c).forEach(i => i.disabled = !on);
  };
  form.addEventListener('change', upd); upd();
  if (podeImportar) {
    const file = $('[data-pdf-file]', form), msg = $('[data-import-msg]', form);
    $('[data-import-pdf]', form).addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files[0]; file.value = ''; if (!f) return;
      msg.textContent = 'Lendo PDF…';
      try {
        const d = await window.FrotaImportPdf.lerFaturaRastreador(f);
        if (!d) { msg.textContent = 'Nenhuma fatura de rastreador (FATURA NFE de telemetria) encontrada neste PDF.'; return; }
        const set = (n, v) => { const el = $(`[name="${n}"]`, form); if (el && v != null && v !== '') el.value = v; };
        set('faturaNumero', d.numero); set('vencimento', d.vencimento); set('descricao', d.descricao); set('valor', d.valorTotal);
        msg.textContent = 'Dados preenchidos a partir do PDF. Confira e clique em Aplicar.';
      } catch (e) { console.error(e); msg.textContent = 'Falha ao ler o PDF: ' + e.message; }
    });
  }
  const footer = h('<div class="btn-row" style="width:100%;justify-content:flex-end"></div>');
  footer.append(mkBtn('Cancelar', 'btn-secondary', () => m.close()), mkBtn('Aplicar', 'btn-accent', () => {
    const v = collectForm(form), errs = [];
    if (v.possui === 'Sim' && (v.valor == null || v.valor < 0)) errs.push({ field: 'valor', msg: 'Informe o Valor Total (pode ser 0,00).' });
    if (errs.length) { showErrors(form, errs); return; }
    ctx.draft.rastreador = v.possui === 'Sim'
      ? Object.assign({}, ctx.draft.rastreador, { possui: 'Sim', faturaNumero: v.faturaNumero || '', descricao: v.descricao || '', vencimento: v.vencimento || '', valor: v.valor })
      : { possui: 'Não', faturaNumero: '', descricao: '', vencimento: '', valor: null };
    ctx.markDirty(); ctx.refresh(); m.close(true);
  }));
  const m = Modal.open({ title: 'Rastreador', body: form, footer, width: 560 });
}