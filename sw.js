// Service worker: deixa o app abrir e imprimir mesmo sem internet.
//
// Estratégia: rede primeiro, cache como reserva.
// Com internet, o app sempre carrega a versão publicada — nunca fica preso
// numa versão antiga. Sem internet, cai no que estiver guardado.
const VERSAO = 'gr-v887';
const ARQUIVOS = [
  './js/temas.js', './img/natal-gorro.v1.png', './img/lop-marca-natal.v1.png', './img/lop-marca-natal-escuro.v1.png',
  './', './index.html', './css/app.css',
  './js/app.js', './js/store.js', './js/ficha.js', './js/ficha-cadastral.js', './js/lista.js',
  './js/planilha.js', './js/aniversarios.js', './js/seed.js', './js/sst.js', './js/sst-ficha.js', './js/sst-acidentes.js', './js/sst-campanhas.js', './js/sst-brigada.js', './js/sst-nrs.js', './js/sst-armarios.js', './js/sst-epi-crono.js', './js/epi-cronograma-dados.js', './js/sst-epi-mov.js', './js/sst-epi-lavagem.js', './js/ficha-revisoes.js', './js/epi-saldo.js', './js/sst-calendario.js', './js/reuniao.js', './js/ca.js', './js/rh.js', './js/aso.js', './js/sst-exames-rel.js', './js/treino-funcao.js', './js/treino-consolidado.js', './js/atividades-dados.js', './js/sst-atividades.js',
  './js/acesso.js', './js/atalhos.js', './js/termos.js', './js/contrato-trabalho.js', './js/backup.js', './js/disc.js', './js/disc-dados.js', './js/disc-ficha.js',
  './js/jornada.js', './js/jornada-dados.js', './js/jornada-motor.js', './js/jornada-escala.js', './js/jornada-descanso.js', './js/jornada-sem-descanso.js', './js/escala-montar.js', './js/jornada-escala-tela.js',
  './js/jornada-fechamento.js', './js/jornada-relatorios.js', './js/jornada-cadastros.js', './js/jornada-emprestimos.js', './js/jornada-ferias.js', './js/jornada-boletins.js', './js/conferencia-faltas.js', './js/verificacao-semanal.js', './js/jornada-documentos.js', './js/dp-tarefas.js', './js/jornada-ticket.js', './js/recibo-servico.js', './js/jornada-holerite.js', './js/holerite-motor.js', './js/jornada-folhaponto.js', './js/multisel.js', './js/cad-relatorios.js', './js/etiquetas.js', './js/etiquetas-envelope.js', './js/etiquetas-pasta.js', './js/etiquetas-anomalia.js', './js/organograma.js', './js/rh-ind-vinculos.js', './js/rh-indicadores.js', './js/motivos-ausencia.js', './js/rh-salarios.js', './js/rh-enquadramento.js', './js/rh-reajuste-tabela.js', './js/rh-salario-digno.js', './js/excel.js', './js/icones.js',
  './css/jornada.css', './css/jornada-marca.css', './css/jornada-impressao.css',
  './img/sakuma-logo.png', './img/sakuma-marca-vertical.png',
  './img/lop-assinatura-laser-claro.png', './img/lop-assinatura-laser-escuro.png',
  './img/lop-marca.png', './img/whatsapp.png', './img/folha-ponto.png',
  './vendor/supabase.js', './vendor/xlsx-js-style.min.js', './manifest.webmanifest',
  // Os ícones levam o número da versão no nome. Quando a arte mudar, suba
  // para .v3 aqui, no manifest e no index.html — assim o navegador é obrigado
  // a baixar o arquivo novo em vez de reaproveitar o que ficou guardado.
  './icons/favicon-gr.v2.ico', './icons/gr-32.v2.png', './icons/gr-180.v2.png',
  './icons/gr-192.v2.png', './icons/gr-512.v2.png',
  './icons/gr-maskable-192.v2.png', './icons/gr-maskable-512.v2.png',
  // LOP - Gestão Rápida (09/10/2026): a plataforma, as áreas e a área Manutenções,
  // que precisa abrir sem internet no pátio (a base dela mora no IndexedDB).
  // Cronograma geral (28/10/2026)
  './js/cronograma.js', './js/claude-agendadas.js', './js/pacote-etiqueta.js', './img/pop/anomalia-editar.v1.jpg', './img/pop/anomalia-marcar.v1.jpg', './img/pop/nf-coopadap.v1.jpg', './img/pop/nf-conferir.v1.jpg', './img/pop/exalt-rastro.v1.jpg', './img/pop/km-rastro.v1.jpg', './img/pop/adm-mensais.v1.jpg', './img/pop/boletim-aba.v1.jpg', './img/pop/boletim-conf.v1.jpg', './img/pop/boletim-conferido.v1.jpg', './img/pop/boletim-etiqueta.v1.jpg', './img/pop/boletim-etiqueta-qc.v1.jpg', './img/pop/boletim-folha.v3.jpg', './img/pop/boletim-form.v1.jpg', './img/pop/boletim-lais.v1.jpg', './img/pop/boletim-marcar.v1.jpg', './img/pop/boletim-naoveio.v1.jpg', './img/pop/boletim-pendencias.v1.jpg', './img/pop/boletim-whatsapp.v1.jpg', './img/pop/verif-abrir.v1.jpg', './img/pop/verif-folha.v1.jpg', './img/pop/verif-preenchida.v1.jpg', './img/pop/verif-corrigir.v1.jpg', './css/cronograma.css', './icons/area-cronograma.v3.svg',
  './rastro.html', './rastro.webmanifest', './icons/rastro-96.v1.png', './icons/rastro-192.v1.png', './icons/rastro-512.v1.png', './icons/rastro-maskable-192.v1.png', './icons/rastro-maskable-512.v1.png', './nova-tarefa.html', './nova-tarefa.webmanifest', './icons/atalho-tarefa-96.v1.png', './icons/atalho-tarefa-192.v1.png', './icons/atalho-tarefa-512.v1.png',
  './pedido.html', './anomalia.html', './js/compras.js', './css/compras.css', './js/sinal-reclamacao.js', './css/sinal-reclamacao.css', './icons/area-compras.v1.svg', './js/evento-cultura.js', './css/evento-cultura.css', './icons/area-evento.v1.svg', './vendor/qrcode-generator.js',
  './js/areas.js', './js/alerta-emprestimo.js', './js/certificacao.js', './js/cert-caderno.js', './js/cert-fauna.js', './js/cert-energia.js', './js/cert-residuos.js', './js/cert-grasp.js', './js/cert-impressoes.js', './js/cert-banho.js', './js/cert-checklist.js', './js/cert-vistorias.js', './js/cert-cartoes.js', './js/cert-croqui.js', './vendor/wayback/wayback-core.js', './js/folhas-estoque.js', './js/sinaletica.js', './sinaletica/placas.json', './js/cert-balanco.js', './js/cert-fornecedores.js', './js/cert-melhorias.js', './js/arquivos.js', './js/melhorias.js', './icons/area-melhorias.v1.svg', './js/nucleo.js', './js/moldura-nucleo.js',
  // Pergunte ao LOP (13/10/2026)
  './js/assistente.js', './css/assistente.css',
  './icons/lop-gr-favicon.v1.ico', './icons/lop-gr-32.v1.png', './icons/lop-gr-180.v1.png',
  './icons/lop-gr-192.v1.png', './icons/lop-gr-512.v1.png',
  './img/abertura-lobo.v1.png', './img/abertura-olho.v1.png',
  './icons/lop-gr-maskable-192.v1.png', './icons/lop-gr-maskable-512.v1.png',
  './icons/mod-manutencoes.v1.png', './icons/mod-certificacao.v1.png',
  './js/categoria-moldura.js', './js/hora-maquina.js', './js/insumo-qc.js', './css/categoria-moldura.css',
  './manutencoes/', './manutencoes/index.html', './manutencoes/css/app.css',
  './manutencoes/js/config.js', './manutencoes/js/base.js', './manutencoes/js/comum.js',
  './manutencoes/js/acesso.js', './manutencoes/js/maquinas.js', './manutencoes/js/vasos.js', './manutencoes/js/laudos.js', './manutencoes/js/ordens.js',
  './manutencoes/js/horimetro.js', './manutencoes/js/atualizar-horimetros.js', './manutencoes/js/ultima-atualizacao.js', './manutencoes/js/checklist.js', './manutencoes/js/painel.js', './manutencoes/js/preventivas.js', './manutencoes/js/prev-simples.js', './manutencoes/js/horimetros-lancados.js', './manutencoes/js/vencimentos.js', './manutencoes/js/grupos.js', './manutencoes/js/modelos_ck.js', './manutencoes/js/patrimonio.js',
  // Vistorias e Segurança (14/10/2026): abre sem sinal no campo, como o app avulso abria.
  './icons/mod-vistorias.v1.png',
  /* ícones das áreas (14/10/2026): uma família, cor e símbolo por área */
  './icons/area-pessoas.v2.svg', './icons/area-sst.v1.svg', './icons/area-manutencoes.v2.svg',
  './icons/area-certificacao.v2.svg', './icons/area-vistorias.v2.svg', './icons/area-usuarios.v3.svg', './icons/area-backup.v2.svg',
  // Programação Campo (15/10/2026): abre sem sinal no campo, como o app avulso abria.
  './icons/area-programacao.v3.svg',
  './vendor/jspdf.umd.min.js', './vendor/jspdf.plugin.autotable.min.js', './vendor/html2canvas.min.js',
  './programacao/', './programacao/index.html', './programacao/css/app.css', './programacao/css/programacao.css',
  './programacao/js/config.js', './programacao/js/base.js', './programacao/js/comum.js', './programacao/js/acesso.js',
  './programacao/js/painel.js', './programacao/js/plantio.js', './programacao/js/atividades.js', './programacao/js/reuniao.js', './programacao/js/relatorio.js',
  './programacao/js/cadastros.js', './programacao/js/ficha.js', './programacao/js/diario.js', './programacao/js/compra.js',
  './programacao/img/sakuma-logo.png', './programacao/img/lop-marca.png',
  './programacao/img/whatsapp.png',
  // Estoque (15/10/2026): conta-se no almoxarifado, muitas vezes sem sinal.
  './icons/area-estoque.v3.svg',
  './estoque/', './estoque/index.html', './estoque/css/app.css', './estoque/css/estoque.css',
  './estoque/js/app.js', './estoque/js/acesso.js', './estoque/js/acerto.js',
  './estoque/js/acerto-motor.js', './estoque/js/planilha.js',
  './estoque/js/config.js', './estoque/js/base.js', './estoque/js/dados.js',
  './estoque/js/contagem.js', './estoque/js/cadastros.js', './estoque/js/compra.js', './estoque/js/saldo.js', './estoque/js/qc.js', './estoque/js/epi.js', './estoque/js/qc-importar.js', './estoque/js/mapa.js', './estoque/js/pdf.js', './estoque/js/orcamento.js', './estoque/js/resultado.js', './estoque/js/transferencias.js',
  './vendor/three.min.js', './vendor/three-orbit.js',
  './estoque/img/sakuma-logo.png', './estoque/img/lop-marca.png', './estoque/img/whatsapp.png',
  // Custo Base (20/10/2026): rateio mensal por cultura, que era a planilha do ADM.
  './icons/area-custobase.v3.svg',
  './custobase/', './custobase/index.html', './custobase/css/app.css', './custobase/css/custobase.css',
  './custobase/js/config.js', './custobase/js/base.js', './custobase/js/acesso.js', './custobase/js/app.js',
  './custobase/js/dados.js', './custobase/js/rateio.js', './custobase/js/historico.js', './custobase/js/talhoes.js', './custobase/js/culturas.js', './custobase/js/horahomem.js', './custobase/js/admmensais.js', './custobase/js/horimetros.js', './custobase/js/irrigacao.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs', './custobase/js/pdf.js', './custobase/img/whatsapp.png',
  './custobase/img/sakuma-logo.png', './custobase/img/lop-marca.png', './custobase/img/sakuma-marca-vertical.png', './custobase/img/lop-assinatura-laser-claro.png',
  // Colheita e Produção (20/10/2026)
  './icons/area-outorga.v1.svg',
  './outorga/', './outorga/index.html', './outorga/css/app.css', './outorga/css/outorga.css',
  './outorga/js/config.js', './outorga/js/base.js', './outorga/js/acesso.js', './outorga/js/app.js', './outorga/js/dados.js',
  './outorga/js/recebimento.js', './outorga/js/fichas.js', './outorga/js/cadastros.js',
  './outorga/img/sakuma-logo.png', './outorga/img/lop-marca.png', './outorga/img/sakuma-marca-vertical.png',
  './outorga/img/lop-assinatura-laser-claro.png',
  './icons/area-colheita.v3.svg',
  './colheita/', './colheita/index.html', './colheita/css/app.css', './colheita/css/base.css', './colheita/css/colheita.css',
  './colheita/js/config.js', './colheita/js/base.js', './colheita/js/acesso.js', './colheita/js/app.js', './colheita/js/dados.js',
  './colheita/js/painel.js', './colheita/js/cargas.js', './colheita/js/conciliacao.js', './colheita/js/cadastros.js',
  './colheita/js/financeiro.js', './colheita/js/parametros.js', './colheita/js/pdf.js',
  './colheita/img/sakuma-logo.png', './colheita/img/lop-marca.png', './colheita/img/sakuma-marca-vertical.png',
  './colheita/img/lop-assinatura-laser-claro.png', './colheita/img/whatsapp.png',
  './icons/area-projetos.v2.svg',
  './projetos/', './projetos/index.html', './projetos/css/app.css', './projetos/css/projetos.css',
  './projetos/js/config.js', './projetos/js/base.js', './projetos/js/acesso.js', './projetos/js/app.js', './projetos/js/dados.js',
  './projetos/js/ui.js', './projetos/js/painel.js', './projetos/js/projetos.js', './projetos/js/abas-inicio.js',
  './projetos/js/abas-escopo.js', './projetos/js/abas-plano.js', './projetos/js/abas-rede.js', './projetos/js/abas-controle.js',
  './projetos/js/encerramento.js', './projetos/js/relatorio.js', './projetos/js/alertas.js', './projetos/js/licoes.js', './projetos/js/pdf.js',
  './projetos/img/sakuma-logo.png', './projetos/img/lop-marca.png', './projetos/img/sakuma-marca-vertical.png',
  './projetos/img/lop-assinatura-laser-claro.png', './projetos/img/whatsapp.png',
  './vistorias/', './vistorias/index.html', './vistorias/lop-antes.js', './vistorias/lop-depois.js', './vistorias/vistorias.js',
  './vistorias/img/sakuma-marca-vertical.png', './vistorias/img/lop-marca.png', './vistorias/img/lop-assinatura-laser-escuro.png',
  './vistorias/icons/gr-vs-192.v1.png', './vistorias/icons/area-vistorias.v2.svg',
  // Excel sem internet (14/10/2026): o modelo NR-24 que a Vistorias oferece para baixar.
  './vistorias/arquivos/Checklist_NR24_Portaria_MTE_1590_2026.xlsx',
];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(VERSAO)
    // cache: 'reload' (15/10/2026): o GitHub Pages manda guardar cada arquivo
    // por 10 min; sem isso a versão nova nascia com o JS da anterior.
    /* Um a um (26/10/2026): com addAll, um único arquivo faltando no servidor
       derrubava a instalação inteira e todo mundo ficava preso na versão
       velha (aconteceu: vistorias/icons/area-vistorias.v2.svg). O que falhar
       fica de fora do cache e é buscado na rede quando for pedido. */
    .then(c => Promise.allSettled(ARQUIVOS.map(u => c.add(new Request(u, { cache: 'reload' }))))));
  /* Sem skipWaiting aqui (17/11/2026, pedido dele): a versão nova fica
     esperando. O app mostra a faixa "Tem atualização — toque para
     recarregar" e só no toque ela assume (mensagem gr-ativar, abaixo).
     Nada recarrega sozinho no meio de um formulário. Na primeira instalação
     (aparelho sem versão nenhuma) ela assume direto, como sempre. */
});

