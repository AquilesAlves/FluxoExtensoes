// Fluxo Papervines — painel no topo do chat com Iniciar Loop, Transferir, Inativar, Equilibrar e Rompimento.

(() => {
  if (window.__fluxoPapervines) return;
  window.__fluxoPapervines = true;

  const {
    mesclarConfig, minutosDesdeHorario, soDocumento, soNumero, lerLinkContrato, decidirInativacao,
    chaveNome: semAcento, planejarEquilibrio, aplicarTrocas, prepararRodizio,
  } = globalThis.FluxoCore;
  const CHAVE_CONFIG = "fluxoPv";
  const PAINEL_ID = "fluxo-pv";
  const VERSAO = chrome.runtime.getManifest().version;

  // ── Utilidades ──────────────────────────────────────────────
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  const textoDe = (el) => ((el && el.textContent) || "").trim();
  const visivel = (el) => !!el && el.offsetParent !== null;

  function clicar(el) {
    if (!el) return false;
    el.click();
    return true;
  }

  function botaoComTexto(texto, { exato = false, seletor = "button" } = {}) {
    const alvo = texto.toLowerCase();
    return $$(seletor).find((b) => {
      if (!visivel(b)) return false;
      const t = textoDe(b).toLowerCase();
      return exato ? t === alvo : t.includes(alvo);
    }) || null;
  }

  // Tempo dinâmico: confere a tela a cada `passoMs` e devolve o que a condição achar
  // assim que achar (null se estourar o limite). Nada de esperar tempo fixo.
  async function esperarAte(condicao, limiteMs, passoMs = 100) {
    const fim = Date.now() + limiteMs;
    for (;;) {
      const achou = condicao();
      if (achou) return achou;
      if (Date.now() >= fim) return null;
      await esperar(passoMs);
    }
  }

  // Fecha diálogos do Angular Material que ficaram abertos depois de uma falha.
  function fecharDialogos() {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
  }

  async function lerConfig() {
    try {
      const r = await chrome.storage.local.get(CHAVE_CONFIG);
      return mesclarConfig(r[CHAVE_CONFIG]);
    } catch (_) {
      return mesclarConfig(null);
    }
  }

  // ── Lista de conversas ──────────────────────────────────────
  function abrirAba(dataCy, rotulos) {
    // A aba é o próprio [data-cy]: um botão dentro dela (filtro, menu) faria outra coisa.
    if (clicar($(`[data-cy="${dataCy}"]`))) return true;
    const span = $$("span").find((s) => rotulos.includes(textoDe(s)));
    return clicar(span && (span.closest("[data-cy], .cursor-pointer, span.flex") || span));
  }
  const itensDaLista = () => $$('[data-cy="list-item-session"]');

  // A aba ativa ganha "bg-gray-300 text-black" (o hover:bg-gray-300 de todas não conta).
  const abaAtiva = (dataCy) => !!$(`[data-cy="${dataCy}"]`)?.classList.contains("text-black");

  // Aba sem ninguém mostra "Nenhum atendimento encontrado".
  const listaVazia = () => $$("div.justify-center.font-semibold").some((e) => /nenhum atendimento encontrado/i.test(textoDe(e)));

  // Só troca de aba quando precisa. A lista antiga fica na tela até a nova chegar:
  // espera aparecer outro primeiro item (ou o aviso de lista vazia) antes de confiar nela.
  async function irParaAba(dataCy, rotulos) {
    if (abaAtiva(dataCy)) return true;
    const antes = itensDaLista()[0] || null;
    // Um clique no meio de outra troca de aba pode ser ignorado: tenta de novo uma vez.
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      if (!abrirAba(dataCy, rotulos)) return false;
      if (await esperarAte(() => abaAtiva(dataCy), 1500)) break;
    }
    await esperarAte(() => {
      const primeiro = itensDaLista()[0] || null;
      return (primeiro && primeiro !== antes) || listaVazia();
    }, 5000);
    return true;
  }
  // Abas de onde os modos pegam clientes.
  const ABAS = {
    novos: { dataCy: "button-new-sessions", rotulos: ["Novos", "Novo"], nome: "Novos" },
    outros: { dataCy: "button-other-sessions", rotulos: ["Outros", "Outro"], nome: "Outros" },
  };
  const irParaFila = (aba) => irParaAba(ABAS[aba].dataCy, ABAS[aba].rotulos);
  const irParaMeus = () => irParaAba("button-my-sessions", ["Meus", "Meu"]);

  // Quantos clientes a aba tem: o número dela ("Novos 56", "Outros 47"); sem número, a lista.
  function quantosNaFila(aba) {
    const el = $(`[data-cy="${ABAS[aba].dataCy}"]`);
    const n = parseInt((textoDe(el).match(/\d+/) || [])[0], 10);
    return Number.isNaN(n) ? itensDaLista().length : n;
  }

  const nomeDoItem = (item) => textoDe(item.querySelector(".font-medium")) || "?";
  const previaDoItem = (item) => item.querySelector("h-markdown div");

  // A conversa aberta fica com bg-primary-50 (builds antigos: bg-blue-50).
  const RE_SELECIONADO = /(?:^|\s)bg-(?:primary|blue)-50(?:\s|$)/;
  const estaSelecionado = (item) => RE_SELECIONADO.test(String(item.className || ""));

  // Primeiro cliente da lista ainda não tratado nesta rodada. A lista do Papervines demora a
  // tirar quem acabou de ser atendido: em vez de esperar, pula os já tratados (pelo nome).
  // Só espera (até `limiteMs`) quando todos os que estão na tela já foram tratados.
  // A lista não é rolada nem o "Ver mais" clicado: vale o que já está carregado.
  const proximoNaoTratado = (tratados, limiteMs = 4000) =>
    esperarAte(() => itensDaLista().find((i) => !tratados.has(nomeDoItem(i))) || null, limiteMs);

  // Sem nome lido ("?"), não dá para diferenciar um cliente do outro.
  const marcarTratado = (tratados, item) => {
    const nome = nomeDoItem(item);
    if (nome !== "?") tratados.add(nome);
  };

  // ── Conversa aberta ─────────────────────────────────────────
  const SELETORES_CAIXA = [
    '[data-cy="message-input"] textarea',
    "textarea.mat-input-element",
    "mat-form-field textarea",
    "textarea[rows]",
    ".chat-footer textarea",
    ".reply-box textarea",
  ];
  const SELETORES_NOME = [
    '[data-cy="container-chat-selected-session"] chat-session-header .contact-name',
    "chat-session-header .contact-name",
    "sessions-conversation .contact-name",
    "chat-session-header .text-lg",
  ];

  function primeiroQueExiste(seletores) {
    for (const sel of seletores) {
      const el = $(sel);
      if (el) return el;
    }
    return null;
  }

  const caixaDeTexto = () => primeiroQueExiste(SELETORES_CAIXA);
  const nomeDaConversa = () => textoDe(primeiroQueExiste(SELETORES_NOME));

  function idDaConversa() {
    const m = location.pathname.match(/\/sessions\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    return m ? m[1] : null;
  }

  function ultimaMensagem() {
    const msgs = $$("h-markdown.message-text");
    return msgs[msgs.length - 1] || null;
  }

  async function enviarMensagem(texto) {
    const caixa = await esperarAte(caixaDeTexto, 5000);
    if (!caixa) return false;
    const conversa = idDaConversa();
    const nome = nomeDaConversa();
    const ultimaAntes = ultimaMensagem();
    caixa.focus();
    caixa.value = texto;
    caixa.dispatchEvent(new Event("input", { bubbles: true }));
    caixa.dispatchEvent(new Event("change", { bubbles: true }));
    await esperar(150);
    // Se a conversa trocou nesse meio-tempo, não envia para o cliente errado.
    const mesmaConversa = caixa.isConnected && caixaDeTexto() === caixa && caixa.value === texto &&
      idDaConversa() === conversa && nomeDaConversa() === nome;
    if (!mesmaConversa) return false;
    for (const tipo of ["keydown", "keyup"]) {
      caixa.dispatchEvent(new KeyboardEvent(tipo, {
        key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true,
      }));
    }
    // Segue assim que o Papervines aceitar o envio (caixa limpa ou mensagem nova na conversa).
    const enviou = await esperarAte(() => !caixa.isConnected || caixa.value === "" || ultimaMensagem() !== ultimaAntes, 3000);
    if (!enviou) console.log("[Fluxo PV] envio sem confirmação na tela; seguindo");
    return true;
  }

  // Clica no item e espera a conversa DELE estar na tela. O endereço e o cabeçalho trocam em
  // ~0,1 s, mas as mensagens da conversa anterior ficam até ~1 s: só confia quando a última
  // mensagem já é outro elemento.
  async function abrirConversa(item) {
    const idAntes = idDaConversa();
    const ultimaAntes = ultimaMensagem();
    if (estaSelecionado(item) && idAntes && ultimaAntes) return true; // já é a conversa aberta
    item.click();
    return !!(await esperarAte(() => {
      const ultima = ultimaMensagem();
      return estaSelecionado(item) && idDaConversa() !== idAntes && !!ultima && ultima !== ultimaAntes;
    }, 8000));
  }

  // Clica em Iniciar e espera a caixa de texto (ela só existe depois de iniciar).
  // true = iniciou; string = motivo da falha.
  async function iniciarAtendimento() {
    const achaIniciar = () => {
      const el = $('[data-cy="button-session-start"]');
      return (el && (el.querySelector("button") || el)) || botaoComTexto("iniciar");
    };
    const botao = await esperarAte(achaIniciar, 3000);
    if (!botao) return "Botão Iniciar não encontrado.";
    botao.click();
    if (!(await esperarAte(() => !achaIniciar() && caixaDeTexto(), 8000))) return "O atendimento não abriu depois do Iniciar.";
    return true;
  }

  // A linha da mensagem recebe justify-end quando é do atendente.
  // true = atendente, false = cliente/nota, null = sem mensagens.
  function ultimaMensagemEhMinha() {
    const ultima = ultimaMensagem();
    if (!ultima) return null;
    const classes = (el) => new Set(String((el && el.className) || "").split(/\s+/));
    const linha = classes(ultima.closest('div[class*="flex-row"]'));
    if (linha.has("justify-end")) return true;
    if (linha.has("justify-start") || linha.has("justify-center")) return false;
    const bolha = classes(ultima.closest('div[class*="rounded-lg"]'));
    return bolha.has("bg-primary-50") || bolha.has("bg-blue-50");
  }

  // Minutos desde a última mensagem da conversa aberta, pelo rodapé da bolha.
  // A bolha do atendente mostra só "HH:MM"; a data vem do último "dd/mm/aaaa HH:MM" antes dela.
  // A lista não serve: o tempo e a prévia de lá só mudam com mensagem do cliente.
  const RE_HORA = /^\d{1,2}:\d{2}$/;
  const RE_DATA_HORA = /^\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d{2}$/;
  const horarioDaBolha = (bolha) => (bolha &&
    $$(".text-xs.text-secondary div", bolha).map(textoDe).find((t) => RE_HORA.test(t) || RE_DATA_HORA.test(t))) || "";

  // `doFim` = 0 para a última mensagem, 1 para a penúltima (a de antes do aviso)...
  function minutosDaMensagem(doFim = 0) {
    const msgs = $$("h-markdown.message-text");
    const indice = msgs.length - 1 - doFim;
    if (indice < 0) return null;
    const bolhaDe = (m) => m.closest('div[class*="rounded-lg"]');
    const hora = horarioDaBolha(bolhaDe(msgs[indice]));
    if (!hora) return null;
    let referencia = "";
    for (let i = indice; i >= 0 && !referencia; i--) {
      const h = horarioDaBolha(bolhaDe(msgs[i]));
      if (RE_DATA_HORA.test(h)) referencia = h;
    }
    return minutosDesdeHorario(hora, referencia, new Date());
  }

  async function concluirAtendimento() {
    const botao = await esperarAte(
      () => botaoComTexto("concluir", { exato: true, seletor: "button[mat-flat-button], button.mat-flat-button" }), 3000);
    if (!botao) return false;
    const conversa = idDaConversa();
    botao.click();
    // Alguns atendimentos pedem confirmação num popup; sem popup, segue assim que a conversa fecha.
    const resultado = await esperarAte(() => {
      const confirmar = $('button[datacy="popup-button-confirm"]');
      if (visivel(confirmar)) return confirmar;
      return !visivel(botao) || idDaConversa() !== conversa ? "fechou" : null;
    }, 3000);
    if (resultado && resultado !== "fechou") {
      resultado.click();
      await esperarAte(() => !visivel(resultado), 2000);
    }
    return true;
  }

  // ── Transferência da conversa aberta ────────────────────────
  // Botões só dentro do diálogo aberto: o "Transferir" do cabeçalho tem o mesmo texto.
  const botoesDoDialogo = () => $$("mat-dialog-container button, .cdk-overlay-pane button").filter(visivel);

  // Item da lista "Para uma equipe": iniciais, nome e "21 usuários", cada um no seu texto. Compara
  // só o nome: juntos, "Equipe 2" com 1 usuário e "Equipe" com 21 ficam iguais.
  function ehAEquipe(item, nome) {
    const textos = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    while (textos.nextNode()) if (semAcento(textos.currentNode.data) === semAcento(nome)) return true;
    return false;
  }

  // Vale parte do nome; com `exato`, só a equipe com o nome completo.
  async function escolherDepartamento(nome, exato = false) {
    const alvo = nome.toLowerCase().trim();
    let clicouEquipe = false;
    const inicio = Date.now();
    const item = await esperarAte(() => {
      if (!clicouEquipe) {
        const abaEquipe = $$('[role="tab"], .mat-tab-label, button').find((t) => /equipe|team/i.test(textoDe(t)));
        if (abaEquipe) {
          abaEquipe.click();
          clicouEquipe = true;
        }
      }
      const equipes = $$('[data-cy="department-list-name"]');
      const porDataCy = equipes.find((d) => ehAEquipe(d, nome)) || (!exato && equipes.find((d) => textoDe(d).toLowerCase().includes(alvo)));
      if (porDataCy || exato) return porDataCy;
      // Plano B pelo texto: dentro do diálogo; na página toda só depois de 1 s, para não pegar
      // uma etiqueta da lista de conversas antes de o diálogo abrir.
      const raizes = $$("mat-dialog-container, .cdk-overlay-pane");
      if (!raizes.length && Date.now() - inicio < 1000) return null;
      return (raizes.length ? raizes : [document]).flatMap((r) => $$(".cursor-pointer", r)).find((d) => {
        const t = textoDe(d).toLowerCase();
        return t.length < 100 && t.includes(alvo);
      });
    }, 6000, 150);
    return clicar(item);
  }

  const clicavel = (el) => el && (el.querySelector("button") || el);

  // Aba "Para um usuário" do diálogo: cada atendente é um [data-cy="agent-name"] com o nome
  // e o cargo ("Aquiles Administrador"). Vale parte do nome; quem começa com ele tem preferência.
  async function escolherUsuario(nome) {
    const alvo = semAcento(nome);
    let clicouAba = false;
    const item = await esperarAte(() => {
      if (!clicouAba) clicouAba = clicar(clicavel($('[data-cy="button-transfer-tab-agent"]')));
      const usuarios = $$('[data-cy="agent-name"]').filter(visivel);
      return usuarios.find((u) => semAcento(textoDe(u)).startsWith(alvo)) ||
        usuarios.find((u) => semAcento(textoDe(u)).includes(alvo));
    }, 6000, 150);
    return clicar(item);
  }

  async function confirmarTransferencia(tipo) {
    const dataCy = tipo === "usuario" ? "button-transfer-agent" : "button-next-department";
    const botao = await esperarAte(() => {
      const el = clicavel($(`[data-cy="${dataCy}"]`));
      if (el) return el;
      const botoes = botoesDoDialogo().filter((b) => textoDe(b).toLowerCase() === "transferir");
      return botoes[botoes.length - 1];
    }, 4000);
    return clicar(botao);
  }

  // destino = { tipo: "equipe" | "usuario", nome, exato? (só equipe) }. true = transferiu; string = motivo da falha.
  async function transferirConversaAberta(destino) {
    const transferir = await esperarAte(() => clicavel($('[data-cy="button-session-transfer"]')) || botaoComTexto("transferir"), 3000);
    if (!clicar(transferir)) return "Botão Transferir não encontrado.";
    if (destino.tipo === "usuario") {
      if (!(await escolherUsuario(destino.nome))) return `Usuário "${destino.nome}" não encontrado.`;
    } else if (!(await escolherDepartamento(destino.nome, destino.exato))) {
      return `Departamento "${destino.nome}" não encontrado.`;
    }
    if (!(await confirmarTransferencia(destino.tipo))) return "Não consegui confirmar a transferência.";
    // Fecha o aviso de sucesso assim que ele aparecer.
    clicar(await esperarAte(() => $$("button").find((b) => visivel(b) && textoDe(b).toUpperCase() === "OK"), 2500));
    return true;
  }

  // ── Modos ───────────────────────────────────────────────────
  const MAX_FALHAS_SEGUIDAS = 3;
  const estado = {
    modo: null, // "loop" | "transferir" | "inativar" | "equilibrar" | "rompimento"
    parar: false,
    feitos: 0,
    avisados: 0,
  };

  async function rodarModo(modo, tarefa) {
    if (estado.modo) return;
    Object.assign(estado, { modo, parar: false, feitos: 0, avisados: 0 });
    atualizarPainel();
    try {
      mostrarStatus(await tarefa());
    } catch (e) {
      mostrarStatus("Erro: " + ((e && e.message) || e));
    } finally {
      estado.modo = null;
      estado.parar = false;
      // Marca o botão Fluxo até o menu ser aberto para ver como terminou.
      novidade = !menuAberto();
      atualizarPainel();
    }
  }

  // Repete `tratar(item)` em cada cliente da aba (Novos por padrão) até a fila acabar, o limite
  // ou o Parar. Quem já foi tratado nesta rodada e ainda aparece na aba é pulado: a lista demora
  // a atualizar, ou o cliente respondeu depois de encerrado (aí fica para um atendente).
  // `tratar` devolve true (feito) ou o motivo da falha; marca o item em `tratados` quando ele
  // já não deve ser tentado de novo, mesmo que um passo seguinte falhe.
  async function percorrerFila({ aba = "novos", limite, intervalo, feito, rotulo, semMais }, tratar) {
    const contar = () => `${estado.feitos} ${feito}`;
    const tratados = new Set();
    let falhas = 0;
    while (!estado.parar) {
      if (limite && estado.feitos >= limite) return `Limite atingido: ${contar()}.`;
      // Volta para a aba a cada cliente: nunca mexe em outra.
      if (!(await irParaFila(aba))) return `Não achei a aba ${ABAS[aba].nome}.`;
      if (!quantosNaFila(aba)) return `Fila zerada: ${contar()}.`;
      const item = await proximoNaoTratado(tratados);
      if (estado.parar) break;
      if (!item) return `${semMais} Parado com ${contar()}.`;
      mostrarStatus(`${rotulo} ${nomeDoItem(item)}… (${estado.feitos}${limite ? "/" + limite : ""})`);

      const resultado = (await abrirConversa(item)) ? await tratar(item, tratados) : "A conversa não abriu.";
      if (resultado !== true) {
        fecharDialogos();
        if (++falhas >= MAX_FALHAS_SEGUIDAS) return `Parado após ${falhas} falhas seguidas: ${resultado}`;
        mostrarStatus(resultado);
        await esperar(1000);
        continue;
      }
      falhas = 0;
      estado.feitos++;
      atualizarPainel();
      if (intervalo) await esperar(intervalo);
    }
    return `Parado: ${contar()}.`;
  }

  // Atender fila e Rompimento: inicia, manda `mensagem` e, se `concluir`, encerra na hora.
  function atenderComMensagem(mensagem, concluir) {
    return async (item, tratados) => {
      const iniciou = await iniciarAtendimento();
      if (iniciou !== true) return iniciou;
      // Iniciado, o cliente sai de Novos: não tenta de novo mesmo se o envio falhar.
      marcarTratado(tratados, item);
      const nome = nomeDoItem(item);
      if (!(await enviarMensagem(mensagem))) return `Não consegui enviar a mensagem a ${nome}.`;
      if (concluir && !(await concluirAtendimento())) return `Mensagem enviada a ${nome}, mas não achei o botão Concluir.`;
      return true;
    };
  }

  function loopSaudacao(cfg, limite) {
    if (!cfg.saudacao.trim()) return "Escreva a saudação em Ajustes antes.";
    return percorrerFila(
      { limite, intervalo: cfg.intervaloSegundos * 1000, feito: "atendido(s)", rotulo: "Atendendo", semMais: "Só sobrou em Novos quem já foi atendido." },
      atenderComMensagem(cfg.saudacao, false));
  }

  // Emergência: cada cliente de Novos é iniciado, recebe a mensagem de rompimento e (se ligado) é concluído.
  // Sem concluir, o cliente fica em Meus e o Encerrar inativos encerra quem não responder.
  function rompimentoFila(cfg, limite) {
    if (!cfg.rompimento.trim()) return "Escreva a mensagem de rompimento em Ajustes antes.";
    return percorrerFila(
      { limite, intervalo: cfg.intervaloSegundos * 1000, feito: cfg.rompimentoEncerrar ? "encerrado(s)" : "avisado(s)",
        rotulo: "Rompimento:", semMais: "Só sobrou em Novos quem já recebeu o aviso." },
      atenderComMensagem(cfg.rompimento, cfg.rompimentoEncerrar));
  }

  // Para onde o Transferir fila manda, conforme os Ajustes.
  const destinoDaTransferencia = (cfg) => cfg.transferirPara === "usuario"
    ? { tipo: "usuario", nome: cfg.usuarioDestino }
    : { tipo: "equipe", nome: cfg.departamento };

  // Pega cada cliente da aba escolhida em Ajustes (Novos ou Outros) e manda para a equipe ou
  // o usuário de lá. Quem vai para outro atendente continua aparecendo em Outros: o conjunto
  // de tratados evita transferir de novo e a rodada termina quando só sobram esses.
  function transferirFila(cfg, limite) {
    const destino = destinoDaTransferencia(cfg);
    if (!destino.nome) return "Escreva o usuário que vai receber as conversas em Ajustes antes.";
    const aba = cfg.transferirDe;
    return percorrerFila(
      { aba, limite, intervalo: cfg.intervaloSegundos * 1000, feito: "transferido(s)", rotulo: "Transferindo",
        semMais: `Só sobrou em ${ABAS[aba].nome} quem já foi transferido.` },
      async (item, tratados) => {
        const resultado = await transferirConversaAberta(destino);
        if (resultado === true) marcarTratado(tratados, item);
        return resultado;
      });
  }

  // Próxima conversa de Meus ainda não verificada, de baixo (mais antiga) para cima.
  // Só as não lidas são descartadas pela lista: o resto precisa ser aberto para ler a última mensagem.
  function proximoCandidato(vistos) {
    const itens = itensDaLista();
    for (let i = itens.length - 1; i >= 0; i--) {
      const item = itens[i];
      // Sem o tempo na chave: o "há X minutos" muda durante a varredura e faria rever a mesma conversa.
      const chave = `${nomeDoItem(item)}|${textoDe(previaDoItem(item)).slice(0, 60)}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      if (item.querySelector(".bg-red-600")) return { naoLida: true };
      return { item, chave, nome: nomeDoItem(item) };
    }
    return null;
  }

  function explicarNenhum(c) {
    if (!c.total) return "A lista de Meus está vazia (ou não carregou).";
    const partes = [];
    if (c.aguardando) partes.push(`${c.aguardando} ainda no prazo`);
    if (c.respondeu) partes.push(`${c.respondeu} em que o cliente falou por último`);
    if (c.naoLidas) partes.push(`${c.naoLidas} com mensagem não lida`);
    if (c.outros) partes.push(`${c.outros} que não consegui ler`);
    return `${c.total} conversa(s) em Meus: ${partes.join(", ") || "nenhuma para encerrar"}.`;
  }

  async function inativarConversa(cand, inat) {
    if (!(await abrirConversa(cand.item))) return "nao_abriu";
    if (ultimaMensagemEhMinha() !== true) return "respondeu";
    if (estado.parar) return "parado";
    const minutos = minutosDaMensagem(0);
    if (minutos == null) return "sem_horario";

    const acao = decidirInativacao({
      ultima: textoDe(ultimaMensagem()),
      aviso: inat.aviso,
      final: inat.final,
      minutos,
      // Se a última for o aviso, a de antes dele diz desde quando a conversa está parada.
      minutosParado: minutosDaMensagem(1),
      minutosAviso: inat.minutosAviso,
      minutosEncerrar: inat.minutosEncerrar,
    });

    if (acao === "aguardar") return "aguardando";
    if (acao === "avisar") {
      if (!(await enviarMensagem(inat.aviso))) return "erro_envio";
      return "avisado";
    }
    if (acao === "finalizar" && inat.final.trim()) {
      if (!(await enviarMensagem(inat.final))) return "erro_envio";
    }
    if (!(await concluirAtendimento())) return "erro_concluir";
    return "inativado";
  }

  const MSG_INATIVAR = {
    respondeu: "Pulado (cliente respondeu)",
    aguardando: "Ainda no prazo",
    nao_abriu: "Não consegui abrir",
    sem_horario: "Não li o horário da última mensagem",
    erro_envio: "Falha ao enviar",
  };

  async function inativarSemResposta(cfg) {
    const inat = { ...cfg.inativar };
    if (inat.modo === "direto") inat.aviso = "";
    const intervalo = cfg.intervaloSegundos * 1000;
    const resumo = () => `${estado.avisados} avisado(s), ${estado.feitos} inativado(s)`;
    const vistos = new Set();
    const contagem = { total: 0, aguardando: 0, respondeu: 0, naoLidas: 0, outros: 0 };
    let varredurasVazias = 0;

    while (!estado.parar) {
      // Confere a aba a cada passo: nunca mexe em Novos. A lista não é rolada nem o
      // "Ver mais" clicado: vale o que já está carregado.
      if (!(await irParaMeus())) return "Não achei a aba Meus.";

      const cand = proximoCandidato(vistos);
      if (!cand) {
        // Lista vazia logo depois de trocar de aba pode ser só o Papervines carregando.
        if (!varredurasVazias++ && !itensDaLista().length && !listaVazia() &&
          (await esperarAte(() => itensDaLista().length || listaVazia(), 3000)) && itensDaLista().length) continue;
        console.log("[Fluxo PV] encerrar inativos — fim da varredura", contagem);
        return estado.feitos || estado.avisados
          ? `Varredura concluída: ${resumo()}.`
          : `Ninguém para encerrar. ${explicarNenhum(contagem)}`;
      }
      varredurasVazias = 0;
      contagem.total++;
      if (cand.naoLida) {
        contagem.naoLidas++;
        continue;
      }
      mostrarStatus(`Verificando ${cand.nome}…`);

      const r = await inativarConversa(cand, inat);
      if (r === "parado") break;
      if (r === "aguardando") contagem.aguardando++;
      else if (r === "respondeu") contagem.respondeu++;
      else if (r !== "inativado" && r !== "avisado") contagem.outros++;
      if (r === "erro_concluir") return `Mensagem enviada a ${cand.nome}, mas não achei o botão Concluir. Parado.`;
      if (r === "inativado" || r === "avisado") {
        if (r === "inativado") estado.feitos++;
        else estado.avisados++;
        atualizarPainel();
        mostrarStatus(`${r === "inativado" ? "Inativado" : "Avisado"}: ${cand.nome} · ${resumo()}`);
        if (intervalo) await esperar(intervalo);
      } else {
        mostrarStatus(`${MSG_INATIVAR[r] || r}: ${cand.nome}`);
      }
    }
    return `Parado: ${resumo()}.`;
  }

  // ── Equilibrar fila ─────────────────────────────────────────
  // Os "novos" de cada um (direcionados a alguém, ainda não iniciados) não aparecem nas abas do
  // chat: são os "Pendente" de Relatórios › Atendimentos, aberto num iframe escondido na mesma página.
  const CHAVE_FILTRO_RELATORIO = "filter-reports-sessions";
  const CHAVE_PARTICIPANTES = "fluxoPvEquilibrio";
  const SITUACAO = { PENDING: "Pendente", IN_PROGRESS: "Em andamento" };

  function abrirEscondido(caminho) {
    const iframe = criar("iframe", { src: caminho, tabIndex: -1, "aria-hidden": "true" });
    iframe.style.cssText = "position:fixed;left:-10000px;top:0;width:1400px;height:900px;border:0;opacity:0;pointer-events:none";
    document.body.appendChild(iframe);
    return iframe;
  }

  // Abre o relatório só com essas situações. O filtro dele fica no localStorage: é trocado para
  // o iframe carregar e devolvido em seguida, para o relatório do usuário não mudar.
  async function abrirRelatorio(situacoes) {
    const filtroDoUsuario = localStorage.getItem(CHAVE_FILTRO_RELATORIO);
    const devolverFiltro = () => {
      if (filtroDoUsuario == null) localStorage.removeItem(CHAVE_FILTRO_RELATORIO);
      else localStorage.setItem(CHAVE_FILTRO_RELATORIO, filtroDoUsuario);
    };
    const depoisDe = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    depoisDe.setUTCHours(0, 0, 0, 0);
    localStorage.setItem(CHAVE_FILTRO_RELATORIO, JSON.stringify({
      options: ["createdAt", "statuses"], createdAt: { after: depoisDe.toISOString() }, createdAtIsDefault: true, statuses: situacoes,
    }));
    const iframe = abrirEscondido("/reports/sessions");

    const doc = () => iframe.contentDocument;
    const nomes = situacoes.map((s) => SITUACAO[s]);
    const linhas = () => $$("a.grid.grid-cols-7", doc());
    const protocoloDe = (linha) => textoDe(linha.children[0]?.children[0]);
    const botao = (rotulo) => $(`button[aria-label="${rotulo}"]`, doc());

    // Colunas: Protocolo + situação | Contato | Usuário + equipe | Origem | Início...
    const lerLinha = (linha) => {
      const dono = [...(linha.children[2]?.children || [])].map(textoDe);
      const situacao = textoDe(linha.children[0]?.children[1]);
      return {
        protocolo: protocoloDe(linha),
        pendente: situacao === SITUACAO.PENDING,
        situacao,
        contato: textoDe(linha.children[1]?.children[1]?.querySelector(".font-medium")),
        usuario: dono.length > 1 ? dono[0] : "",
        equipe: dono.length > 1 ? dono[1] : dono[0] || "",
      };
    };
    // Clicar na linha põe o id da conversa no endereço do relatório. Se o endereço não mudou,
    // o id seria o da linha anterior: fica sem id, e a conversa sai da conta de transferir.
    const idNoEndereco = () => (iframe.contentWindow.location.pathname.match(/\/details\/([0-9a-f-]{36})/i) || [])[1] || "";
    const idDaLinha = async (linha) => {
      const antes = idNoEndereco();
      linha.click();
      return (await esperarAte(() => idNoEndereco() !== antes && idNoEndereco(), 1000, 30)) || "";
    };

    async function irParaPagina(rotulo) {
      const b = botao(rotulo);
      if (!b || b.disabled) return false;
      const antes = protocoloDe(linhas()[0]);
      b.click();
      return !!(await esperarAte(() => linhas().length && protocoloDe(linhas()[0]) !== antes, 10000));
    }

    // Do mais novo para o mais antigo, como o relatório mostra. `comId` diz de quais pegar o id.
    // O Parar interrompe a leitura, a não ser com `ateOFim`.
    async function lerTudo(comId = () => false, ateOFim = false) {
      const parou = () => estado.parar && !ateOFim;
      while (await irParaPagina("Anterior"));
      const porProtocolo = new Map(); // um atendimento novo durante a leitura empurra linhas para a página seguinte
      do {
        for (const linha of linhas()) {
          const a = lerLinha(linha);
          if (porProtocolo.has(a.protocolo)) continue;
          porProtocolo.set(a.protocolo, comId(a) ? { ...a, id: await idDaLinha(linha) } : a);
        }
        if (!ateOFim) mostrarStatus(`Lendo os atendimentos… ${porProtocolo.size}`);
      } while (!parou() && (await irParaPagina("Próxima")));
      // Uma página que não chegou a carregar deixaria a conta errada.
      if (!parou() && botao("Próxima") && !botao("Próxima").disabled) throw new Error("o relatório não terminou de carregar");
      return [...porProtocolo.values()];
    }

    // Busca de novo no servidor: a resposta aparece nos tempos de rede do iframe.
    async function atualizar() {
      while (await irParaPagina("Anterior"));
      const rede = iframe.contentWindow.performance;
      rede.clearResourceTimings();
      if (!clicar(clicavel($('[data-cy="button-refresh"]', doc())))) return false;
      const chegou = await esperarAte(() => rede.getEntriesByType("resource").some((r) => /\/session\/filter/.test(r.name)), 10000);
      await esperar(300); // o Angular ainda desenha as linhas depois da resposta
      return !!chegou;
    }

    try {
      // Só vale quando as linhas já são das situações pedidas (e não as do filtro anterior).
      const carregou = await esperarAte(() => {
        const l = doc() ? linhas() : [];
        return l.length && l.every((x) => nomes.includes(lerLinha(x).situacao));
      }, 30000, 200);
      if (!carregou) throw new Error("não consegui ler Relatórios › Atendimentos (ou não há nenhum atendimento aberto)");
    } catch (e) {
      iframe.remove();
      throw e;
    } finally {
      devolverFiltro();
    }
    return { lerTudo, atualizar, fechar: () => iframe.remove() };
  }

  // Abre uma conversa pelo id sem recarregar a página. O endereço muda na hora, mas as mensagens
  // demoram: só confia quando elas trocam E o cabeçalho é do contato esperado.
  async function abrirConversaPorId(id, contato) {
    const noCabecalho = () => semAcento(nomeDaConversa()) === semAcento(contato);
    if (idDaConversa() === id && ultimaMensagem() && noCabecalho()) return true;
    const ultimaAntes = ultimaMensagem();
    history.pushState(null, "", `/chat2/sessions/${id}`);
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    return !!(await esperarAte(() => {
      const ultima = ultimaMensagem();
      return idDaConversa() === id && !!ultima && ultima !== ultimaAntes && noCabecalho();
    }, 20000));
  }

  const fecharTransferir = async () => {
    clicar(clicavel($('[data-cy="button-transfer-close"]')));
    await esperarAte(() => !$('[data-cy="button-transfer-tab-agent"]'), 2000);
  };

  // Membros da equipe, de Ajustes › Equipes (só leitura): [{ nome, online, admin, naOrdem }].
  // naOrdem = está na ordem de distribuição (os supervisores não estão, e nunca recebem sozinhos).
  // O cargo não aparece lá: vem de Ajustes › Usuários. Quem é só de outra equipe nem entra na lista.
  // Com `soPresenca`, só nome e online (mais rápido).
  async function lerEquipe(nomeDaEquipe, soPresenca = false) {
    const iframe = abrirEscondido("/settings/core/departments");
    const doc = () => iframe.contentDocument;
    const linhas = () => (doc() ? $$("a.cursor-pointer", doc()) : []);
    const folhas = (el) => $$("*", el).filter((e) => !e.children.length).map(textoDe).filter(Boolean);
    try {
      // Cada equipe é uma linha com o nome seguido de "21 usuários".
      const equipe = await esperarAte(() => {
        for (const linha of linhas()) {
          const textos = folhas(linha);
          const i = textos.findIndex((t) => /^\d+ usuários?$/.test(t));
          if (i > 0 && semAcento(textos[i - 1]) === semAcento(nomeDaEquipe)) return { linha, nome: textos[i - 1], total: parseInt(textos[i], 10) };
        }
        return null;
      }, 20000);
      if (!equipe) throw new Error(`não achei a equipe "${nomeDaEquipe}" em Ajustes › Equipes do Papervines`);

      // O clique abre os detalhes ao lado: rótulo ("Nome", "Usuários") e o valor no irmão seguinte.
      const valorDe = (rotulo) => $$("div", doc())
        .find((e) => !e.children.length && textoDe(e) === rotulo && !e.closest("a, button"))?.nextElementSibling;
      equipe.linha.click();
      const membros = await esperarAte(() => {
        if (textoDe(valorDe("Nome")) !== equipe.nome) return null;
        const lista = [...(valorDe("Usuários")?.children || [])]
          .map((m) => ({ nome: textoDe(m.querySelector(".font-medium")), online: !!m.querySelector(".text-green-500") }))
          .filter((m) => m.nome);
        return lista.length === equipe.total && lista;
      }, 10000);
      if (!membros) throw new Error(`não consegui ler quem é da equipe "${equipe.nome}"`);
      if (soPresenca) return membros;

      const verOrdem = $$("*", doc()).find((e) => !e.children.length && textoDe(e) === "Ver ordem");
      if (!verOrdem) throw new Error(`a equipe "${equipe.nome}" está sem Distribuição de atendimentos no Papervines`);
      verOrdem.click();
      const linhasDaOrdem = () => $$("distribution-order .border-b", doc()).map((l) => (textoDe(l).match(/^\d+\s*-\s*(.+)$/) || [])[1]);
      if (!(await esperarAte(() => linhasDaOrdem().length && linhasDaOrdem().every(Boolean), 10000))) {
        throw new Error(`não consegui ler a ordem de distribuição da equipe "${equipe.nome}"`);
      }
      const ordem = new Set(linhasDaOrdem().map(semAcento));
      clicar($("mat-dialog-container button", doc()));
      await esperarAte(() => !$("mat-dialog-container", doc()), 3000);

      const janela = iframe.contentWindow;
      janela.history.pushState(null, "", "/settings/core/agents");
      janela.dispatchEvent(new PopStateEvent("popstate", { state: null }));
      const RE_CARGO = /(Administrador|Atendente)$/;
      const cargos = await esperarAte(() => {
        const m = new Map(linhas().filter((l) => RE_CARGO.test(textoDe(l)))
          .map((l) => [semAcento(textoDe(l.querySelector(".font-medium"))), textoDe(l).match(RE_CARGO)[1]]));
        return membros.every((x) => m.has(semAcento(x.nome))) && m;
      }, 10000);
      if (!cargos) throw new Error("não consegui ler os cargos em Ajustes › Usuários do Papervines");
      return membros.map((m) => ({ ...m, admin: cargos.get(semAcento(m.nome)) === "Administrador", naOrdem: ordem.has(semAcento(m.nome)) }));
    } finally {
      iframe.remove();
    }
  }

  // Resumo do que vai ser feito. Marcar ou desmarcar alguém refaz a sugestão; o + e o − de cada
  // transferência ajustam à mão. atendentes = [{ nome, chave, offline, entra, soVer }]; soVer =
  // offline sem novos para entregar: aparece com os números, mas não participa.
  // equipe = todos os membros, para dizer quem fica indisponível enquanto transfere.
  // Resolve com o plano confirmado ou null (cancelado).
  function confirmarPlano({ atendimentos, atendentes, equipe, cfg }) {
    return new Promise((resolve) => {
      let trocas = [];
      let plano = null;
      let ajustado = false;
      const corpo = criar("div", { class: "fluxo-corpo" });
      const confirmar = criar("button", { type: "button", class: "fluxo-pri" });
      const terminar = (resposta) => {
        document.removeEventListener("keydown", aoTeclar, true);
        raiz.remove();
        if (resposta) {
          const escolhas = Object.fromEntries(atendentes.filter((a) => !a.soVer).map((a) => [a.chave, a.entra]));
          chrome.storage.local.get(CHAVE_PARTICIPANTES)
            .then((r) => chrome.storage.local.set({ [CHAVE_PARTICIPANTES]: { ...r[CHAVE_PARTICIPANTES], ...escolhas } }))
            .catch(() => {});
        }
        resolve(resposta);
      };
      const aoTeclar = (e) => { if (e.key === "Escape") terminar(null); };

      const nomes = (offline) => atendentes.filter((a) => a.entra && a.offline === offline).map((a) => a.nome);
      const sugerir = () => {
        trocas = planejarEquilibrio(atendimentos, nomes(false), cfg.limite, nomes(true)).trocas;
        ajustado = false;
        desenhar();
      };
      const quantos = (de, para) => trocas.find((t) => t.de === de && t.para === para)?.n || 0;
      const mudar = (de, para, quanto) => {
        const troca = trocas.find((t) => t.de === de && t.para === para);
        if (troca) troca.n += quanto;
        else trocas.push({ de, para, n: quanto });
        ajustado = true;
        desenhar();
      };

      const linhaDaTabela = (a, p) => {
        const numeros = (x) => [x.pendentes, x.andamento, x.antes].map((n) => criar("td", { textContent: String(n) }));
        if (a.soVer) return criar("tr", { class: "fora" }, criar("td", { class: "so-ver", textContent: a.nome }), ...numeros(a), criar("td", { textContent: "–" }));
        const caixa = criar("input", { type: "checkbox", checked: a.entra, onchange: (e) => { a.entra = e.target.checked; sugerir(); } });
        const quem = criar("td", {}, criar("label", {}, caixa, criar("span", { textContent: a.nome })));
        // Offline desmarcado continua com os números: a parte dele também é para consulta.
        if (!p && a.offline) return criar("tr", { class: "fora" }, quem, ...numeros(a), criar("td", { textContent: "–" }));
        if (!p) return criar("tr", { class: "fora" }, quem, criar("td", { colSpan: 4, textContent: "fora da conta" }));
        const dif = p.depois - p.antes;
        return criar("tr", {}, quem, ...numeros(p),
          criar("td", { class: dif > 0 ? "recebe" : dif < 0 ? "entrega" : "" },
            criar("b", { textContent: String(p.depois) }), dif ? ` (${dif > 0 ? "+" : "−"}${Math.abs(dif)})` : ""));
      };
      // Quem entrega, com todos que podem receber (mesmo com zero), para dar para mudar o destino.
      const grupoDe = (p, cheio) => criar("div", { class: "fluxo-grupo-troca" },
        criar("p", {}, criar("b", { textContent: `De ${p.nome}` }),
          ` · ${p.livres ? `${p.livres} novo${p.livres > 1 ? "s continuam" : " continua"} com a pessoa` : "não sobra nenhum novo"}`),
        criar("ul", {}, ...nomes(false).filter((n) => n !== p.nome).map((para) => linhaDaTroca(p.nome, para, p.livres, cheio))));
      const linhaDaTroca = (de, para, livres, cheio) => {
        const n = quantos(de, para);
        const par = `${de} → ${para}`;
        const passo = (sinal, quanto, desligado) => criar("button", {
          type: "button", textContent: sinal, disabled: desligado, "data-passo": `${par} ${sinal}`,
          "aria-label": `${quanto > 0 ? "Aumentar" : "Diminuir"}: ${par}`, onclick: () => mudar(de, para, quanto),
        });
        return criar("li", { class: n ? "" : "zerada" }, criar("span", { textContent: `→ ${para}` }),
          criar("div", { class: "fluxo-passos" }, passo("−", -1, !n), criar("b", { textContent: String(n) }), passo("+", 1, !livres || cheio)));
      };

      const desenhar = () => {
        plano = aplicarTrocas(atendimentos, [...nomes(false), ...nomes(true)], trocas);
        const pessoas = new Map(plano.pessoas.map((p) => [p.nome, p]));
        const total = plano.movimentos.length;
        const cheio = !!cfg.limite && total >= cfg.limite;
        const parteDaTabela = (offline) => atendentes.filter((a) => a.offline === offline).map((a) => linhaDaTabela(a, a.entra ? pessoas.get(a.nome) : null));
        const tabela = criar("table", {},
          criar("thead", {}, criar("tr", {}, ...["Atendente", "Novos", "Andamento", "Agora", "Depois"].map((t) => criar("th", { textContent: t })))),
          criar("tbody", {}, ...parteDaTabela(false), ...(atendentes.some((a) => a.offline)
            ? [criar("tr", { class: "secao" }, criar("td", { colSpan: 5, textContent: "Offline com clientes" })), ...parteDaTabela(true)] : [])));
        const entregam = plano.pessoas.filter((p) => p.livres || p.depois < p.antes || trocas.some((t) => t.de === p.nome))
          .filter((p) => nomes(false).some((n) => n !== p.nome));
        const resumo = [
          ...(total ? [] : [criar("p", { class: "fluxo-nota", textContent: !atendentes.some((a) => !a.offline)
            ? "Ninguém da equipe está online para receber."
            : !nomes(false).length ? "Marque pelo menos 1 atendente online para receber."
            : entregam.length ? "Nenhuma transferência marcada. Use o + se quiser mover alguma." : "Nada para mover: ninguém marcado tem novos para passar." })]),
          ...entregam.map((p) => grupoDe(p, cheio)),
        ];

        const naTela = new Set(atendentes.map((a) => semAcento(a.nome)));
        const parados = atendimentos.filter((a) => a.pendente && a.usuario && !naTela.has(semAcento(a.usuario))).length;
        const pausados = total ? prepararRodizio(plano.movimentos, equipe).desligar : [];
        const notas = [
          total ? `Os clientes chegam nos Novos de quem recebe.${pausados.length ? ` Enquanto isso, ${pausados.length > 1 ? "ficam indisponíveis" : "fica indisponível"} em todas as equipes: ${pausados.join(", ")}. No fim, tudo volta como estava.` : ""}` : "",
          total ? "Deixe esta aba aberta e na frente até terminar." : "",
          cfg.limite ? `No máximo ${cfg.limite} por vez, como está em Ajustes.` : "",
          parados ? `${parados} novo${parados > 1 ? "s estão" : " está"} com administradores, com quem está fora da ordem de distribuição ou com quem não é da equipe e não ${parados > 1 ? "entram" : "entra"} na conta.` : "",
        ].filter(Boolean);
        const titulo = criar("h3", {}, "O que vai ser transferido",
          ...(ajustado ? [criar("button", { type: "button", class: "fluxo-sugerido", textContent: "Voltar ao sugerido", onclick: sugerir })] : []));

        // Redesenhar não pode perder a rolagem nem o botão que está sendo clicado.
        const rolagem = corpo.scrollTop;
        const passo = document.activeElement?.dataset?.passo;
        corpo.replaceChildren(tabela, titulo, ...resumo, ...notas.map((n) => criar("p", { class: "fluxo-nota", textContent: n })));
        corpo.scrollTop = rolagem;
        if (passo) $$("[data-passo]", corpo).find((b) => b.dataset.passo === passo)?.focus();
        confirmar.textContent = total ? `Transferir ${total}` : "Transferir";
        confirmar.disabled = !total;
      };
      confirmar.addEventListener("click", () => terminar(plano));

      const raiz = criar("div", { id: "fluxo-pv-plano" },
        criar("div", { class: "fluxo-veu", onclick: () => terminar(null) }),
        criar("section", { class: "fluxo-janela", role: "dialog", "aria-modal": "true", "aria-label": "Equilibrar fila" },
          criar("header", {}, criar("strong", { textContent: "Equilibrar fila" }), criar("span", { textContent: cfg.equipeEquilibrio })),
          corpo,
          criar("footer", {},
            criar("button", { type: "button", class: "fluxo-sec", textContent: "Cancelar", onclick: () => terminar(null) }), confirmar)));
      sugerir();
      document.addEventListener("keydown", aoTeclar, true);
      document.body.appendChild(raiz);
    });
  }

  async function equilibrarFila(cfg) {
    const daEquipe = (a) => semAcento(a.equipe) === semAcento(cfg.equipeEquilibrio);
    mostrarStatus("Lendo os atendimentos…");
    const completo = await abrirRelatorio(["PENDING", "IN_PROGRESS"]);
    let atendimentos;
    try {
      atendimentos = (await completo.lerTudo((a) => a.pendente && !!a.usuario && daEquipe(a))).filter(daEquipe);
    } finally {
      completo.fechar();
    }
    if (estado.parar) return "Parado. Nada foi transferido.";

    mostrarStatus("Vendo quem é da equipe e está online…");
    const equipe = await lerEquipe(cfg.equipeEquilibrio);
    const membros = equipe.filter((m) => !m.admin && m.naOrdem).sort((a, b) => a.nome.localeCompare(b.nome));
    if (estado.parar) return "Parado. Nada foi transferido.";
    const online = membros.filter((m) => m.online);
    // Offline com algum cliente, do que tem mais para o que tem menos. Só entrega os novos parados
    // e não recebe nada; quem só tem em andamento aparece para consulta.
    const ausentes = aplicarTrocas(atendimentos, membros.filter((m) => !m.online).map((m) => m.nome), []).pessoas
      .filter((p) => p.antes).sort((a, b) => b.antes - a.antes);

    // Todos começam marcados; vale o que foi desmarcado da última vez.
    let salvos = {};
    try { salvos = (await chrome.storage.local.get(CHAVE_PARTICIPANTES))[CHAVE_PARTICIPANTES] || {}; } catch (_) {}
    mostrarStatus("Confira o resumo na tela.");
    const plano = await confirmarPlano({
      atendimentos, cfg, equipe,
      atendentes: [
        ...online.map(({ nome }) => ({ nome, chave: nome, offline: false, entra: salvos[nome] ?? true })),
        ...ausentes.map((p) => ({
          ...p, chave: `offline:${p.nome}`, offline: true, soVer: !p.livres, entra: !!p.livres && (salvos[`offline:${p.nome}`] ?? true),
        })),
      ],
    });
    if (!plano) return "Cancelado. Nada foi transferido.";
    return executarPlano(plano, cfg, new Set(atendimentos.map((a) => a.protocolo)));
  }

  // ── Equilibrar fila: a transferência ────────────────────────
  // Transferir direto para a pessoa põe o cliente nos Meus dela. Para cair nos Novos quem escolhe é
  // a distribuição da equipe, que só manda para quem está disponível. Então quem não deve receber
  // fica indisponível, cada cliente vai para a equipe de passagem e volta para a equipe (de uma
  // equipe para ela mesma o Papervines não troca o atendente) e, no fim, todos voltam ao normal.
  const CHAVE_DESLIGADOS = "fluxoPvDesligados"; // { nomes, contato, equipe, passagem, em }: o que falta desfazer
  const TRAVA = "fluxo-pv-disponibilidade"; // uma aba por vez; o navegador solta se a aba fechar ou travar
  const VALIDADE_DESLIGADOS_MS = 30 * 60 * 1000;
  let mexendoAqui = false; // esta aba está com a trava

  // Ajustes › Usuários num iframe escondido, para trocar a Disponibilidade de cada um.
  function abrirDisponibilidade() {
    const iframe = abrirEscondido("/settings/core/agents");
    const doc = () => iframe.contentDocument;
    const menu = () => doc() && $('[data-cy="button-presence-menu"]', doc());
    const situacao = () => textoDe(menu());

    // Fecha a ficha anterior antes de abrir a próxima: assim o menu nunca é o de outra pessoa.
    async function abrirFicha(nome) {
      if (menu()) {
        const janela = iframe.contentWindow;
        janela.history.pushState(null, "", "/settings/core/agents");
        janela.dispatchEvent(new PopStateEvent("popstate", { state: null }));
        if (!(await esperarAte(() => !menu(), 5000))) throw new Error("não consegui trocar de atendente em Ajustes › Usuários");
      }
      const itens = () => (doc() ? $$('[data-cy="list-item-agent"]', doc()) : [])
        .filter((l) => semAcento(textoDe(l.querySelector(".font-medium"))) === semAcento(nome));
      await esperarAte(() => itens().length, 20000);
      if (itens().length !== 1) throw new Error(`não achei ${nome} em Ajustes › Usuários`);
      itens()[0].click();
      const abriu = await esperarAte(() => /^(Dis|Indis)ponível$/.test(situacao()) &&
        $$("h4", doc()).some((h) => semAcento(textoDe(h)) === semAcento(nome)), 10000);
      if (!abriu) throw new Error(`não consegui abrir a ficha de ${nome}`);
      await esperar(300); // a situação pode chegar logo depois da ficha
    }

    // true = mudou · false = já estava assim.
    async function definir(nome, disponivel) {
      const alvo = disponivel ? "Disponível" : "Indisponível";
      await abrirFicha(nome);
      if (situacao() === alvo) return false;
      clicar(menu());
      const opcao = await esperarAte(() => $$(".mat-menu-panel button", doc()).find((b) => $$("span", b).some((s) => textoDe(s) === alvo)), 3000);
      if (!clicar(opcao) || !(await esperarAte(() => situacao() === alvo, 10000))) {
        throw new Error(`não consegui deixar ${nome} ${alvo.toLowerCase()}`);
      }
      return true;
    }
    return { definir, fechar: () => iframe.remove() };
  }

  async function gravarDesligados(registro) {
    if (!registro.nomes.length && !registro.contato) return chrome.storage.local.remove(CHAVE_DESLIGADOS);
    registro.em = Date.now();
    return chrome.storage.local.set({ [CHAVE_DESLIGADOS]: registro });
  }

  // Devolve a disponibilidade a quem a extensão desligou. Retorna quem não conseguiu religar.
  // Só mexe no que está anotado depois de conferir: até lá, vale a lista inteira.
  async function religar(registro) {
    const desligados = [...registro.nomes];
    if (!desligados.length) return [];
    for (let tentativa = 0; tentativa < 2 && registro.nomes.length; tentativa++) {
      const painel = abrirDisponibilidade();
      for (const nome of [...registro.nomes]) {
        mostrarStatus(`Deixando ${nome} disponível de novo…`);
        try {
          await painel.definir(nome, true);
          registro.nomes = registro.nomes.filter((n) => n !== nome);
        } catch (e) {
          console.warn("[Fluxo PV]", e);
        }
      }
      painel.fechar();
    }
    // Confere na equipe, com uma leitura nova: só vale quem aparece online mesmo.
    try {
      const online = new Set((await lerEquipe(registro.equipe, true)).filter((m) => m.online).map((m) => semAcento(m.nome)));
      registro.nomes = desligados.filter((n) => !online.has(semAcento(n)));
    } catch (e) {
      console.warn("[Fluxo PV]", e);
    }
    await gravarDesligados(registro).catch(() => {});
    return registro.nomes;
  }

  // O que ficou por desfazer precisa ser visto: aviso na tela, não só no menu.
  function avisarPendencias(registro) {
    const avisos = [
      registro.nomes.length && `Ficou INDISPONÍVEL e não consegui religar: ${registro.nomes.join(", ")}.\nColoque como Disponível em Ajustes › Usuários.`,
      registro.contato && `Confira o cliente ${registro.contato}: pode ter ficado na equipe ${registro.passagem}, sem atendente.\nSe estiver lá, transfira para ${registro.equipe}.`,
    ].filter(Boolean);
    if (avisos.length) window.alert(`Fluxo › Equilibrar fila\n\n${avisos.join("\n\n")}`);
  }

  const comTrava = (opcoes, tarefa) => navigator.locks.request(TRAVA, opcoes, async (trava) => {
    if (!trava) return tarefa(null);
    mexendoAqui = true;
    try { return await tarefa(trava); } finally { mexendoAqui = false; }
  });

  // Uma aba fechou ou travou no meio do Equilibrar fila: termina de desfazer. Pede a trava só
  // depois que o Papervines abriu (com login), e a trava só vem quando nenhuma aba está mexendo.
  async function desfazerSobras() {
    const registro = (await chrome.storage.local.get(CHAVE_DESLIGADOS))[CHAVE_DESLIGADOS];
    if (!registro) return;
    // Depois de muito tempo a pessoa pode já ter ido embora: aí não religa sem perguntar.
    if (registro.nomes.length && Date.now() - registro.em > VALIDADE_DESLIGADOS_MS && !window.confirm(
      `O Equilibrar fila parou no meio em ${new Date(registro.em).toLocaleString("pt-BR")} e deixou indisponível: ${registro.nomes.join(", ")}.\n\nDeixar disponível agora?`)) {
      registro.nomes = [];
    }
    const quantos = registro.nomes.length;
    const sobrou = await religar(registro);
    avisarPendencias(registro);
    if (quantos && !sobrou.length) mostrarStatus("O Equilibrar fila tinha parado no meio: todos estão disponíveis de novo.");
    // O cliente parado já foi avisado; quem não voltou continua anotado para a próxima vez.
    registro.contato = "";
    await gravarDesligados(registro);
  }
  let vigiando = false;
  async function vigiarSobras() {
    if (vigiando || mexendoAqui) return;
    vigiando = true;
    try {
      if (!(await chrome.storage.local.get(CHAVE_DESLIGADOS))[CHAVE_DESLIGADOS]) return;
      await esperarAte(() => document.getElementById(PAINEL_ID), Infinity, 1000);
      await comTrava({}, desfazerSobras);
    } catch (e) {
      console.warn("[Fluxo PV]", e);
    } finally {
      vigiando = false;
    }
  }

  const executarPlano = (plano, cfg, conhecidos) => comTrava({ ifAvailable: true }, async (trava) => {
    if (!trava) return "O Equilibrar fila já está rodando em outra aba. Nada foi transferido.";
    // Alguém ficou desligado de uma vez anterior: resolve isso antes de desligar mais gente.
    await desfazerSobras();
    if ((await chrome.storage.local.get(CHAVE_DESLIGADOS))[CHAVE_DESLIGADOS]) return "Ainda há atendente para religar em Ajustes › Usuários. Nada foi transferido.";
    return transferirPeloRodizio(plano, cfg, conhecidos);
  });

  // conhecidos = protocolos que já estavam na conta do resumo; o que aparecer além deles é cliente
  // que chegou agora, e conta na parte de quem o recebeu.
  async function transferirPeloRodizio({ movimentos }, cfg, conhecidos) {
    const equipe = cfg.equipeEquilibrio;
    const passagem = cfg.equipePassagem;
    const daEquipe = (a) => semAcento(a.equipe) === semAcento(equipe);
    const total = movimentos.length;
    const registro = { nomes: [], contato: "", equipe, passagem, em: 0 };
    const contas = { mudaram: 0, fora: 0, falhas: 0 };
    let painel = null;
    let pendentes = null;
    let faltam = new Map(); // quantos cada um ainda precisa receber
    let restam = total;

    const resumo = () => [`${estado.feitos} de ${total} transferida(s)`,
      contas.mudaram && `${contas.mudaram} já tinha(m) sido iniciada(s) ou mudado de atendente`,
      contas.fora && `${contas.fora} caiu(íram) com quem não estava no plano`,
      contas.falhas && `${contas.falhas} falha(s)`].filter(Boolean).join(", ");
    const alguemFalta = () => [...faltam.values()].some((n) => n > 0);

    // Anota antes de desligar: se a aba fechar no meio, dá para desfazer.
    const desligar = async (nome) => {
      const jaEra = registro.nomes.includes(nome);
      if (!jaEra) registro.nomes.push(nome);
      await gravarDesligados(registro);
      mostrarStatus(`Deixando ${nome} indisponível…`);
      if (!(await painel.definir(nome, false)) && !jaEra) {
        // Já tinha saído por conta própria: não é para religar no fim.
        registro.nomes = registro.nomes.filter((n) => n !== nome);
        await gravarDesligados(registro);
      }
    };
    const emTransito = async (contato) => {
      registro.contato = contato;
      await gravarDesligados(registro);
    };
    const recebeu = async (nome) => {
      const chave = semAcento(nome);
      if (!(faltam.get(chave) > 0)) return false;
      faltam.set(chave, faltam.get(chave) - 1);
      // Completou a parte: sai do rodízio (se ainda houver o que distribuir).
      if (!faltam.get(chave) && restam > 1 && alguemFalta()) await desligar(nome);
      return true;
    };

    // Novos de agora, por protocolo. Lê sempre até o fim, mesmo com Parar: um cliente a caminho
    // não pode ser dado como sumido por causa de uma leitura pela metade.
    const lerNovos = async () => {
      if (!(await pendentes.atualizar())) return null;
      const lista = new Map((await pendentes.lerTudo(undefined, true)).map((a) => [a.protocolo, a]));
      for (const a of lista.values()) {
        if (!daEquipe(a) || !a.usuario || conhecidos.has(a.protocolo)) continue;
        conhecidos.add(a.protocolo);
        await recebeu(a.usuario);
      }
      return lista;
    };
    // Relê até `pronto(atendimento)`; devolve a última leitura ({ lido, a }).
    const acompanhar = async (protocolo, pronto) => {
      let ultima = { lido: false, a: null };
      for (let i = 0; i < 4; i++) {
        const lista = await lerNovos();
        if (lista) {
          ultima = { lido: true, a: lista.get(protocolo) || null };
          if (pronto(ultima.a)) return ultima;
        }
        await esperar(1000);
      }
      return ultima;
    };
    // Sumiu dos Novos: alguém já iniciou? Só vale como iniciado se aparecer em andamento.
    const emAndamento = async (protocolo) => {
      const relatorio = await abrirRelatorio(["PENDING", "IN_PROGRESS"]);
      try {
        return (await relatorio.lerTudo(undefined, true)).find((x) => x.protocolo === protocolo && !x.pendente) || null;
      } finally {
        relatorio.fechar();
      }
    };
    const mandarPara = async (a, nome) => {
      if (!(await abrirConversaPorId(a.id, a.contato))) return `Não consegui abrir a conversa de ${a.contato}.`;
      const r = await transferirConversaAberta({ tipo: "equipe", nome, exato: true });
      if (r !== true) await fecharTransferir();
      return r;
    };

    // Leva um cliente até alguém do plano. Retorna "ok", "mudou", "fora", { erro } (o cliente continua
    // onde estava) ou { parar } (o cliente ficou no meio do caminho: não dá para seguir).
    async function levar(a, de) {
      let dono = de;
      for (let volta = 0; volta < 3; volta++) {
        const lista = await lerNovos();
        if (!lista) return { erro: "Não consegui conferir se a conversa ainda não foi iniciada." };
        const atual = lista.get(a.protocolo);
        if (!atual || !daEquipe(atual) || semAcento(atual.usuario) !== semAcento(dono)) return "mudou";
        if (!alguemFalta()) return "completo";

        await emTransito(a.contato);
        const ida = await mandarPara(a, passagem);
        if (ida !== true) {
          await emTransito("");
          return { erro: ida };
        }
        const saiu = await acompanhar(a.protocolo, (x) => !x || !daEquipe(x));
        if (saiu.a && daEquipe(saiu.a)) {
          await emTransito("");
          return { erro: `O Papervines não passou ${a.contato} para ${passagem}.` };
        }
        // Alguém da equipe de passagem pegou o cliente nesse instante: fica com essa pessoa.
        if (saiu.a ? saiu.a.usuario : saiu.lido && (await emAndamento(a.protocolo))) {
          await emTransito("");
          return "mudou";
        }

        let chegou = null;
        let motivo = "";
        for (let i = 0; i < 3 && !chegou; i++) {
          const vinda = await mandarPara(a, equipe);
          if (vinda !== true) {
            motivo = vinda;
            await esperar(1000);
            continue;
          }
          const x = await acompanhar(a.protocolo, (y) => y && daEquipe(y) && y.usuario);
          const iniciado = x.lido && !x.a ? await emAndamento(a.protocolo) : null;
          if (iniciado || (x.a && daEquipe(x.a))) chegou = { a: iniciado || x.a, iniciado: !!iniciado };
          else motivo = `não apareceu em ${equipe}`;
        }
        if (!chegou) return { parar: `${a.contato} ficou em ${passagem} (${motivo}).` };
        await emTransito("");
        if (!chegou.a.usuario) return { parar: `${a.contato} está em ${equipe}, mas não caiu para ninguém: veja se quem ia receber continua online.` };

        const novoDono = chegou.a.usuario;
        if (daEquipe(chegou.a) && (await recebeu(novoDono))) return "ok";
        if (chegou.iniciado) return "fora"; // fica com quem já começou a atender
        // Caiu com quem não devia (ficou disponível no meio): desliga e manda de novo.
        await desligar(novoDono);
        dono = novoDono;
      }
      return "fora";
    }

    async function percorrer() {
      mostrarStatus("Vendo quem está online agora…");
      let membros = await lerEquipe(equipe, true);
      faltam = prepararRodizio(movimentos, membros).faltam;
      if (!alguemFalta()) return "Ninguém que ia receber está online agora.";
      painel = abrirDisponibilidade();
      for (let volta = 0; ; volta++) {
        const sobrando = membros.filter((m) => m.online && !faltam.has(semAcento(m.nome)));
        if (!sobrando.length) break;
        if (volta === 3) return `Não consegui deixar indisponível: ${sobrando.map((m) => m.nome).join(", ")}.`;
        for (const m of sobrando) {
          if (estado.parar) return "Parado:";
          await desligar(m.nome);
        }
        membros = await lerEquipe(equipe, true); // confere com uma leitura nova
      }

      pendentes = await abrirRelatorio(["PENDING"]);
      let seguidas = 0;
      for (const { atendimento: a, de } of movimentos) {
        if (estado.parar) return "Parado:";
        mostrarStatus(`${a.contato}, que está com ${de} (${estado.feitos + 1}/${total})`);
        const r = await levar(a, de);
        restam--;
        if (r === "completo") return "Chegaram clientes novos e todos já completaram a parte deles:";
        if (r === "mudou") contas.mudaram++;
        else if (r.parar) {
          contas.falhas++;
          return `Parado: ${r.parar}`;
        } else if (r.erro) {
          contas.falhas++;
          if (++seguidas >= MAX_FALHAS_SEGUIDAS) return `Parado após ${seguidas} falhas seguidas (${r.erro})`;
          mostrarStatus(r.erro);
        } else {
          seguidas = 0;
          if (r === "fora") contas.fora++;
          estado.feitos++;
          atualizarPainel();
          if (cfg.intervaloSegundos) await esperar(cfg.intervaloSegundos * 1000);
        }
      }
      return "Fila equilibrada:";
    }

    // Fechar a aba no meio deixaria gente indisponível: o navegador pergunta antes.
    const aoSair = (e) => {
      if (!registro.nomes.length && !registro.contato) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", aoSair);
    let fim;
    try {
      fim = await percorrer();
    } catch (e) {
      fim = `Erro: ${(e && e.message) || e}.`;
    }
    // Daqui em diante roda sempre: terminou, parou ou deu erro.
    painel?.fechar();
    pendentes?.fechar();
    fecharDialogos();
    const desligou = registro.nomes.length;
    const sobrou = await religar(registro);
    window.removeEventListener("beforeunload", aoSair);
    avisarPendencias(registro);
    registro.contato = "";
    await gravarDesligados(registro).catch(() => {});
    return `${fim} ${resumo()}.${sobrou.length ? ` ATENÇÃO: ainda indisponível: ${sobrou.join(", ")}.` : desligou ? " Todos estão disponíveis de novo." : ""}`;
  }

  const MODOS = {
    // noTopo: botão direto no topo (os outros ficam no menu do Fluxo)
    // rotulo: nome · sub: explicação no menu · ativo: no botão Fluxo enquanto roda (só os do menu)
    loop: {
      noTopo: true, rotulo: "Atender fila", sub: "Saudação para cada cliente de Novos", ativo: "Atendendo", icone: "conversa",
      dica: "Pega cada cliente de Novos, inicia e manda a saudação",
      rodar: (cfg) => loopSaudacao(cfg, cfg.limite),
    },
    transferir: {
      noTopo: true, rotulo: "Transferir fila", sub: "Novos ou Outros para a equipe ou o usuário dos Ajustes", ativo: "Transferindo", icone: "seta",
      dica: "Manda cada cliente da aba escolhida em Ajustes (Novos ou Outros) para a equipe ou o usuário de lá",
      // Tirar conversas de Outros mexe no atendimento de colegas: pede confirmação antes.
      confirmar: (cfg) => {
        const destino = destinoDaTransferencia(cfg);
        if (cfg.transferirDe !== "outros" || !destino.nome) return null;
        const para = destino.tipo === "usuario" ? `o usuário "${destino.nome}"` : `a equipe "${destino.nome}"`;
        return `Transferir as conversas da aba Outros para ${para}?` +
          (cfg.limite ? `\n\nNo máximo ${cfg.limite}, como está em Ajustes.` : "\n\nTodas as que estiverem carregadas na lista.");
      },
      rodar: (cfg) => transferirFila(cfg, cfg.limite),
    },
    inativar: {
      noTopo: true, rotulo: "Encerrar inativos", sub: "Meus em que o cliente não respondeu", ativo: "Encerrando", icone: "relogio",
      dica: "Encerra conversas de Meus em que o cliente não respondeu (tempos em Ajustes)",
      rodar: (cfg) => inativarSemResposta(cfg),
    },
    equilibrar: {
      rotulo: "Equilibrar fila", sub: "Passa novos para quem está online com menos", ativo: "Equilibrando", icone: "balanca",
      dica: "Conta os atendimentos de cada atendente online da equipe e mostra quantos novos passar de um para o outro",
      rodar: (cfg) => equilibrarFila(cfg),
    },
    rompimento: {
      rotulo: "Rompimento", sub: "Mensagem de emergência para Novos", ativo: "Rompimento", icone: "alerta", classe: "emergencia",
      dica: "Emergência: manda a mensagem de rompimento a cada cliente de Novos (e encerra, se ligado em Ajustes)",
      // Pede confirmação antes de disparar para a fila toda (sem texto, deixa o modo avisar).
      confirmar: (cfg) => cfg.rompimento.trim()
        ? `Mandar a mensagem de rompimento para todos os clientes de Novos${cfg.rompimentoEncerrar ? " e encerrar cada atendimento" : " (sem encerrar)"}?\n\n"${cfg.rompimento.trim().slice(0, 300)}"`
        : null,
      rodar: (cfg) => rompimentoFila(cfg, cfg.limite),
    },
  };

  // ── Painel ──────────────────────────────────────────────────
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

  const ICONES = {
    conversa: '<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
    seta: '<path d="M4 12h14"/><path d="M13 6l6 6-6 6"/>',
    relogio: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    parar: '<rect x="7" y="7" width="10" height="10" rx="2"/>',
    ajustes: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    fechar: '<path d="M6 6l12 12M18 6L6 18"/>',
    lupa: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    alerta: '<path d="M12 4l9 16H3z"/><path d="M12 10v4"/><path d="M12 17h.01"/>',
    abrir: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
    raio: '<path d="M13 3L5 13h6l-1 8 8-10h-6l1-8z"/>',
    balanca: '<path d="M12 4v16M8 20h8M5 7h14"/><path d="M5 7l-3 7h6zM19 7l-3 7h6z"/>',
    girar: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>',
    abaixo: '<path d="M7 10l5 5 5-5"/>',
  };

  // Desenhos fixos (nenhum texto vindo da página entra aqui).
  function icone(nome) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("fluxo-icone");
    svg.innerHTML = ICONES[nome];
    return svg;
  }

  // No topo fica só o botão "Fluxo"; as opções abrem num menu logo abaixo dele.
  // O menu vive no <body> com posição fixa, para o cabeçalho do Papervines não cortá-lo.
  const MENU_ID = "fluxo-pv-menu";
  let ultimoStatus = "";
  let novidade = false; // um modo terminou e o menu ainda não foi aberto para ver o resultado

  function mostrarStatus(msg) {
    ultimoStatus = msg || "";
    const el = $(`#${MENU_ID} .fluxo-status`);
    if (el) trocarTexto(el, ultimoStatus || "Nada rodou ainda.");
    const gatilho = $(`#${PAINEL_ID} .fluxo-gatilho`);
    if (gatilho) gatilho.title = ultimoStatus || "Fluxo";
    console.log("[Fluxo PV]", msg);
  }

  // Só mexe no DOM quando algo mudou: cada mudança dispara o MutationObserver.
  function trocarTexto(el, texto) {
    if (el.textContent !== texto) el.textContent = texto;
  }

  const menuAberto = () => document.getElementById(MENU_ID)?.hidden === false;

  function posicionarMenu() {
    const menu = document.getElementById(MENU_ID);
    const gatilho = $(`#${PAINEL_ID} .fluxo-gatilho`);
    if (!menu || !gatilho) return;
    const r = gatilho.getBoundingClientRect();
    menu.style.top = `${Math.round(r.bottom + 8)}px`;
    // Alinhado pela direita do botão, sem encostar na borda da tela.
    menu.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
  }

  function abrirMenu(abrir) {
    const menu = garantirMenu();
    menu.hidden = !abrir;
    if (abrir) {
      novidade = false;
      posicionarMenu();
    }
    atualizarPainel();
  }

  // Botão de um modo, no topo ou no menu: rodando, vira "Parar" com o contador.
  function atualizarBotaoModo(btn, modo, def) {
    const ativo = estado.modo === modo;
    trocarTexto(btn.querySelector(".fluxo-rotulo"), ativo ? (estado.parar ? "Parando…" : "Parar") : def.rotulo);
    trocarTexto(btn.querySelector(".fluxo-contador"), ativo ? String(estado.feitos) : "");
    const nomeIcone = ativo ? "parar" : def.icone;
    if (btn.dataset.icone !== nomeIcone) {
      btn.dataset.icone = nomeIcone;
      btn.querySelector(".fluxo-icone").replaceWith(icone(nomeIcone));
    }
    btn.classList.toggle("rodando", ativo);
    btn.disabled = !!estado.modo && !ativo;
  }

  function atualizarPainel() {
    const painel = document.getElementById(PAINEL_ID);
    const menu = document.getElementById(MENU_ID);
    for (const [modo, def] of Object.entries(MODOS)) {
      const btn = (def.noTopo ? painel : menu)?.querySelector(`[data-modo="${modo}"]`);
      if (btn) atualizarBotaoModo(btn, modo, def);
    }
    const gatilho = painel?.querySelector(".fluxo-gatilho");
    if (gatilho) {
      // O botão Fluxo só mostra o andamento dos modos que ficam dentro do menu.
      const def = estado.modo && !MODOS[estado.modo].noTopo ? MODOS[estado.modo] : null;
      trocarTexto(gatilho.querySelector(".fluxo-rotulo"), def ? (estado.parar ? "Parando…" : def.ativo) : "Fluxo");
      trocarTexto(gatilho.querySelector(".fluxo-contador"), def ? String(estado.feitos) : "");
      gatilho.classList.toggle("rodando", !!def);
      gatilho.classList.toggle("emergencia", !!def && def.classe === "emergencia");
      gatilho.classList.toggle("novidade", !estado.modo && novidade);
      gatilho.setAttribute("aria-expanded", String(menuAberto()));
    }
    if (menu && !menu.hidden) posicionarMenu();
  }

  // Clique num modo: se ele está rodando, pede para parar; senão confirma (se for o caso) e roda.
  async function aoClicarModo(modo, def) {
    if (estado.modo === modo) {
      estado.parar = true;
      atualizarPainel();
      return;
    }
    abrirMenu(false);
    const cfg = await lerConfig();
    const pergunta = def.confirmar && def.confirmar(cfg);
    if (pergunta && !window.confirm(pergunta)) return;
    rodarModo(modo, () => def.rodar(cfg));
  }

  function itemDoMenu(props, nomeIcone, rotulo, sub) {
    return criar("button", { type: "button", role: "menuitem", ...props },
      icone(nomeIcone),
      criar("span", { class: "fluxo-textos" }, criar("span", { class: "fluxo-rotulo", textContent: rotulo }), criar("small", { textContent: sub })),
      criar("span", { class: "fluxo-contador" }));
  }

  // Recarrega a extensão com os arquivos novos da pasta e depois esta aba (background.js).
  async function atualizarExtensao() {
    const perde = [
      estado.modo && `"${MODOS[estado.modo].rotulo}" está rodando e vai parar no meio.`,
      caixaDeTexto()?.value.trim() && "O texto digitado na conversa vai se perder.",
    ].filter(Boolean);
    if (perde.length && !window.confirm(`${perde.join("\n")}\n\nAtualizar mesmo assim?`)) return;
    mostrarStatus("Atualizando a extensão…");
    try {
      await chrome.runtime.sendMessage({ atualizar: true });
    } catch (_) {
      // Já foi recarregada por fora (chrome://extensions): falta só a aba.
      location.reload();
    }
  }

  // Menu do Fluxo: andamento/resultado do último modo, Equilibrar fila, Rompimento, Ajustes e Atualizar.
  function garantirMenu() {
    let menu = document.getElementById(MENU_ID);
    if (menu) return menu;
    const doMenu = Object.entries(MODOS).filter(([, d]) => !d.noTopo).map(([modo, def]) => itemDoMenu({
      class: def.classe ? `fluxo-item ${def.classe}` : "fluxo-item",
      title: def.dica,
      "data-modo": modo,
      "data-icone": def.icone,
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); aoClicarModo(modo, def); },
    }, def.icone, def.rotulo, def.sub));
    menu = criar("div", { id: MENU_ID, role: "menu", "aria-label": "Fluxo", hidden: true },
      criar("div", { class: "fluxo-status-rotulo", textContent: "Andamento" }),
      criar("div", { class: "fluxo-status", textContent: ultimoStatus || "Nada rodou ainda." }),
      ...doMenu,
      criar("hr"),
      itemDoMenu({
        class: "fluxo-item",
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); abrirMenu(false); abrirAjustes(); },
      }, "ajustes", "Ajustes", "Mensagens, tempos e quantidade"),
      itemDoMenu({
        class: "fluxo-item",
        title: "Recarrega a extensão e esta aba, sem precisar do ↻ em chrome://extensions",
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); abrirMenu(false); atualizarExtensao(); },
      }, "girar", "Atualizar", `Versão ${VERSAO}`));
    document.body.appendChild(menu);
    atualizarPainel();
    return menu;
  }

  // Fecha clicando fora, com Esc ou quando a janela muda de tamanho.
  document.addEventListener("mousedown", (e) => {
    if (menuAberto() && !e.target.closest(`#${MENU_ID}, #${PAINEL_ID} .fluxo-gatilho`)) abrirMenu(false);
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menuAberto()) abrirMenu(false); });
  window.addEventListener("resize", () => { if (menuAberto()) abrirMenu(false); });

  // Topo: os modos do dia a dia direto na tela e, ao lado, o botão Fluxo que abre o menu.
  function montarPainel() {
    const botoes = Object.entries(MODOS).filter(([, d]) => d.noTopo).map(([modo, def]) =>
      criar("button", {
        type: "button", class: "fluxo-modo", title: def.dica, "data-modo": modo, "data-icone": def.icone,
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); aoClicarModo(modo, def); },
      }, icone(def.icone), criar("span", { class: "fluxo-rotulo", textContent: def.rotulo }), criar("span", { class: "fluxo-contador" })));
    const gatilho = criar("button", {
      type: "button", class: "fluxo-gatilho", title: "Fluxo", "aria-haspopup": "menu", "aria-expanded": "false",
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); abrirMenu(!menuAberto()); },
    }, icone("raio"), criar("span", { class: "fluxo-rotulo", textContent: "Fluxo" }), criar("span", { class: "fluxo-contador" }), icone("abaixo"));
    return criar("div", { id: PAINEL_ID },
      criar("div", { class: "fluxo-grupo", role: "group", "aria-label": "Fluxo" }, ...botoes), gatilho);
  }

  // O painel fica à esquerda dos ícones do topo (sino, perfil).
  function ondeColocar() {
    for (const sel of ["user", "notifications", "app-phone-number"]) {
      const el = $(sel);
      if (el && el.parentElement) return el.parentElement;
    }
    return null;
  }

  function garantirPainel() {
    const painel = document.getElementById(PAINEL_ID) || montarPainel();
    const destino = ondeColocar();
    if (destino) {
      if (destino.firstElementChild !== painel) destino.insertBefore(painel, destino.firstChild);
      painel.classList.remove("solto");
    } else if (!painel.isConnected) {
      document.body.appendChild(painel);
      painel.classList.add("solto");
    }
    atualizarPainel();
  }

  // ── Botões do contato: buscar no SGP pelo CPF (ou Id Contrato) e abrir o Link Contrato ──
  // Os campos de "Dados do contato" ficam na página mesmo com o painel fechado.
  // Cada um é um <custom-field-item>: rótulo em p.font-medium.text-secondary e o valor logo abaixo.
  const CONTATO_ID = "fluxo-pv-contato";

  function campoDoContato(nome) {
    const alvo = nome.toLowerCase();
    for (const rotulo of $$("custom-field-item p.font-medium.text-secondary")) {
      if (textoDe(rotulo).toLowerCase() !== alvo) continue;
      const item = rotulo.closest(".zoom-drag-item") || rotulo.closest("custom-field-item");
      const copia = item.cloneNode(true);
      // Tira a linha do rótulo (nome + "Alterar") e os inputs escondidos: sobra só o valor.
      copia.querySelector("p.font-medium.text-secondary")?.parentElement?.remove();
      copia.querySelectorAll("input").forEach((n) => n.remove());
      const valor = (copia.textContent || "").replace(/\s+/g, " ").trim();
      return valor === "-" ? "" : valor;
    }
    return "";
  }

  function dadosDoContato() {
    const cpf = soDocumento(campoDoContato("CPF/CNPJ"));
    const contrato = lerLinkContrato(campoDoContato("Link Contrato"));
    return {
      busca: cpf ? { tipo: "CPF", valor: cpf } : { tipo: "ID", valor: soNumero(campoDoContato("Id Contrato")) },
      link: contrato.url || "",
      // Link de outro sistema (não Zenix): abre igual, mas o botão avisa com o nome dele.
      outroSistema: contrato.site ? { site: contrato.site, host: contrato.host } : null,
    };
  }

  // O telefone da conversa fica num <app-channel-tag> no cabeçalho.
  function telefoneDoCabecalho() {
    const cabecalho = $("chat-session-header")?.closest(".h-14");
    return (cabecalho && cabecalho.querySelector("app-channel-tag")) || $("app-channel-tag");
  }

  // O valor fica guardado na própria extensão (não vai na URL) e o sgp-busca.js,
  // na guia nova do SGP, preenche o "Consultar Cliente" com ele.
  const SGP_ADMIN = "https://zenix.sgp.tsmx.com.br/admin/";

  async function buscarNoSgp(busca) {
    await chrome.storage.local.set({ fluxoBuscaSgp: { ...busca, em: Date.now() } });
    window.open(SGP_ADMIN, "_blank");
  }

  function montarBotoesContato() {
    const buscar = criar("button", {
      type: "button",
      class: "fluxo-ct-btn",
      "data-acao": "buscar",
      onclick: async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const { busca } = dadosDoContato();
        if (!busca.valor) return;
        try {
          await buscarNoSgp(busca);
          mostrarStatus(`Buscando ${busca.tipo} ${busca.valor} no SGP…`);
        } catch (err) {
          mostrarStatus("Não consegui abrir o SGP: " + ((err && err.message) || err));
        }
      },
    }, icone("lupa"), criar("span", { class: "fluxo-ct-rotulo" }));
    const abrir = criar("button", {
      type: "button",
      class: "fluxo-ct-btn",
      "data-acao": "abrir",
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        const { link } = dadosDoContato();
        if (link) window.open(link, "_blank", "noopener");
      },
    }, icone("abrir"), criar("span", { class: "fluxo-ct-rotulo", textContent: "Contrato" }));
    return criar("div", { id: CONTATO_ID }, buscar, abrir);
  }

  function garantirBotoesContato() {
    const telefone = telefoneDoCabecalho();
    let grupo = document.getElementById(CONTATO_ID);
    if (!telefone) {
      if (grupo) grupo.remove();
      return;
    }
    if (!grupo) grupo = montarBotoesContato();
    if (telefone.previousElementSibling !== grupo) telefone.before(grupo);

    // Rótulos refletem a conversa aberta agora (o clique sempre relê os campos).
    const { busca, link, outroSistema } = dadosDoContato();
    const btnBuscar = grupo.querySelector('[data-acao="buscar"]');
    const btnAbrir = grupo.querySelector('[data-acao="abrir"]');
    trocarTexto(btnBuscar.querySelector(".fluxo-ct-rotulo"), busca.valor ? `${busca.tipo} ${busca.valor}` : "Sem CPF/ID");
    btnBuscar.disabled = !busca.valor;
    const dicaBuscar = busca.valor
      ? `Abrir o SGP e buscar ${busca.tipo === "CPF" ? "pelo CPF/CNPJ" : "pelo Id Contrato (sem CPF/CNPJ)"}`
      : "Sem CPF/CNPJ e sem Id Contrato nos Dados do contato";
    if (btnBuscar.title !== dicaBuscar) btnBuscar.title = dicaBuscar;
    // Link de outro sistema: o botão fica vermelho com o nome dele (e continua abrindo).
    btnAbrir.disabled = !link;
    btnAbrir.classList.toggle("aviso", !!outroSistema);
    trocarTexto(btnAbrir.querySelector(".fluxo-ct-rotulo"), outroSistema ? outroSistema.site.toUpperCase() : "Contrato");
    const nomeIcone = outroSistema ? "alerta" : "abrir";
    if (btnAbrir.dataset.icone !== nomeIcone) {
      btnAbrir.dataset.icone = nomeIcone;
      btnAbrir.querySelector(".fluxo-icone").replaceWith(icone(nomeIcone));
    }
    const dicaAbrir = !link ? "Sem Link Contrato nos Dados do contato"
      : outroSistema ? `Atenção: contrato de outro sistema (${outroSistema.host}), não é o SGP Zenix. Abrir em nova guia: ${link}`
        : `Abrir em nova guia: ${link}`;
    if (btnAbrir.title !== dicaAbrir) btnAbrir.title = dicaAbrir;
  }

  // ── Ajustes (gaveta lateral) ────────────────────────────────
  async function abrirAjustes() {
    if ($("#fluxo-pv-ajustes")) return;
    const cfg = await lerConfig();
    const campo = (rotulo, entrada, ajuda) =>
      criar("label", { class: "fluxo-campo" }, criar("span", { textContent: rotulo }), entrada,
        ...(ajuda ? [criar("small", { textContent: ajuda })] : []));
    // Cada seção tem a cor e o ícone do botão a que se refere (`tom` vira classe no CSS).
    const bloco = ({ titulo, descricao, icone: nomeIcone, tom, selo }, ...campos) =>
      criar("section", { class: `fluxo-bloco tom-${tom}` },
        criar("h3", {}, icone(nomeIcone), criar("span", { textContent: titulo }),
          ...(selo ? [criar("em", { class: "fluxo-selo", textContent: selo })] : [])),
        ...(descricao ? [criar("p", { textContent: descricao })] : []), ...campos);

    const saudacao = criar("textarea", { rows: 6 });
    const departamento = criar("input", { type: "text" });
    const equipeEquilibrio = criar("input", { type: "text" });
    const equipePassagem = criar("input", { type: "text" });
    const rompimento = criar("textarea", { rows: 4, placeholder: "Ex.: Identificamos um rompimento de fibra na sua região…" });
    const rompimentoEncerrar = criar("input", { type: "checkbox" });
    const intervalo = criar("input", { type: "number", min: "0", max: "60", step: "0.5" });
    const limite = criar("input", { type: "number", min: "1", step: "1", placeholder: "Todos" });
    const minutosAviso = criar("input", { type: "number", min: "0", max: "1440" });
    const minutosEncerrar = criar("input", { type: "number", min: "0", max: "1440" });
    const aviso = criar("textarea", { rows: 3 });
    const final = criar("textarea", { rows: 3 });
    const usuarioDestino = criar("input", { type: "text", placeholder: "Ex.: Aquiles" });

    // Escolhas de duas opções lado a lado (cada grupo é um par de rádios).
    const opcao = (grupo, valor, titulo, texto) => criar("label", { class: "fluxo-opcao" },
      criar("input", { type: "radio", name: `fluxo-${grupo}`, value: valor }),
      criar("span", {}, criar("b", { textContent: titulo }), criar("small", { textContent: texto })));
    const escolhido = (caixa, padrao) => caixa.querySelector("input:checked")?.value || padrao;
    const marcar = (caixa, valor) => { for (const r of caixa.querySelectorAll("input")) r.checked = r.value === valor; };

    const modos = criar("div", { class: "fluxo-opcoes" },
      opcao("modo", "2etapas", "Com aviso", "Pergunta se o cliente ainda está aí e só depois encerra"),
      opcao("modo", "direto", "Sem aviso", "Encerra direto quando passa o tempo"));
    const modoEscolhido = () => escolhido(modos, "direto");

    // Transferir fila: de qual aba pegar e para quem mandar.
    const origens = criar("div", { class: "fluxo-opcoes" },
      opcao("origem", "novos", "Novos", "Clientes esperando na fila"),
      opcao("origem", "outros", "Outros", "Conversas com outros atendentes"));
    const destinos = criar("div", { class: "fluxo-opcoes" },
      opcao("destino", "equipe", "Equipe", "Um departamento"),
      opcao("destino", "usuario", "Usuário", "Um atendente"));
    const campoDepartamento = campo("Departamento", departamento, "Basta parte do nome, ex.: Entrada Central");
    const campoUsuario = campo("Usuário que vai receber", usuarioDestino, "Basta parte do nome, como aparece em Transferir › Para um usuário");
    const sincronizarDestino = () => {
      const paraUsuario = escolhido(destinos, "equipe") === "usuario";
      campoDepartamento.hidden = paraUsuario;
      campoUsuario.hidden = !paraUsuario;
    };
    destinos.addEventListener("change", sincronizarDestino);

    // O tempo até encerrar é sempre o total, contado de quando a conversa parou.
    const ajudaEncerrar = criar("small");
    const campoEncerrar = criar("label", { class: "fluxo-campo" },
      criar("span", { textContent: "Minutos sem resposta até encerrar" }), minutosEncerrar, ajudaEncerrar);
    const soComAviso = criar("div", {},
      campo("Minutos sem resposta até o aviso", minutosAviso),
      campo("Mensagem de aviso", aviso));
    const sincronizarModo = () => {
      const comAviso = modoEscolhido() === "2etapas";
      soComAviso.hidden = !comAviso;
      ajudaEncerrar.textContent = comAviso
        ? "Total, contando de antes do aviso. Se já tiver passado disso quando for avisar, encerra direto sem aviso."
        : "";
      ajudaEncerrar.hidden = !comAviso;
    };
    modos.addEventListener("change", sincronizarModo);

    // Põe uma config no formulário (a salva ao abrir, ou a padrão no "Restaurar padrão").
    const preencher = (c) => {
      saudacao.value = c.saudacao;
      departamento.value = c.departamento;
      equipeEquilibrio.value = c.equipeEquilibrio;
      equipePassagem.value = c.equipePassagem;
      rompimento.value = c.rompimento;
      rompimentoEncerrar.checked = c.rompimentoEncerrar;
      intervalo.value = String(c.intervaloSegundos);
      limite.value = c.limite ? String(c.limite) : "";
      minutosAviso.value = String(c.inativar.minutosAviso);
      minutosEncerrar.value = String(c.inativar.minutosEncerrar);
      aviso.value = c.inativar.aviso;
      final.value = c.inativar.final;
      usuarioDestino.value = c.usuarioDestino;
      marcar(modos, c.inativar.modo);
      marcar(origens, c.transferirDe);
      marcar(destinos, c.transferirPara);
      sincronizarModo();
      sincronizarDestino();
    };
    // Só preenche: nada muda até clicar em Salvar (Cancelar desfaz).
    const dicaRodape = criar("p", { class: "fluxo-dica", hidden: true,
      textContent: "Valores padrão carregados. Clique em Salvar ajustes para aplicar." });
    const restaurar = () => {
      preencher(mesclarConfig(null));
      dicaRodape.hidden = false;
    };

    const fechar = () => {
      raiz.classList.remove("aberta");
      document.removeEventListener("keydown", aoTeclar, true);
      setTimeout(() => raiz.remove(), 200);
    };
    const aoTeclar = (e) => { if (e.key === "Escape") fechar(); };
    const salvar = async () => {
      const nova = mesclarConfig({
        saudacao: saudacao.value,
        departamento: departamento.value,
        transferirDe: escolhido(origens, "novos"),
        transferirPara: escolhido(destinos, "equipe"),
        usuarioDestino: usuarioDestino.value,
        equipeEquilibrio: equipeEquilibrio.value,
        equipePassagem: equipePassagem.value,
        rompimento: rompimento.value,
        rompimentoEncerrar: rompimentoEncerrar.checked,
        intervaloSegundos: intervalo.value,
        limite: limite.value,
        inativar: {
          modo: modoEscolhido(),
          minutosAviso: minutosAviso.value,
          minutosEncerrar: minutosEncerrar.value,
          aviso: aviso.value,
          final: final.value,
        },
      });
      await chrome.storage.local.set({ [CHAVE_CONFIG]: nova });
      fechar();
      mostrarStatus("Ajustes salvos.");
    };

    const gaveta = criar("aside", { class: "fluxo-gaveta", role: "dialog", "aria-label": "Ajustes do Fluxo" },
      criar("header", {},
        criar("div", {}, criar("strong", { textContent: "Ajustes" }), criar("span", { textContent: "Fluxo · Papervines" })),
        criar("button", { type: "button", class: "fluxo-x", "aria-label": "Fechar", onclick: fechar }, icone("fechar"))),
      criar("div", { class: "fluxo-corpo" },
        bloco({ titulo: "Atender fila", descricao: "Mensagem enviada a cada cliente novo.", icone: "conversa", tom: "atender" },
          campo("Saudação", saudacao)),
        bloco({ titulo: "Transferir fila", descricao: "De qual aba pegar e para quem mandar.", icone: "seta", tom: "transferir" },
          criar("div", { class: "fluxo-campo" }, criar("span", { textContent: "Pegar de" }), origens),
          criar("div", { class: "fluxo-campo" }, criar("span", { textContent: "Mandar para" }), destinos),
          campoDepartamento, campoUsuario),
        bloco({ titulo: "Encerrar inativos", descricao: "Conversas de Meus em que o cliente parou de responder.", icone: "relogio", tom: "inativos" },
          modos, soComAviso, campoEncerrar, campo("Mensagem de encerramento", final, "Deixe vazio para só clicar em Concluir")),
        bloco({ titulo: "Equilibrar fila", descricao: "Divide os novos entre os atendentes online.", icone: "balanca", tom: "equilibrar" },
          campo("Equipe", equipeEquilibrio, "Nome completo, como está em Ajustes › Equipes do Papervines. Só os membros dela aparecem no resumo"),
          campo("Equipe de passagem", equipePassagem, "Cada cliente passa por ela e volta, para o Papervines trocar o atendente. Nome completo; não pode ter distribuição ligada")),
        bloco({ titulo: "Geral", descricao: "Vale para todos os botões.", icone: "ajustes", tom: "geral" },
          campo("Quantos clientes por vez", limite, "Atender fila, Transferir fila, Equilibrar fila e Rompimento. Vazio = a fila toda"),
          campo("Pausa entre um cliente e outro (segundos)", intervalo)),
        // Emergência por último e em vermelho, longe do que se mexe todo dia.
        bloco({ titulo: "Rompimento", selo: "Emergência", descricao: "Cada cliente de Novos recebe esta mensagem.", icone: "alerta", tom: "rompimento" },
          campo("Mensagem de rompimento", rompimento, "Sem texto, o botão Rompimento não roda"),
          criar("label", { class: "fluxo-check" }, rompimentoEncerrar,
            criar("span", {}, criar("b", { textContent: "Encerrar logo depois de enviar" }),
              criar("small", { textContent: "Desligado (padrão), o cliente fica em Meus e o Encerrar inativos encerra quem não responder" }))))),
      dicaRodape,
      criar("footer", {},
        criar("button", { type: "button", class: "fluxo-sec fluxo-restaurar", textContent: "Restaurar padrão", onclick: restaurar }),
        criar("button", { type: "button", class: "fluxo-sec", textContent: "Cancelar", onclick: fechar }),
        criar("button", { type: "button", class: "fluxo-pri", textContent: "Salvar ajustes", onclick: salvar })));
    const raiz = criar("div", { id: "fluxo-pv-ajustes" }, criar("div", { class: "fluxo-veu", onclick: fechar }), gaveta);

    preencher(cfg);
    document.addEventListener("keydown", aoTeclar, true);
    document.body.appendChild(raiz);
    void raiz.offsetWidth; // aplica o estado fechado antes, para a gaveta deslizar
    raiz.classList.add("aberta");
    saudacao.focus();
  }

  // ── Início ──────────────────────────────────────────────────
  // O Papervines é uma SPA: recoloca o painel e os botões do contato quando a tela é redesenhada.
  function garantirTudo() {
    garantirPainel();
    garantirBotoesContato();
  }
  let agendado = null;
  new MutationObserver(() => {
    if (agendado) return;
    agendado = setTimeout(() => {
      agendado = null;
      garantirTudo();
    }, 300);
  }).observe(document.documentElement, { childList: true, subtree: true });
  garantirTudo();

  // Se uma aba fechar no meio do Equilibrar fila, esta (ou a próxima que abrir) religa quem ficou indisponível.
  chrome.storage.onChanged.addListener((mudancas, area) => {
    const m = area === "local" && mudancas[CHAVE_DESLIGADOS];
    // Só quando outra aba começa: reagir a cada anotação repetiria a tentativa sem parar.
    if (m && m.newValue && !m.oldValue) vigiarSobras();
  });
  vigiarSobras();
})();
