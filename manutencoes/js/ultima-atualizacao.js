/* =====================================================================
   LOP - Gestão Rápida · Manutenções — ÚLTIMA ATUALIZAÇÃO DOS HORÍMETROS
   (17/12/2026)

   Pedido do Guilherme: "um painel aonde mostra a última atualização", com
   um botão para subir na hora além do automático.

   O automático é a função "agro-horimetro": o sakumasrv manda o arquivo do
   Agro de 2 em 2 horas e ela grava os horímetros sozinha. Cada rodada fica
   em manutencao.agro_execucoes (mesmo as que não trouxeram nada novo), e é
   daqui que o painel lê. O histórico vem de manutencao.importacoes, que só
   tem as rodadas que mudaram alguma coisa.

   O botão "Atualizar agora" chama a mesma função com o login da pessoa; ela
   confere no banco se é administrador e aplica o arquivo mais recente.

   Travas (na função, não aqui): horímetro não volta para trás; código que
   não existe no cadastro fica de fora. Salto grande (mais de 16 h por dia)
   só avisa — o horímetro sobe mesmo assim.
   ===================================================================== */

(() => {
  const original = TELAS.atualizar_horimetros;
  if (!original) return;

  TELAS.atualizar_horimetros = el => {
    original(el);
    const cab = el.querySelector('#ah-tela .pn-cabeca');
    if (!cab) return;
    const caixa = document.createElement('div');
    caixa.id = 'ua-painel';
    caixa.innerHTML = '<div class="ah-cartao ua"><p class="sub">Buscando a última atualização…</p></div>';
    cab.after(caixa);
    desenharUltima(caixa, el);
  };

  const quando = iso => {
    if (!iso) return '';
    const d = new Date(iso);
    const hoje = new Date(); const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
    const hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === hoje.toDateString()) return 'Hoje, ' + hm;
    if (d.toDateString() === ontem.toDateString()) return 'Ontem, ' + hm;
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + hm;
  };
  const curto = iso => iso ? new Date(iso).toLocaleString('pt-BR',
    { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '';
  const h = v => v == null ? '—' : Number(v).toLocaleString('pt-BR',
    { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' h';
  const nomeMaq = m => `<b>${esc(m.codigo || '')}</b>${m.descricao ? ' · ' + esc(String(m.descricao).replace(/\*$/, '')) : ''}`;

  async function desenharUltima(caixa, tela) {
    let execs = [], hist = [];
    try {
      const [a, b] = await Promise.all([
        App.sb.from('agro_execucoes').select('*').order('executado_em', { ascending: false }).limit(60),
        App.sb.from('importacoes').select('arquivo_nome,importado_em,periodo_fim,qtd_bens,qtd_usos_novos')
          .order('importado_em', { ascending: false }).limit(6),
      ]);
      execs = a.data || []; hist = b.data || [];
    } catch (e) { /* sem internet: mostra o que der */ }

    if (!App.online && !execs.length) {
      caixa.innerHTML = '<div class="ah-cartao ua"><p class="sub">Sem internet: a última atualização aparece quando a conexão voltar.</p></div>';
      return;
    }

    const ult = execs[0];
    const ultAuto = execs.find(x => x.como === 'automatica');
    const proxima = ultAuto ? new Date(new Date(ultAuto.executado_em).getTime() + 2 * 3600000) : null;
    const agroAte = (execs.find(x => x.agro_ate) || {}).agro_ate || (hist[0] && hist[0].periodo_fim) || null;
    const atraso = agroAte ? diasEntre(agroAte, hoje()) : null;

    // Situação de agora vem da última rodada; salto grande, de qualquer
    // rodada dos últimos 7 dias (ele só aparece na rodada em que subiu).
    const naoSubiram = (ult && ult.nao_subiram) || [];
    const semCad = (ult && ult.sem_cadastro) || [];
    const limite = Date.now() - 7 * 86400000;
    const saltos = [], vistos = new Set();
    for (const x of execs) {
      if (new Date(x.executado_em).getTime() < limite) break;
      for (const s of (x.saltos || [])) {
        const k = s.codigo + '|' + s.valor;
        if (!vistos.has(k)) { vistos.add(k); saltos.push({ ...s, em: x.executado_em }); }
      }
    }

    const linhas = [
      ...naoSubiram.map(m => `<tr><td>${nomeMaq(m)}</td><td class="num" data-r="Agro">${h(m.valor)}</td><td class="num" data-r="No app">${h(m.atual)}</td>
        <td><span class="ua-tag no">✕ Não subiu — horímetro não volta</span></td></tr>`),
      ...saltos.map(m => `<tr><td>${nomeMaq(m)}</td><td class="num" data-r="Agro">${h(m.valor)}</td><td class="num" data-r="No app">${h(m.atual)}</td>
        <td><span class="ua-tag am">⚠ Subiu, mas +${h(m.valor - m.atual)} em ${m.dias} dia${m.dias > 1 ? 's' : ''}</span></td></tr>`),
      ...semCad.map(c => `<tr><td>"${esc(c)}"</td><td class="num" data-r="Agro">—</td><td class="num" data-r="No app">—</td>
        <td><span class="ua-tag gr">? Código não existe no cadastro</span></td></tr>`),
    ];

    const resumoUlt = !ult ? '' :
      ult.erro ? `<span class="ua-erro">A última rodada parou: ${esc(ult.erro)}</span>` :
      ult.leituras_novas || ult.usos_novos
        ? `${ult.leituras_novas} horímetro${ult.leituras_novas === 1 ? '' : 's'} novo${ult.leituras_novas === 1 ? '' : 's'} · ${ult.usos_novos} uso${ult.usos_novos === 1 ? '' : 's'} de implemento`
        : 'Nada novo no Agro desde a rodada anterior';

    caixa.innerHTML = `<div class="ah-cartao ua">
      <div class="ua-topo">
        <div>
          <div class="ua-titulo">Última atualização</div>
          <div class="ua-quando">${ult ? esc(quando(ult.executado_em)) : 'Ainda não rodou'}</div>
          <div class="ua-sub">${ult ? (ult.como === 'manual' ? 'Pelo botão Atualizar agora' : 'Automática') + ' · ' + resumoUlt : 'A rotina grava aqui a cada 2 horas'}</div>
          <div class="ua-sub"><span class="ua-auto">● Automático ligado</span> a cada 2 horas${proxima ? ' · próxima por volta das ' + proxima.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''}</div>
        </div>
        ${ehAdmin() ? '<button type="button" class="btn" id="ua-agora">⬆ Atualizar agora</button>' : ''}
      </div>
      ${atraso != null && atraso > 3 ? `<p class="ah-agro-atraso">O Agro está há <b>${atraso} dias</b> sem lançamento — o mais recente é de ${formatarData(agroAte)}. O app só sobe o que foi lançado lá.</p>` : ''}
      <div class="ua-kpis">
        <div class="ua-k ok"><b>${ult ? ult.bens : 0}</b><span>máquinas lidas do Agro</span></div>
        <div class="ua-k ${naoSubiram.length ? 'no' : 'ok'}"><b>${naoSubiram.length}</b><span>não subiram (menor que o atual)</span></div>
        <div class="ua-k ${saltos.length ? 'am' : 'ok'}"><b>${saltos.length}</b><span>salto grande (7 dias)</span></div>
        <div class="ua-k ${semCad.length ? 'gr' : 'ok'}"><b>${semCad.length}</b><span>sem cadastro no app</span></div>
      </div>
      ${linhas.length ? `<div class="ua-sec">O que precisa de olho</div>
        <div class="ua-rolar"><table class="tabela ua-tab ua-olho"><thead><tr><th>Máquina</th><th class="num">Agro</th><th class="num">Atual no app</th><th>Situação</th></tr></thead>
        <tbody>${linhas.join('')}</tbody></table></div>` : ''}
      ${hist.length ? `<details class="ua-hist"><summary>Últimas atualizações que mudaram algo</summary>
        <div class="ua-rolar"><table class="tabela ua-tab"><thead><tr><th>Quando</th><th>De onde</th><th class="num">Máquinas</th><th class="num">Usos impl.</th><th>Agro até</th></tr></thead>
        <tbody>${hist.map(i => `<tr><td>${esc(curto(i.importado_em))}</td>
          <td>${/automática/.test(i.arquivo_nome || '') ? 'Agro' : 'Arquivo'}</td>
          <td class="num">${i.qtd_bens ?? ''}</td><td class="num">${i.qtd_usos_novos ?? ''}</td>
          <td>${i.periodo_fim ? esc(formatarData(i.periodo_fim).slice(0, 5)) : ''}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
    </div>`;

    const b = caixa.querySelector('#ua-agora');
    if (b) b.onclick = () => atualizarAgora(b, tela);
  }

  async function atualizarAgora(botao, tela) {
    if (!App.online || !App.sb) return aviso('Atualizar precisa de internet.', true);
    const dizia = botao.textContent;
    botao.disabled = true; botao.textContent = 'Atualizando…';
    try {
      const { data, error } = await App.sb.functions.invoke('agro-horimetro', { body: { acao: 'atualizar' } });
      if (error) {
        const st = error.context && error.context.status;
        throw new Error(st === 401 ? 'Só o administrador de Manutenções atualiza por aqui.'
          : st === 404 ? 'Ainda não chegou arquivo do Agro.' : (error.message || 'a função não respondeu'));
      }
      const r = (data && data.importacao) || {};
      if (r.erro) throw new Error(r.erro);
      aviso(r.leiturasNovas || r.usosNovos
        ? `Atualizado: ${r.leiturasNovas || 0} horímetro(s) e ${r.usosNovos || 0} uso(s) de implemento.`
        : 'Já estava em dia: nada novo no Agro.');
      await baixarBase(true);
      await carregarDaBaseLocal();
      TELAS.atualizar_horimetros(tela);
    } catch (e) {
      aviso('Não consegui atualizar: ' + (e.message || e), true);
      botao.disabled = false; botao.textContent = dizia;
    }
  }
})();