/* Versão no topo do app (20/10/2026, pedido dele): a página pergunta e o
   service worker responde com a VERSAO que está servindo. */
self.addEventListener('message', ev => {
  if (ev.data?.tipo === 'gr-versao') ev.source?.postMessage({ tipo: 'gr-versao', versao: VERSAO });
  // toque na faixa de atualização: a versão que estava esperando assume agora
  if (ev.data?.tipo === 'gr-ativar') self.skipWaiting();
});

self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* Estratégia por tipo (15/10/2026) — antes era "rede primeiro" sem limite
   de tempo, e com sinal fraco cada arquivo ficava esperando a rede mesmo já
   guardado.
   - Página, JS e CSS do app: rede primeiro, mas desiste em 3 s e usa a cópia
     guardada; a resposta que chegar depois ainda atualiza a cópia. Continua
     rede primeiro (e não cópia primeiro) para a página nova nunca abrir com o
     JS da versão anterior logo depois de uma publicação.
   - Bibliotecas (vendor/), imagens e ícones: abrem na hora pela cópia e a
     rede é conferida por trás. São os arquivos pesados e mudam raramente.
   - Supabase e outros endereços: nunca passam por aqui. */
/* 13/11/2026 (tela branca): com 3 s, logo depois de uma publicação, parte
   dos arquivos vinha nova da rede e parte velha da cópia — e um não achava a
   função do outro (página vazia). Agora, com internet, espera a rede até
   10 s; sem internet usa a cópia na hora. A guarda do index.html cobre o
   resto (limpa e recarrega sozinha). */
