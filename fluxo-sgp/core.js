// Fluxo SGP — regras puras (sem DOM), usadas pelo content script, pelas opções e pelos testes.

(function (raiz) {
  const MSG_LINK_PADRAO =
    "Neste link você encontra todos os dados para pagar a fatura: Pix, código de barras e QR Code, " +
    "além de um botão para abrir a fatura.\n" +
    "*Confira os dados antes de pagar 😉*\n\n" +
    "*Link para pagamento:*\n{link}";

  // Igual ao OFF LOSI/LOBI, mas com o tipo de ocorrência Rompimento.
  const ATALHO_ROMPIMENTO = { nome: "Rompimento", cor: "#1D9E75", mensagem: "OFF LOSI/LOBI\n\n{numero}", tipo: "rompimento" };

  // Atalhos de exemplo (podem ser editadas ou apagadas nas Opções).
  const ATALHOS_PADRAO = [
    { nome: "OFF LOSI/LOBI", cor: "#1D9E75", mensagem: "OFF LOSI/LOBI\n\n{numero}", tipo: "reparo offline" },
    ATALHO_ROMPIMENTO,
    { nome: "OFF FTTx com potência", cor: "#1D9E75", mensagem: "OFF COM POTÊNCIA FTTx (feito procedimentos porém sem sucesso)\n\n{numero}", tipo: "reparo offline" },
    { nome: "Offline Dying-gasp", cor: "#1D9E75", mensagem: "OFFLINE Dying-gasp\n\n{numero}", tipo: "reparo offline" },
    { nome: "Sinal atenuado", cor: "#1D9E75", mensagem: "Sinal atenuado {rand:-31.99:-27.00} FTTx\n\n{numero}", tipo: "reparo offline" },
    // "comprovante" casa com "Financeiro (comprovante, reembolso e desconto)" no SGP.
    { nome: "Comprovante", cor: "#185FA5", mensagem: "Comprovante de pagamento referente ao mês {mes}", tipo: "comprovante", desmarcarOS: true },
  ];

  // Versão da config salva. Ao subir, mesclarConfig ajusta uma config antiga do jeito que a
  // versão nova pede; a versão vai junto quando a config é salva, então o ajuste é feito uma vez.
  const VERSAO_CONFIG = 2;

  // v2: entra o atalho Rompimento (logo depois do OFF LOSI/LOBI) e o Comprovante deixa o tipo
  // "sus" (que caía em "Financeiro -Suspensos") pelo "comprovante". Atalhos editados ficam como estão.
  function migrarAtalhos(atalhos, versao) {
    if (versao >= 2) return atalhos;
    const lista = atalhos.map((a) =>
      (a.tipo.toLowerCase() === "sus" && /comprovante/i.test(a.nome) ? { ...a, tipo: "comprovante" } : a));
    if (!lista.some((a) => /rompiment/i.test(a.tipo))) {
      const losi = lista.findIndex((a) => /losi/i.test(a.nome));
      lista.splice(losi + 1, 0, normalizarAtalho(ATALHO_ROMPIMENTO));
    }
    return lista;
  }

  const textoOu = (v, padrao) => (typeof v === "string" ? v : padrao);
  const RE_COR = /^#[0-9a-f]{6}$/i;

  let contadorId = 0;
  const novoId = () => "b" + Date.now().toString(36) + (contadorId++).toString(36);

  // Um atalho:
  //  preencherFicha  true = contrato, tipo e origem + conteúdo | false = só o conteúdo
  //  tipo / origem   palavras que identificam a opção no SGP ("reparo offline")
  //  desmarcarOS     desmarca "Abrir OS" depois de preencher
  //  motivoOS        palavras do motivo, escolhido sozinho na tela da OS que abre
  function normalizarAtalho(b) {
    const o = b && typeof b === "object" ? b : {};
    return {
      id: typeof o.id === "string" && o.id ? o.id : novoId(),
      nome: textoOu(o.nome, "").trim() || "Sem nome",
      cor: RE_COR.test(o.cor) ? o.cor : "#1D9E75",
      ativa: o.ativa !== false,
      mensagem: textoOu(o.mensagem, ""),
      preencherFicha: o.preencherFicha !== false,
      tipo: textoOu(o.tipo, "").trim(),
      origem: textoOu(o.origem, "whatsapp").trim(),
      desmarcarOS: o.desmarcarOS === true,
      motivoOS: textoOu(o.motivoOS, "").trim(),
    };
  }

  function configPadrao() {
    return { atalhos: ATALHOS_PADRAO.map(normalizarAtalho), mensagemLink: MSG_LINK_PADRAO, versao: VERSAO_CONFIG };
  }

  // Sem versão = salva antes da v2.
  function mesclarConfig(salva) {
    if (!salva || typeof salva !== "object") return configPadrao();
    const versao = Number(salva.versao) || 1;
    return {
      atalhos: Array.isArray(salva.atalhos)
        ? migrarAtalhos(salva.atalhos.map(normalizarAtalho), versao)
        : configPadrao().atalhos,
      mensagemLink: textoOu(salva.mensagemLink, MSG_LINK_PADRAO),
      versao: VERSAO_CONFIG,
    };
  }

  function sortear(minTxt, maxTxt, aleatorio) {
    let min = parseFloat(minTxt);
    let max = parseFloat(maxTxt);
    if (min > max) [min, max] = [max, min];
    const casas = Math.max((minTxt.split(".")[1] || "").length, (maxTxt.split(".")[1] || "").length);
    if (casas === 0) return String(Math.floor(aleatorio() * (max - min + 1)) + min);
    return (aleatorio() * (max - min) + min).toFixed(casas);
  }

  // Campos da mensagem: {mes}, {numero}, {link} e {rand:min:max}
  // ({rand:-31.99:-27.00} sorteia com 2 casas; sem casas, sorteia um inteiro).
  function preencherModelo(modelo, { numero = "", link = "", agora = new Date(), aleatorio = Math.random } = {}) {
    return String(modelo || "")
      .replaceAll("{mes}", String(agora.getMonth() + 1))
      .replaceAll("{numero}", numero)
      .replaceAll("{link}", link)
      .replace(/\{rand:(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?)\}/g, (_, a, b) => sortear(a, b, aleatorio));
  }

  // O texto da opção tem todas as palavras do filtro (de 3+ letras)?
  // "reparo offline" casa com "Reparos - Offline". Filtro curto ("sus") vale como trecho.
  function casaPalavras(textoOpcao, filtro) {
    const texto = String(textoOpcao || "").toLowerCase();
    const f = String(filtro || "").toLowerCase().trim();
    if (!f) return false;
    const palavras = f.split(/\s+/).filter((p) => p.length >= 3);
    if (!palavras.length) return texto.includes(f);
    return palavras.every((p) => texto.includes(p));
  }

  // Opções do select de telefones do protocolo: "11 99999-0000 - Celular" -> "11 99999-0000".
  function numerosDasOpcoes(textos) {
    return textos
      .map((t) => String(t || "").trim())
      .filter(Boolean)
      .map((t) => (t.includes(" - ") ? t.slice(0, t.lastIndexOf(" - ")).trim() : t))
      .filter(Boolean)
      .join("\n");
  }

  // HTML do bloco #detalhes ("Campo: valor<br>") em texto, uma linha por campo.
  function htmlParaTexto(html) {
    return String(html || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(div|p|li|tr|pre|h\d)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&");
  }

  // Bloco "Detalhes" da aba FTTx: OLT, Slot e PON da ONU do cliente (OLT pode faltar).
  function lerDadosOnu(texto) {
    const t = String(texto || "");
    // (^|\n) evita casar "Modelo OLT:" ou "OLT PON:".
    const olt = (t.match(/(?:^|\n)[ \t]*OLT:[ \t]*([^\n]+)/i) || [])[1];
    const slot = (t.match(/(?:^|\n)[ \t]*Slot:[ \t]*(\d+)/i) || [])[1];
    const pon = (t.match(/(?:^|\n)[ \t]*PON:[ \t]*(\d+)/i) || [])[1];
    if (!slot || !pon) return null;
    return { olt: olt ? olt.trim() : "", slot, pon };
  }

  // Plano e valor do texto do serviço de internet na aba Contratos:
  //  antigo: "Plano de Internet: Fibra - 500 Megas / Valor: 79,90"
  //  novo:   "Plano: Fibra - 100MB A.exp.260929 · R$ 89,90"
  function planoDoTexto(texto) {
    const t = String(texto || "").replace(/\s+/g, " ").trim();
    let nome = "";
    let valor = "";
    let m = t.match(/plano de internet:\s*(.+?)\s*\/?\s*valor\s*:\s*([\d.,]+)/i) ||
      t.match(/plano de internet:\s*(.+)$/i);
    if (m) {
      nome = m[1];
      valor = m[2] || "";
    } else if ((m = t.match(/plano:\s*(.+?)\s*(?:·\s*R\$\s*([\d.,]+))?$/i))) {
      nome = m[1];
      valor = m[2] || "";
    }
    if (nome.includes(" - ")) nome = nome.slice(nome.lastIndexOf(" - ") + 3);
    return { plano: nome.trim(), valor };
  }

  function classeStatus(status) {
    const s = String(status || "").toLowerCase();
    if (s.includes("ativo") && !s.includes("reduz")) return "ok";
    if (s.includes("suspens") || s.includes("reduz")) return "alerta";
    if (s.includes("cancel") || s.includes("inviab")) return "erro";
    return "neutro";
  }

  // Cor do contador de offline na PON: até 5 normal, 6–7 atenção, 8+ provável queda geral.
  function nivelOffline(quantos) {
    if (quantos >= 8) return "alto";
    if (quantos >= 6) return "medio";
    return "baixo";
  }

  const normalizar = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();

  // Escolhe, entre as opções do filtro "OLT PON" da consulta de clientes, a da
  // OLT + slot + PON do cliente. opcoes = [{ valor, texto }]. Retorna o valor ou null.
  function escolherOpcaoPon(opcoes, { olt, slot, pon }) {
    const s = String(parseInt(slot, 10));
    const p = String(parseInt(pon, 10));
    const nomeOlt = normalizar(String(olt).replace(/\d{1,3}(?:\.\d{1,3}){3}/g, " "));
    const chaves = nomeOlt.split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && w !== "olt");
    const candidatas = opcoes
      .filter((o) => o.valor)
      .map((o) => ({ valor: o.valor, texto: normalizar(o.texto) }))
      .filter((o) => chaves.every((k) => o.texto.includes(k)));

    const formatos = [
      new RegExp(`slot\\D{0,3}${s}\\b[\\s\\S]{0,40}pon\\D{0,3}${p}\\b`),
      new RegExp(`\\b${s}\\s*/\\s*${p}\\b`),
      new RegExp(`\\b\\d+\\s*/\\s*${s}\\s*/\\s*${p}\\b`),
    ];
    for (const re of formatos) {
      const achada = candidatas.find((o) => re.test(o.texto));
      if (achada) return achada.valor;
    }
    // Último recurso: os dois números soltos no texto, se só uma opção tiver.
    const soltas = candidatas.filter((o) =>
      new RegExp(`\\b${s}\\b`).test(o.texto) && new RegExp(`\\b${p}\\b`).test(o.texto));
    return soltas.length === 1 ? soltas[0].valor : null;
  }

  // Opções do filtro "OLT PON" ("OLT: CKNET - 45.6.28.128 - Slot: 1 - PON: 0") separadas em
  // { valor, olt, slot, pon } para escolher OLT, slot e PON em listas. O IP sai do nome da OLT.
  // Opções em outro formato ficam de fora.
  function opcoesDePon(opcoes) {
    const lista = [];
    for (const o of opcoes) {
      const m = String(o.texto || "").match(/OLT:\s*(.+?)\s*-\s*Slot:\s*(\d+)\s*-\s*PON:\s*(\d+)/i);
      if (!o.valor || !m) continue;
      const olt = m[1].replace(/\s*-?\s*\d{1,3}(?:\.\d{1,3}){3}\s*$/, "").trim();
      lista.push({ valor: o.valor, olt, slot: Number(m[2]), pon: Number(m[3]) });
    }
    return lista;
  }

  // Horário típico da queda a partir dos "Offline Desde: dd/mm/aaaa hh:mm:ss".
  // Usa a mediana e depois a média só de quem caiu até 1 h dela, para que
  // quedas isoladas em outros horários não puxem o resultado.
  function horarioDaQueda(texto) {
    const re = /Offline\s+Desde:\s*(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2}):(\d{2})/gi;
    const tempos = [];
    for (const m of String(texto || "").matchAll(re)) {
      const d = new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]);
      if (!Number.isNaN(d.getTime())) tempos.push(d.getTime());
    }
    if (!tempos.length) return null;
    tempos.sort((a, b) => a - b);
    const meio = Math.floor(tempos.length / 2);
    const mediana = tempos.length % 2 ? tempos[meio] : (tempos[meio - 1] + tempos[meio]) / 2;
    const grupo = tempos.filter((t) => Math.abs(t - mediana) <= 60 * 60 * 1000);
    return new Date(Math.round(grupo.reduce((a, b) => a + b, 0) / grupo.length));
  }

  function textoAlerta({ olt, slot, pon }, quantidade, quando) {
    const dois = (n) => String(n).padStart(2, "0");
    const nomeOlt = String(olt || "").replace(/\s*\d{1,3}(?:\.\d{1,3}){3}\s*$/, "").replace(/\s*-\s*$/, "").trim();
    const hora = quando ? `${dois(quando.getHours())}:${dois(quando.getMinutes())}:${dois(quando.getSeconds())}` : "";
    const data = quando ? `${dois(quando.getDate())}/${dois(quando.getMonth() + 1)}/${quando.getFullYear()}` : "";
    return [
      `Queda na PON ${pon} · slot ${slot} · ${nomeOlt || olt}`,
      `Clientes offline: ${quantidade}`,
      quando ? `Caiu por volta de ${hora} em ${data}` : "Horário da queda: não informado",
    ].join("\n");
  }

  const FluxoSgpCore = {
    MSG_LINK_PADRAO, VERSAO_CONFIG, normalizarAtalho, configPadrao, mesclarConfig, preencherModelo, casaPalavras,
    numerosDasOpcoes, htmlParaTexto, lerDadosOnu, nivelOffline, escolherOpcaoPon, opcoesDePon, horarioDaQueda, textoAlerta,
    planoDoTexto, classeStatus,
  };

  if (typeof module === "object" && module.exports) module.exports = FluxoSgpCore;
  else raiz.FluxoSgpCore = FluxoSgpCore;
})(globalThis);
