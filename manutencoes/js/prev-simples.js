/* =====================================================================
   LOP - Gestão Rápida · Manutenções — PREVENTIVAS SEM OS (02/12/2026)

   Pedido do Guilherme: "não quero ficar abrindo OS". O ciclo é:
     1 configurar a máquina (ex.: óleo do motor a cada 500 h ou 180 dias)
     2 registrar a última troca
     3 lançar os horímetros (como já é feito)
     4 o app mostra sozinho o que venceu e o andamento de cada troca
     5 "Registrar troca" (data, horímetro, quem fez, foto) → volta a contar
   Para entregar ao responsável: "Imprimir" gera a folha da troca (papel,
   não abre nada no sistema) e marca a máquina "impressa em dd/mm" até a
   troca ser registrada (equipamentos.troca_impressa_em).

   Três abas, filtradas pelo grupo da frota (faixa do topo) e pelo tipo de
   máquina (chips): Em aberto · Registradas · Configurações.
   A tela antiga (com OS) continua em "Mais ▾ → Tela antiga (com OS)".
   As OS da Quebra Cocão que ainda estavam abertas fecham sozinhas quando a
   troca do mesmo item é registrada aqui.
   ===================================================================== */

const PS = { aba: 'aberto', tipo: '', mostrar: 'venceu', busca: '', regMaq: '', regPer: '90', regTroca: '', antiga: false };
const listaManutAntiga = listaManut;

const psNomeTroca = id => { const n = q.nome('tipos_manutencao', id) || ''; return n.charAt(0) + n.slice(1).toLowerCase(); };
const psOrdemTroca = id => Number((q.por_id('tipos_manutencao', id) || {}).ordem ?? 999);
const psTipoEq = e => q.por_id('tipos_equipamento', e && e.tipo_equipamento_id) || { id: '', nome: 'Sem tipo' };
const psDia = d => d ? formatarData(d).slice(0, 5) : '';

/* Trocas (sem as rotinas de check list) das máquinas do grupo escolhido */
function psTodas() {
  return planosDaFrota().filter(x => !ehRotinaCk(x.p.tipo_manutencao_id));
}
function psTiposDaLista(lista) {
  const m = new Map();
  for (const x of lista) { const t = psTipoEq(x.c.equipamento); if (!m.has(t.id)) m.set(t.id, { t, maqs: new Set() }); m.get(t.id).maqs.add(x.c.equipamento.id); }
  return [...m.values()].sort((a, b) => b.maqs.size - a.maqs.size);
}
function psFiltro(lista) {
  const b = PS.busca.trim().toLowerCase();
  return lista.filter(x => (!PS.tipo || psTipoEq(x.c.equipamento).id === PS.tipo)
    && (!b || (x.c.equipamento.codigo + ' ' + x.c.equipamento.descricao).toLowerCase().includes(b)));
}
function psPorMaquina(lista) {
  const m = new Map();
  for (const x of lista) { const e = x.c.equipamento; if (!m.has(e.id)) m.set(e.id, { e, itens: [] }); m.get(e.id).itens.push(x); }
  const peso = s => ({ VENCIDO: 0, ATENCAO: 1, SEM_DADO: 2, OK: 3 }[s] ?? 3);
  return [...m.values()].map(g => {
    g.itens.sort((a, b) => peso(a.c.status) - peso(b.c.status) || usoDoIntervalo(b.p, b.c) - usoDoIntervalo(a.p, a.c) || psOrdemTroca(a.p.tipo_manutencao_id) - psOrdemTroca(b.p.tipo_manutencao_id));
    g.venc = g.itens.filter(x => x.c.status === 'VENCIDO').length;
    g.perto = g.itens.filter(x => x.c.status === 'ATENCAO').length;
    g.ok = g.itens.filter(x => x.c.status === 'OK').length;
    g.sem = g.itens.filter(x => x.c.status === 'SEM_DADO').length;
    return g;
  }).sort((a, b) => (b.venc > 0) - (a.venc > 0) || (b.perto > 0) - (a.perto > 0) || b.venc - a.venc || porCodigo(a.e, b.e));
}

/* "662 h de 500 h · 235 dias de 180" embaixo da barra */
function psConta(p, c) {
  const e = c.equipamento, u = unidadeDe(e), partes = [];
  if (p.periodicidade_horas != null && p.ultima_troca_leitura != null && c.leitura != null)
    partes.push(nHoras(c.leitura - Number(p.ultima_troca_leitura)).replace(',0', '') + ' ' + u + ' de ' + nHoras(p.periodicidade_horas).replace(',0', '') + ' ' + u);
  if (p.periodicidade_dias != null && c.dias != null) partes.push(c.dias + ' dias de ' + p.periodicidade_dias);
  return partes.join(' · ');
}
function psSelo(c) {
  const cls = { VENCIDO: 'r', ATENCAO: 'y', OK: 'g' }[c.status] || 'n';
  const m = String(c.motivo || '').replace(/^período vencido há/, 'passou').replace(/^falta a última troca$/, 'sem a última troca').replace(/,0 (h|km)\b/, ' $1');
  return `<span class="ps-st ${cls}">${esc(m)}</span>`;
}
function psUltima(p, e) {
  const partes = [];
  if (p.ultima_troca_data) partes.push(psDia(p.ultima_troca_data));
  if (p.ultima_troca_leitura != null && e.unidade_controle !== 'CALENDARIO') partes.push(nHoras(p.ultima_troca_leitura).replace(',0', '') + ' ' + unidadeDe(e));
  return partes.length ? 'última ' + partes.join(' · ') : 'sem última troca';
}

