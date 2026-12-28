/* ⏰ Tarefas agendadas Claude — aba do Rastro (28/12/2026, pedido do Guilherme)
   Mostra as tarefas agendadas do Claude para o escritório: o que deu problema,
   as agendadas, as concluídas e as desligadas. O app não lê o Claude direto: a
   tarefa "Atualizar o painel Tarefas agendadas Claude" (de hora em hora, seg a
   sex, 6h–18h) grava o retrato em cron_config, chave 'claude_agendadas':
   { lido_em, tarefas:[{id,nome,quando,ultima,proxima,situacao,conferir,
     sem_pc,motivo}],
     concluidas:[{id,nome,em,fim}] }  — datas em ISO.
   situacao: agendada | rodando | concluida | sem_confirmacao | esperando |
             em_espera | falhou | desligada
   sem_pc: parada também porque o computador não foi encontrado; motivo: texto
   que troca a explicação padrão do problema. */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SIT = {
  agendada: ['Agendada', 'c'], rodando: ['Rodando', 'c'], concluida: ['Concluída', 'g'],
  sem_confirmacao: ['Rodou, sem confirmação', 'c'], esperando: ['Esperando você', 'r'],
  em_espera: ['Em espera', 'l'], falhou: ['Falhou', 'r'], desligada: ['Desligada', 'c'],
};
const PROBLEMA = {
  esperando: ['Parou esperando uma permissão ou resposta e não terminou.', 'Abrir o Claude, entrar na conversa dessa tarefa e responder.'],
  em_espera: ['Está em espera: o computador do escritório não foi encontrado.', 'Ligar o computador e abrir o Claude nele. A tarefa volta sozinha.'],
  falhou: ['A última vez falhou e não terminou.', 'Abrir o Claude e ver a conversa dessa tarefa.'],
};
const data = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d : null; };
const partes = d => Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(d).map(p => [p.type, p.value]));
function quando(v, agora) {
  const d = data(v); if (!d) return '';
  const p = partes(d), h = partes(agora), hora = `${Number(p.hour)}h${p.minute === '00' ? '' : p.minute}`;
  const hoje = p.day === h.day && p.month === h.month && p.year === h.year;
  return `${hoje ? 'Hoje' : `${p.day}/${p.month}`}, ${hora}`;
}
function duracao(a, b) {
  const i = data(a), f = data(b); if (!i || !f || f < i) return '—';
  const m = Math.round((f - i) / 60000);
  return m < 1 ? 'menos de 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
}
/* Sem leitura há mais de 2 horas, em dia útil das 8h às 18h: avisa que parou. */
function parado(lido, agora) {
  const h = partes(agora), hora = Number(h.hour);
  return !/^(s[áa]b|dom)/i.test(h.weekday) && hora >= 8 && hora <= 18 && agora - lido > 2 * 3600000;
}

export function painelAgendadas(v, { carregando = false, agora = new Date() } = {}) {
  const lido = data(v?.lido_em);
  if (!lido) return `<p class="cr-vazio">${carregando ? 'Carregando…' : 'O Claude ainda não gravou a lista das tarefas agendadas.'}</p>`;
  const todas = (v.tarefas || []).filter(t => t && t.nome);
  const ativas = todas.filter(t => t.situacao !== 'desligada'), desl = todas.filter(t => t.situacao === 'desligada');
  const prob = ativas.filter(t => PROBLEMA[t.situacao]);
  const conc = (v.concluidas || []).filter(c => data(c?.em)).sort((a, b) => data(b.em) - data(a.em)).slice(0, 20);
  const selo = t => { const [n, c] = SIT[t.situacao] || ['Conferir', 'c']; return `<span class="ca-s ${c}">${n}</span>`; };
  const conf = t => t.conferir ? ' <span class="ca-s l">Conferir: é do escritório?</span>' : '';
  return `<div class="ca">
    <p class="cr-sub">Última atualização: <b>${esc(quando(lido, agora))}</b> · atualiza de hora em hora, de segunda a sexta, das 6h às 18h</p>
    ${parado(lido, agora) ? '<div class="aviso erro">Este painel está sem atualizar há mais de 2 horas. A situação pode ter mudado.</div>' : ''}
    <div class="ca-k">
      <div><b>${ativas.length}</b>agendadas</div>
      <div><b>${ativas.filter(t => t.situacao === 'concluida').length}</b>últimas vezes concluídas</div>
      <div class="${prob.length ? 'r' : ''}"><b>${prob.length}</b>com problema</div>
      <div><b>${desl.length}</b>desligadas</div>
    </div>
    <h3>⚠ Deu problema</h3>
    ${prob.length ? prob.map(t => { const [m, f] = PROBLEMA[t.situacao], pc = t.sem_pc && t.situacao !== 'em_espera'; return `<div class="ca-p ${t.situacao === 'em_espera' ? 'l' : ''}"><b>${esc(t.nome)}</b>${t.ultima ? ` <small>· última vez: ${esc(quando(t.ultima, agora))}</small>` : ''}<br>${t.motivo ? esc(t.motivo) : m}${pc ? ' Também está em espera: o computador do escritório não foi encontrado.' : ''}<br><b>O que fazer:</b> ${t.motivo ? 'Abrir o Claude e ver essa tarefa.' : f}${pc ? ' Deixar o computador ligado, com o Claude aberto.' : ''}</div>`; }).join('') : '<p class="cr-vazio">Nenhum problema.</p>'}
    <h3>⏰ Agendadas</h3>
    <table class="ca-t"><thead><tr><th>Tarefa</th><th>Quando roda</th><th>Última vez</th><th>Próxima</th><th>Situação</th></tr></thead><tbody>
      ${ativas.map(t => `<tr><td><b>${esc(t.nome)}</b>${conf(t)}</td><td data-r="Quando roda">${esc(t.quando || '—')}</td><td data-r="Última vez">${esc(quando(t.ultima, agora) || 'Ainda não rodou')}</td><td data-r="Próxima">${t.sem_pc ? 'Quando o computador voltar' : esc(quando(t.proxima, agora) || '—')}</td><td data-r="Situação">${selo(t)}</td></tr>`).join('')}
    </tbody></table>
    <h3>✅ Concluídas</h3>
    ${conc.length ? `<table class="ca-t"><thead><tr><th>Tarefa</th><th>Quando</th><th>Duração</th></tr></thead><tbody>
      ${conc.map(c => `<tr><td><b>${esc(c.nome)}</b></td><td data-r="Quando">${esc(quando(c.em, agora))}</td><td data-r="Duração">${esc(duracao(c.em, c.fim))}</td></tr>`).join('')}
    </tbody></table>` : '<p class="cr-vazio">Nenhuma ainda.</p>'}
    ${desl.length ? `<h3>⏸ Desligadas</h3><p class="cr-sub">${desl.map(t => esc(t.nome)).join(' · ')}</p>` : ''}
  </div>`;
}
