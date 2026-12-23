// Fluxo SGP — atalhos de ocorrência, liberar cliente devendo, offline na PON e cópia de links de pagamento.

(() => {
  if (window.__fluxoSgp) return;
  window.__fluxoSgp = true;

  const {
    mesclarConfig, preencherModelo, casaPalavras, numerosDasOpcoes,
    lerDadosOnu, htmlParaTexto, escolherOpcaoPon, opcoesDePon, horarioDaQueda, textoAlerta, nivelOffline,
    planoDoTexto, classeStatus,
  } = globalThis.FluxoSgpCore;

  const CHAVE_CONFIG = "fluxoSgp";
  const BARRA_ID = "fluxo-sgp-barra";
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  const porId = (id) => document.getElementById(id);

  let config = mesclarConfig(null);

  async function carregarConfig() {
    try {
      const r = await chrome.storage.local.get(CHAVE_CONFIG);
      config = mesclarConfig(r[CHAVE_CONFIG]);
    } catch (_) {}
  }

  function criar(tag, props = {}, ...filhos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    }
    el.append(...filhos);
    return el;
  }

  function avisar(msg, erro = false) {
    let el = porId("fluxo-sgp-aviso");
    if (!el) {
      el = criar("div", { id: "fluxo-sgp-aviso" });
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.toggle("erro", erro);
    el.classList.add("visivel");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("visivel"), 3000);
  }

  async function copiar(texto, botao, rotulo) {
    try {
      await navigator.clipboard.writeText(texto);
      botao.textContent = "Copiado — cole com Ctrl+V";
    } catch (e) {
      botao.textContent = "Erro ao copiar";
      botao.title = String((e && e.message) || e);
    }
    setTimeout(() => { botao.textContent = rotulo; }, 2000);
  }

  // ── Ponte com a página (ponte.js) ───────────────────────────
  const pendentes = new Map();
  let proximoPedido = 0;

  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.fluxoSgp !== "resposta") return;
    const resolver = pendentes.get(e.data.id);
    if (!resolver) return;
    pendentes.delete(e.data.id);
    resolver({ ok: !!e.data.ok, erro: e.data.erro });
  });

  // campos = [[id do elemento, valor], ...]
  function definirCamposNaPagina(campos) {
    return new Promise((resolve) => {
      const id = `p${Date.now()}-${proximoPedido++}`;
      pendentes.set(id, resolve);
      setTimeout(() => {
        if (pendentes.delete(id)) resolve({ ok: false, erro: "a página não respondeu" });
      }, 5000);
      window.postMessage({ fluxoSgp: "pedido", id, campos }, location.origin);
    });
  }

  // ── Atalhos de ocorrência ─────────────────────────────────────
  const naTelaDeOcorrencia = () => !!porId("id_conteudo");

  function numerosDoCliente() {
    const sel = porId("id_protocolo_sms");
    return sel ? numerosDasOpcoes([...sel.options].map((o) => o.text)) : "";
  }

  // Nome exato primeiro: "rompimento" fica com "Rompimento", não com "Rompimento - Rede".
  function opcaoQueCasa(idSelect, filtro) {
    const sel = porId(idSelect);
    if (!sel) return null;
    const opcoes = [...sel.options].filter((o) => o.value !== "");
    const alvo = String(filtro || "").trim().toLowerCase();
    const opcao = opcoes.find((o) => o.text.trim().toLowerCase() === alvo) ||
      opcoes.find((o) => casaPalavras(o.text, filtro));
    return opcao ? opcao.value : null;
  }

  // Motivo da OS: guardado ao clicar no atalho e escolhido quando a tela da OS abrir.
  const CHAVE_MOTIVO = "fluxoSgpMotivoOS";
  const VALIDADE_MOTIVO_MS = 90 * 1000;

  function guardarMotivo(filtro) {
    try { sessionStorage.setItem(CHAVE_MOTIVO, JSON.stringify({ filtro, em: Date.now() })); } catch (_) {}
  }

  function motivoGuardado() {
    try {
      const m = JSON.parse(sessionStorage.getItem(CHAVE_MOTIVO) || "null");
      if (m && Date.now() - m.em <= VALIDADE_MOTIVO_MS) return m.filtro;
      sessionStorage.removeItem(CHAVE_MOTIVO);
    } catch (_) {}
    return null;
  }

  let aplicandoMotivo = false;
  async function aplicarMotivoGuardado() {
    const filtro = motivoGuardado();
    const sel = porId("id_motivoos");
    if (!filtro || !sel || aplicandoMotivo) return;
    aplicandoMotivo = true;
    try {
      const atual = sel.options[sel.selectedIndex];
      if (!(atual && atual.value && casaPalavras(atual.text, filtro))) {
        const valor = opcaoQueCasa("id_motivoos", filtro);
        if (valor == null) avisar(`Motivo da OS "${filtro}" não encontrado.`, true);
        else await definirCamposNaPagina([["id_motivoos", valor]]);
      }
      sessionStorage.removeItem(CHAVE_MOTIVO);
    } finally {
      aplicandoMotivo = false;
    }
  }

  // Preenche a ficha. Quem clica em Cadastrar é sempre o atendente.
  async function executarAtalho(atalho) {
    const conteudo = preencherModelo(atalho.mensagem, { numero: numerosDoCliente() });
    const campos = [];
    const problemas = [];

    if (atalho.preencherFicha) {
      const contrato = porId("id_clientecontrato");
      if (contrato && !contrato.value) {
        const primeiro = [...contrato.options].find((o) => o.value !== "");
        if (primeiro) campos.push(["id_clientecontrato", primeiro.value]);
      }
      for (const [id, filtro, rotulo] of [["id_tipo", atalho.tipo, "Tipo"], ["id_metodo", atalho.origem, "Origem"]]) {
        if (!filtro) continue;
        const valor = opcaoQueCasa(id, filtro);
        if (valor == null) problemas.push(`${rotulo} "${filtro}" não encontrado`);
        else campos.push([id, valor]);
      }
    }
    campos.push(["id_conteudo", conteudo]);

    const r = await definirCamposNaPagina(campos);
    if (!r.ok) problemas.push(r.erro);

    if (atalho.preencherFicha) {
      const os = porId("id_os");
      if (atalho.motivoOS) guardarMotivo(atalho.motivoOS);
      else if (atalho.desmarcarOS && os && os.checked) os.click();
    }
    return problemas;
  }

  function montarBarra() {
    const atalhos = config.atalhos.filter((b) => b.ativa);
    const chips = criar("div", { class: "fluxo-chips" });
    const barra = criar("div", { id: BARRA_ID },
      criar("div", { class: "fluxo-cabeca" },
        criar("span", { class: "fluxo-marca", textContent: "Fluxo" }),
        criar("span", { class: "fluxo-titulo", textContent: "Atalhos de ocorrência" }),
        criar("button", {
          type: "button",
          class: "fluxo-editar",
          textContent: "Editar atalhos",
          onclick: (e) => {
            e.preventDefault();
            chrome.runtime.sendMessage({ abrir: "opcoes" }).catch(() => {});
          },
        })),
      chips);
    if (!atalhos.length) {
      chips.append(criar("span", { class: "fluxo-vazio", textContent: "Nenhum atalho ativo. Use “Editar atalhos” para criar." }));
    }
    for (const atalho of atalhos) {
      const botao = criar("button", {
        type: "button",
        class: "fluxo-atalho",
        title: atalho.preencherFicha ? "Preenche a ficha da ocorrência" : "Preenche só o conteúdo",
        onclick: async (e) => {
          e.preventDefault();
          botao.disabled = true;
          const problemas = await executarAtalho(atalho);
          botao.disabled = false;
          botao.classList.add(problemas.length ? "erro" : "ok");
          setTimeout(() => botao.classList.remove("ok", "erro"), 1200);
          if (problemas.length) avisar(`${atalho.nome}: ${problemas.join(" · ")}`, true);
        },
      }, criar("i", { class: "fluxo-ponto" }), atalho.nome);
      botao.style.setProperty("--cor", atalho.cor);
      chips.append(botao);
    }
    return barra;
  }

  function colocarBarra(barra) {
    const titulo = $$("h1, h2, h3").find((h) => /ocorr/i.test(h.textContent || ""));
    if (titulo && titulo.parentElement) {
      const abas = $(".nav-tabs, .ocorrencias-tabs");
      if (abas && abas.parentElement === titulo.parentElement) titulo.parentElement.insertBefore(barra, abas);
      else titulo.after(barra);
      return;
    }
    const form = porId("id_conteudo").closest("form");
    if (form) form.before(barra);
    else {
      barra.classList.add("flutuante");
      document.body.appendChild(barra);
    }
  }

  function atualizarBarra() {
    const antiga = porId(BARRA_ID);
    if (!naTelaDeOcorrencia()) {
      if (antiga) antiga.remove();
      return;
    }
    const nova = montarBarra();
    if (antiga) antiga.replaceWith(nova);
    else colocarBarra(nova);
  }

  // ── Copiar link de pagamento (popup Compartilhar) ───────────
  // SGP antigo: <a id="id_share" class="shareicon" title="Compartilhar ...">
  // SGP novo:   <a class="titulo-action titulo-action--share-bol | --share-cob">
  function colocarBotoesDeLink() {
    const links = $$('a#id_share, a.shareicon, a[class*="titulo-action--share"]');
    for (const link of links) {
      if (link.dataset.fluxo) continue;
      link.dataset.fluxo = "1";
      const titulo = (link.getAttribute("title") || "").toLowerCase();
      const ehPix = titulo.includes("cobran") || /share-cob/.test(link.className) ||
        (link.getAttribute("href") || "").includes("/public/cobranca");
      const rotulo = ehPix ? "Copiar link Pix" : "Copiar link do boleto";
      const botao = criar("a", {
        href: "#",
        class: "fluxo-link " + (ehPix ? "pix" : "boleto"),
        textContent: rotulo,
        title: "Copia o link com a mensagem pronta para colar no chat",
        onclick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          copiar(preencherModelo(config.mensagemLink, { link: link.href }), botao, rotulo);
        },
      });
      link.before(botao);
    }
  }

  // ── Liberar cliente devendo (financeiro, faturas vencidas) ──
  // A fatura vencida mostra os dias de atraso num <span> vermelho (#e11b1b).
  const RE_ERRO_FORM = /errorlist|is-invalid|has-error|este campo é obrigat|this field is required/i;

  function celulaDoAtraso(linha) {
    for (const span of linha.querySelectorAll("td span[style]")) {
      if (!/e11b1b/i.test(span.getAttribute("style") || "")) continue;
      if (parseInt(span.textContent, 10) > 0) return span.closest("td");
    }
    return null;
  }

  function colocarBotoesLiberar() {
    const feitos = new Set();
    for (const linha of $$("tr[data-contrato]")) {
      const contrato = linha.getAttribute("data-contrato");
      if (!contrato || feitos.has(contrato)) continue;
      const celula = celulaDoAtraso(linha);
      if (!celula) continue;
      feitos.add(contrato);
      if (celula.querySelector(".fluxo-liberar")) continue;
      celula.style.whiteSpace = "nowrap";
      celula.append(botaoLiberar(contrato));
    }
  }

  // Primeiro clique pede confirmação; o segundo (em até 4 s) libera.
  function botaoLiberar(contrato) {
    const rotulo = "Liberar";
    let confirmando = null;
    const botao = criar("button", {
      type: "button",
      class: "fluxo-liberar",
      textContent: rotulo,
      title: `Muda o contrato ${contrato} para Ativo e libera a conexão`,
      onclick: async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (botao.disabled) return;
        if (!confirmando) {
          botao.textContent = "Confirmar?";
          botao.classList.add("confirmar");
          confirmando = setTimeout(() => {
            confirmando = null;
            botao.textContent = rotulo;
            botao.classList.remove("confirmar");
          }, 4000);
          return;
        }
        clearTimeout(confirmando);
        confirmando = null;
        botao.classList.remove("confirmar");
        botao.disabled = true;
        botao.textContent = "Liberando…";
        const r = await liberarContrato(contrato);
        if (r.ok) {
          botao.textContent = "Liberado";
          botao.classList.add("ok");
          avisar(`Contrato ${contrato} ativo — conexão liberada.`);
        } else {
          botao.textContent = "Falhou";
          botao.classList.add("erro");
          avisar(`Não consegui liberar o contrato ${contrato}: ${r.erro}`, true);
          setTimeout(() => {
            botao.textContent = rotulo;
            botao.classList.remove("erro");
            botao.disabled = false;
          }, 3500);
        }
      },
    });
    return botao;
  }

  // Mesmo caminho da tela "Status do contrato > Adicionar" do SGP, sem sair da página.
  async function liberarContrato(contrato) {
    try {
      const url = new URL(`/admin/contrato/${encodeURIComponent(contrato)}/status/add/`, location.origin).href;
      const doc = await baixarPagina(url);
      const status = doc.getElementById("id_status");
      const form = status && status.closest("form");
      if (!form) return { ok: false, erro: "formulário de status não encontrado" };
      // Exatamente "Ativo" (não "Ativo V. Reduzida").
      const ativo = [...status.querySelectorAll("option")].find((o) => o.textContent.trim().toLowerCase() === "ativo");
      if (!ativo) return { ok: false, erro: "opção Ativo não encontrada" };

      const params = valoresDoFormulario(form);
      params.set(status.getAttribute("name") || "status", ativo.hasAttribute("value") ? ativo.getAttribute("value") : ativo.textContent.trim());
      const destino = new URL(form.getAttribute("action") || url, url).href;
      const r = await fetch(destino, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Requested-With": "XMLHttpRequest" },
        body: params.toString(),
      });
      if (!r.ok) return { ok: false, erro: `o SGP respondeu ${r.status}` };
      // Sucesso = o SGP redireciona para fora da tela de adicionar status.
      if (r.redirected && !/\/status\/add\/?$/i.test(new URL(r.url).pathname)) return { ok: true };
      if (RE_ERRO_FORM.test(await r.text())) return { ok: false, erro: "o SGP recusou o formulário" };
      return { ok: true };
    } catch (e) {
      return { ok: false, erro: String((e && e.message) || e) };
    }
  }

  // ── Contratos do cliente: POP, endereço, Slot / PON e quantos estão offline na PON ──
  const REDE_ID = "fluxo-sgp-rede";
  const OFFLINE_VALIDADE_MS = 5 * 60 * 1000;
  let tentativasRede = 0;

  const clienteDaUrl = () => (location.href.match(/\/cliente\/(\d+)/i) || [])[1] || null;
  const servicoDaUrl = () => (location.pathname.match(/\/servicos\/internet\/(\d+)/i) || [])[1] || null;
  // Abas do cliente onde o cartão aparece (o número do cliente está no endereço).
  const ABAS_COM_CARTAO = /\/(financeiro|ocorrencias?|contratos?|edit|extrato_trafego|anotacoes)(\/|$|\?)/i;
  const naTelaDoCliente = () => (!!clienteDaUrl() && ABAS_COM_CARTAO.test(location.pathname)) || !!servicoDaUrl();

  // Na página do serviço o número do endereço é do serviço: o do cliente vem do
  // cabeçalho ("Cliente ID: 123") ou do título da aba ("SGP - NOME (123)").
  function clienteDaPagina() {
    if (!servicoDaUrl()) return clienteDaUrl();
    const bloco = blocoDoCliente();
    return (bloco && (bloco.textContent.match(/Cliente ID\s*:?\s*(\d+)/i) || [])[1]) ||
      (document.title.match(/\((\d+)\)\s*$/) || [])[1] || null;
  }

  function lerCache(chave) {
    try { return JSON.parse(sessionStorage.getItem(chave) || "null"); } catch (_) { return null; }
  }
  function gravarCache(chave, valor) {
    try { sessionStorage.setItem(chave, JSON.stringify(valor)); } catch (_) {}
  }

  // Abre a página num iframe escondido (o JS dela roda e preenche tabelas e abas)
  // e chama ler(doc) a cada 250 ms até devolver algo ou estourar o tempo.
  function lerNoIframe(url, ler, { limiteMs = 20000, aoCarregar = null } = {}) {
    return new Promise((resolve) => {
      const iframe = criar("iframe", { src: url, tabIndex: -1 });
      iframe.setAttribute("aria-hidden", "true");
      iframe.style.cssText = "position:fixed;left:-12000px;top:0;width:1200px;height:900px;border:0;opacity:0;pointer-events:none";
      let acabou = false;
      const terminar = (valor) => {
        if (acabou) return;
        acabou = true;
        clearInterval(relogio);
        clearTimeout(limite);
        iframe.remove();
        resolve(valor);
      };
      const relogio = setInterval(() => {
        let doc = null;
        try { doc = iframe.contentDocument; } catch (_) { return terminar(null); }
        if (!doc || !doc.body || doc.location.href === "about:blank") return;
        if (aoCarregar) aoCarregar(doc);
        const valor = ler(doc);
        if (valor) terminar(valor);
      }, 250);
      const limite = setTimeout(() => terminar(null), limiteMs);
      document.body.appendChild(iframe);
    });
  }

  const limpo = (el) => (el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "");
  const urlAbsoluta = (link) => (link ? new URL(link.getAttribute("href"), location.origin).href : "");

  // Célula "Pop / Endereço" do layout antigo: <strong>POP</strong> seguido do endereço,
  // repetido uma vez por serviço — fica só o primeiro bloco.
  function popEEndereco(celula) {
    if (!celula) return { pop: "", endereco: "" };
    const copia = celula.cloneNode(true);
    copia.querySelectorAll("script, style, hr, a[href*='/servicos/']").forEach((n) => n.remove());
    const fortes = copia.querySelectorAll("strong");
    for (let n = fortes[1]; n; ) {
      const proximo = n.nextSibling;
      n.remove();
      n = proximo;
    }
    const pop = limpo(fortes[0]);
    if (fortes[0]) fortes[0].remove();
    return { pop, endereco: limpo(copia) };
  }

  function contratoLayoutAntigo(tds) {
    const link = tds[0].parentElement.querySelector('a[href*="/servicos/internet/"]');
    const venc = limpo(tds[3]);
    const statusCel = tds[6];
    const status = limpo(statusCel && statusCel.querySelector(".badge")) ||
      ((statusCel && (statusCel.textContent || "").match(/Status:\s*([^\n\r]+)/i)) || [])[1] || "";
    return {
      contrato: limpo(tds[0]).replace(/\D/g, ""),
      status: status.trim(),
      vencimento: (venc.match(/\d{1,2}/) || [""])[0],
      ...planoDoTexto(limpo(link)),
      ...popEEndereco(tds[4]),
      servico: urlAbsoluta(link),
    };
  }

  // Layout novo (out/2026): Contrato | Cadastro | Serviços | Pop | Cobrança | Status.
  function contratoLayoutNovo(tds, coluna) {
    const iServ = coluna(/servi/, 2);
    const iPop = coluna(/^pop/, 3);
    const iCob = coluna(/cobran/, 4);
    const iStatus = coluna(/status/, 5);
    const servicos = [...((tds[iServ] && tds[iServ].querySelectorAll(".cco-servico")) || [])];
    const serv = servicos.find((s) => s.querySelector('a[href*="/servicos/internet/"]')) || servicos[0] || tds[iServ];
    const link = serv && serv.querySelector('a[href*="/servicos/internet/"]');
    const linhaPlano = link ? [...link.querySelectorAll("span")].map(limpo).find((t) => /^plano:/i.test(t)) || "" : "";
    const plano = planoDoTexto(linhaPlano);
    const cobranca = limpo(tds[iCob]);
    if (!plano.valor) plano.valor = (cobranca.match(/valor da cobran[çc]a:?\s*R\$\s*([\d.,]+)/i) || [])[1] || "";
    return {
      contrato: limpo(tds[0].querySelector(".cco-id") || tds[0]).replace(/\D/g, ""),
      status: limpo(tds[iStatus] && tds[iStatus].querySelector(".badge")) || (limpo(tds[iStatus]).match(/^(\S+)/) || [])[1] || "",
      vencimento: (cobranca.match(/vencimento:?\s*dia\s*(\d{1,2})/i) || [])[1] || "",
      ...plano,
      pop: limpo(tds[iPop]),
      endereco: limpo(serv && serv.querySelector(".cco-endereco")),
      servico: urlAbsoluta(link),
    };
  }

  // Contratos do cliente, lidos da aba Contratos (layout antigo e novo).
  function contratosDaTabela(doc) {
    const tabela = doc.querySelector("table.contrato");
    if (!tabela) return [];
    const novo = !!tabela.querySelector(".cco-servico, .cco-cobranca");
    const cabecalho = [...tabela.querySelectorAll("thead th")].map((th) => limpo(th).toLowerCase());
    const coluna = (re, padrao) => {
      const i = cabecalho.findIndex((t) => re.test(t));
      return i >= 0 ? i : padrao;
    };
    const lista = [];
    for (const linha of tabela.querySelectorAll("tbody tr")) {
      const tds = linha.children;
      if (tds.length < 5) continue;
      const c = novo ? contratoLayoutNovo(tds, coluna) : contratoLayoutAntigo(tds);
      if (c.contrato && !lista.some((x) => x.contrato === c.contrato)) lista.push(c);
    }
    return lista;
  }

  function urlsDosContratos(cliente) {
    const urls = [];
    const juntar = (u) => {
      try {
        const abs = new URL(u, location.origin).href;
        if (!urls.includes(abs)) urls.push(abs);
      } catch (_) {}
    };
    // O link da aba "Contratos" do próprio SGP vem primeiro.
    for (const a of $$("a[href]")) {
      const texto = (a.textContent || "").trim().toLowerCase();
      const href = a.getAttribute("href") || "";
      if ((texto === "contratos" || texto === "contrato") && !/^(#|javascript:)/i.test(href)) juntar(href);
    }
    juntar(`/admin/cliente/${cliente}/contratos/`);
    juntar(`/admin/contrato/cliente/${cliente}/`);
    juntar(`/admin/contratos/cliente/${cliente}/`);
    return urls;
  }

  const chaveContratos = (cliente) => "fluxoSgp:contratos:v1:" + cliente;

  async function contratosDoCliente(cliente) {
    const chave = chaveContratos(cliente);
    const salvos = lerCache(chave);
    if (salvos && salvos.length) return salvos;
    let paginaQueExiste = null;
    for (const url of urlsDosContratos(cliente)) {
      try {
        const doc = await baixarPagina(url);
        paginaQueExiste = paginaQueExiste || url;
        const lista = contratosDaTabela(doc);
        if (lista.length) {
          gravarCache(chave, lista);
          return lista;
        }
      } catch (_) {}
    }
    // A tabela pode vir vazia no HTML e ser preenchida depois pelo JS da página.
    if (!paginaQueExiste) return [];
    const lista = (await lerNoIframe(paginaQueExiste, (doc) => {
      const l = contratosDaTabela(doc);
      return l.length ? l : null;
    })) || [];
    if (lista.length) gravarCache(chave, lista);
    return lista;
  }

  const onuDoDoc = (doc) => {
    const det = doc.getElementById("detalhes");
    return det ? lerDadosOnu(htmlParaTexto(det.innerHTML)) : null;
  };

  // O bloco #detalhes (OLT/Slot/PON) vem do painel "FTTx Detalhes" do serviço, carregado à parte.
  async function slotPonDoServico(servico) {
    const chave = "fluxoSgp:onu:" + servico;
    const salvo = lerCache(chave);
    if (salvo) return salvo;
    let onu = null;
    let painel = null;
    try {
      const doc = await baixarPagina(servico);
      onu = onuDoDoc(doc);
      const link = doc.querySelector('a[href*="/network/onu/"][href*="/detail"]') || doc.querySelector('a[href*="/network/onu/"]');
      if (link) painel = new URL(link.getAttribute("href"), location.origin).href;
    } catch (_) {}
    if (!onu && painel) {
      try {
        const r = await fetch(painel, { credentials: "include", headers: { "X-Requested-With": "XMLHttpRequest" } });
        if (r.ok) onu = onuDoDoc(new DOMParser().parseFromString(await r.text(), "text/html"));
      } catch (_) {}
    }
    if (!onu) {
      // Último recurso: abre o serviço escondido e clica na aba FTTx.
      let clicou = false;
      onu = await lerNoIframe(servico, onuDoDoc, {
        limiteMs: 30000,
        aoCarregar: (doc) => {
          const aba = !clicou && doc.querySelector('a[href*="/network/onu/"]');
          if (aba) {
            clicou = true;
            aba.click();
          }
        },
      });
    }
    if (onu) gravarCache(chave, onu);
    return onu;
  }

  // Quantos offline na PON (guardado por 5 min: muda ao longo do dia).
  async function offlineDaPon(onu) {
    const chave = `fluxoSgp:offline:${onu.olt}|${onu.slot}|${onu.pon}`;
    const salvo = lerCache(chave);
    if (salvo && Date.now() - salvo.em < OFFLINE_VALIDADE_MS) return salvo;
    const { url, tabela } = await consultarOfflineDaPon(onu);
    const r = { quantos: tabela ? tabela.querySelectorAll("tbody tr").length : 0, url, em: Date.now() };
    gravarCache(chave, r);
    return r;
  }

  // Cabeçalho do cliente: o menor bloco com "Cliente ID" e CPF/CNPJ.
  function blocoDoCliente() {
    let melhor = null;
    for (const el of document.querySelectorAll("div, header, section, td")) {
      const t = el.textContent || "";
      if (!t.includes("Cliente ID") || !/CPF|CNPJ|Contratos/.test(t)) continue;
      if (!melhor || t.length < melhor.textContent.length) melhor = el;
    }
    return melhor;
  }

  // ── PON personalizada: escolher OLT, slot e PON e contar os offline dela ──
  // As PONs vêm do filtro "OLT PON" da consulta de clientes (guardadas na sessão da aba).
  async function ponsDoFiltro() {
    const chave = "fluxoSgp:pons:v1";
    const salvas = lerCache(chave);
    if (salvas && salvas.length) return salvas;
    const doc = await baixarPagina(new URL("/admin/cliente/list/", location.origin).href);
    const sel = doc.getElementById("id_oltpon");
    const lista = sel
      ? opcoesDePon([...sel.querySelectorAll("option")].map((o) => ({ valor: o.getAttribute("value"), texto: o.textContent })))
      : [];
    if (lista.length) gravarCache(chave, lista);
    return lista;
  }

  // Botão "Outra PON" (no topo do cartão) e o painel que ele abre: OLT → Slot → PON → contar.
  function painelOutraPon() {
    const selOlt = criar("select", { "aria-label": "OLT" });
    const selSlot = criar("select", { "aria-label": "Slot" });
    const selPon = criar("select", { "aria-label": "PON" });
    const contar = criar("button", { type: "button", class: "fluxo-outra-contar", textContent: "Contar offline" });
    const resultado = criar("div", { class: "fluxo-outra-resultado" });
    const campo = (rotulo, sel) => criar("label", {}, criar("span", { textContent: rotulo }), sel);
    const painel = criar("div", { class: "fluxo-outra-pon", hidden: true },
      campo("OLT", selOlt), campo("Slot", selSlot), campo("PON", selPon), contar, resultado);

    let pons = [];
    const unicos = (valores) => [...new Set(valores)];
    const opcoes = (sel, valores) => sel.replaceChildren(...valores.map((v) => criar("option", { value: String(v), textContent: String(v) })));
    // Slot só com os que existem na OLT escolhida; PON só com as daquele slot.
    const encherPons = () => opcoes(selPon,
      pons.filter((p) => p.olt === selOlt.value && p.slot === Number(selSlot.value)).map((p) => p.pon).sort((a, b) => a - b));
    const encherSlots = () => {
      opcoes(selSlot, unicos(pons.filter((p) => p.olt === selOlt.value).map((p) => p.slot)).sort((a, b) => a - b));
      encherPons();
    };
    selOlt.addEventListener("change", encherSlots);
    selSlot.addEventListener("change", encherPons);

    contar.addEventListener("click", async () => {
      const escolhida = pons.find((p) =>
        p.olt === selOlt.value && p.slot === Number(selSlot.value) && p.pon === Number(selPon.value));
      if (!escolhida) return;
      contar.disabled = true;
      resultado.replaceChildren(criar("span", { class: "fluxo-carregando", textContent: "contando offline…" }));
      try {
        const { url, tabela } = await consultarOfflineDaPon(escolhida, escolhida.valor);
        const quantos = tabela ? tabela.querySelectorAll("tbody tr").length : 0;
        resultado.replaceChildren(
          criar("a", {
            class: "fluxo-offline " + nivelOffline(quantos), href: url, target: "_blank",
            textContent: `${quantos} offline na PON`,
            title: "Abrir no SGP a lista de clientes offline (ativos e suspensos) desta PON",
          }),
          criar("span", { class: "fluxo-suave", textContent: `${escolhida.olt} · slot ${escolhida.slot} · PON ${escolhida.pon}` }));
      } catch (e) {
        resultado.replaceChildren(criar("span", { class: "fluxo-suave", textContent: "Não consegui contar: " + ((e && e.message) || e) }));
      } finally {
        contar.disabled = false;
      }
    });

    const botao = criar("button", {
      type: "button", class: "fluxo-ct-mais fluxo-outra-botao", textContent: "Outra PON",
      title: "Contar os offline de qualquer PON: escolha a OLT, o slot e a PON",
      onclick: async (e) => {
        e.preventDefault();
        painel.hidden = !painel.hidden;
        if (painel.hidden || pons.length) return;
        resultado.replaceChildren(criar("span", { class: "fluxo-carregando", textContent: "carregando as OLTs…" }));
        try {
          pons = await ponsDoFiltro();
        } catch (_) {}
        if (!pons.length) {
          resultado.replaceChildren(criar("span", { class: "fluxo-suave", textContent: "Não achei a lista de PONs no SGP." }));
          return;
        }
        opcoes(selOlt, unicos(pons.map((p) => p.olt)));
        encherSlots();
        resultado.replaceChildren();
      },
    });
    return { botao, painel };
  }

  // Cliente com centenas de contratos faria centenas de consultas de uma vez: cada linha só
  // busca o Slot/PON quando aparece na tela, e no máximo 3 buscas rodam ao mesmo tempo.
  const MAX_BUSCAS_REDE = 3;
  let buscasRodando = 0;
  const filaRede = [];
  function naFilaDaRede(tarefa) {
    filaRede.push(tarefa);
    puxarFilaDaRede();
  }
  function puxarFilaDaRede() {
    while (buscasRodando < MAX_BUSCAS_REDE && filaRede.length) {
      buscasRodando++;
      filaRede.shift()().finally(() => {
        buscasRodando--;
        puxarFilaDaRede();
      });
    }
  }
  const observadorRede = new IntersectionObserver((entradas) => {
    for (const e of entradas) {
      if (!e.isIntersecting) continue;
      observadorRede.unobserve(e.target);
      const carregar = e.target.__fluxoCarregar;
      delete e.target.__fluxoCarregar;
      if (carregar) naFilaDaRede(carregar);
    }
  }, { rootMargin: "100px" });

  // Slot · PON · offline do serviço de internet (carregado quando a linha aparece).
  function linhaDaRede(servico) {
    const slotPon = criar("span", { class: "fluxo-carregando", textContent: "Slot/PON…" });
    const offline = criar("a", { class: "fluxo-offline fluxo-carregando", hidden: true });
    const linha = criar("div", { class: "fluxo-rede-linha" }, slotPon, offline);
    linha.__fluxoCarregar = () => carregarRede(servico, slotPon, offline);
    observadorRede.observe(linha);
    return linha;
  }

  function carregarRede(servico, slotPon, offline) {
    return slotPonDoServico(servico).then(async (onu) => {
      if (!onu) {
        slotPon.className = "fluxo-suave";
        slotPon.textContent = "Slot/PON não encontrado";
        return;
      }
      slotPon.className = "fluxo-slotpon";
      slotPon.textContent = `Slot ${onu.slot} · PON ${onu.pon}`;
      slotPon.title = onu.olt;
      offline.hidden = false;
      offline.textContent = "contando offline…";
      try {
        const r = await offlineDaPon(onu);
        offline.className = "fluxo-offline " + nivelOffline(r.quantos);
        offline.textContent = `${r.quantos} offline na PON`;
        offline.href = r.url;
        offline.target = "_blank";
        offline.title = "Abrir no SGP a lista de clientes offline (ativos e suspensos) desta PON";
      } catch (e) {
        offline.className = "fluxo-offline fluxo-suave";
        offline.textContent = "não consegui contar";
        offline.title = String((e && e.message) || e);
      }
    });
  }

  async function mostrarRedeDoCliente() {
    if (!naTelaDoCliente() || porId(REDE_ID) || tentativasRede >= 20) return;
    tentativasRede++;
    const barra = porId(BARRA_ID);
    // Na tela de ocorrência espera a barra de atalhos para ficar logo acima dela.
    if (!barra && naTelaDeOcorrencia()) return;
    // Fora da ocorrência, começa dentro do cabeçalho do cliente, no espaço ao lado dos dados
    // (a maioria tem 1 contrato e cabe ali sem alongar a página). Com 2 ou mais, desce para
    // logo abaixo do cabeçalho (.box-header) e usa a largura toda.
    const bloco = barra ? null : blocoDoCliente();
    const ancora = barra || bloco;
    const cliente = clienteDaPagina();
    if (!ancora || !cliente) return;

    const lista = criar("div", { class: "fluxo-rede-lista", textContent: "Buscando contratos…" });
    const outraPon = painelOutraPon();
    const cartao = criar("div", { id: REDE_ID },
      criar("div", { class: "fluxo-cabeca" },
        criar("span", { class: "fluxo-marca", textContent: "Fluxo" }),
        criar("span", { class: "fluxo-titulo", textContent: "Contratos do cliente" }),
        outraPon.botao),
      outraPon.painel,
      lista);
    if (barra) barra.before(cartao);
    else ancora.after(cartao);

    const contratos = await contratosDoCliente(cliente);
    if (!contratos.length) {
      lista.textContent = "Não encontrei os contratos deste cliente.";
      return;
    }
    const visiveis = montarListaDeContratos(lista, contratos);
    const cabecalho = bloco && bloco.closest(".box-header");
    if (visiveis > 1 && cabecalho) cabecalho.after(cartao);
  }

  const idDoServico = (url) => (String(url || "").match(/\/servicos\/internet\/(\d+)/i) || [])[1] || null;
  const cancelado = (c) => /cancel/i.test(c.status || "");

  // Um bloco por contrato. Na página de um serviço, o contrato dele vem primeiro, marcado com ★.
  // Cancelados ficam atrás de "+ N cancelados" e só buscam Slot/PON quando abertos.
  function montarListaDeContratos(lista, contratos) {
    const atual = servicoDaUrl();
    const ehAtual = (c) => !!atual && idDoServico(c.servico) === atual;
    const ordem = [...contratos].sort((a, b) => ehAtual(b) - ehAtual(a));
    const visiveis = ordem.filter((c) => ehAtual(c) || !cancelado(c));
    const ocultos = ordem.filter((c) => !ehAtual(c) && cancelado(c));

    const filhos = visiveis.map((c) => linhaDoContrato(c, ehAtual(c)));
    if (ocultos.length) {
      const caixa = criar("div", { class: "fluxo-ct-ocultos", hidden: true });
      const rotulo = (aberto) => `${aberto ? "−" : "+"} ${ocultos.length} cancelado${ocultos.length > 1 ? "s" : ""}`;
      const botao = criar("button", {
        type: "button", class: "fluxo-ct-mais", textContent: rotulo(false),
        onclick: (e) => {
          e.preventDefault();
          if (!caixa.childElementCount) caixa.append(...ocultos.map((c) => linhaDoContrato(c, false)));
          caixa.hidden = !caixa.hidden;
          botao.textContent = rotulo(!caixa.hidden);
        },
      });
      filhos.push(botao, caixa);
    }
    lista.replaceChildren(...filhos);
    return visiveis.length;
  }

  // Um contrato: número, status, plano · valor, Slot/PON e offline; embaixo, POP e endereço.
  // Na página de um serviço, o contrato dele leva ★.
  function linhaDoContrato(c, atual) {
    const planoValor = [c.plano, c.valor && `R$ ${c.valor}`].filter(Boolean).join(" · ");
    const topo = criar("div", { class: "fluxo-ct-topo" },
      ...(atual ? [criar("span", { class: "fluxo-ct-seta", textContent: "★" })] : []),
      c.servico
        ? criar("a", { href: c.servico, target: "_blank", class: "fluxo-contrato", textContent: c.contrato, title: "Abrir o serviço de internet" })
        : criar("span", { class: "fluxo-contrato", textContent: c.contrato }),
      ...[
        c.status && criar("span", { class: "fluxo-status " + classeStatus(c.status), textContent: c.status }),
        planoValor && criar("span", { class: "fluxo-meta", textContent: planoValor }),
        c.servico && linhaDaRede(c.servico),
      ].filter(Boolean));
    const local = criar("div", { class: "fluxo-ct-local" },
      ...[
        c.pop && criar("span", { class: "fluxo-pop", textContent: c.pop }),
        c.endereco && criar("span", { class: "fluxo-endereco", textContent: c.endereco }),
      ].filter(Boolean));
    return criar("div", {
      class: "fluxo-contrato-bloco" + (atual ? " atual" : ""),
      title: atual ? "Contrato deste serviço" : "",
    }, topo, ...(c.pop || c.endereco ? [local] : []));
  }

  // Na própria aba Contratos, guarda os dados para o cartão aparecer na hora nas outras abas.
  function guardarContratosSeNaAba() {
    const cliente = clienteDaUrl();
    if (!cliente || !/\/contratos?(\/|$|\?)/i.test(location.pathname)) return;
    const lista = contratosDaTabela(document);
    if (lista.length) gravarCache(chaveContratos(cliente), lista);
  }

  // ── Offline na PON (página do serviço, aba FTTx > Detalhes) ──
  const PON_BOTAO_ID = "fluxo-sgp-pon";
  const PON_PAINEL_ID = "fluxo-sgp-pon-resultado";
  let consultandoPon = false;

  function colocarBotaoPon() {
    if (porId(PON_BOTAO_ID)) return;
    const detalhes = porId("detalhes");
    const onu = detalhes && lerDadosOnu(htmlParaTexto(detalhes.innerHTML));
    if (!onu) return;
    const titulo = $$(".add_title_sub").find((el) => (el.textContent || "").trim().toLowerCase() === "detalhes");
    if (!titulo) return;
    titulo.append(criar("a", {
      id: PON_BOTAO_ID,
      href: "#",
      textContent: "Offline na PON",
      title: `Clientes offline desta PON — ${onu.olt} · slot ${onu.slot} · PON ${onu.pon}`,
      onclick: (e) => { e.preventDefault(); consultarPon(onu); },
    }));
  }

  function painelPon(onu) {
    porId(PON_PAINEL_ID)?.remove();
    const corpo = criar("div", { class: "fluxo-pon-corpo", textContent: "Buscando clientes offline…" });
    const painel = criar("div", { id: PON_PAINEL_ID },
      criar("div", { class: "fluxo-pon-topo" },
        criar("span", { class: "fluxo-marca", textContent: "Fluxo" }),
        criar("strong", { textContent: `Offline na PON ${onu.pon} · slot ${onu.slot} · ${onu.olt}` }),
        criar("a", { href: "#", class: "fluxo-fechar", textContent: "Fechar", onclick: (e) => { e.preventDefault(); painel.remove(); } })),
      corpo);
    // Fica no espaço central da aba, antes do <hr class="clear"> que fecha as colunas.
    const aba = porId("detalhes").closest(".ui-tabs-panel");
    if (aba) aba.insertBefore(painel, $("hr.clear", aba));
    else document.body.appendChild(painel);
    return corpo;
  }

  // Valores que o formulário enviaria como está (lidos dos atributos do HTML baixado).
  function valoresDoFormulario(form) {
    const params = new URLSearchParams();
    for (const el of form.querySelectorAll("input, select, textarea")) {
      const nome = el.getAttribute("name");
      const tipo = (el.getAttribute("type") || "").toLowerCase();
      if (!nome || ["submit", "button", "image", "reset", "file"].includes(tipo)) continue;
      if (tipo === "checkbox" || tipo === "radio") {
        if (el.hasAttribute("checked")) params.append(nome, el.getAttribute("value") || "on");
      } else if (el.tagName === "SELECT") {
        const opcoes = [...el.querySelectorAll("option")];
        const marcadas = opcoes.filter((o) => o.hasAttribute("selected"));
        // Select simples sem marcada envia a primeira; múltiplo sem marcada não envia nada.
        const enviar = marcadas.length || el.hasAttribute("multiple") ? marcadas : opcoes.slice(0, 1);
        for (const o of enviar) params.append(nome, o.hasAttribute("value") ? o.getAttribute("value") : o.textContent.trim());
      } else if (el.tagName === "TEXTAREA") {
        params.append(nome, el.textContent || "");
      } else {
        params.append(nome, el.getAttribute("value") || "");
      }
    }
    return params;
  }

  async function baixarPagina(url) {
    const r = await fetch(url, { credentials: "include" });
    if (!r.ok) throw new Error(`${new URL(url).pathname} respondeu ${r.status}`);
    return new DOMParser().parseFromString(await r.text(), "text/html");
  }

  // Roda no SGP a consulta de clientes offline (ativos e suspensos, internet) desta PON.
  // `valorEscolhido` = opção do filtro "OLT PON" já escolhida (PON personalizada); sem ele,
  // a opção é achada pela OLT/slot/PON da ONU.
  // Devolve { url, tabela } — tabela = a de resultados (null se ninguém).
  async function consultarOfflineDaPon(onu, valorEscolhido = null) {
    const urlLista = new URL("/admin/cliente/list/", location.origin).href;
    const doc = await baixarPagina(urlLista);
    const filtroPon = doc.getElementById("id_oltpon") || doc.getElementById("id_splitter");
    const form = (doc.getElementById("id_statusconn") || filtroPon)?.closest("form");
    if (!form || !filtroPon) throw new Error("formulário de consulta de clientes não encontrado");

    let campoPon = null;
    let valorPon = null;
    if (valorEscolhido != null) {
      campoPon = doc.getElementById("id_oltpon")?.getAttribute("name") || "oltpon";
      valorPon = valorEscolhido;
    }
    for (const sel of valorPon != null ? [] : [doc.getElementById("id_oltpon"), doc.getElementById("id_splitter")].filter(Boolean)) {
      const opcoes = [...sel.querySelectorAll("option")].map((o) => ({ valor: o.getAttribute("value"), texto: o.textContent }));
      valorPon = escolherOpcaoPon(opcoes, onu);
      if (valorPon != null) {
        campoPon = sel.getAttribute("name") || "oltpon";
        break;
      }
    }
    if (valorPon == null) throw new Error(`não achei esta PON no filtro (${onu.olt} — slot ${onu.slot} / PON ${onu.pon})`);

    const params = valoresDoFormulario(form);
    if (!params.get("tipoq")) params.set("tipoq", "cliente");
    params.set("statusconn", "offline");
    params.set("conexaoexibir", "on");
    params.delete("status");
    params.append("status", "1"); // Ativo
    params.append("status", "4"); // Suspenso
    params.delete("tipocontrato");
    params.append("tipocontrato", "internet");
    params.set(campoPon, valorPon);
    params.set("botao_consulta", "Consultar");

    const acao = new URL(form.getAttribute("action") || urlLista, urlLista);
    for (const [k, v] of params) acao.searchParams.append(k, v);
    const resultado = await baixarPagina(acao.href);
    const tabela = [...resultado.querySelectorAll("table")].find((t) => {
      const cabecalho = (t.querySelector("thead") || t).textContent || "";
      return /nome/i.test(cabecalho) && /servi/i.test(cabecalho);
    });
    return { url: acao.href, tabela: tabela && tabela.querySelector("tbody tr") ? tabela : null };
  }

  async function consultarPon(onu) {
    if (consultandoPon) return;
    consultandoPon = true;
    const corpo = painelPon(onu);
    try {
      const { url, tabela } = await consultarOfflineDaPon(onu);
      mostrarResultadoPon(corpo, tabela, url, onu);
    } catch (e) {
      corpo.replaceChildren(
        criar("div", { class: "fluxo-erro", textContent: "Não consegui consultar a PON: " + ((e && e.message) || e) }),
        criar("a", { href: new URL("/admin/cliente/list/", location.origin).href, target: "_blank", textContent: "Abrir a consulta de clientes no SGP" }));
    } finally {
      consultandoPon = false;
    }
  }

  // Copia a tabela do SGP sem scripts nem eventos inline.
  function tabelaSegura(tabela) {
    const copia = document.importNode(tabela, true);
    copia.querySelectorAll("script, iframe, object, embed").forEach((n) => n.remove());
    for (const el of copia.querySelectorAll("*")) {
      for (const attr of [...el.attributes]) {
        if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
      }
    }
    for (const a of copia.querySelectorAll("a[href]")) {
      let url = null;
      try { url = new URL(a.getAttribute("href"), location.origin); } catch (_) {}
      if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
        a.removeAttribute("href");
        continue;
      }
      a.href = url.href;
      a.target = "_blank";
    }
    return copia;
  }

  function mostrarResultadoPon(corpo, tabela, urlConsulta, onu) {
    const linhas = tabela ? tabela.querySelectorAll("tbody tr").length : 0;
    if (!linhas) {
      corpo.textContent = "Ninguém offline nesta PON (clientes ativos e suspensos).";
      return;
    }
    const alerta = textoAlerta(onu, linhas, horarioDaQueda(tabela.textContent));
    const botaoAlerta = criar("button", {
      type: "button",
      class: "fluxo-alerta",
      textContent: "Copiar resumo",
      title: "Copia um resumo da queda: PON, quantos offline e horário",
      onclick: (e) => { e.preventDefault(); copiar(alerta, botaoAlerta, "Copiar resumo"); },
    });
    corpo.replaceChildren(
      criar("div", { class: "fluxo-pon-resumo" },
        criar("b", { textContent: String(linhas) }), ` offline (ativos e suspensos)`,
        criar("a", { href: urlConsulta, target: "_blank", textContent: "Ver no SGP" }),
        botaoAlerta),
      tabelaSegura(tabela));
    avisar(`${linhas} offline nesta PON`, linhas > 1);
  }

  // ── Alerta de anotação: vira um cartão flutuante que não trava a página ──
  // O SGP mostra as anotações com alerta numa janela modal ("Alerta Anotação",
  // #anotacao_message_display) que escurece a tela e prende o foco. Aqui o texto é copiado
  // para um cartão no canto e a janela é fechada pelo próprio botão Fechar dela.
  const ALERTA_ID = "fluxo-sgp-alerta";

  function trocarAlertaDeAnotacao() {
    const conteudo = porId("anotacao_message_display");
    const janela = conteudo && conteudo.closest(".ui-dialog");
    if (!janela || getComputedStyle(janela).display === "none") return;
    const linhas = $$("table.tablelistanotacoesalerta tbody tr", conteudo)
      // innerText mantém as quebras de linha da anotação.
      .map((tr) => [...tr.children].map((td) => (td.innerText || td.textContent || "").trim()))
      .filter((cels) => cels.some(Boolean) && !/nenhum registro/i.test(cels.join(" ")));
    if (!linhas.length) return; // ainda carregando a tabela
    const fechar = $$(".ui-dialog-buttonpane button", janela).find((b) => /fechar/i.test(b.textContent || "")) ||
      $(".ui-dialog-titlebar-close", janela);
    if (!fechar) return;
    fechar.click();
    mostrarCartaoDeAlerta(linhas);
  }

  function mostrarCartaoDeAlerta(linhas) {
    porId(ALERTA_ID)?.remove();
    // Colunas da tabela do SGP: Tipo | Anotação | Data | Usuário.
    const itens = linhas.map(([tipo, texto, data, usuario]) =>
      criar("div", { class: "fluxo-alerta-item" },
        criar("div", { class: "fluxo-alerta-texto", textContent: texto || tipo || "(sem texto)" }),
        criar("div", { class: "fluxo-alerta-meta", textContent: [tipo && texto ? tipo : "", data, usuario].filter(Boolean).join(" · ") })));
    const corpo = criar("div", { class: "fluxo-alerta-corpo" }, ...itens);
    const minimizar = criar("button", { type: "button", title: "Minimizar", textContent: "–" });
    const cartao = criar("div", { id: ALERTA_ID, role: "status" },
      criar("div", { class: "fluxo-alerta-topo", title: "Arraste para mover" },
        criar("span", { class: "fluxo-alerta-titulo", textContent: `⚠ Alerta da anotação${linhas.length > 1 ? ` (${linhas.length})` : ""}` }),
        minimizar,
        criar("button", { type: "button", title: "Fechar", textContent: "×", onclick: () => cartao.remove() })),
      corpo);
    minimizar.addEventListener("click", () => {
      cartao.classList.toggle("minimizado");
      minimizar.textContent = cartao.classList.contains("minimizado") ? "+" : "–";
      minimizar.title = cartao.classList.contains("minimizado") ? "Abrir" : "Minimizar";
    });
    arrastavel(cartao, cartao.firstElementChild);
    document.body.appendChild(cartao);
  }

  // Arrastar pelo topo; a posição passa a ser fixa onde soltar.
  function arrastavel(caixa, alca) {
    alca.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      const r = caixa.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      const mover = (ev) => {
        caixa.style.left = `${Math.max(0, Math.min(innerWidth - r.width, ev.clientX - dx))}px`;
        caixa.style.top = `${Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy))}px`;
        caixa.style.right = "auto";
        caixa.style.bottom = "auto";
      };
      const soltar = () => {
        document.removeEventListener("mousemove", mover);
        document.removeEventListener("mouseup", soltar);
      };
      document.addEventListener("mousemove", mover);
      document.addEventListener("mouseup", soltar);
    });
  }

  // ── Início ──────────────────────────────────────────────────
  function aplicarNaPagina() {
    trocarAlertaDeAnotacao();
    if (naTelaDeOcorrencia() && !porId(BARRA_ID)) atualizarBarra();
    colocarBotoesDeLink();
    colocarBotoesLiberar();
    colocarBotaoPon();
    guardarContratosSeNaAba();
    mostrarRedeDoCliente();
    aplicarMotivoGuardado();
  }

  // O botão Atualizar das Opções pergunta antes de recarregar: não perde o que está sendo digitado.
  let digitou = false;
  document.addEventListener("input", (e) => { if (e.isTrusted) digitou = true; }, true);
  chrome.runtime.onMessage.addListener((msg, _remetente, responder) => {
    if (!msg || !msg.podeRecarregar) return;
    const conteudo = porId("id_conteudo");
    responder({ livre: !digitou && !(conteudo && conteudo.value !== conteudo.defaultValue) });
  });

  chrome.storage.onChanged.addListener((mudancas, area) => {
    if (area !== "local" || !mudancas[CHAVE_CONFIG]) return;
    config = mesclarConfig(mudancas[CHAVE_CONFIG].newValue);
    atualizarBarra();
  });

  let agendado = null;
  new MutationObserver(() => {
    if (agendado) return;
    agendado = setTimeout(() => {
      agendado = null;
      aplicarNaPagina();
    }, 250);
  }).observe(document.documentElement, { childList: true, subtree: true });

  carregarConfig().then(() => {
    atualizarBarra();
    aplicarNaPagina();
  });
})();
