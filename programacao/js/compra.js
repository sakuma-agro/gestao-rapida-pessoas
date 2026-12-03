/* =====================================================================
   Gestão Rápida · Programação Campo — Programação de compra (03/12/2026)

   Pedido do Guilherme: o Matheus escolhe a CULTURA (uma por programação),
   busca os produtos no cadastro do Estoque (visão programacao.produtos:
   defensivos, fertilizantes e sementes) e digita a quantidade necessária.
   Escolhe também o responsável pela conferência (lista própria,
   programacao.compra_responsaveis — começou com o Batista).

   A folha impressa (A4 paisagem) leva o que foi solicitado e deixa em branco,
   para preencher à mão, o estoque de Lote 35 PADAP, Faz. Faca, Faz. Morro
   Branco e Faz. Três Riachos, o total e a quantidade a comprar.
   A Quebra Cocão fica de fora (decisão dele).
   ===================================================================== */

const ESTOQUES_COMPRA = ['Lote 35\nPADAP', 'Faz.\nFaca', 'Faz. Morro\nBranco', 'Faz. Três\nRiachos'];
const STATUS_COMPRA = {
  aberta: { nome: 'Aberta', classe: 'st-plan' },
  impressa: { nome: 'Impressa', classe: 'st-and' },
  conferida: { nome: 'Conferida', classe: 'st-ok' }
};
const estadoCompra = { id: null, busca: '' };

/* "1.500" é mil e quinhentos (o campo mostra com ponto de milhar), "1,5" é um e meio. */
function numBR(v) {
  let t = String(v ?? '').trim().replace(/\s/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return isNaN(n) ? null : n;
}
const semAcento = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const comprasVisiveis = () => q.ativos('compras').slice()
  .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.criado_em || '').localeCompare(String(a.criado_em || '')));
const etqCompra = st => {
  const s = STATUS_COMPRA[st] || STATUS_COMPRA.aberta;
  return `<span class="etq-st ${s.classe}">${s.nome}</span>`;
};
const nomeCompra = c => c.codigo || 'Nova (número ao enviar)';

async function salvarCompra(c) {
  c.atualizado_em = new Date().toISOString();
  return gravar('compras', c);
}

/* ---------------------------------------------------------------- lista */

TELAS.compras = el => {
  document.body.classList.remove('modo-quadro');
  if (estadoCompra.id && q.por_id('compras', estadoCompra.id)) return telaCompra(el, estadoCompra.id);
  estadoCompra.id = null;
  const lista = comprasVisiveis();
  el.innerHTML = `
    <h1>Programação de compra</h1>
    <p class="sub">Escolha a cultura, os produtos e a quantidade necessária. A folha impressa vai para o responsável
      conferir o estoque de cada fazenda e anotar o que comprar.</p>
    <div class="acoes"><button type="button" class="btn" id="pcm-nova">＋ Nova programação de compra</button></div>
    ${lista.length ? '<ul class="lista pcm-lista">' + lista.map(c => {
      const n = (c.itens || []).length;
      return `<li data-id="${c.id}">
        <div class="info"><strong>${esc(nomeCompra(c))} · ${esc(q.nome('culturas', c.cultura_id) || 'sem cultura')}</strong>
          <small>${br(c.data)} · ${n} produto${n === 1 ? '' : 's'}</small>
          <small>Conferência: ${esc(q.nome('compra_responsaveis', c.responsavel_id) || 'a definir')}</small></div>
        ${etqCompra(c.status)}</li>`;
    }).join('') + '</ul>' : '<div class="vazio"><p>Nenhuma programação de compra ainda.</p></div>'}`;

  el.querySelector('#pcm-nova').onclick = async () => {
    const resp = q.ordenado('compra_responsaveis');
    const c = await salvarCompra({
      id: crypto.randomUUID(), data: hoje(), cultura_id: null,
      responsavel_id: resp.length === 1 ? resp[0].id : null,
      solicitante: (App.usuario && App.usuario.nome) || '', status: 'aberta', itens: [], obs: null,
      ativo: true, criado_em: new Date().toISOString()
    });
    estadoCompra.id = c.id; estadoCompra.busca = '';
    TELAS.compras(el);
  };
  el.querySelectorAll('.pcm-lista li').forEach(li => li.onclick = () => {
    estadoCompra.id = li.dataset.id; estadoCompra.busca = '';
    TELAS.compras(el);
  });
};

