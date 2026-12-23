// Fluxo Papervines — regras puras (sem DOM), usadas pelo content script e pelos testes.

(function (raiz) {
  const CONFIG_PADRAO = Object.freeze({
    saudacao: "Olá, tudo bem? Seja muito bem-vindo! ✨\n\n" +
      "Me chamo Aquiles e estarei acompanhando seu atendimento para oferecer todo o suporte necessário.\n\n" +
      "Como posso te ajudar hoje? 💬",
    departamento: "Entrada Central",
    // Transferir fila: de qual aba pegar ("novos" | "outros") e para onde mandar
    // ("equipe" = o departamento acima | "usuario" = o atendente escrito em usuarioDestino).
    transferirDe: "novos",
    transferirPara: "equipe",
    usuarioDestino: "",
    // Equilibrar fila: só mexe nos atendimentos desta equipe.
    equipeEquilibrio: "Suporte Especializado",
    // Por onde cada cliente passa antes de voltar para a equipe (de uma equipe para ela mesma o
    // Papervines não troca o atendente).
    equipePassagem: "Entrada Central",
    // Vazio até o usuário escrever: o botão Rompimento não roda sem texto.
    rompimento: "",
    // false = só manda a mensagem e deixa em Meus (o Encerrar inativos encerra depois).
    rompimentoEncerrar: false,
    intervaloSegundos: 1.5,
    // Quantos clientes Atender fila, Transferir fila e Rompimento processam (0 = a fila toda).
    limite: 0,
    inativar: Object.freeze({
      modo: "direto", // "2etapas" = avisa antes de encerrar | "direto" = encerra sem aviso
      // Tempos contados desde que a conversa parou (a última mensagem antes do aviso).
      minutosAviso: 20, // até mandar o aviso (só no modo com aviso)
      minutosEncerrar: 40, // até encerrar: é o total, com ou sem aviso
      aviso: "Oi! Você ainda está por aí? 😊 Se não tivermos retorno em breve, este atendimento será encerrado.",
      final: "Como não tivemos retorno, vamos encerrar este atendimento. Se precisar, é só chamar de novo por aqui! 😊",
    }),
  });

  const textoOu = (v, padrao) => (typeof v === "string" && v.trim() ? v : padrao);

  function numeroEntre(v, padrao, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return padrao;
    return Math.min(max, Math.max(min, n));
  }

  const minutosValidos = (v, padrao) => Math.round(numeroEntre(v, padrao, 0, 1440));

  // Tempos do Encerrar inativos. Configs salvas antes desta versão tinham minutosEtapa1/2:
  //  sem aviso  minutosEtapa1 era o tempo até encerrar;
  //  com aviso  minutosEtapa1 até o aviso e minutosEtapa2 DEPOIS do aviso, então o total
  //             (que agora é o tempo até encerrar) era a soma dos dois.
  function temposDeInatividade(si, modo) {
    const p = CONFIG_PADRAO.inativar;
    if (si.minutosEncerrar != null || si.minutosEtapa1 == null) {
      return { minutosAviso: minutosValidos(si.minutosAviso, p.minutosAviso), minutosEncerrar: minutosValidos(si.minutosEncerrar, p.minutosEncerrar) };
    }
    const etapa1 = minutosValidos(si.minutosEtapa1, p.minutosAviso);
    if (modo === "direto") return { minutosAviso: p.minutosAviso, minutosEncerrar: etapa1 };
    return { minutosAviso: etapa1, minutosEncerrar: etapa1 + minutosValidos(si.minutosEtapa2, 20) };
  }

  // Junta a config salva com o padrão, corrigindo valores ausentes ou inválidos.
  function mesclarConfig(salva) {
    const s = salva && typeof salva === "object" ? salva : {};
    const si = s.inativar && typeof s.inativar === "object" ? s.inativar : {};
    const p = CONFIG_PADRAO;
    const modo = si.modo === "2etapas" || si.modo === "direto" ? si.modo : p.inativar.modo;
    return {
      saudacao: textoOu(s.saudacao, p.saudacao),
      departamento: textoOu(s.departamento, p.departamento),
      transferirDe: s.transferirDe === "outros" ? "outros" : "novos",
      transferirPara: s.transferirPara === "usuario" ? "usuario" : "equipe",
      usuarioDestino: typeof s.usuarioDestino === "string" ? s.usuarioDestino.trim() : "",
      equipeEquilibrio: textoOu(s.equipeEquilibrio, p.equipeEquilibrio).trim(),
      equipePassagem: textoOu(s.equipePassagem, p.equipePassagem).trim(),
      rompimento: typeof s.rompimento === "string" ? s.rompimento : p.rompimento,
      rompimentoEncerrar: typeof s.rompimentoEncerrar === "boolean" ? s.rompimentoEncerrar : p.rompimentoEncerrar,
      intervaloSegundos: numeroEntre(s.intervaloSegundos, p.intervaloSegundos, 0, 60),
      // Campo vazio no formulário chega como "": vale a fila toda.
      limite: s.limite === "" ? 0 : Math.round(numeroEntre(s.limite, p.limite, 0, 9999)),
      inativar: {
        modo,
        // 0 = sem espera: encerra (ou avisa) toda conversa em que o atendente falou por último.
        ...temposDeInatividade(si, modo),
        aviso: textoOu(si.aviso, p.inativar.aviso),
        // Mensagem final vazia é válida: só clica em Concluir.
        final: typeof si.final === "string" ? si.final : p.inativar.final,
      },
    };
  }

  // "há 30 minutos" -> 30, "há uma hora" -> 60, "ontem"/"há 2 dias" -> Infinity.
  // Texto desconhecido ("agora", "há poucos segundos") conta como 0.
  function minutosDesde(texto) {
    const t = String(texto || "").toLowerCase();
    if (/ontem|anteontem/.test(t)) return Infinity;
    const m = t.match(/h[aá]\s+(um|uma|\d+)\s+(minuto|hora|dia|semana|m[eê]s|ano)/);
    if (!m) return 0;
    const n = m[1] === "um" || m[1] === "uma" ? 1 : parseInt(m[1], 10);
    if (m[2] === "minuto") return n;
    if (m[2] === "hora") return n * 60;
    return Infinity;
  }

  // Minutos desde uma mensagem, pelo horário do rodapé da bolha.
  //  hora        "12:02" (mensagens do atendente) ou "17/11/2026 11:45" (do cliente)
  //  referencia  último "dd/mm/aaaa HH:MM" da conversa antes dela ("" = não tem): dá a data
  //  agora       Date atual
  // Retorna null quando o horário não pôde ser lido.
  function minutosDesdeHorario(hora, referencia, agora) {
    const lerData = (t) => {
      const m = String(t || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/);
      return m ? new Date(+m[3], m[2] - 1, +m[1], +m[4], +m[5]) : null;
    };
    let quando = lerData(hora);
    if (!quando) {
      const m = String(hora || "").match(/^\s*(\d{1,2}):(\d{2})\s*$/);
      if (!m) return null;
      const base = lerData(referencia);
      quando = new Date(base || agora);
      quando.setHours(+m[1], +m[2], 0, 0);
      // Virou o dia depois da referência, ou (sem referência) o horário é de ontem.
      if (base && quando < base) quando.setDate(quando.getDate() + 1);
      if (quando - agora > 60000) quando.setDate(quando.getDate() - 1);
    }
    return Math.max(0, Math.floor((agora - quando) / 60000));
  }

  // Campo "CPF/CNPJ" do contato: só os números, e só se forem um CPF (11) ou CNPJ (14).
  // Texto solto ("não informado", um nome...) vira "" para o botão cair no Id Contrato.
  function soDocumento(texto) {
    const digitos = String(texto || "").replace(/\D/g, "");
    return digitos.length === 11 || digitos.length === 14 ? digitos : "";
  }

  // Campo "Id Contrato": só vale se for número.
  function soNumero(texto) {
    const t = String(texto || "").trim();
    return /^\d+$/.test(t) ? t : "";
  }

  // Campo "Link Contrato". Link de outro sistema que não o SGP Zenix (zenix.sgp...) continua
  // valendo, mas vem com o nome dele (virginia, cknet, blacknet...) para o botão avisar.
  //  { url } = link do Zenix · { url, site, host } = outro sistema · {} = sem link válido
  const PARTES_GENERICAS = new Set(["www", "sgp", "tsmx", "app", "admin", "sistema", "com", "net", "org", "br"]);
  function lerLinkContrato(texto) {
    const t = String(texto || "").trim();
    if (!/^https?:\/\//i.test(t)) return {};
    let host;
    try {
      host = new URL(t).hostname.toLowerCase();
    } catch (_) {
      return {};
    }
    if (/^zenix\.sgp\./.test(host)) return { url: t };
    return { url: t, site: host.split(".").find((p) => !PARTES_GENERICAS.has(p)) || host, host };
  }

  // O Papervines renderiza markdown (some *, _, ~) e quebra linhas em blocos,
  // então a comparação ignora caixa, espaços e esses marcadores.
  function impressao(texto) {
    return String(texto || "").toLowerCase().replace(/[*_~`]/g, "").replace(/\s+/g, "");
  }

  // Decide o que fazer com uma conversa em que o atendente falou por último.
  //  ultima           texto da última mensagem do chat
  //  aviso            mensagem de aviso ("" = modo sem aviso)
  //  final            mensagem de encerramento ("" = só concluir)
  //  minutos          há quantos minutos foi a última mensagem
  //  minutosParado    com o aviso já mandado: há quantos minutos foi a mensagem ANTES dele,
  //                   ou seja, desde quando a conversa parou (null = não deu para ler)
  //  minutosAviso     parada até mandar o aviso
  //  minutosEncerrar  parada até encerrar: é o total, contado de antes do aviso
  // Retorna "avisar" | "finalizar" (manda a final e conclui) | "concluir" | "aguardar".
  function decidirInativacao({ ultima, aviso, final, minutos, minutosParado = null, minutosAviso, minutosEncerrar }) {
    const fpUltima = impressao(ultima);
    const fpAviso = impressao(aviso);
    const fpFinal = impressao(final);

    // A final já foi enviada numa tentativa anterior e o Concluir falhou.
    if (fpFinal && fpUltima.includes(fpFinal)) return "concluir";

    const avisou = !!fpAviso && fpUltima.includes(fpAviso);
    if (!avisou) {
      // Já passou do total (sem aviso, ou o aviso sairia tarde demais): encerra direto.
      if (minutos >= minutosEncerrar) return "finalizar";
      return fpAviso && minutos >= minutosAviso ? "avisar" : "aguardar";
    }
    // Avisado: o total conta de quando a conversa parou, não do aviso.
    const parado = minutosParado == null ? minutos : minutosParado;
    return parado >= minutosEncerrar ? "finalizar" : "aguardar";
  }

  // Nome para comparar: sem acento, caixa nem espaço sobrando.
  function chaveNome(nome) {
    return String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  }

  // Equilibrar fila: primeiro entrega os pendentes de quem está offline a quem tem menos; depois
  // move pendentes de quem tem mais para quem tem menos até a diferença ser de no máximo 1.
  //  atendimentos  [{ id, usuario, pendente, ... }] da equipe, do mais novo para o mais antigo
  //  online        nomes que entram na conta (dão e recebem)
  //  limite        máximo de transferências (0 = sem limite)
  //  offline       nomes que só entregam os pendentes
  // O total de cada um é em andamento + pendentes; só pendente muda de mão.
  // Retorna { pessoas, trocas: [{ de, para, n }], movimentos } (veja aplicarTrocas).
  function planejarEquilibrio(atendimentos, online, limite = 0, offline = []) {
    const { pessoas } = aplicarTrocas(atendimentos, [...online, ...offline], []);
    const recebem = pessoas.slice(0, online.length);
    const ausentes = pessoas.slice(online.length);
    const trocas = [];
    const livres = new Map(pessoas.map((p) => [p, p.livres]));
    const maisCheio = (lista) => lista.filter((p) => livres.get(p)).reduce((m, p) => (!m || p.depois > m.depois ? p : m), null);
    let total = 0;
    while (recebem.length && (!limite || total < limite)) {
      const para = recebem.reduce((m, p) => (p.depois < m.depois ? p : m));
      let de = maisCheio(ausentes);
      if (!de) {
        de = maisCheio(recebem);
        if (!de || de.depois - para.depois <= 1) break;
      }
      const troca = trocas.find((t) => t.de === de.nome && t.para === para.nome);
      if (troca) troca.n++;
      else trocas.push({ de: de.nome, para: para.nome, n: 1 });
      livres.set(de, livres.get(de) - 1);
      de.depois--;
      para.depois++;
      total++;
    }
    return { trocas, ...aplicarTrocas(atendimentos, [...online, ...offline], trocas) };
  }

  // Resultado de um conjunto de trocas (o sugerido ou o ajustado à mão).
  //  pessoas     [{ nome, andamento, pendentes, livres, antes, depois }]; livres = pendentes que
  //              ainda podem ser movidos (sem id não dá para abrir a conversa)
  //  movimentos  [{ atendimento, de, para }], o mais antigo primeiro
  function aplicarTrocas(atendimentos, nomes, trocas) {
    const filas = new Map();
    const pessoas = nomes.map((nome) => {
      const dele = atendimentos.filter((a) => chaveNome(a.usuario) === chaveNome(nome));
      const pendentes = dele.filter((a) => a.pendente);
      filas.set(nome, pendentes.filter((a) => a.id !== ""));
      return { nome, andamento: dele.length - pendentes.length, pendentes: pendentes.length, antes: dele.length, depois: dele.length };
    });
    const porNome = new Map(pessoas.map((p) => [p.nome, p]));
    const movimentos = [];
    for (const { de, para, n } of trocas) {
      for (let k = 0; k < n && filas.get(de).length; k++) {
        movimentos.push({ atendimento: filas.get(de).pop(), de, para });
        porNome.get(de).depois--;
        porNome.get(para).depois++;
      }
    }
    for (const p of pessoas) p.livres = filas.get(p.nome).length;
    movimentos.sort((a, b) => atendimentos.indexOf(b.atendimento) - atendimentos.indexOf(a.atendimento));
    return { pessoas, movimentos };
  }

  // Quem fica disponível para a distribuição da equipe entregar os clientes do plano.
  //  movimentos  [{ para }] · membros  [{ nome, online }] da equipe toda, agora
  // Retorna { faltam: Map(chave do nome → quantos receber), desligar: [nomes online que não recebem] }.
  function prepararRodizio(movimentos, membros) {
    const online = membros.filter((m) => m.online);
    const faltam = new Map();
    for (const { para } of movimentos) {
      const chave = chaveNome(para);
      if (online.some((m) => chaveNome(m.nome) === chave)) faltam.set(chave, (faltam.get(chave) || 0) + 1);
    }
    return { faltam, desligar: online.filter((m) => !faltam.has(chaveNome(m.nome))).map((m) => m.nome) };
  }

  const FluxoCore = {
    CONFIG_PADRAO, mesclarConfig, minutosDesde, minutosDesdeHorario, soDocumento, soNumero, lerLinkContrato, impressao, decidirInativacao,
    chaveNome, planejarEquilibrio, aplicarTrocas, prepararRodizio,
  };

  if (typeof module === "object" && module.exports) module.exports = FluxoCore;
  else raiz.FluxoCore = FluxoCore;
})(globalThis);