/* ------------------------------------------------------------------ tela */
TELAS.painel = el => {
  modoCk = false;
  if (PS.antiga) {
    listaManutAntiga(el);
    const cab = el.querySelector('.pv-cab-acoes');
    if (cab) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = '← Tela nova (sem OS)'; b.onclick = () => { PS.antiga = false; TELAS.painel(el); }; cab.prepend(b); }
    return;
  }
  document.body.classList.remove('modo-quadro');
  const todas = psTodas();
  const tipos = psTiposDaLista(todas);
  if (PS.tipo && !tipos.some(x => x.t.id === PS.tipo)) PS.tipo = '';
  const lista = psFiltro(todas);
  const maqs = psPorMaquina(lista);
  const vencidas = maqs.filter(g => g.venc), perto = maqs.filter(g => !g.venc && g.perto);
  const velhas = maqs.filter(g => g.itens.some(x => x.p.periodicidade_horas != null) && (idadeLeitura(g.e) ?? 0) >= HORIMETRO_VELHO_DIAS);
  const aba = (id, rot) => `<button type="button" class="ps-aba${PS.aba === id ? ' on' : ''}" data-psaba="${id}">${rot}</button>`;

  el.innerHTML = `
    <div class="pn-cabeca pv-cab-leve">
      <h1>Preventivas${grupoAtual ? ' · ' + esc(nomeGrupo(grupoAtual)) : ''}</h1>
      <span class="pv-cab-acoes"><details class="pv-menu-mais"><summary class="btn neutro">Mais ▾</summary><div class="pv-mais-lista">
        <button type="button" id="ps-atualizar">↻ Atualizar dados</button>
        <button type="button" id="ps-levant">🖨 Levantamento da última troca</button>
        ${ehAdmin() ? '<button type="button" data-ir="vencimentos">Planilha</button><button type="button" data-ir="calendario">Calendário</button><button type="button" data-ir="ordens">Todas as OS</button>' : ''}
        <button type="button" id="ps-antiga">Tela antiga (com OS)</button>
      </div></details></span>
    </div>
    <ol class="ps-ciclo"><li><b>1</b> Configurar a máquina</li><li><b>2</b> Registrar a última troca</li><li><b>3</b> Lançar os horímetros</li><li><b>4</b> O app mostra o que venceu</li><li><b>5</b> Registrar troca → volta a contar</li></ol>
    <div class="ps-chips">
      <button type="button" class="ps-chip${!PS.tipo ? ' on' : ''}" data-pstipo="">Todas · ${new Set(todas.map(x => x.c.equipamento.id)).size}</button>
      ${tipos.map(x => `<button type="button" class="ps-chip${PS.tipo === x.t.id ? ' on' : ''}" data-pstipo="${esc(x.t.id)}">${esc(x.t.nome)} · ${x.maqs.size}</button>`).join('')}
    </div>
    <div class="ps-tabs">${aba('aberto', '🔴 Em aberto')}${aba('reg', '✅ Registradas')}${aba('conf', '⚙ Configurações')}</div>
    <div id="ps-corpo"></div>`;

  const corpo = el.querySelector('#ps-corpo');
  if (PS.aba === 'aberto') corpo.innerHTML = psAberto(maqs, vencidas, perto, velhas);
  else if (PS.aba === 'reg') corpo.innerHTML = psRegistradas(todas);
  else corpo.innerHTML = psConfig(lista);

  el.querySelectorAll('[data-psaba]').forEach(b => b.onclick = () => { PS.aba = b.dataset.psaba; TELAS.painel(el); });
  el.querySelectorAll('[data-pstipo]').forEach(b => b.onclick = () => { PS.tipo = b.dataset.pstipo; TELAS.painel(el); });
  el.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => irPara(b.dataset.ir));
  const at = el.querySelector('#ps-atualizar'); if (at) at.onclick = async () => { await baixarBase(true); TELAS.painel(el); };
  const lv = el.querySelector('#ps-levant'); if (lv) lv.onclick = () => escolherLevantamento();
  el.querySelector('#ps-antiga').onclick = () => { PS.antiga = true; abaPrev = 'fazer'; listaManutAntiga(el); };
  const bu = el.querySelector('#ps-busca');
  if (bu) bu.oninput = () => { PS.busca = bu.value; clearTimeout(bu._t); bu._t = setTimeout(() => { TELAS.painel(el); const n = document.querySelector('#ps-busca'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 300); };
  el.querySelectorAll('[data-psmostrar]').forEach(b => b.onclick = () => { PS.mostrar = b.dataset.psmostrar; TELAS.painel(el); });
  el.querySelectorAll('[data-psreg]').forEach(b => b.onclick = () => psFormTroca(b.dataset.psreg, () => TELAS.painel(el)));
  el.querySelectorAll('[data-psimp]').forEach(b => b.onclick = () => psImprimir([b.dataset.psimp], () => TELAS.painel(el)));
  const iv = el.querySelector('#ps-imp-venc'); if (iv) iv.onclick = () => psImprimir(vencidas.map(g => g.e.id), () => TELAS.painel(el));
  el.querySelectorAll('[data-maq]').forEach(b => b.onclick = () => fichaMaquina(b.dataset.maq));
  // Registradas
  ['ps-rmaq', 'ps-rper', 'ps-rtroca'].forEach(id => { const s = el.querySelector('#' + id); if (s) s.onchange = () => { PS.regMaq = el.querySelector('#ps-rmaq').value; PS.regPer = el.querySelector('#ps-rper').value; PS.regTroca = el.querySelector('#ps-rtroca').value; TELAS.painel(el); }; });
  el.querySelectorAll('[data-psfoto]').forEach(async b => { const u = typeof urlFoto === 'function' ? await urlFoto(b.dataset.psfoto) : null; if (u) { b.innerHTML = `<img src="${u}" alt="Foto da troca">`; b.onclick = () => abrirModal('Foto da troca', `<img src="${u}" style="max-width:100%">`); } else b.textContent = '📷'; });
  const ex = el.querySelector('#ps-exportar'); if (ex) ex.onclick = () => psExportar(todas);
  // Configurações
  el.querySelectorAll('[data-pscel]').forEach(b => b.onclick = () => { const [eid, tid] = b.dataset.pscel.split('|'); psEditar(eid, tid, () => TELAS.painel(el)); });
  el.querySelectorAll('[data-pspad]').forEach(b => b.onclick = () => psEditarPadrao(b.dataset.pspad, lista, () => TELAS.painel(el)));
  const novaT = el.querySelector('#ps-nova-troca'); if (novaT) novaT.onclick = () => psNovaTroca(lista, () => TELAS.painel(el));
};

/* ------------------------------------------------------------------ Em aberto */
function psAberto(maqs, vencidas, perto, velhas) {
  const ver = PS.mostrar === 'todas' ? maqs : maqs.filter(g => g.venc || g.perto);
  const linhaItem = ({ p, c }) => {
    const u = usoDoIntervalo(p, c), cor = { VENCIDO: '#E24B4A', ATENCAO: '#EF9F27', OK: '#84BD00' }[c.status] || '#B4B2A9';
    return `<div class="ps-it">
      <span class="ps-it-n"><b>${esc(psNomeTroca(p.tipo_manutencao_id))}</b>${p.materiais ? `<small class="ps-mat">${esc(p.materiais)}</small>` : '<small class="ps-sem-mat">sem material cadastrado</small>'}</span>
      <span class="ps-it-a"><small>a cada ${esc(periodicidadeTexto(p, c.equipamento))}</small><small>${esc(psUltima(p, c.equipamento))}</small></span>
      <span class="ps-it-b"><i class="ps-bar"><i style="width:${c.status === 'SEM_DADO' ? 0 : u}%;background:${cor}"></i></i><small>${esc(psConta(p, c))}</small></span>
      ${psSelo(c)}</div>`;
  };
  const cartao = g => {
    const itens = PS.mostrar === 'todas' ? g.itens : g.itens.filter(x => ['VENCIDO', 'ATENCAO'].includes(x.c.status));
    const d = idadeLeitura(g.e);
    return `<div class="ps-maq">
      <div class="ps-mh"><button type="button" class="pv-cod" data-maq="${esc(g.e.id)}">${esc(g.e.codigo)}</button>
        <span class="ps-mn"><b>${esc(g.e.descricao)}</b><small>${esc(q.nome('locais', g.e.local_id))}${leituraDe(g.e) != null ? ' · ' + nHoras(leituraDe(g.e)).replace(',0', '') + ' ' + unidadeDe(g.e) : ''}${d != null ? ` <em class="${d >= HORIMETRO_VELHO_DIAS ? 'ps-velho' : ''}">(${esc(txtIdade(d))})</em>` : ''}</small></span>
        <span class="ps-res">${g.venc ? `<span class="ps-st r">${g.venc} vencida${g.venc > 1 ? 's' : ''}</span>` : ''}${g.perto ? `<span class="ps-st y">${g.perto} perto</span>` : ''}${PS.mostrar === 'todas' && g.ok ? `<span class="ps-st g">${g.ok} em dia</span>` : ''}${PS.mostrar === 'todas' && g.sem ? `<span class="ps-st n">${g.sem} sem dado</span>` : ''}
          ${g.e.troca_impressa_em ? `<span class="ps-st b">🖨 impressa em ${esc(psDia(g.e.troca_impressa_em))}</span>` : ''}</span>
        <span class="ps-ac"><button type="button" class="btn neutro" data-psimp="${esc(g.e.id)}">🖨 Imprimir</button><button type="button" class="btn${g.venc ? '' : ' neutro'}" data-psreg="${esc(g.e.id)}">Registrar troca</button></span>
      </div>${itens.map(linhaItem).join('')}</div>`;
  };
  return `<div class="ps-kp">
      <div class="r"><small>Vencidas</small><b>${vencidas.length} máquina${vencidas.length === 1 ? '' : 's'}</b></div>
      <div class="y"><small>Vencem logo</small><b>${perto.length} máquina${perto.length === 1 ? '' : 's'}</b></div>
      <div${velhas.length ? ' class="r"' : ''}><small>Horímetro há + de ${HORIMETRO_VELHO_DIAS} dias</small><b>${velhas.length}</b></div>
      <div><button type="button" class="btn neutro" id="ps-imp-venc"${vencidas.length ? '' : ' disabled'}>🖨 Imprimir as ${vencidas.length} vencidas</button></div>
    </div>
    <div class="ps-barra">
      <input type="search" id="ps-busca" placeholder="Buscar máquina" value="${esc(PS.busca)}">
      <span class="ps-seg"><button type="button" data-psmostrar="venceu" class="${PS.mostrar === 'venceu' ? 'on' : ''}">Só o que venceu</button><button type="button" data-psmostrar="todas" class="${PS.mostrar === 'todas' ? 'on' : ''}">Todas as trocas (andamento)</button></span>
    </div>
    ${ver.map(cartao).join('') || `<div class="pv-alerta"><b>${PS.mostrar === 'todas' ? 'Nenhuma máquina com troca configurada aqui.' : 'Nada vencido: todas as trocas estão em dia.'}</b>${PS.mostrar === 'todas' ? '' : ' <button type="button" class="pv-ir" data-psmostrar="todas">Ver o andamento de todas</button>'}</div>`}
    <p class="ps-leg">Vermelho = venceu · laranja = vence logo (margem de ${margemPadrao()} h ou 7 dias) · verde = em dia.</p>`;
}

/* ------------------------------------------------------------------ Registrar troca (sem OS) */
function psFormTroca(eId, depois) {
  const e = q.por_id('equipamentos', eId);
  const u = unidadeDe(e), medido = e.unidade_controle !== 'CALENDARIO';
  const itens = psTodas().filter(x => x.c.equipamento.id === eId)
    .sort((a, b) => ({ VENCIDO: 0, ATENCAO: 1 }[a.c.status] ?? 2) - ({ VENCIDO: 0, ATENCAO: 1 }[b.c.status] ?? 2) || psOrdemTroca(a.p.tipo_manutencao_id) - psOrdemTroca(b.p.tipo_manutencao_id));
  let foto = null;
  abrirModal('Registrar troca', `
    <p class="sub"><strong>${esc(e.codigo)}</strong> — ${esc(e.descricao)}${leituraDe(e) != null ? ' · agora ' + nHoras(leituraDe(e)) + ' ' + u : ''}</p>
    <fieldset><legend>O que foi trocado</legend>${itens.map(({ p, c }) => `
      <label class="ff-item"><input type="checkbox" data-psp="${esc(p.id)}"${c.status === 'VENCIDO' ? ' checked' : ''}>
        ${esc(psNomeTroca(p.tipo_manutencao_id))} ${psSelo(c)}${p.materiais ? ` <small class="ps-mat">${esc(p.materiais)}</small>` : ''}</label>`).join('')}
      <p class="ajuda">As vencidas já vêm marcadas. Marque também as que aproveitou para trocar.</p></fieldset>
    <div class="colunas">
      ${campoTexto('Data da troca', 'data', hoje(), 'date')}
      ${medido ? campoTexto((u === 'km' ? 'Km' : 'Horímetro') + ' na troca', 'leitura', leituraDe(e) ?? '', 'number', 'Já vem o último lançado (' + nHoras(leituraDe(e)) + ' ' + u + '). Corrija se o mostrador estiver diferente.') : ''}
      <div class="campo"><label for="f-quem">Quem fez</label>
        <input type="text" id="f-quem" name="quem" list="ps-mecanicos" autocomplete="off" value="${esc(ultimoMecanico())}" placeholder="Escolha ou escreva o nome">
        <datalist id="ps-mecanicos">${mecanicos().map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
    </div>
    ${campoArea('Observação (opcional)', 'obs', '')}
    <div class="campo"><label>Foto do adesivo da troca</label><input type="file" id="ps-foto" accept="image/*" capture="environment"><p class="ajuda">Opcional, mas ajuda a conferir depois.</p></div>
    <p class="erro oculto" id="ps-erro"></p>
    <div class="acoes"><button type="button" class="btn" id="ps-salvar">Salvar — volta a contar</button><button type="button" class="btn neutro" id="ps-cancelar">Cancelar</button></div>`, corpo => {
    corpo.querySelector('#ps-foto').onchange = ev => { foto = ev.target.files[0] || null; };
    corpo.querySelector('#ps-cancelar').onclick = fecharModal;
    const erro = t => { const p = corpo.querySelector('#ps-erro'); p.textContent = t; p.classList.remove('oculto'); };
    corpo.querySelector('#ps-salvar').onclick = async ev => {
      const d = lerForm(corpo);
      const marcados = [...corpo.querySelectorAll('[data-psp]:checked')].map(i => q.por_id('planos_manutencao', i.dataset.psp)).filter(Boolean);
      const leitura = medido ? num(d.leitura) : null;
      const quem = String(d.quem || '').trim();
      if (!marcados.length) return erro('Marque pelo menos uma troca.');
      if (!d.data) return erro('Informe a data da troca.');
      if (d.data > hoje()) return erro('A data não pode ser no futuro.');
      if (medido && leitura == null) return erro('Informe o ' + (u === 'km' ? 'km' : 'horímetro') + ' na hora da troca.');
      if (!quem) return erro('Diga quem fez a troca.');
      const atual = leituraDe(e);
      const ehMostrador = e.unidade_controle === 'HORIMETRO' || e.unidade_controle === 'HODOMETRO';
      if (ehMostrador && leitura != null && atual != null && leitura < atual && d.data >= (e.leitura_data || '') &&
          !confirm(`O ${u === 'km' ? 'km' : 'horímetro'} informado (${nHoras(leitura)}) é menor que o atual (${nHoras(atual)}). Continuar?`)) return;
      ev.target.disabled = true; ev.target.textContent = 'Salvando…';
      try { localStorage.setItem('gr.manut.ultimoMecanico', quem); } catch (x) {}
      const agora = new Date().toISOString();
      const caminho = foto ? await guardarFoto(foto, 'manutencao-ordens-servico', 'trocas/' + e.codigo.replace(/[^\w.-]/g, '_')) : null;
      if (ehMostrador && leitura != null && (atual == null || leitura >= atual)) {
        await gravar('leituras', { id: crypto.randomUUID(), uuid_dispositivo: crypto.randomUUID(), equipamento_id: e.id, data_leitura: d.data,
          valor: leitura, origem: 'ORDEM_SERVICO', observacao: 'Troca preventiva', registrado_em: agora, criado_por: App.usuario.id || null });
        if (!e.leitura_data || d.data >= e.leitura_data) {
          await gravar('equipamentos', Object.assign(limparBem(e), { leitura_atual: leitura, leitura_data: d.data, troca_impressa_em: null }));
          Object.assign(q.por_id('equipamentos', e.id), { horas_acumuladas: e.horas_acumuladas, km_acumulados: e.km_acumulados });
        }
      }
      if (q.por_id('equipamentos', e.id).troca_impressa_em) await gravar('equipamentos', Object.assign(limparBem(q.por_id('equipamentos', e.id)), { troca_impressa_em: null }));
      for (const p of marcados) {
        await gravar('manutencoes', { id: crypto.randomUUID(), uuid_dispositivo: crypto.randomUUID(), equipamento_id: e.id,
          tipo_manutencao_id: p.tipo_manutencao_id, local_id: e.local_id, data_manutencao: d.data, leitura, os_id: null,
          observacao: ['Feito por ' + quem, d.obs || ''].filter(Boolean).join(' · '), foto_adesivo_path: caminho,
          registrado_em: agora, custo_pecas: 0, custo_servico: 0, criado_por: App.usuario.id || null });
        if (!p.ultima_troca_data || d.data >= p.ultima_troca_data)
          await gravar('planos_manutencao', Object.assign(p, { ultima_troca_data: d.data, ultima_troca_leitura: leitura ?? p.ultima_troca_leitura }));
        // OS antiga ainda aberta (Quebra Cocão): o item fica feito e a OS fecha quando não sobrar nada
        for (const it of q.todos('os_itens').filter(i => i.plano_id === p.id && !i.feito)) {
          const os = q.por_id('ordens_servico', it.os_id);
          if (!os || !ABERTAS.includes(os.status)) continue;
          await gravar('os_itens', Object.assign(it, { feito: true, data_troca: d.data, leitura_troca: leitura }));
          if (itensDaOS(os.id).every(i => i.feito))
            await gravar('ordens_servico', Object.assign(os, { status: 'CONCLUIDA', data_execucao: d.data, leitura_execucao: leitura, executado_por: quem,
              foto_adesivo: caminho, concluida_em: agora, finalizada_em: agora, atualizado_em: agora }));
        }
      }
      fecharModal();
      aviso(App.online ? `Troca registrada (${marcados.length} ${marcados.length === 1 ? 'item' : 'itens'}). Voltou a contar.` : 'Salvo no aparelho. Sobe quando a internet voltar.');
      if (depois) depois();
    };
  });
}

/* ------------------------------------------------------------------ Imprimir a folha (sem abrir OS) */
function psFolha(eId) {
  const e = q.por_id('equipamentos', eId);
  const itens = psTodas().filter(x => x.c.equipamento.id === eId && ['VENCIDO', 'ATENCAO'].includes(x.c.status))
    .sort((a, b) => (a.c.status === 'VENCIDO' ? 0 : 1) - (b.c.status === 'VENCIDO' ? 0 : 1) || psOrdemTroca(a.p.tipo_manutencao_id) - psOrdemTroca(b.p.tipo_manutencao_id));
  const u = unidadeDe(e), medido = e.unidade_controle !== 'CALENDARIO';
  const nro = (e.codigo || '').replace(/[^\w]/g, '') + '-' + hoje().slice(8, 10) + hoje().slice(5, 7);
  return `<div class="ps-folha">
    <div class="ps-f-cab"><div><h2>Ordem de troca preventiva</h2><small>Emitida em ${formatarData(hoje())} · nº ${esc(nro)}</small></div>
      <div class="ps-f-maq"><b>${esc(e.codigo)}</b><span>${esc(e.descricao)}</span><span>${esc(q.nome('locais', e.local_id))}</span></div></div>
    <div class="ps-f-box">${medido ? `<b>${u === 'km' ? 'Km' : 'Horímetro'} agora:</b> ${nHoras(leituraDe(e))} ${u}${e.leitura_data ? ' (lido ' + psDia(e.leitura_data) + ')' : ''} · ` : ''}<b>Responsável:</b> <i class="ps-ln"></i> · <b>Entregar até:</b> <i class="ps-ln c"></i></div>
    <table class="ps-f-tab"><thead><tr><th></th><th>Troca</th><th>Material</th><th>Situação</th><th>Última troca</th></tr></thead><tbody>
      ${itens.map(({ p, c }) => `<tr><td class="ck"><i></i></td><td><b>${esc(psNomeTroca(p.tipo_manutencao_id))}</b>${c.status === 'ATENCAO' ? ' <i>(aproveitar a parada)</i>' : ''}</td>
        <td>${esc(p.materiais || '—')}</td><td class="${c.status === 'VENCIDO' ? 'r' : 'y'}">${esc(String(c.motivo).replace(/^período vencido há/, 'passou').replace(/,0 (h|km)\b/, ' $1'))}</td><td>${esc(psUltima(p, e).replace(/^última /, ''))}</td></tr>`).join('')
        || '<tr><td></td><td colspan="4">Nenhuma troca vencida ou perto de vencer.</td></tr>'}
      <tr><td class="ck"><i></i></td><td colspan="4">Outro: <i class="ps-ln l"></i></td></tr></tbody></table>
    <div class="ps-f-box"><b>Preencher na troca</b><br>Data da troca: <i class="ps-ln c"></i>${medido ? ` &nbsp; ${u === 'km' ? 'Km' : 'Horímetro'} na troca: <i class="ps-ln c"></i>` : ''}<br>Observações: <i class="ps-ln l"></i><br><i class="ps-ln l"></i><br>☐ Colei o adesivo da troca na máquina</div>
    <div class="ps-f-ass"><span>Mecânico / quem fez</span><span>Conferido</span></div>
    <div class="ps-f-box ps-f-dica">Depois de feito: devolver esta folha no escritório, onde a troca é registrada no app (Registrar troca) com a data, o horímetro e a foto do adesivo.</div>
    <div class="ps-f-pe">LOP · Gestão Rápida</div></div>`;
}
function psImprimir(ids, depois) {
  ids = ids.filter(Boolean);
  if (!ids.length) return;
  abrirModal(ids.length === 1 ? 'Folha da troca' : ids.length + ' folhas para imprimir', `
    <div id="os-impresso">${ids.map(psFolha).join('<div class="os-quebra"></div>')}</div>
    <div class="acoes"><button type="button" class="btn btn-pdf" id="ps-imp">Imprimir</button><button type="button" class="btn neutro" id="ps-fechar">Fechar</button></div>`, corpo => {
    const imp = async () => {
      document.body.classList.add('imprimindo-os');
      window.print();
      setTimeout(() => document.body.classList.remove('imprimindo-os'), 500);
      for (const id of ids) { const e = q.por_id('equipamentos', id); if (e && e.troca_impressa_em !== hoje()) await gravar('equipamentos', Object.assign(limparBem(e), { troca_impressa_em: hoje() })); }
    };
    corpo.querySelector('#ps-imp').onclick = imp;
    corpo.querySelector('#ps-fechar').onclick = () => { fecharModal(); if (depois) depois(); };
    setTimeout(imp, 300);
  });
}

/* ------------------------------------------------------------------ Registradas */
function psRegistradas(todas) {
  const idsMaq = new Set(todas.filter(x => !PS.tipo || psTipoEq(x.c.equipamento).id === PS.tipo).map(x => x.c.equipamento.id));
  const maqs = [...idsMaq].map(id => q.por_id('equipamentos', id)).filter(Boolean).sort(porCodigo);
  const desde = PS.regPer === 'tudo' ? '' : PS.regPer === 'ano' ? hoje().slice(0, 4) + '-01-01' : somarDias(hoje(), -Number(PS.regPer));
  const regs = q.todos('manutencoes').filter(m => idsMaq.has(m.equipamento_id) && !ehRotinaCk(m.tipo_manutencao_id)
      && (!PS.regMaq || m.equipamento_id === PS.regMaq) && (!PS.regTroca || m.tipo_manutencao_id === PS.regTroca)
      && (!desde || String(m.data_manutencao || '') >= desde))
    .sort((a, b) => String(b.data_manutencao).localeCompare(String(a.data_manutencao)) || String(b.registrado_em || '').localeCompare(String(a.registrado_em || '')));
  // Uma linha por máquina + dia (troca de óleo e filtros juntos)
  const grupos = new Map();
  for (const m of regs) { const k = m.equipamento_id + '|' + m.data_manutencao; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(m); }
  // Últimas trocas que vieram da planilha (sem registro no app) também aparecem, para não ficar vazio
  const planosUlt = PS.regTroca ? [] : todas.filter(x => idsMaq.has(x.c.equipamento.id) && (!PS.regMaq || x.c.equipamento.id === PS.regMaq) && x.p.ultima_troca_data
      && (!desde || x.p.ultima_troca_data >= desde) && !regs.some(m => m.equipamento_id === x.c.equipamento.id && m.tipo_manutencao_id === x.p.tipo_manutencao_id && m.data_manutencao === x.p.ultima_troca_data));
  const trocasUsadas = [...new Set(todas.map(x => x.p.tipo_manutencao_id))].sort((a, b) => psOrdemTroca(a) - psOrdemTroca(b));
  const linhas = [...grupos.values()].map(l => {
    const m = l[0], e = q.por_id('equipamentos', m.equipamento_id) || {};
    const quem = String(m.observacao || '').match(/^Feito por ([^·]+)/);
    return [m.data_manutencao, `<tr><td>${esc(psDia(m.data_manutencao))}<small>${esc(String(m.data_manutencao).slice(0, 4))}</small></td><td><b>${esc(e.codigo)}</b> ${esc(e.descricao || '')}</td>
      <td>${l.map(x => esc(psNomeTroca(x.tipo_manutencao_id))).join(' · ')}</td><td>${m.leitura != null ? nHoras(m.leitura).replace(',0', '') + ' ' + unidadeDe(e) : '—'}</td>
      <td>${esc(quem ? quem[1].trim() : '—')}</td><td>${m.foto_adesivo_path ? `<button type="button" class="ps-foto" data-psfoto="${esc(m.foto_adesivo_path)}">…</button>` : '—'}</td></tr>`];
  });
  const antigas = planosUlt.map(({ p, c }) => [p.ultima_troca_data, `<tr class="ps-antiga"><td>${esc(psDia(p.ultima_troca_data))}<small>${esc(p.ultima_troca_data.slice(0, 4))}</small></td>
      <td><b>${esc(c.equipamento.codigo)}</b> ${esc(c.equipamento.descricao)}</td><td>${esc(psNomeTroca(p.tipo_manutencao_id))}</td>
      <td>${p.ultima_troca_leitura != null ? nHoras(p.ultima_troca_leitura).replace(',0', '') + ' ' + unidadeDe(c.equipamento) : '—'}</td><td colspan="2"><small>última troca cadastrada (antes do app)</small></td></tr>`]);
  return `<div class="ps-barra">
      <select id="ps-rmaq"><option value="">Todas as máquinas</option>${maqs.map(e => `<option value="${esc(e.id)}"${PS.regMaq === e.id ? ' selected' : ''}>${esc(e.codigo + ' — ' + e.descricao)}</option>`).join('')}</select>
      <select id="ps-rtroca"><option value="">Todas as trocas</option>${trocasUsadas.map(t => `<option value="${esc(t)}"${PS.regTroca === t ? ' selected' : ''}>${esc(psNomeTroca(t))}</option>`).join('')}</select>
      <select id="ps-rper">${[['30', 'Últimos 30 dias'], ['90', 'Últimos 90 dias'], ['ano', 'Este ano'], ['tudo', 'Tudo']].map(([v, t]) => `<option value="${v}"${PS.regPer === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <span class="ps-cont">${linhas.length} registro${linhas.length === 1 ? '' : 's'} no app${antigas.length ? ' · ' + antigas.length + ' da planilha' : ''}</span>
      <button type="button" class="btn neutro" id="ps-exportar">Exportar planilha</button></div>
    <div class="ps-tab-wrap"><table class="ps-tab"><thead><tr><th>Data</th><th>Máquina</th><th>Troca</th><th>Horímetro</th><th>Quem fez</th><th>Foto</th></tr></thead>
      <tbody>${[...linhas, ...antigas].sort((a, b) => String(b[0]).localeCompare(String(a[0]))).map(x => x[1]).join('') || '<tr><td colspan="6" class="ps-vazio">Nenhuma troca nesse período.</td></tr>'}</tbody></table></div>`;
}
function psExportar(todas) {
  const idsMaq = new Set(todas.filter(x => !PS.tipo || psTipoEq(x.c.equipamento).id === PS.tipo).map(x => x.c.equipamento.id));
  const regs = q.todos('manutencoes').filter(m => idsMaq.has(m.equipamento_id) && !ehRotinaCk(m.tipo_manutencao_id)).sort((a, b) => String(b.data_manutencao).localeCompare(String(a.data_manutencao)));
  const cel = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const csv = ['Data;Código;Máquina;Troca;Horímetro;Observação'].concat(regs.map(m => { const e = q.por_id('equipamentos', m.equipamento_id) || {};
    return [formatarData(m.data_manutencao), e.codigo, e.descricao, q.nome('tipos_manutencao', m.tipo_manutencao_id), m.leitura ?? '', m.observacao || ''].map(cel).join(';'); })).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'trocas-registradas-' + hoje() + '.csv'; a.click();
}

/* ------------------------------------------------------------------ Configurações */
const psChave = p => [p.periodicidade_horas ?? '', p.periodicidade_dias ?? ''].join('|');
function psPadrao(planos) {
  const n = new Map(); planos.forEach(p => n.set(psChave(p), (n.get(psChave(p)) || 0) + 1));
  const [k] = [...n.entries()].sort((a, b) => b[1] - a[1])[0] || [''];
  const [h, d] = k.split('|');
  const mats = new Map(); planos.forEach(p => { const m = (p.materiais || '').trim(); if (m) mats.set(m, (mats.get(m) || 0) + 1); });
  const [m] = [...mats.entries()].sort((a, b) => b[1] - a[1])[0] || [''];
  const mg = new Map(); planos.forEach(p => { const v = p.margem_horas == null ? null : Number(p.margem_horas); mg.set(v, (mg.get(v) || 0) + 1); });
  const [mgem] = [...mg.entries()].sort((a, b) => b[1] - a[1])[0] || [null];
  return { periodicidade_horas: h === '' ? null : Number(h), periodicidade_dias: d === '' ? null : Number(d), materiais: m || '', margem_horas: mgem, chave: k };
}
const psAvisa = p => p.margem_horas != null ? `<small class="ps-avisa">avisa faltando ${nHoras(p.margem_horas).replace(',0', '')} h</small>` : '';
const psTxtCfg = (p, e) => {
  const u = e ? unidadeDe(e) : 'h', partes = [];
  if (p.periodicidade_horas != null) partes.push(nHoras(p.periodicidade_horas).replace(',0', '') + ' ' + u);
  if (p.periodicidade_dias != null) partes.push(p.periodicidade_dias >= 365 && p.periodicidade_dias % 365 < 2 ? Math.round(p.periodicidade_dias / 365) + (p.periodicidade_dias >= 730 ? ' anos' : ' ano') : p.periodicidade_dias + ' d');
  return partes.join(' · ') || '—';
};
function psConfig(lista) {
  if (!PS.tipo) return `<div class="pv-alerta"><b>Escolha um tipo de máquina acima</b> (por exemplo, Trator) para ver a tabela com todas as configurações.</div>`;
  const maqs = [...new Map(lista.map(x => [x.c.equipamento.id, x.c.equipamento])).values()].sort(porCodigo);
  q.ativos('equipamentos').filter(e => psTipoEq(e).id === PS.tipo && noGrupo(e) && !['VENDIDO', 'BAIXADO'].includes(e.status) && !maqs.some(m => m.id === e.id)
    && (!PS.busca || (e.codigo + ' ' + e.descricao).toLowerCase().includes(PS.busca.toLowerCase()))).forEach(e => maqs.push(e));
  const trocas = [...new Set(lista.map(x => x.p.tipo_manutencao_id))].sort((a, b) => psOrdemTroca(a) - psOrdemTroca(b));
  const planoDe = (eid, tid) => lista.find(x => x.c.equipamento.id === eid && x.p.tipo_manutencao_id === tid);
  const padroes = Object.fromEntries(trocas.map(t => [t, psPadrao(lista.filter(x => x.p.tipo_manutencao_id === t).map(x => x.p))]));
  const nomeTipo = (q.por_id('tipos_equipamento', PS.tipo) || {}).nome || '';
  return `<div class="ps-barra"><span class="ps-cont"><b>${esc(nomeTipo)}</b> · ${maqs.length} máquinas · linha verde = padrão; <span class="ps-dif">laranja</span> = máquina diferente do padrão. Toque numa célula para mudar só aquela máquina. Sem "avisa faltando" = avisa com ${margemPadrao()} h.</span>
      ${ehAdmin() ? '<button type="button" class="btn neutro" id="ps-nova-troca">+ Troca para os ' + esc(nomeTipo.toLowerCase()) + 's</button>' : ''}</div>
    <div class="ps-tab-wrap"><table class="ps-tab ps-cfg"><thead><tr><th>Máquina</th>${trocas.map(t => `<th>${esc(psNomeTroca(t))}</th>`).join('')}</tr></thead><tbody>
      <tr class="ps-pad"><td>PADRÃO</td>${trocas.map(t => `<td><button type="button" data-pspad="${esc(t)}"${ehAdmin() ? '' : ' disabled'}>${esc(psTxtCfg(padroes[t]))}${padroes[t].materiais ? `<small>${esc(padroes[t].materiais)}</small>` : ''}${psAvisa(padroes[t])}</button></td>`).join('')}</tr>
      ${maqs.map(e => `<tr><td><b>${esc(e.codigo)}</b> ${esc(e.descricao)}<small>${leituraDe(e) != null ? nHoras(leituraDe(e)).replace(',0', '') + ' ' + unidadeDe(e) : ''}</small></td>${trocas.map(t => {
        const x = planoDe(e.id, t);
        if (!x) return `<td><button type="button" class="ps-vaz" data-pscel="${esc(e.id)}|${esc(t)}"${ehAdmin() ? '' : ' disabled'}>—</button></td>`;
        const dif = psChave(x.p) !== padroes[t].chave;
        return `<td><button type="button" class="${dif ? 'ps-dif' : ''}" data-pscel="${esc(e.id)}|${esc(t)}"${ehAdmin() ? '' : ' disabled'}>${esc(psTxtCfg(x.p, e))}${x.p.materiais ? `<small>${esc(x.p.materiais)}</small>` : ''}${psAvisa(x.p)}<small class="ps-u">${esc(psUltima(x.p, e))}</small></button></td>`;
      }).join('')}</tr>`).join('')}
    </tbody></table></div>`;
}
function psCamposCfg(p, comUltima, e) {
  const u = e ? unidadeDe(e) : 'h';
  return `<div class="colunas">
      ${campoTexto('A cada (' + u + ')', 'horas', p.periodicidade_horas ?? '', 'number', 'Deixe vazio se for só por dias')}
      ${campoTexto('Ou a cada (dias)', 'dias', p.periodicidade_dias ?? '', 'number', '365 = 1 ano')}
    </div>
    ${!e || e.unidade_controle !== 'CALENDARIO' ? campoTexto('Avisar faltando (' + u + ')', 'margem', p.margem_horas ?? '', 'number', 'Fica laranja quando faltar isso. Vazio = ' + margemPadrao() + ' ' + u + ' (padrão geral).') : ''}
    ${campoTexto('Material (qual óleo / filtro / quantidade)', 'materiais', p.materiais || '', 'text', 'Ex.: Óleo 15W40 · 12 L · filtro PSL-456')}
    ${comUltima ? `<div class="colunas">${campoTexto('Última troca — data', 'udata', p.ultima_troca_data || '', 'date')}${e && e.unidade_controle !== 'CALENDARIO' ? campoTexto('Última troca — ' + (u === 'km' ? 'km' : 'horímetro'), 'uleit', p.ultima_troca_leitura ?? '', 'number') : ''}</div>` : ''}`;
}
function psEditar(eId, tId, depois) {
  const e = q.por_id('equipamentos', eId);
  const p = q.ativos('planos_manutencao').find(x => x.equipamento_id === eId && x.tipo_manutencao_id === tId);
  abrirModal(psNomeTroca(tId) + ' · ' + e.codigo, `
    <p class="sub">${esc(e.descricao)}${p ? '' : ' — esta máquina ainda não tem essa troca. Preencha para criar.'}</p>
    ${psCamposCfg(p || {}, true, e)}
    <p class="erro oculto" id="ps-erro"></p>
    <div class="acoes"><button type="button" class="btn" id="ps-ok">Salvar</button>${p ? '<button type="button" class="btn neutro" id="ps-tirar">Tirar esta troca da máquina</button>' : ''}<button type="button" class="btn neutro" id="ps-canc">Cancelar</button></div>`, corpo => {
    corpo.querySelector('#ps-canc').onclick = fecharModal;
    const tirar = corpo.querySelector('#ps-tirar');
    if (tirar) tirar.onclick = async () => { if (!confirm('Tirar ' + psNomeTroca(tId) + ' da ' + e.codigo + '? O histórico continua.')) return; await gravar('planos_manutencao', Object.assign(p, { ativo: false })); fecharModal(); aviso('Troca tirada da máquina.'); depois(); };
    corpo.querySelector('#ps-ok').onclick = async () => {
      const d = lerForm(corpo), h = num(d.horas), dd = num(d.dias);
      if (h == null && dd == null) { const er = corpo.querySelector('#ps-erro'); er.textContent = 'Informe as horas ou os dias.'; er.classList.remove('oculto'); return; }
      const novo = Object.assign(p || { id: crypto.randomUUID(), equipamento_id: eId, tipo_manutencao_id: tId, ativo: true, criado_em: new Date().toISOString() },
        { periodicidade_horas: h, periodicidade_dias: dd == null ? null : Math.round(dd), materiais: String(d.materiais || '').trim() || null, margem_horas: num(d.margem),
          ultima_troca_data: d.udata || null, ultima_troca_leitura: num(d.uleit) ?? (d.uleit === undefined && p ? p.ultima_troca_leitura : null) });
      await gravar('planos_manutencao', novo);
      fecharModal(); aviso('Configuração salva.'); depois();
    };
  });
}
function psEditarPadrao(tId, lista, depois) {
  const planos = lista.filter(x => x.p.tipo_manutencao_id === tId).map(x => x.p);
  const pad = psPadrao(planos);
  const iguais = planos.filter(p => psChave(p) === pad.chave);
  const nomeTipo = (q.por_id('tipos_equipamento', PS.tipo) || {}).nome || '';
  abrirModal('Padrão · ' + psNomeTroca(tId), `
    <p class="sub">${esc(nomeTipo)}: ${planos.length} máquinas têm essa troca; ${iguais.length} seguem o padrão.</p>
    ${psCamposCfg(pad, false)}
    <div class="acoes"><button type="button" class="btn" id="ps-todas">Aplicar a todas as ${planos.length}</button><button type="button" class="btn neutro" id="ps-iguais">Só às ${iguais.length} que seguem o padrão</button><button type="button" class="btn neutro" id="ps-canc">Cancelar</button></div>`, corpo => {
    corpo.querySelector('#ps-canc').onclick = fecharModal;
    const aplicar = async alvo => {
      const d = lerForm(corpo), h = num(d.horas), dd = num(d.dias);
      if (h == null && dd == null) return aviso('Informe as horas ou os dias.', true);
      if (!confirm(`Mudar ${psNomeTroca(tId)} em ${alvo.length} máquinas?`)) return;
      const mat = String(d.materiais || '').trim();
      for (const p of alvo) await gravar('planos_manutencao', Object.assign(p, { periodicidade_horas: h, periodicidade_dias: dd == null ? null : Math.round(dd), margem_horas: num(d.margem) }, mat ? { materiais: mat } : {}));
      fecharModal(); aviso(alvo.length + ' máquinas atualizadas.'); depois();
    };
    corpo.querySelector('#ps-todas').onclick = () => aplicar(planos);
    corpo.querySelector('#ps-iguais').onclick = () => aplicar(iguais);
  });
}
function psNovaTroca(lista, depois) {
  const maqs = q.ativos('equipamentos').filter(e => psTipoEq(e).id === PS.tipo && noGrupo(e) && !['VENDIDO', 'BAIXADO'].includes(e.status));
  abrirModal('Nova troca para todas as máquinas do tipo', `
    ${campoLista('Troca', 'tipo', q.ordenado('tipos_manutencao', 'ordem').filter(t => !t.acompanha), '')}
    ${psCamposCfg({}, false)}
    <p class="ajuda">Cria a troca nas ${maqs.length} máquinas que ainda não têm. A última troca de cada uma você informa depois, na tabela.</p>
    <div class="acoes"><button type="button" class="btn" id="ps-ok">Criar</button><button type="button" class="btn neutro" id="ps-canc">Cancelar</button></div>`, corpo => {
    corpo.querySelector('#ps-canc').onclick = fecharModal;
    corpo.querySelector('#ps-ok').onclick = async () => {
      const d = lerForm(corpo), h = num(d.horas), dd = num(d.dias);
      if (!d.tipo || (h == null && dd == null)) return aviso('Escolha a troca e informe horas ou dias.', true);
      let n = 0;
      for (const e of maqs) {
        if (q.ativos('planos_manutencao').some(p => p.equipamento_id === e.id && p.tipo_manutencao_id === d.tipo)) continue;
        await gravar('planos_manutencao', { id: crypto.randomUUID(), equipamento_id: e.id, tipo_manutencao_id: d.tipo, periodicidade_horas: h,
          periodicidade_dias: dd == null ? null : Math.round(dd), materiais: String(d.materiais || '').trim() || null, margem_horas: num(d.margem), ativo: true, criado_em: new Date().toISOString() });
        n++;
      }
      fecharModal(); aviso(n + ' máquinas receberam a troca.'); depois();
    };
  });
}