/* ---------------------------------------------------------------- uma programação */

function telaCompra(el, id) {
  /* Sempre o registro ATUAL: quando a gravação sobe, o servidor devolve o
     registro (com o número PC-…) e a lista de itens vira outra; guardar a
     lista antiga aqui fazia o produto novo sumir (bug de 03/12/2026). */
  const c0 = q.por_id('compras', id);
  const atual = () => { const r = q.por_id('compras', id) || c0; if (!Array.isArray(r.itens)) r.itens = []; return r; };
  const c = atual(), itens = c.itens;
  const travada = c.status === 'conferida';
  const culturas = q.ordenado('culturas');
  const resp = q.ordenado('compra_responsaveis');

  el.innerHTML = `
    <div class="pcm-topo">
      <button type="button" class="btn neutro" id="pcm-voltar">‹ Voltar</button>
      <h1>${esc(nomeCompra(c))}</h1> ${etqCompra(c.status)}
    </div>
    <section class="pc-cartao">
      <div class="colunas">
        ${campoTexto('Data', 'data', c.data, 'date', '', travada ? 'disabled' : '')}
        <div class="campo"><label for="f-cultura_id">Cultura</label>
          <select id="f-cultura_id" name="cultura_id"${travada ? ' disabled' : ''}>${opcoes(culturas, c.cultura_id)}</select></div>
        <div class="campo"><label for="f-responsavel_id">Responsável pela conferência</label>
          <div class="pcm-resp"><select id="f-responsavel_id" name="responsavel_id"${travada ? ' disabled' : ''}>${opcoes(resp, c.responsavel_id)}</select>
          ${travada ? '' : '<button type="button" class="btn-fantasma" id="pcm-novo-resp" title="Cadastrar responsável">＋ Novo</button>'}</div></div>
      </div>
      ${campoArea('Observação (sai impressa na folha)', 'obs', c.obs || '')}
    </section>

    ${travada ? '' : `<section class="pc-cartao">
      <h2>Adicionar produto</h2>
      <div class="campo"><label for="pcm-busca">Produto (busca no cadastro do Estoque)</label>
        <input type="search" id="pcm-busca" autocomplete="off" placeholder="digite parte do nome" value="${esc(estadoCompra.busca)}"></div>
      <ul class="pcm-achados" id="pcm-achados"></ul>
    </section>`}

    <section class="pc-cartao">
      <h2>Produtos solicitados <small>(${itens.length})</small></h2>
      ${itens.length ? `<div class="rolagem"><table class="tabela pcm-tab"><thead><tr>
        <th class="ce">Nº</th><th>Produto</th><th class="ce">Un.</th><th class="ce">Qtd. necessária</th>${travada ? '' : '<th></th>'}
      </tr></thead><tbody>${itens.map((it, i) => `<tr>
        <td class="ce">${i + 1}</td><td>${esc(it.nome)}${it.item_id ? '' : ' <span class="etq neutro">fora do cadastro</span>'}</td>
        <td class="ce">${esc(it.unidade || '')}</td>
        <td class="ce">${travada ? `<b>${esc(fmtNum(it.qtd))}</b>`
          : `<input type="text" inputmode="decimal" class="pcm-qtd" data-i="${i}" value="${esc(fmtNum(it.qtd))}">`}</td>
        ${travada ? '' : `<td class="ce"><button type="button" class="btn-fantasma pcm-tirar" data-i="${i}" title="Tirar da lista">✕</button></td>`}
      </tr>`).join('')}</tbody></table></div>` : '<div class="vazio"><p>Nenhum produto ainda. Busque acima.</p></div>'}
    </section>

    <div class="acoes">
      <button type="button" class="btn" id="pcm-pdf">🖨 Imprimir folha / PDF no WhatsApp</button>
      ${c.status === 'conferida'
        ? '<button type="button" class="btn secundario" id="pcm-reabrir">Reabrir</button>'
        : '<button type="button" class="btn secundario" id="pcm-conferida">✓ Marcar como conferida</button>'}
      <button type="button" class="btn neutro" id="pcm-excluir">Excluir</button>
    </div>`;

  const repinta = () => telaCompra(el, id);
  el.querySelector('#pcm-voltar').onclick = () => { estadoCompra.id = null; TELAS.compras(el); };

  // cabeçalho: grava ao mudar
  el.querySelectorAll('#f-data, #f-cultura_id, #f-responsavel_id, #f-obs').forEach(campo => campo.onchange = async () => {
    const v = campo.value.trim() || null;
    if (campo.name === 'data' && !v) return;
    const c = atual();
    c[campo.name] = v;
    await salvarCompra(c);
  });

  const novoResp = el.querySelector('#pcm-novo-resp');
  if (novoResp) novoResp.onclick = () => {
    abrirModal('Novo responsável', `
      ${campoTexto('Nome', 'nome_resp', '')}
      <div class="acoes"><button type="button" class="btn" id="pcm-resp-ok">Cadastrar</button></div>`, corpo => {
      const campo = corpo.querySelector('#f-nome_resp');
      campo.focus();
      corpo.querySelector('#pcm-resp-ok').onclick = async () => {
        const nome = campo.value.trim();
        if (!nome) return aviso('Escreva o nome.', true);
        const ja = q.ativos('compra_responsaveis').find(r => semAcento(r.nome) === semAcento(nome));
        const r = ja || await gravar('compra_responsaveis', { id: crypto.randomUUID(), nome, ativo: true });
        const c = atual();
        c.responsavel_id = r.id;
        await salvarCompra(c);
        fecharModal(); repinta();
      };
    });
  };

  // busca de produto
  const busca = el.querySelector('#pcm-busca');
  const achados = el.querySelector('#pcm-achados');
  const mostrarAchados = () => {
    const t = semAcento(busca.value.trim());
    estadoCompra.busca = busca.value;
    if (t.length < 2) { achados.innerHTML = ''; return; }
    const partesBusca = t.split(/\s+/);
    const lista = q.ativos('produtos').filter(p => { const n = semAcento(p.nome); return partesBusca.every(x => n.includes(x)); })
      .sort((a, b) => (semAcento(a.nome).startsWith(t) ? 0 : 1) - (semAcento(b.nome).startsWith(t) ? 0 : 1)
        || a.nome.localeCompare(b.nome, 'pt-BR')).slice(0, 12);
    achados.innerHTML = lista.map(p => `<li data-pid="${p.id}"><b>${esc(p.nome)}</b><small>${esc(p.unidade || '')} · ${esc(p.grupo || '')}</small></li>`).join('')
      + `<li data-livre="1" class="pcm-livre"><b>Usar “${esc(busca.value.trim())}”</b><small>produto fora do cadastro</small></li>`;
    achados.querySelectorAll('li').forEach(li => li.onclick = () => {
      if (li.dataset.livre) return pedirQtd({ item_id: null, nome: busca.value.trim(), unidade: '' });
      const p = q.por_id('produtos', li.dataset.pid);
      pedirQtd({ item_id: p.id, nome: p.nome, unidade: p.unidade || '' });
    });
  };
  if (busca) { busca.oninput = mostrarAchados; mostrarAchados(); }

  const pedirQtd = prod => {
    abrirModal(prod.nome, `
      <p class="sub">${esc(q.nome('culturas', c.cultura_id) || 'Cultura ainda não escolhida')}</p>
      <div class="colunas">
        ${campoTexto('Quantidade necessária', 'qtd_nova', '', 'text', '', 'inputmode="decimal"')}
        ${prod.item_id ? `<div class="campo"><label>Unidade</label><p class="pcm-un">${esc(prod.unidade || '—')}</p></div>`
          : campoTexto('Unidade', 'un_nova', '', 'text', '', 'placeholder="L, kg, sc…"')}
      </div>
      <div class="acoes"><button type="button" class="btn" id="pcm-add">Adicionar à lista</button>
        <button type="button" class="btn neutro" id="pcm-cancela">Cancelar</button></div>`, corpo => {
      const campo = corpo.querySelector('#f-qtd_nova');
      campo.focus();
      const ok = async () => {
        const qtd = numBR(campo.value);
        if (!qtd || qtd <= 0) return aviso('Digite a quantidade.', true);
        if (!prod.item_id) prod.unidade = (corpo.querySelector('#f-un_nova').value || '').trim();
        const c = atual(), itens = c.itens;
        const igual = itens.find(x => (prod.item_id ? x.item_id === prod.item_id : !x.item_id && semAcento(x.nome) === semAcento(prod.nome)));
        if (igual) { igual.qtd = (Number(igual.qtd) || 0) + qtd; aviso('Já estava na lista: a quantidade foi somada.'); }
        else itens.push({ item_id: prod.item_id, nome: prod.nome, unidade: prod.unidade, qtd });
        await salvarCompra(c);
        estadoCompra.busca = '';
        fecharModal(); repinta();
        const b = el.querySelector('#pcm-busca'); if (b) b.focus();
      };
      corpo.querySelector('#pcm-add').onclick = ok;
      campo.onkeydown = e => { if (e.key === 'Enter') ok(); };
      corpo.querySelector('#pcm-cancela').onclick = fecharModal;
    });
  };

  el.querySelectorAll('.pcm-qtd').forEach(inp => inp.onchange = async () => {
    const v = numBR(inp.value);
    const c = atual(), itens = c.itens;
    if (!v || v <= 0) { inp.value = fmtNum(itens[inp.dataset.i].qtd); return aviso('Quantidade inválida.', true); }
    itens[inp.dataset.i].qtd = v;
    await salvarCompra(c);
  });
  el.querySelectorAll('.pcm-tirar').forEach(b => b.onclick = async () => {
    const c = atual();
    c.itens.splice(Number(b.dataset.i), 1);
    await salvarCompra(c); repinta();
  });

  el.querySelector('#pcm-pdf').onclick = async () => {
    const c = atual(), itens = c.itens;
    if (!c.cultura_id) return aviso('Escolha a cultura antes de imprimir.', true);
    if (!itens.length) return aviso('Adicione pelo menos um produto.', true);
    await entregarFolhaCompra(c, async () => {
      const r = atual(); if (r.status === 'aberta') { r.status = 'impressa'; await salvarCompra(r); }
    });
  };
  const bConf = el.querySelector('#pcm-conferida');
  if (bConf) bConf.onclick = async () => { const c = atual(); c.status = 'conferida'; await salvarCompra(c); aviso('Marcada como conferida.'); repinta(); };
  const bReab = el.querySelector('#pcm-reabrir');
  if (bReab) bReab.onclick = async () => { const c = atual(); c.status = 'impressa'; await salvarCompra(c); repinta(); };
  el.querySelector('#pcm-excluir').onclick = async () => {
    const c = atual();
    if (!confirm(`Excluir a programação ${nomeCompra(c)}?`)) return;
    c.ativo = false; await salvarCompra(c);
    estadoCompra.id = null; aviso('Programação excluída.'); TELAS.compras(el);
  };
}

