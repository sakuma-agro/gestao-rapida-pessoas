/* ══════════════════════════════════════════════════════════════════════════
   Vistorias dentro do LOP - Gestão Rápida — roda DEPOIS do app, por último.

   O login é o do LOP: esta página não guarda nem renova sessão. A cada chamada
   ela pede o token atual ao cliente do app principal (window.parent.grCliente),
   igual à área Manutenções — assim só UM lugar renova a sessão.
   Toda chamada ao banco vai para o esquema "vistorias".
   ══════════════════════════════════════════════════════════════════════════ */
(function(){
  const ESQUEMA = "vistorias";
  /* Moldura de dentro do Rastro (junção 09/12/2026): não fala com o menu do topo */
  const EMB = new URLSearchParams(location.search).get("emb") || "";
  const principal = () => {
    try { return window.parent && window.parent !== window ? window.parent.grCliente : null; }
    catch (e) { return null; }
  };
  /* Sem sinal o getSession() pode falhar ou ficar pendurado (token vencido
     tentando renovar). Até 4 s; senão, a sessão que o LOP está usando —
     inclusive a guardada no aparelho (22/10/2026: "Novo apontamento" offline
     mostrava "Entre pelo LOP"). */
  function sessaoGuardada(){
    try { return window.parent && window.parent !== window && window.parent.grSessao ? window.parent.grSessao() : null; }
    catch (e) { return null; }
  }
  async function sessaoDoLop(){
    const c = principal();
    let s = null;
    if (c && navigator.onLine !== false) {
      try {
        const r = await Promise.race([c.auth.getSession(), new Promise(ok => setTimeout(() => ok(null), 4000))]);
        s = (r && r.data && r.data.session) || null;
      } catch (e) { s = null; }
    }
    return s || sessaoGuardada();
  }

  /* ─── login emprestado ─── */
  renovar = async function(){ return true; };
  comToken = async function(){
    const s = await sessaoDoLop();
    if (s && s.access_token) {
      sessao = { token: s.access_token, refresh: "", expira: Infinity,
                 email: (s.user && s.user.email) || (sessao && sessao.email) || "", uid: s.user && s.user.id };
    }
    if (!sessao || !sessao.token) throw new Error("sem-sessao");
    return { "apikey": cfg.key, "Authorization": "Bearer " + sessao.token };
  };

  /* ─── banco: esquema da área ─── */
  rest = async function(caminho, opts = {}){
    const h = await comToken();
    const r = await fetch(`${cfg.url}/rest/v1/${caminho}`, {
      ...opts,
      headers: { ...h, "Content-Type": "application/json",
                 "Accept-Profile": ESQUEMA, "Content-Profile": ESQUEMA, ...(opts.headers || {}) }
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(txt || ("Erro " + r.status));
    return txt ? JSON.parse(txt) : null;
  };

  /* ─── contas: quem entra é cuidado em Configurações do LOP ─── */
  const _chamarFuncao = chamarFuncao;
  chamarFuncao = async function(nome, corpo){
    if (nome === "contas") {
      if (corpo && corpo.acao === "listar") {
        const lista = await rest("rpc/contas_da_area", { method: "POST", body: "{}" });
        return { contas: (lista || []).map(c => ({ id: c.id, email: c.email, nome: c.nome, bloqueado: false })) };
      }
      throw new Error("Quem entra no Vistorias é definido no LOP: Configurações · quem entra e o que vê.");
    }
    return _chamarFuncao(nome, corpo);
  };

  /* ─── administrador da área: o banco decide (admin do LOP conta) ─── */
  const _carregarRegras = carregarRegras;
  carregarRegras = async function(){
    const r = await _carregarRegras.apply(this, arguments);
    try { if (await rest("rpc/eh_admin", { method: "POST", body: "{}" }) === true) souAdmin = true; } catch (e) {}
    return r;
  };

  /* ─── sair do LOP fecha a área ─── */
  const c = principal();
  if (c) c.auth.onAuthStateChange(ev => {
    if (ev === "SIGNED_OUT") {
      sessao = null; document.body.innerHTML = '<p style="padding:24px;font-family:Arial">Sessão encerrada.</p>';
    }
  });

  /* ─── entrada ─── */
  (async () => {
    const s = await sessaoDoLop();
    if (!s) {
      document.body.innerHTML = '<p style="padding:24px;font-family:Arial">Entre pelo LOP - Gestão Rápida para abrir Vistorias e Segurança.</p>';
      return;
    }
    sessao = { token: s.access_token, refresh: "", expira: Infinity,
               email: (s.user && s.user.email) || "", uid: s.user && s.user.id };
    try { await abrirApp(); } catch (e) { console.error("abrir a área:", e); }
    /* pedido da Certificação (?ck= / ?vist=) só depois da área aberta: com a sessão e as regras */
    try { window.vsPedidoCertificacao && window.vsPedidoCertificacao(); } catch (e) { console.error("pedido da Certificação:", e); }
    /* Junção (09/12/2026): moldura do Rastro (?emb=rastro) — avisa só o Rastro,
       para não confundir a moldura principal (a do SST). */
    if (EMB) { try { window.parent.vistEmbPronta && window.parent.vistEmbPronta(EMB, window); } catch (e) {} }
    else { try { window.parent.vistMolduraPronta && window.parent.vistMolduraPronta(); } catch (e) {} }
    avisarNumeros();
  })();

  /* o LOP chama isto ao tocar de novo em "Vistorias e Segurança": volta à
     tela inicial da área, como o Pessoas */
  window.voltarAoInicioDaArea = () => { try { aba("inicio"); } catch (e) {} window.scrollTo(0, 0); };

  /* ─── menu no topo do LOP (14/10/2026) ───
     Os módulos e submódulos ficam no topo do LOP (js/areas.js de lá). Cada
     troca de aba aqui — inclusive pelos atalhos da tela inicial — avisa o
     topo, que acompanha. */
  const pai = () => { if (EMB) return null; try { return window.parent !== window ? window.parent : null; } catch (e) { return null; } };
  /* Qual tela do topo corresponde ao que está aberto aqui (null = o topo
     decide: ex. editando um antes e depois que já existia). */
  function telaAtual(qual){
    try {
      if (qual === "an") {
        const v = anVista === "previa" ? anVoltar : anVista;
        return { apontamento: "vsAnNovo", painel: "vsAnAberto", historico: "vsAnHist" }[v] || null;
      }
      if (qual === "ex") {
        if (exVista === "insp") return exiEst && exiEst.per === "trimestral" ? "vsExTri" : "vsExSem";
        if (exVista === "hist") return "vsExHist";
        if (exVista === "kit") return "vsKit";
        if (exVista === "kitform") return null;
        if (exVista === "form") return null;
        return "vsEx";
      }
      if (qual === "ad") {
        if (!document.getElementById("ad-form").hidden) return adAtual && adAtual._novo ? "vsAdNovo" : null;
        if (adFiltro.vista === "historico") return "vsAdHist";
        return adFiltro.sit === "concluidos" ? "vsAdFechados" : "vsAdAberto";
      }
    } catch (e) {}
    return undefined;   // as outras abas: o topo acha pela aba
  }
  const _abaLop = aba;
  aba = function(qual){
    _abaLop.apply(this, arguments);
    try { const p = pai(); if (p && p.vistAbaMudou) p.vistAbaMudou(qual, telaAtual(qual)); } catch (e) {}
  };

  /* O topo pede uma tela de Anomalias ou de Antes e Depois. Devolve false
     para as outras (o topo aperta a aba). */
  window.vsIr = function(tela){
    const an = { vsAnNovo: "apontamento", vsAnAberto: "painel", vsAnHist: "historico" }[tela];
    if (an) {
      anVista = an;
      if (an === "painel") anFiltro.sit = "abertas";
      document.getElementById("t-an").click();
      return true;
    }
    const ex = { vsEx: "lista", vsExSem: "semanal", vsExTri: "trimestral", vsExHist: "hist", vsKit: "kit" }[tela];
    if (ex && window.exIr) { window.exIr(ex); return true; }
    if (tela === "vsAdNovo") { adAtual = adNovo(); adMostrar("form"); return true; }
    const ad = { vsAdAberto: ["aguardando", "grade"], vsAdFechados: ["concluidos", "grade"], vsAdHist: ["todos", "historico"] }[tela];
    if (ad) { adFiltro.sit = ad[0]; adFiltro.vista = ad[1]; adMostrar("lista"); return true; }
    return false;
  };

  /* Números das abas (Em aberto, Anomalias, Extintores) para a faixa do topo. */
  function avisarNumeros(){
    const p = pai(); if (!p || !p.vistNumeros) return;
    const n = id => { const el = document.getElementById(id);
      return el && !el.hidden ? (parseInt(el.textContent, 10) || 0) : 0; };
    try { p.vistNumeros({ vsAberto: n("cont-aberto"), vsAnAberto: n("cont-an"), vsAdAberto: n("cont-ad"), vsEx: n("cont-ex"), vsKit: n("cont-kit") }); } catch (e) {}
  }
  let esperaNum = null;
  const observar = () => {
    const ob = new MutationObserver(() => { clearTimeout(esperaNum); esperaNum = setTimeout(avisarNumeros, 150); });
    ["cont-aberto", "cont-an", "cont-ad", "cont-ex", "cont-kit"].forEach(id => {
      const el = document.getElementById(id);
      if (el) ob.observe(el, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    });
  };

  /* Abrir, Salvar e Imprimir: do topo (que some aqui) para o alto da tela
     Vistoria. São os mesmos botões, com as mesmas funções. O "Abrir vistoria"
     é criado pelo vistorias.js no DOMContentLoaded, por isso a espera. */
  function moverAcoes(){
    const painel = document.getElementById("painel-vistoria");
    if (!painel || document.querySelector(".lop-acoes")) return;
    const barra = document.createElement("div");
    barra.className = "lop-acoes";
    ["bt-abrir-vistoria", "bt-salvar", "bt-pdf"].forEach(id => {
      const b = document.getElementById(id); if (b) barra.appendChild(b);
    });
    painel.insertBefore(barra, painel.firstChild);
  }
  /* ─── rascunho que ficou no app antigo (14/10/2026) ───
     Um relatório de anomalias foi feito no app antigo na hora da mudança e
     não chegou a ser salvo: ficou só no aparelho, como rascunho (com as fotos
     dentro). O app antigo e o LOP moram no mesmo endereço, então daqui dá para
     ler esse rascunho e trazê-lo para o LOP — aí é só conferir e Salvar. */
  const TIPOS_ANTIGOS = [
    { chave: "sakuma-an-rascunho", nome: "relatório de anomalias",
      tem: r => !!r && (!!String(r.local || "").trim() || (r.itens || []).some(i => String(i.problema || "").trim() || i._fotoSrc || i.foto)),
      resumo: r => [r.local || "sem local", (r.itens || []).length + " anomalia" + ((r.itens || []).length === 1 ? "" : "s"),
                    r.data ? String(r.data).split("-").reverse().join("/") : ""].filter(Boolean).join(" · "),
      abrir: r => { anAtual = r; anVista = "apontamento"; document.getElementById("t-an").click(); } },
    { chave: "sakuma-ad-rascunho", nome: "antes e depois",
      tem: r => !!r && (!!String(r.titulo || "").trim() || !!r._antesSrc || !!r._depoisSrc),
      resumo: r => [r.titulo || "sem título", r.unidade, r.data_antes ? String(r.data_antes).split("-").reverse().join("/") : ""].filter(Boolean).join(" · "),
      abrir: r => { adAtual = r; adMostrar("form"); } },
  ];
  function rascunhosAntigos(){
    const real = window.VS_LS_REAL; if (!real) return [];
    const ler = k => { try { const t = real.getItem(k); return t ? JSON.parse(t) : null; } catch (e) { return null; } };
    return TIPOS_ANTIGOS.map(t => {
      const velho = ler(t.chave);
      if (!t.tem(velho)) return null;
      if (real.getItem(t.chave + ":levado-lop") === String(velho.id)) return null;   // já trazido
      const aqui = ler("lopvs:" + t.chave);
      return { t, velho, ocupado: t.tem(aqui) && String(aqui.id) !== String(velho.id) };
    }).filter(Boolean);
  }
  function mostrarTrazer(){
    document.querySelectorAll(".lop-trazer").forEach(x => x.remove());
    const palco = document.querySelector("main.palco"); if (!palco) return;
    rascunhosAntigos().forEach(({ t, velho, ocupado }) => {
      const d = document.createElement("div");
      d.className = "lop-trazer";
      d.innerHTML = `<span>Neste aparelho ficou um <b>${t.nome}</b> feito no app antigo e ainda não salvo: <b>${esc(t.resumo(velho))}</b>.`
        + (ocupado ? ` Salve ou descarte antes o ${t.nome} que está aberto aqui no LOP.` : "") + `</span>`
        + `<button class="bt bt-forte" type="button"${ocupado ? " disabled" : ""}>Trazer para o LOP</button>`;
      d.querySelector("button").onclick = () => {
        const real = window.VS_LS_REAL;
        const r = JSON.parse(JSON.stringify(velho));
        r._novo = true; r.codigo = "";      // entra como novo no LOP, com o número do LOP
        try { real.setItem("lopvs:" + t.chave, JSON.stringify(r)); real.setItem(t.chave + ":levado-lop", String(velho.id)); } catch (e) {}
        d.remove();
        t.abrir(r);
        toast("Trouxe o rascunho do app antigo. Confira e toque em Salvar.");
      };
      palco.insertBefore(d, palco.firstChild);
    });
  }

  /* ─── ligação com a Certificação (12/11/2026) ───
     Pedido dele: o checklist de certificação feito aqui (ex.: RA Moradia,
     IFA, GRASP) fica com o histórico na Certificação, para apresentar na
     auditoria. É certificação o checklist cujo nome/norma fala em Rainforest,
     GLOBALG.A.P., GRASP, SMETA ou FORMAGR — a mesma regra do banco
     (vistorias.e_certificacao), que libera a leitura para quem tem a
     Certificação. A Certificação abre esta moldura com ?ck=<modelo> (começa
     o checklist) ou ?vist=<id> (abre o relatório salvo). */
  const RE_CERT = /(rainforest|global ?g\.?a\.?p|grasp|smeta|formagr)/i;
  const eCert = m => !!m && RE_CERT.test([m.sigla, m.titulo, m.subtitulo, m.ref].join(" "));
  window.vsECertificacao = eCert;
  const irCert = chave => { try { const p = pai(); if (p && p.irCertVistorias) p.irCertVistorias(chave || ""); } catch (e) {} };

  if (typeof ckRenderLista === "function") {
    const _lista = ckRenderLista;
    ckRenderLista = function(){
      _lista.apply(this, arguments);
      try {
        const ms = ckModelos();
        document.querySelectorAll("#ck-lista [data-ck-iniciar]").forEach(b => {
          const k = b.getAttribute("data-ck-iniciar"), card = b.closest(".ck-card");
          if (!card || !eCert(ms[k]) || card.querySelector(".lop-cert")) return;
          const s = document.createElement("button");
          s.type = "button"; s.className = "lop-cert"; s.title = "O histórico deste checklist fica na Certificação";
          s.innerHTML = "🛡 Certificação · ver histórico";
          s.onclick = () => irCert(k);
          card.insertBefore(s, card.firstChild);
        });
      } catch (e) {}
    };
  }
  if (typeof ckMontarTela === "function") {
    const _tela = ckMontarTela;
    ckMontarTela = function(){
      _tela.apply(this, arguments);
      try {
        const prep = document.getElementById("ck-preencher");
        prep && prep.querySelectorAll(".lop-cert-faixa").forEach(x => x.remove());
        if (!prep || !estado.modelo || !eCert(estado.modelo)) return;
        const d = document.createElement("div");
        d.className = "lop-cert-faixa";
        d.innerHTML = `<span>🛡 <b>Checklist de certificação.</b> Depois de salvo, ele entra no histórico da Certificação (CHECKS Digital › Vistorias), pronto para apresentar na auditoria.</span>`
          + `<button class="bt" type="button">Ver histórico</button>`;
        d.querySelector("button").onclick = () => irCert(estado.modelo.chave);
        prep.insertBefore(d, prep.firstChild);
      } catch (e) {}
    };
  }
  const estiloCert = document.createElement("style");
  estiloCert.textContent = ".lop-cert{display:block;width:fit-content;border:1px solid #2A8FA6;background:#E8F4F7;color:#0E4E60;border-radius:999px;padding:3px 10px;font:600 12px Arial,sans-serif;cursor:pointer;margin-bottom:6px}"
    + ".lop-cert:hover{background:#2A8FA6;color:#fff}"
    + ".lop-cert-faixa{display:flex;gap:10px;align-items:center;flex-wrap:wrap;border:1px solid #2A8FA6;border-left:5px solid #2A8FA6;background:#E8F4F7;color:#0E4E60;border-radius:8px;padding:10px 12px;margin:0 0 12px;font-size:13.5px}"
    + ".lop-cert-faixa span{flex:1;min-width:220px}";
  document.head.appendChild(estiloCert);

  window.vsPedidoCertificacao = function(){
    let q; try { q = new URLSearchParams(location.search); } catch (e) { return; }
    const ck = q.get("ck"), vist = q.get("vist");
    if (ck && typeof ckIniciar === "function") {
      if (estado.modelo && estado.modelo.chave === ck && !estado.salvoEm) ckMostrar("preencher");   // já estava preenchendo este
      else ckIniciar(ck);
    } else if (vist && typeof window.vsAbrirVistoria === "function") {
      window.vsAbrirVistoria(vist);
    }
    /* tira o pedido do endereço: recarregar não começa outro checklist */
    try { history.replaceState(null, "", location.pathname + "?v=" + (q.get("v") || "")); } catch (e) {}
  }

  const depoisDoCarregar = () => { setTimeout(() => { moverAcoes(); observar(); avisarNumeros(); mostrarTrazer(); }, 0); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", depoisDoCarregar);
  else depoisDoCarregar();
})();