const ESPERA_REDE_MS = 10000;
/* 15/12/2026 (PC com tela preta sem internet): com Wi-Fi ou cabo ligado mas
   sem internet de verdade, o aparelho diz que está "online" e a página
   esperava os 10 s inteiros com a janela preta — e cada leva de arquivos mais
   10 s. Agora a PÁGINA espera a rede até 3 s; se não vier, abre pela cópia
   guardada. Quando a página veio da cópia, os arquivos daquela abertura
   também vêm da cópia (lista abaixo): é tudo da mesma versão, sem a mistura
   de nova com velha que dava a tela branca de 13/11. */
const ESPERA_PAGINA_MS = 3000;
const abertasPelaCopia = new Set();
const PESADO = /\/(vendor|img|icons)\/|\.(png|jpe?g|svg|ico|webp|woff2?|xlsx)$/i;

function buscarEGuardar(cache, req, pesado = false) {
  // Página, JS e CSS: sempre confere com o servidor (no-cache), para a
  // publicação aparecer na hora e não depois dos 10 min do GitHub Pages.
  // (uma navegação não pode ser copiada com opções: refaz pelo endereço)
  const pedido = pesado ? req
    : req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    : new Request(req, { cache: 'no-cache' });
  return fetch(pedido).then(resp => {
    if (resp && resp.ok) cache.put(req, resp.clone()).catch(() => {});
    return resp;
  });
}