/* ---------------------------------------------------------------- folha (PDF) */

async function montarFolhaCompra(c) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const L = doc.internal.pageSize.getWidth(), A = doc.internal.pageSize.getHeight();
  /* Preto e branco (03/12/2026, pedido dele: a impressora é P&B) e margens
     mínimas: só a logo e o topo (título e faixa verde) ficam coloridos. */
  const PB = { txt: '#000000', sec: '#4D4D4D', linha: '#000000', fina: '#7F7F7F', cab: '#D9D9D9', imp: '#EFEFEF' };
  const M = 5;
  const sakuma = await imagemPdf('img/sakuma-logo.png');
  const lop = await imagemPdf('img/lop-marca.png');
  const emitido = new Date().toLocaleDateString('pt-BR');
  const cultura = q.nome('culturas', c.cultura_id) || '';

  /* ---- cabeçalho */
  const hLogo = 13, wLogo = hLogo * sakuma.w / sakuma.h;
  doc.addImage(sakuma.url, sakuma.tipo, M, 4, wLogo, hLogo);
  const xT = M + wLogo + 7;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(COR.marrom);
  doc.text('Programação de Compra — Conferência de Estoque', xT, 10.5);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(COR.cinza);
  doc.text(`Programação Campo · ${c.codigo || 'sem número'} · emitido em ${emitido}`, xT, 15.5);
  doc.setDrawColor(COR.verde); doc.setLineWidth(1); doc.line(M, 19, L - M, 19);

  /* ---- ficha: cultura, quem pediu, responsável */
  const yF = 21, hF = 12;
  const cel = [
    ['Cultura', cultura, true],
    ['Solicitado por', c.solicitante || ''],
    ['Data da solicitação', br(c.data)],
    ['Responsável pela conferência', q.nome('compra_responsaveis', c.responsavel_id) || ''],
    ['Data da conferência', null]
  ];
  const wC = (L - 2 * M) / cel.length;
  doc.setDrawColor(PB.linha); doc.setLineWidth(0.3);
  doc.rect(M, yF, L - 2 * M, hF);
  cel.forEach(([rot, val, forte], i) => {
    const x = M + i * wC;
    if (i) doc.line(x, yF, x, yF + hF);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(PB.sec);
    doc.text(rot.toUpperCase(), x + 2.5, yF + 4.3);
    if (val === null) {
      doc.setDrawColor(PB.fina); doc.setLineDashPattern([0.4, 0.6], 0);
      doc.line(x + 2.5, yF + hF - 2.2, x + wC - 2.5, yF + hF - 2.2);
      doc.setLineDashPattern([], 0); doc.setDrawColor(PB.linha);
    } else {
      doc.setFont('helvetica', forte ? 'bold' : 'normal'); doc.setFontSize(forte ? 12 : 10.5); doc.setTextColor(PB.txt);
      doc.text(doc.splitTextToSize(String(val), wC - 5)[0] || '', x + 2.5, yF + 9.6);
    }
  });

  let y = yF + hF + 2;
  if (c.obs) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(PB.txt);
    const linhas = doc.splitTextToSize('Observação: ' + c.obs, L - 2 * M);
    doc.text(linhas, M, y + 3);
    y += linhas.length * 4 + 1.5;
  }

  /* ---- tabela */
  // cabeçalho em cinza-claro; colunas à mão em branco
  const verde = { fillColor: PB.cab, textColor: PB.txt, lineColor: PB.linha };
  const branco = { fillColor: '#FFFFFF', textColor: PB.txt, lineColor: PB.linha };
  const marrom = { fillColor: PB.cab, textColor: PB.txt, lineColor: PB.linha };
  const corDaColuna = i => (i <= 3 ? verde : i <= 8 ? branco : marrom);
  const sub = ['Nº', 'Produto', 'Un.', 'Qtd.\nnecessária', ...ESTOQUES_COMPRA, 'Total', 'Qtd. a comprar\n(à mão)'];
  doc.autoTable({
    startY: y,
    margin: { left: M, right: M, top: 6, bottom: 11 },
    theme: 'grid',
    showHead: 'everyPage',
    head: [
      [{ content: 'SOLICITADO (IMPRESSO)', colSpan: 4, styles: verde },
       { content: 'ESTOQUE ATUAL — PREENCHER À MÃO', colSpan: 5, styles: branco },
       { content: 'COMPRA', styles: marrom }],
      sub.map((t, i) => ({ content: t, styles: Object.assign({ halign: i === 1 ? 'left' : 'center' }, corDaColuna(i)) }))
    ],
    body: (c.itens || []).map((it, i) => [String(i + 1), it.nome, it.unidade || '', fmtNum(it.qtd), '', '', '', '', '', '']),
    styles: { font: 'helvetica', fontSize: 10.5, textColor: PB.txt, lineColor: PB.linha, lineWidth: 0.25,
      cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 }, minCellHeight: 9.5, valign: 'middle' },
    headStyles: { fontStyle: 'bold', fontSize: 8.5, halign: 'center', valign: 'middle', lineWidth: 0.3 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 14, halign: 'center' },
      3: { cellWidth: 27, halign: 'center', fontStyle: 'bold', fontSize: 12 },
      4: { cellWidth: 28 }, 5: { cellWidth: 28 }, 6: { cellWidth: 28 }, 7: { cellWidth: 28 },
      8: { cellWidth: 26 }, 9: { cellWidth: 34 }
    },
    didParseCell: d => {
      if (d.section === 'body' && d.column.index <= 3) d.cell.styles.fillColor = PB.imp;
      if (d.section === 'body' && d.column.index > 3) d.cell.styles.fillColor = '#FFFFFF';
    },
    didDrawCell: d => {
      // traço mais grosso separando o Total e a Compra
      if (d.section === 'body' && (d.column.index === 8 || d.column.index === 9)) {
        doc.setDrawColor(PB.linha); doc.setLineWidth(0.8);
        doc.line(d.cell.x, d.cell.y, d.cell.x, d.cell.y + d.cell.height);
      }
    }
  });

  /* ---- observações à mão e legenda */
  y = doc.lastAutoTable.finalY + 3;
  if (y + 22 > A - 10) { doc.addPage(); y = 6; }
  const wB = (L - 2 * M - 4) / 2, hB = 15;
  doc.setDrawColor(PB.linha); doc.setLineWidth(0.3);
  [['Observação da conferência', M], ['Observação da compra', M + wB + 4]].forEach(([t, x]) => {
    doc.rect(x, y, wB, hB);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(PB.sec);
    doc.text(t.toUpperCase(), x + 2.5, y + 4.3);
  });
  y += hB + 4;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(PB.sec);
  doc.text('Fundo cinza = impresso pelo app.   Fundo branco = preencher à mão.   Total = soma dos 4 estoques.   Compra = quantidade que vai comprar.', M, y);

  /* ---- pé: folha e marca da LOP */
  const total = doc.getNumberOfPages();
  const hLop = 6, wLop = hLop * lop.w / lop.h;
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(PB.sec);
    doc.text([c.codigo, cultura, `Folha ${p} de ${total}`].filter(Boolean).join(' · '), M, A - 3.5);
    doc.setFontSize(7);
    const wFrase = doc.getTextWidth(FRASE_LOP);
    const xFrase = L - M - wFrase, xLop = xFrase - 1.6 - wLop, yImg = A - 7.4;
    doc.addImage(lop.url, lop.tipo, xLop, yImg, wLop, hLop);
    doc.text(FRASE_LOP, xFrase, yImg + hLop * 0.725 + 0.85);
  }
  return doc;
}

