/* =====================================================================
   LOP - Gestão Rápida · Manutenções — ATUALIZAR HORÍMETROS (28/10/2026)

   Pedido do Guilherme: um módulo só para atualizar os horímetros.
     Matriz        → 100% pelo arquivo (relatório da Realtec). Anexa,
                     confere a lista do que muda e grava.
     Quebra Cocão  → lançado à mão por enquanto: uma linha por máquina,
                     um campo só, um botão Salvar. No futuro pode ser pelo
                     arquivo também.
   Quem lança é básico: escolhe a fazenda, preenche, salva.
   ===================================================================== */

let fazHorimetro = '';   // id do local escolhido nesta tela

function localPorNome(trecho) {
  const t = trecho.toUpperCase();
  return q.ordenado('locais').find(l => String(l.nome || '').toUpperCase().includes(t)) || null;
}

TELAS.atualizar_horimetros = el => {
  const matriz = localPorNome('MATRIZ');
  const qc = localPorNome('QUEBRA');
  if (!fazHorimetro) fazHorimetro = matriz ? matriz.id : (qc ? qc.id : '');
  const ehQC = qc && fazHorimetro === qc.id;

  el.innerHTML = `
    <div id="ah-tela">
      <div class="pn-cabeca"><h1>Horímetros</h1>
        <button type="button" class="btn neutro" id="ah-lancados">Ver horímetros lançados</button></div>
      ${guiaPassos('horimetros', [
        'Escolha a fazenda',
        'Matriz: anexe o <b>relatório da Realtec</b>. Quebra Cocão: escreva o <b>número do painel</b> de cada máquina',
        'Toque em <b>Gravar</b> / <b>Salvar</b> — os vencimentos se acertam sozinhos'])}
      <div class="ah-faz">
        ${matriz ? `<button type="button" class="ah-op${!ehQC ? ' ativa' : ''}" data-faz="${esc(matriz.id)}">
          <b>${esc(matriz.nome)}</b><small>pelo arquivo</small></button>` : ''}
        ${qc ? `<button type="button" class="ah-op${ehQC ? ' ativa' : ''}" data-faz="${esc(qc.id)}">
          <b>${esc(qc.nome)}</b><small>lançar à mão</small></button>` : ''}
      </div>
      <div id="ah-corpo"></div>
    </div>`;
  el.querySelector('#ah-lancados').onclick = () => irPara('horimetros');
  el.querySelectorAll('[data-faz]').forEach(b => b.onclick = () => { fazHorimetro = b.dataset.faz; TELAS.atualizar_horimetros(el); });

  const corpo = el.querySelector('#ah-corpo');
  if (ehQC) return horimetroManual(corpo, qc, () => TELAS.atualizar_horimetros(el));
  horimetroArquivo(corpo, matriz);
};

/* ---- Matriz: pelo arquivo ---- */
function horimetroArquivo(corpo, local) {
  if (!local) { corpo.innerHTML = '<div class="vazio"><p>Fazenda Matriz não encontrada no cadastro.</p></div>'; return; }
  const ult = maquinasComMostrador(local.id)
    .map(e => e.leitura_data).filter(Boolean).sort().pop();
  corpo.innerHTML = `
    <div class="ah-cartao">
      <div class="ir-passo" id="ah-passo1"><b>1</b> Anexe o relatório da Realtec <small>(Operações mecanizadas analítico, CSV ou Excel)</small></div>
      <div id="ah-agro"></div>
      <label class="ir-arq">📎 Escolher o arquivo<input type="file" id="ah-arq" accept=".csv,.txt,.xlsx,.xls"></label>
      <p class="ajuda">${ult ? 'Última leitura na Matriz: ' + formatarData(ult) + '. ' : ''}Precisa de internet. Importar o mesmo arquivo de novo não soma duas vezes.</p>
      <div class="ir-passo"><b>2</b> Confira a lista e toque em <em>Gravar</em></div>
      <div id="ir-passo"></div>
    </div>
    ${painelUltimos(local)}`;
  corpo.querySelector('#ah-arq').onchange = ev => {
    const arq = ev.target.files[0];
    if (!arq) return;
    if (!ehAdmin()) { ev.target.value = ''; return aviso('Só o administrador importa o arquivo.', true); }
    corpo.querySelector('.ir-arq').firstChild.textContent = '📎 ' + arq.name;
    importarHorimetrosArquivo(arq, corpo.querySelector('#ir-passo'), local.id);
  };
  ligarMarcacao(corpo, local);
  ofereceOAgro(corpo, local);
}