async function reserva(cache, req) {
  const guardado = await cache.match(req, { ignoreSearch: true });
  if (guardado) return guardado;
  // navegação sem rede e sem cópia exata: entrega a tela inicial
  if (req.mode === 'navigate') {
    const inicial = await cache.match('./index.html');
    if (inicial) return inicial;
  }
  return Response.error();
}

async function redeComPrazo(ev, cache, req) {
  const pagina = req.mode === 'navigate';
  const rede = buscarEGuardar(cache, req);
  ev.waitUntil(rede.catch(() => {}));
  const espera = self.navigator && self.navigator.onLine === false ? 0 : (pagina ? ESPERA_PAGINA_MS : ESPERA_REDE_MS);
  const tempo = new Promise(ok => setTimeout(() => ok(null), espera));
  try {
    const resp = await Promise.race([rede, tempo]);
    if (resp) return resp;
  } catch { /* sem rede: cai na reserva */ }
  const guardado = await cache.match(req, { ignoreSearch: true });
  if (guardado) {
    if (pagina && ev.resultingClientId) abertasPelaCopia.add(ev.resultingClientId);
    return guardado;
  }
  // nada guardado: espera a rede até o fim
  try { return await rede; } catch { return reserva(cache, req); }
}

async function copiaPrimeiro(ev, cache, req) {
  const guardado = await cache.match(req);
  if (guardado) {
    ev.waitUntil(buscarEGuardar(cache, req, true).catch(() => {}));
    return guardado;
  }
  try { return await buscarEGuardar(cache, req, true); }
  catch { return reserva(cache, req); }
}

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  // chamadas ao Supabase nunca passam pelo cache
  if (new URL(req.url).origin !== self.location.origin) return;
  // a guarda do index.html confere se o site responde: vai direto à rede
  if (new URL(req.url).searchParams.has('gr-ping')) return;

  // página que abriu pela cópia: os arquivos dela também vêm da cópia
  if (req.mode !== 'navigate' && abertasPelaCopia.has(ev.clientId)) {
    ev.respondWith(caches.open(VERSAO).then(async cache =>
      (await cache.match(req, { ignoreSearch: true })) || buscarEGuardar(cache, req).catch(() => reserva(cache, req))));
    return;
  }

  ev.respondWith(caches.open(VERSAO).then(cache =>
    PESADO.test(new URL(req.url).pathname) ? copiaPrimeiro(ev, cache, req) : redeComPrazo(ev, cache, req)));
});