async function entregarFolhaCompra(c, aoUsar) {
  if (!window.jspdf || !window.jspdf.jsPDF) return aviso('O gerador de PDF não carregou. Abra o app com internet uma vez.', true);
  aviso('Montando a folha…');
  let doc;
  try { doc = await montarFolhaCompra(c); }
  catch (e) { console.error(e); return aviso('Não consegui montar a folha: ' + e.message, true); }
  const cultura = q.nome('culturas', c.cultura_id) || '';
  const nome = `Programacao de compra ${c.codigo || ''} ${cultura}`.trim()
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_') + '.pdf';
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  abrirModal('Folha pronta', `
    <p class="sub"><strong>${esc(nome)}</strong><br>${esc(cultura)} · ${(c.itens || []).length} produto(s)</p>
    <iframe class="pc-pdf" src="${url}" title="Prévia da folha"></iframe>
    <div class="acoes">
      <button type="button" class="btn neutro" id="pcm-imp">Imprimir</button>
      <button type="button" class="btn btn-zap" id="pcm-zap"><img class="ic-zap" src="img/whatsapp.png" alt="">Enviar pelo WhatsApp</button>
      <a class="btn btn-pdf" href="${url}" download="${esc(nome)}" id="pcm-baixar">Baixar PDF</a>
    </div>`, corpo => {
    corpo.querySelector('#pcm-imp').onclick = () => {
      aoUsar();
      const fr = corpo.querySelector('.pc-pdf');
      try { fr.contentWindow.focus(); fr.contentWindow.print(); }
      catch (e) { window.open(url, '_blank'); }
    };
    corpo.querySelector('#pcm-baixar').addEventListener('click', () => aoUsar());
    corpo.querySelector('#pcm-zap').onclick = async () => {
      aoUsar();
      const arq = new File([blob], nome, { type: 'application/pdf' });
      // só o PDF, sem mensagem junto (padrão dos pedidos do Estoque)
      if (navigator.canShare && navigator.canShare({ files: [arq] })) {
        try { await navigator.share({ files: [arq] }); return; }
        catch (e) { if (e.name === 'AbortError') return; }
      }
      corpo.querySelector('#pcm-baixar').click();
      window.open('https://wa.me/', '_blank');
      aviso('PDF baixado. Anexe o arquivo na conversa do WhatsApp.');
    };
  });
}

Object.assign(window, { montarFolhaCompra, entregarFolhaCompra });