/* Botão "Buscar do Agro" (11/12/2026).

   O arquivo é gerado todo dia às 5h30 no sakumasrv (ferramentas/agro-horimetro),
   que o manda para a função "agro-horimetro". Aqui só se lê a última linha de
   manutencao.agro_arquivo — por isso funciona de qualquer aparelho, celular
   incluído.

   Antes tentamos o caminho direto, a página falando com um programinha da
   própria máquina. O Chrome barra site publicado de alcançar a máquina: ele
   abre a conexão e não manda o pedido. Por isso o arquivo passa pelo Supabase.

   O conteúdo (~60 KB) só é baixado no clique; a lista inicial traz só o resumo. */
function diasDesde(dataISO) {
  if (!dataISO) return null;
  const d = new Date(dataISO + 'T00:00:00');
  if (isNaN(d)) return null;
  return Math.floor((new Date().setHours(0, 0, 0, 0) - d.getTime()) / 86400000);
}

async function ofereceOAgro(corpo, local) {
  const caixa = corpo.querySelector('#ah-agro');
  if (!caixa || !ehAdmin()) return;   // só o administrador importa

  let a = null;
  try {
    // tipo 'dia': a janela curta. A larga é da Conferência de horímetros
    // (Custo Base) e tem 6 mil linhas — não é para importar no celular.
    const { data } = await App.sb.from('agro_arquivo')
      .select('id,nome,lancamentos,maquinas,primeira_data,ultima_data,ultimo_lancamento,gerado_em')
      .eq('tipo', 'dia')
      .order('gerado_em', { ascending: false }).limit(1);
    a = data && data[0];
  } catch (e) { return; }
  if (!a) return;                     // nunca chegou arquivo: tela fica como era

  const passo1 = corpo.querySelector('#ah-passo1');
  if (passo1) passo1.innerHTML = '<b>1</b> De onde vem o relatório?';

  const quando = a.gerado_em ? new Date(a.gerado_em).toLocaleString('pt-BR',
    { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const periodo = a.primeira_data && a.ultima_data
    ? ` · ${formatarData(a.primeira_data)} a ${formatarData(a.ultima_data)}` : '';

  const atraso = diasDesde(a.ultimo_lancamento);
  const alerta = atraso !== null && atraso > 3
    ? `<p class="ah-agro-atraso">O Agro está ${atraso} dias sem lançamento — o mais recente é de
       ${formatarData(a.ultimo_lancamento)}. Este arquivo só traz o que foi lançado.</p>` : '';

  caixa.innerHTML = `
    <button type="button" class="btn" id="ah-agro-btn">Buscar do Agro</button>
    <p class="ah-agro-sub">Arquivo de ${esc(quando)} · ${a.lancamentos || 0} lançamentos ·
      ${a.maquinas || 0} máquinas${periodo}</p>
    ${alerta}
    <p class="ah-agro-ou">ou</p>`;

  caixa.querySelector('#ah-agro-btn').onclick = async ev => {
    const botao = ev.currentTarget, dizia = botao.textContent;
    botao.disabled = true;
    botao.textContent = 'Buscando…';
    try {
      const { data, error } = await App.sb.from('agro_arquivo')
        .select('nome,conteudo').eq('id', a.id).single();
      if (error || !data || !data.conteudo) throw new Error('arquivo não veio');
      const arq = new File([data.conteudo], data.nome || a.nome, { type: 'text/csv' });
      corpo.querySelector('.ir-arq').firstChild.textContent = '📎 ' + arq.name;
      importarHorimetrosArquivo(arq, corpo.querySelector('#ir-passo'), local.id);
    } catch (e) {
      aviso('Não consegui buscar o arquivo do Agro. Anexe na mão.', true);
    } finally {
      botao.disabled = false;
      botao.textContent = dizia;
    }
  };
}

/* Painel do último horímetro (28/10/2026, pedido dele: "painel de último
   horímetro com data"). Cada máquina com horímetro ou km da fazenda: o último
   número, a data da leitura e há quantos dias — as mais velhas no topo,
   amarelo a partir de 7 dias, vermelho a partir de 30. */
const idadeLeitura = e => e.leitura_data ? diasEntre(String(e.leitura_data).slice(0, 10), hoje()) : Infinity;

/* Máquinas marcadas para a folha (17/12/2026, pedido dele: "selecionar
   quais máquinas aparecem"). Fica aqui fora para a marcação sobreviver ao
   quadro ser redesenhado — mesmo jeito do Check list. Nenhuma marcada
   significa a folha inteira, que é o caso de sempre. */
const marcadasAh = new Set();

/* Em que faixa a máquina cai. Serve para o filtro da tela e para as caixas
   do resumo somarem o total: cada máquina cai em uma faixa só, senão
   aparece em duas e a conta não fecha.

   17/12/2026: quem é lançado à mão sai das faixas de idade e vai para a
   sua própria. Das 30 atrasadas, 20 estavam marcadas no cadastro como
   "a leitura não vem da importação" — carros, motos e máquinas de
   reserva, que não existem no relatório do Agro e nunca vão existir.
   Misturadas, faziam o número vermelho não querer dizer nada. Separadas,
   "mais de 30 dias" passa a ser problema de verdade: 10, não 30. */
const faixaDe = e => {
  if (e && e.leitura_por_importacao === false) return 'mao';
  const d = idadeLeitura(e);
  return d === Infinity ? 'nunca' : d >= 30 ? 'vm' : d >= 7 ? 'am' : 'ok';
};

/* Faixa escolhida no resumo (17/12/2026, pedido dele: "máquinas acima de 30
   dias sem lançamento, para escrever à mão"). Nada escolhido = tudo. */
let filtroAh = null;

const FAIXAS_AH = [
  ['ok',    'em dia',          ''],
  ['am',    '7 a 30 dias',     'am'],
  ['vm',    'mais de 30 dias', 'vm'],
  ['nunca', 'nunca lançado',   'vm'],
  ['mao',   'à mão',           ''],   // não vem do Agro: é daqui que sai a prancheta
];

/* Como o recorte se chama no papel. */
const TITULO_FAIXA = {
  ok:    'Máquinas em dia',
  am:    'Máquinas de 7 a 30 dias sem lançamento',
  vm:    'Máquinas há mais de 30 dias sem lançamento',
  nunca: 'Máquinas que nunca tiveram lançamento',
  mao:   'Máquinas de lançamento à mão',
};

const listaFiltrada = local => {
  const lista = listaUltimos(local);
  return filtroAh ? lista.filter(e => faixaDe(e) === filtroAh) : lista;
};

/* As máquinas que vão para o papel: o que o filtro deixou e, dentro disso,
   as marcadas — ou todas as do filtro, quando nada está marcado. */
function paraImprimir(local) {
  const lista = listaFiltrada(local);
  return marcadasAh.size ? lista.filter(e => marcadasAh.has(e.id)) : lista;
}

/* A lista do painel: as mais atrasadas primeiro. A folha impressa usa esta
   mesma, para o papel sair igual à tela. */
function listaUltimos(local) {
  return maquinasComMostrador(local.id)
    .filter(e => typeof noGrupo !== 'function' || noGrupo(e))
    .sort((a, b) => idadeLeitura(b) - idadeLeitura(a) || porCodigo(a, b));
}

function painelUltimos(local) {
  const maqs = maquinasComMostrador(local.id).filter(e => typeof noGrupo !== 'function' || noGrupo(e));
  if (!maqs.length) return '';
  const idade = idadeLeitura;
  const todas = listaUltimos(local);          // para as caixas contarem tudo
  const lista = listaFiltrada(local);         // o que a tabela mostra
  const conta = f => todas.filter(e => faixaDe(e) === f).length;
  // As de lançamento à mão ficam fora: elas não dependem do Agro, então
  // somá-las aqui faria o aviso acusar atraso que ninguém pode resolver.
  const velhas = todas.filter(e => faixaDe(e) !== 'mao' && idade(e) >= 7).length;
  return `<div class="ah-cartao ah-painel">
    <div class="ah-painel-top"><b>Último horímetro de cada máquina · ${esc(local.nome)}</b>
      <span>${todas.length} máquinas${velhas ? ` · <em class="ah-velho">${velhas} com mais de 7 dias</em>` : ' · todas em dia'}</span>
      <span class="ah-acoes">
        <button type="button" class="btn-fantasma ah-limpar" id="ah-limpar"${marcadasAh.size ? '' : ' hidden'}>Desmarcar</button>
        <button type="button" class="btn-fantasma ah-imprimir" id="ah-imprimir">${marcadasAh.size ? `Imprimir ${marcadasAh.size} marcada${marcadasAh.size > 1 ? 's' : ''}` : 'Imprimir'}</button>
      </span></div>
    <div class="ah-faixas">${FAIXAS_AH.map(([id, nome, cor]) => {
      const n = conta(id);
      if (!n && (id === 'nunca' || id === 'mao')) return '';   // só atrapalha quando é zero
      return `<button type="button" class="ah-faixa ${cor}${filtroAh === id ? ' on' : ''}" data-faixa="${id}"
        aria-pressed="${filtroAh === id}"><b>${n}</b><span>${nome}</span></button>`;
    }).join('')}</div>
    ${filtroAh ? `<p class="ah-recorte">Mostrando só <b>${esc(TITULO_FAIXA[filtroAh].toLowerCase())}</b> · ${lista.length} de ${todas.length} · <button type="button" class="ah-tudo" id="ah-tudo">ver todas</button></p>` : ''}
    <table class="tabela ah-tab"><thead><tr>
      <th class="ah-marca"><input type="checkbox" id="ah-marca-todas" aria-label="Marcar todas"${marcadasAh.size && marcadasAh.size === lista.length ? ' checked' : ''}></th>
      <th>Máquina</th><th class="num">Último</th><th>Data</th><th>Há</th></tr></thead><tbody>
    ${lista.map(e => { const d = idade(e), u = unidadeDe(e);
      // Quem é lançado à mão não fica vermelho: não está atrasada, é o jeito
      // dela. Pintar de alarme o que ninguém pode resolver pelo Agro só
      // ensina a ignorar a cor.
      const cls = faixaDe(e) === 'mao' ? '' : d === Infinity || d >= 30 ? 'ah-r' : d >= 7 ? 'ah-y' : '';
      return `<tr class="${cls}">
        <td class="ah-marca"><input type="checkbox" data-marca="${esc(e.id)}"${marcadasAh.has(e.id) ? ' checked' : ''} aria-label="Marcar ${esc(e.codigo)}"></td>
        <td><span class="codigo">${esc(e.codigo)}</span> ${esc(e.descricao || '')}</td>
        <td class="num"><b>${leituraDe(e) != null ? nHoras(leituraDe(e)) + ' ' + u : '—'}</b></td>
        <td>${e.leitura_data ? formatarData(e.leitura_data) : '—'}</td>
        <td>${d === Infinity ? 'nunca lançado' : d === 0 ? 'hoje' : d === 1 ? 'ontem' : d + ' dias'}</td></tr>`; }).join('')}
    </tbody></table></div>`;
}

/* Troca a faixa e redesenha SÓ o quadro — refazer a tela inteira perderia
   o arquivo escolhido e o bloco do Agro logo acima. */
function trocarFaixa(corpo, local, faixa) {
  filtroAh = filtroAh === faixa ? null : faixa;
  const velho = corpo.querySelector('.ah-painel');
  if (!velho) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = painelUltimos(local);
  const novo = tmp.firstElementChild;
  if (!novo) return;
  velho.replaceWith(novo);
  ligarMarcacao(corpo, local);
}

/* Caixinhas do quadro: marcar as máquinas que vão para o papel. */
function ligarMarcacao(corpo, local) {
  const btImp = corpo.querySelector('#ah-imprimir');
  if (!btImp) return;
  btImp.onclick = () => imprimirUltimos(local);

  const caixas = [...corpo.querySelectorAll('[data-marca]')];

  // Só o rótulo muda; redesenhar o quadro inteiro perderia a rolagem.
  const arrumarBotao = () => {
    // Conta as que estão à vista: com um filtro ligado, uma marcada que
    // ficou de fora não vai para o papel, e o botão não pode prometer.
    const n = caixas.filter(c => c.checked).length;
    btImp.textContent = n ? `Imprimir ${n} marcada${n > 1 ? 's' : ''}` : 'Imprimir';
    const limpar = corpo.querySelector('#ah-limpar');
    if (limpar) limpar.hidden = !n;
    const todas = corpo.querySelector('#ah-marca-todas');
    if (todas) todas.checked = n > 0 && n === caixas.length;
  };

  for (const c of caixas) {
    c.onchange = () => {
      if (c.checked) marcadasAh.add(c.dataset.marca);
      else marcadasAh.delete(c.dataset.marca);
      arrumarBotao();
    };
  }

  const todas = corpo.querySelector('#ah-marca-todas');
  if (todas) todas.onchange = () => {
    marcadasAh.clear();
    for (const c of caixas) {
      c.checked = todas.checked;
      if (todas.checked) marcadasAh.add(c.dataset.marca);
    }
    arrumarBotao();
  };

  const limpar = corpo.querySelector('#ah-limpar');
  if (limpar) limpar.onclick = () => {
    marcadasAh.clear();
    for (const c of caixas) c.checked = false;
    arrumarBotao();
  };

  for (const b of corpo.querySelectorAll('[data-faixa]')) {
    b.onclick = () => trocarFaixa(corpo, local, b.dataset.faixa);
  }
  const verTodas = corpo.querySelector('#ah-tudo');
  if (verTodas) verTodas.onclick = () => trocarFaixa(corpo, local, filtroAh);

  arrumarBotao();
}

/* ====== folha impressa do painel (17/12/2026, pedido dele) ======

   Manutenções mora numa moldura do LOP. No Android o print() de dentro da
   moldura não sai nada — mesma pedra em que a Programação Campo bateu em
   11/12 —, então a folha é montada na janela de cima e impressa de lá. */
function janelaDeImpressao() {
  try { if (window.top && window.top !== window && window.top.document.body) return window.top; }
  catch (e) { /* outra origem: imprime na própria */ }
  return window;
}

function limparFolhaUltimos(jan) {
  const d = jan.document;
  d.body.classList.remove('imprimindo-ah');
  const f = d.getElementById('ah-folha'); if (f) f.remove();
  const e = d.getElementById('ah-folha-estilo'); if (e) e.remove();
}

/* O endereço das marcas tem de ser absoluto: a folha vai para a janela de
   cima, que está noutra pasta, e caminho relativo deixaria o logo de fora. */
const urlDaqui = rel => new URL(rel, location.href).href;

function folhaUltimos(local) {
  const lista = paraImprimir(local);
  const soAsMarcadas = marcadasAh.size > 0;
  const agora = new Date();
  return `<div class="ah-folha">
    <div class="cab">
      <img src="${urlDaqui('../img/sakuma-logo.png')}" alt="SAKUMA Agronegócios">
      <div class="tit"><h2><small>MANUTENÇÃO · MÁQUINAS E PATRIMÔNIO</small>${filtroAh ? esc(TITULO_FAIXA[filtroAh]) : soAsMarcadas ? 'Último horímetro' : 'Último horímetro de cada máquina'}</h2></div>
      <div class="cab-dir"><strong>${esc(local.nome)}</strong><span>${agora.toLocaleDateString('pt-BR')} ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></div>
    </div>
    <p class="qtd">${lista.length} ${lista.length === 1 ? 'máquina' : 'máquinas'}${soAsMarcadas ? ' escolhidas' : ''}</p>
    <table class="lst"><thead><tr>
      <th>Máquina</th><th class="num">Último</th><th>Data</th><th>Há</th>
      <th class="vis">Horímetro / km hoje</th><th class="vis2">Data</th>
    </tr></thead><tbody>
    ${lista.map(e => { const d = idadeLeitura(e), u = unidadeDe(e);
      return `<tr>
        <td><span class="cod">${esc(e.codigo)}</span> ${esc(e.descricao || '')}</td>
        <td class="num"><b>${leituraDe(e) != null ? nHoras(leituraDe(e)) + ' ' + u : '—'}</b></td>
        <td>${e.leitura_data ? formatarData(e.leitura_data) : '—'}</td>
        <td>${d === Infinity ? 'nunca lançado' : d === 0 ? 'hoje' : d === 1 ? 'ontem' : d + ' dias'}</td>
        <td class="vis"></td><td class="vis2"></td></tr>`; }).join('')}
    </tbody></table>
    <div class="rod">
      <span>Anote o horímetro no pátio e lance depois no app.</span>
      <span class="rod-lop"><img src="${urlDaqui('../img/lop-marca.png')}" alt="LOP"><span>Inteligência para o agronegócio</span></span>
    </div>
  </div>`;
}

async function imprimirUltimos(local) {
  const jan = janelaDeImpressao(), d = jan.document;
  limparFolhaUltimos(jan);
  const area = d.createElement('div');
  area.id = 'ah-folha';
  area.innerHTML = folhaUltimos(local);
  const est = d.createElement('style');
  est.id = 'ah-folha-estilo';
  est.textContent = ESTILO_FOLHA_AH;
  d.head.appendChild(est);
  d.body.appendChild(area);
  // Espera as marcas carregarem: imprimir antes deixa o logo de fora.
  await Promise.all([...area.querySelectorAll('img')].map(i =>
    i.complete ? Promise.resolve() : new Promise(r => { i.onload = i.onerror = r; })));
  d.body.classList.add('imprimindo-ah');
  jan.addEventListener('afterprint', () => setTimeout(() => limparFolhaUltimos(jan), 1500), { once: true });
  jan.focus();
  jan.print();
}

/* O estilo vai junto com a folha porque ela é injetada na janela de cima,
   que não carrega o css de Manutenções. */
const ESTILO_FOLHA_AH = `#ah-folha{display:none}
@media print{
  @page{size:A4 portrait;margin:10mm}
  html,body.imprimindo-ah{margin:0 !important;padding:0 !important;background:#fff !important}
  body.imprimindo-ah > *:not(#ah-folha){display:none !important}
  body.imprimindo-ah #ah-folha{display:block !important}
  .ah-folha{background:#fff;color:#3F3B36;font-size:10pt;line-height:1.15;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;padding:4mm;box-sizing:border-box}
  .ah-folha .cab{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:3px solid #84BD00;padding-bottom:6px;margin-bottom:8px}
  .ah-folha .cab img{height:34px;width:auto}
  .ah-folha .cab h2{margin:0;font-size:13pt;color:#5C4733;line-height:1.1}
  .ah-folha .cab h2 small{display:block;font-size:8pt;color:#8A8178;font-weight:normal;letter-spacing:.05em}
  .ah-folha .cab-dir{text-align:right;white-space:nowrap}
  .ah-folha .cab-dir strong{display:block;font-size:11pt;color:#5C4733}
  .ah-folha .cab-dir span{font-size:8pt;color:#8A8178}
  .ah-folha .qtd{margin:0 0 6px;font-size:9pt;color:#8A8178}
  .ah-folha table.lst{width:100%;border-collapse:collapse;font-size:9pt}
  .ah-folha table.lst thead{display:table-header-group}
  .ah-folha table.lst th{text-align:left;font-size:7.5pt;letter-spacing:.05em;color:#8A8178;border-bottom:1px solid #DED8D0;padding:3px 5px;text-transform:uppercase}
  .ah-folha table.lst td{padding:6.5px 5px;border-bottom:1px solid #EFEBE5}
  .ah-folha table.lst tr{break-inside:avoid;page-break-inside:avoid}
  .ah-folha table.lst .num{text-align:right;white-space:nowrap}
  .ah-folha table.lst .cod{font-weight:bold;color:#5C4733}
  .ah-folha table.lst .vis{width:26mm;border-left:1px solid #DED8D0}
  .ah-folha table.lst .vis2{width:17mm;border-left:1px solid #DED8D0}
  .ah-folha .rod{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:8px;padding-top:5px;border-top:1px solid #DED8D0;font-size:7.5pt;color:#8A8178}
  .ah-folha .rod-lop{display:flex;align-items:center;gap:5px}
  .ah-folha .rod-lop img{height:15px;width:auto}
}`;

/* ---- Quebra Cocão: à mão ---- */
function maquinasComMostrador(localId) {
  return q.ativos('equipamentos')
    .filter(e => e.local_id === localId && ['HORIMETRO', 'HODOMETRO'].includes(e.unidade_controle)
      && !['VENDIDO', 'BAIXADO'].includes(e.status))
    .sort(porCodigo);
}

function horimetroManual(corpo, local, depois) {
  const maqs = maquinasComMostrador(local.id);
  if (!maqs.length) { corpo.innerHTML = `<div class="vazio"><p>Nenhuma máquina com horímetro em ${esc(local.nome)}.</p></div>`; return; }
  const idade = e => e.leitura_data ? diasEntre(String(e.leitura_data).slice(0, 10), hoje()) : null;
  corpo.innerHTML = `
    <div class="ah-cartao">
      <div class="ah-topo">
        <label>Data da leitura<input type="date" id="ah-data" value="${hoje()}" max="${hoje()}"></label>
        <span class="ajuda">Escreva o número do mostrador de cada máquina. Deixe em branco o que não leu.</span>
      </div>
      <div class="ah-lista">
        ${maqs.map(e => {
          const d = idade(e), u = unidadeDe(e);
          return `<div class="ah-linha" data-id="${esc(e.id)}">
            <span class="ah-cod">${esc(e.codigo)}</span>
            <span class="ah-nm"><b>${esc(e.descricao || '')}</b>
              <small>último: ${leituraDe(e) != null ? nHoras(leituraDe(e)) + ' ' + u : '—'}${e.leitura_data ? ' em ' + formatarData(e.leitura_data) : ''}${d == null ? ' · nunca lançado'
                : ` · <em class="${d >= 7 ? 'ah-velho' : ''}">${d === 0 ? 'hoje' : d === 1 ? 'ontem' : 'há ' + d + ' dias'}</em>`}</small></span>
            <input type="number" inputmode="decimal" step="0.1" placeholder="novo (${u})" data-valor>
            <span class="ah-msg"></span>
          </div>`; }).join('')}
      </div>
      <div class="acoes"><button type="button" class="btn ah-salvar" id="ah-salvar">✓ Salvar os preenchidos</button></div>
    </div>`;

  corpo.querySelector('#ah-salvar').onclick = async () => {
    const data = corpo.querySelector('#ah-data').value;
    if (!data) return aviso('Informe a data da leitura.', true);
    if (data > hoje()) return aviso('A data não pode ser no futuro.', true);
    const linhas = [...corpo.querySelectorAll('.ah-linha')]
      .map(l => ({ l, e: q.por_id('equipamentos', l.dataset.id), v: num(l.querySelector('[data-valor]').value) }))
      .filter(x => x.v != null);
    if (!linhas.length) return aviso('Preencha pelo menos uma máquina.', true);
    // Horímetro não anda para trás: essas ficam marcadas e não salvam.
    let ruins = 0;
    linhas.forEach(x => {
      const atual = leituraDe(x.e);
      const volta = atual != null && x.v < atual;
      x.l.classList.toggle('ah-erro', volta);
      x.l.querySelector('.ah-msg').textContent = volta ? 'menor que o último — confira' : '';
      if (volta) ruins++;
    });
    if (ruins) return aviso(ruins + ' máquina(s) com número menor que o último. Corrija ou apague o campo.', true);

    const b = corpo.querySelector('#ah-salvar'); b.disabled = true; b.textContent = 'Salvando…';
    const agora = new Date().toISOString();
    for (const x of linhas) {
      await gravar('leituras', {
        id: crypto.randomUUID(), uuid_dispositivo: crypto.randomUUID(), equipamento_id: x.e.id,
        data_leitura: data, valor: x.v, origem: 'MANUAL', troca_aparelho: false,
        registrado_em: agora, criado_por: App.usuario.id || null
      });
      if (!x.e.leitura_data || data >= x.e.leitura_data) {
        await gravar('equipamentos', Object.assign(limparBem(x.e), { leitura_atual: x.v, leitura_data: data }));
      }
    }
    aviso(App.online ? `${linhas.length} horímetro(s) atualizado(s). Os vencimentos já foram recalculados.`
                     : 'Salvo no aparelho. Sobe quando a internet voltar.');
    depois();
  };
}