/* Lembretes do Rastro (16/11/2026, pedido dele): o servidor manda o aviso
   (Web Push) e aqui ele vira notificação com som e vibração, mesmo com o
   app fechado. Tocar abre o Rastro já na tarefa. */
self.addEventListener('push', ev => {
  let d = {};
  try { d = ev.data ? ev.data.json() : {}; } catch { d = { title: '⏰ Rastro', body: ev.data ? ev.data.text() : '' }; }
  ev.waitUntil(self.registration.showNotification(d.title || '⏰ Lembrete do Rastro', {
    body: d.body || '',
    tag: d.tag || 'rastro',
    renotify: true,
    requireInteraction: true,
    vibrate: [300, 120, 300, 120, 600],
    icon: './icons/rastro-192.v1.png',
    badge: './icons/rastro-96.v1.png',
    data: { url: d.url || './?area=cronograma' },
  }));
});

self.addEventListener('notificationclick', ev => {
  ev.notification.close();
  const alvo = new URL(ev.notification.data?.url || './?area=cronograma', self.registration.scope).href;
  ev.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => x.url.startsWith(self.registration.scope));
    if (c) { c.postMessage({ tipo: 'gr-abrir', url: alvo }); return c.focus(); }
    return self.clients.openWindow(alvo);
  }));
});
