const test = require("node:test");
const assert = require("node:assert/strict");
const {
  CONFIG_PADRAO, mesclarConfig, minutosDesde, minutosDesdeHorario, soDocumento, soNumero, lerLinkContrato, impressao, decidirInativacao,
  chaveNome, planejarEquilibrio, aplicarTrocas, prepararRodizio,
} = require("../core.js");

test("lerLinkContrato aceita qualquer link e dá o nome dos sistemas que não são o Zenix", () => {
  assert.equal(lerLinkContrato("https://cknet.sgp.tsmx.com.br/x").url, "https://cknet.sgp.tsmx.com.br/x");
  const zenix = "https://zenix.sgp.tsmx.com.br/admin/cliente/123/";
  assert.deepEqual(lerLinkContrato(` ${zenix} `), { url: zenix });
  assert.equal(lerLinkContrato("https://virginia.sgp.tsmx.com.br/admin/cliente/9/").site, "virginia");
  assert.equal(lerLinkContrato("https://cknet.sgp.tsmx.com.br/x").site, "cknet");
  assert.equal(lerLinkContrato("https://sgp.blacknet.com.br/admin").site, "blacknet");
  assert.equal(lerLinkContrato("https://www.outro.net.br").site, "outro");
  assert.equal(lerLinkContrato("http://cknet.sgp.tsmx.com.br").host, "cknet.sgp.tsmx.com.br");
  assert.deepEqual(lerLinkContrato("-"), {});
  assert.deepEqual(lerLinkContrato("zenix.sgp.tsmx.com.br/admin"), {});
  assert.deepEqual(lerLinkContrato(""), {});
});

test("soDocumento aceita só CPF/CNPJ em números", () => {
  assert.equal(soDocumento("123.456.789-09"), "12345678909");
  assert.equal(soDocumento("12.345.678/0001-95"), "12345678000195");
  assert.equal(soDocumento("CPF: 123 456 789 09"), "12345678909");
  assert.equal(soDocumento("não informado"), "");
  assert.equal(soDocumento("Rua 12, casa 3"), "");
  assert.equal(soDocumento(""), "");
});

test("soNumero aceita só Id Contrato numérico", () => {
  assert.equal(soNumero(" 4521 "), "4521");
  assert.equal(soNumero("contrato 4521"), "");
  assert.equal(soNumero("-"), "");
});

test("minutosDesde lê o tempo da lista", () => {
  assert.equal(minutosDesde("há 30 minutos"), 30);
  assert.equal(minutosDesde("ha 1 minuto"), 1);
  assert.equal(minutosDesde("há uma hora"), 60);
  assert.equal(minutosDesde("há 3 horas"), 180);
  assert.equal(minutosDesde("há 2 dias"), Infinity);
  assert.equal(minutosDesde("ontem"), Infinity);
  assert.equal(minutosDesde("há um mês"), Infinity);
  assert.equal(minutosDesde("agora"), 0);
  assert.equal(minutosDesde(""), 0);
});

test("minutosDesdeHorario lê o rodapé da bolha", () => {
  const agora = new Date(2026, 10, 17, 12, 33);
  // Bolha do atendente ("HH:MM") com a data vinda de uma mensagem anterior do cliente.
  assert.equal(minutosDesdeHorario("12:02", "17/11/2026 11:45", agora), 31);
  assert.equal(minutosDesdeHorario("17/11/2026 11:45", "", agora), 48);
  // Sem referência: hoje, ou ontem se o horário ainda não chegou.
  assert.equal(minutosDesdeHorario("12:32", "", agora), 1);
  assert.equal(minutosDesdeHorario("23:50", "", agora), 12 * 60 + 43);
  // Virou o dia depois da referência.
  assert.equal(minutosDesdeHorario("00:10", "16/11/2026 23:50", agora), 12 * 60 + 23);
  assert.equal(minutosDesdeHorario("", "", agora), null);
});

test("modo sem aviso com 0 minutos encerra na hora", () => {
  assert.equal(decidirInativacao({ aviso: "", final: "", minutosAviso: 20, minutosEncerrar: 0, ultima: "oi", minutos: 0 }), "finalizar");
});

test("impressao ignora markdown, caixa e espaços", () => {
  assert.equal(impressao("*Olá*,\n  Tudo   bem?"), impressao("olá, tudo bem?"));
});

// Com aviso aos 30 e encerramento aos 40 no total.
const base = { aviso: "Você ainda está aí?", final: "Encerrando por inatividade.", minutosAviso: 30, minutosEncerrar: 40 };

test("com aviso: avisa só depois do tempo do aviso", () => {
  assert.equal(decidirInativacao({ ...base, ultima: "Fulano: posso ajudar?", minutos: 29 }), "aguardar");
  assert.equal(decidirInativacao({ ...base, ultima: "Fulano: posso ajudar?", minutos: 30 }), "avisar");
});

test("com aviso: encerra no total, contado de antes do aviso (30 + 10 = 40, não 30 + 20)", () => {
  const ultima = "Atendente: *Você ainda está aí?*";
  // Aviso mandado há 9 min; a conversa parou há 39.
  assert.equal(decidirInativacao({ ...base, ultima, minutos: 9, minutosParado: 39 }), "aguardar");
  assert.equal(decidirInativacao({ ...base, ultima, minutos: 10, minutosParado: 40 }), "finalizar");
});

test("com aviso: se já passou do total antes de avisar, encerra direto sem aviso", () => {
  assert.equal(decidirInativacao({ ...base, ultima: "Fulano: posso ajudar?", minutos: 40 }), "finalizar");
  assert.equal(decidirInativacao({ ...base, ultima: "Fulano: posso ajudar?", minutos: 90 }), "finalizar");
});

test("com aviso: sem o horário de antes do aviso, conta desde o aviso", () => {
  const ultima = "Você ainda está aí?";
  assert.equal(decidirInativacao({ ...base, ultima, minutos: 39, minutosParado: null }), "aguardar");
  assert.equal(decidirInativacao({ ...base, ultima, minutos: 40, minutosParado: null }), "finalizar");
});

test("final já enviada: só conclui", () => {
  assert.equal(decidirInativacao({ ...base, ultima: "Encerrando por inatividade.", minutos: 0 }), "concluir");
});

test("modo sem aviso usa o tempo até encerrar", () => {
  const direto = { ...base, aviso: "" };
  assert.equal(decidirInativacao({ ...direto, ultima: "oi", minutos: 39 }), "aguardar");
  assert.equal(decidirInativacao({ ...direto, ultima: "oi", minutos: 40 }), "finalizar");
});

test("mesclarConfig preenche e corrige valores", () => {
  assert.deepEqual(mesclarConfig(null), mesclarConfig({}));
  assert.equal(mesclarConfig({}).saudacao, CONFIG_PADRAO.saudacao);
  const c = mesclarConfig({
    saudacao: "Oi!",
    intervaloSegundos: "999",
    inativar: { modo: "direto", minutosAviso: "abc", minutosEncerrar: "0", final: "" },
  });
  assert.equal(c.saudacao, "Oi!");
  assert.equal(c.intervaloSegundos, 60);
  assert.equal(c.inativar.modo, "direto");
  assert.equal(c.inativar.minutosEncerrar, 0);
  assert.equal(c.inativar.minutosAviso, CONFIG_PADRAO.inativar.minutosAviso);
  assert.equal(mesclarConfig({ inativar: { minutosEncerrar: "-5" } }).inativar.minutosEncerrar, 0);
  assert.equal(mesclarConfig({}).inativar.modo, "direto");
  assert.equal(mesclarConfig({}).inativar.minutosAviso, 20);
  assert.equal(mesclarConfig({}).inativar.minutosEncerrar, 40);
  assert.equal(c.inativar.final, "");
  assert.equal(mesclarConfig({ inativar: { modo: "x" } }).inativar.modo, "direto");
  assert.equal(mesclarConfig({ inativar: { modo: "2etapas" } }).inativar.modo, "2etapas");
});

test("mesclarConfig: tempos salvos no formato antigo continuam valendo o mesmo", () => {
  // Sem aviso: a etapa 1 era o tempo até encerrar.
  const direto = mesclarConfig({ inativar: { modo: "direto", minutosEtapa1: 1, minutosEtapa2: 30 } }).inativar;
  assert.equal(direto.minutosEncerrar, 1);
  // Com aviso: 20 até o aviso + 20 depois dele = 40 no total.
  const comAviso = mesclarConfig({ inativar: { modo: "2etapas", minutosEtapa1: 20, minutosEtapa2: 20 } }).inativar;
  assert.equal(comAviso.minutosAviso, 20);
  assert.equal(comAviso.minutosEncerrar, 40);
});

test("mesclarConfig: origem e destino do Transferir fila", () => {
  const p = mesclarConfig({});
  assert.equal(p.transferirDe, "novos");
  assert.equal(p.transferirPara, "equipe");
  assert.equal(p.usuarioDestino, "");
  const c = mesclarConfig({ transferirDe: "outros", transferirPara: "usuario", usuarioDestino: "  Aquiles " });
  assert.equal(c.transferirDe, "outros");
  assert.equal(c.transferirPara, "usuario");
  assert.equal(c.usuarioDestino, "Aquiles");
  assert.equal(mesclarConfig({ transferirDe: "x", transferirPara: "y" }).transferirDe, "novos");
});

test("mesclarConfig: limite de clientes (0 ou vazio = fila toda)", () => {
  assert.equal(mesclarConfig({}).limite, 0);
  assert.equal(mesclarConfig({ limite: "" }).limite, 0);
  assert.equal(mesclarConfig({ limite: "5" }).limite, 5);
  assert.equal(mesclarConfig({ limite: "-3" }).limite, 0);
  assert.equal(mesclarConfig({ limite: "abc" }).limite, 0);
});

test("mesclarConfig guarda a mensagem de rompimento (vazia por padrão)", () => {
  assert.equal(mesclarConfig({}).rompimento, "");
  assert.equal(mesclarConfig({ rompimento: "Rompimento na região." }).rompimento, "Rompimento na região.");
  assert.equal(mesclarConfig({ rompimento: 42 }).rompimento, "");
  assert.equal(mesclarConfig({}).rompimentoEncerrar, false);
  assert.equal(mesclarConfig({ rompimentoEncerrar: true }).rompimentoEncerrar, true);
  assert.equal(mesclarConfig({ rompimentoEncerrar: "sim" }).rompimentoEncerrar, false);
});

// n atendimentos de alguém, do mais novo para o mais antigo (id 1 = mais novo).
const fila = (usuario, andamento, pendentes) => [
  ...Array.from({ length: pendentes }, (_, i) => ({ id: usuario + "-p" + (i + 1), usuario, pendente: true })),
  ...Array.from({ length: andamento }, (_, i) => ({ id: usuario + "-a" + (i + 1), usuario, pendente: false })),
];
const depois = (plano) => Object.fromEntries(plano.pessoas.map((p) => [p.nome, p.depois]));

test("equilíbrio: A com 10 + 5 pendentes e B com 5 ficam 10 e 10", () => {
  const plano = planejarEquilibrio([...fila("A", 10, 5), ...fila("B", 5, 0)], ["A", "B"]);
  assert.deepEqual(depois(plano), { A: 10, B: 10 });
  assert.equal(plano.movimentos.length, 5);
  assert.ok(plano.movimentos.every((m) => m.de === "A" && m.para === "B" && m.atendimento.pendente));
});

test("equilíbrio: move os pendentes mais antigos primeiro", () => {
  const plano = planejarEquilibrio([...fila("A", 0, 5), ...fila("B", 1, 0)], ["A", "B"]);
  assert.deepEqual(plano.movimentos.map((m) => m.atendimento.id), ["A-p5", "A-p4"]);
  assert.deepEqual(depois(plano), { A: 3, B: 3 });
});

test("equilíbrio: em andamento nunca muda de mão", () => {
  const plano = planejarEquilibrio([...fila("A", 12, 2), ...fila("B", 3, 0)], ["A", "B"]);
  assert.deepEqual(depois(plano), { A: 12, B: 5 });
  assert.equal(planejarEquilibrio([...fila("A", 12, 0), ...fila("B", 3, 0)], ["A", "B"]).movimentos.length, 0);
});

test("equilíbrio: divide entre vários, inclui quem tem zero e não mexe com diferença de 1", () => {
  const plano = planejarEquilibrio([...fila("A", 2, 7), ...fila("B", 3, 0)], ["A", "B", "C"]);
  assert.deepEqual(depois(plano), { A: 4, B: 4, C: 4 });
  assert.equal(planejarEquilibrio([...fila("A", 0, 4), ...fila("B", 3, 0)], ["A", "B"]).movimentos.length, 0);
});

test("equilíbrio: quem não participa não dá nem recebe, e o limite vale", () => {
  const todos = [...fila("A", 0, 9), ...fila("B", 1, 0), ...fila("Fora", 0, 30)];
  assert.ok(planejarEquilibrio(todos, ["A", "B"]).movimentos.every((m) => m.de === "A"));
  assert.equal(planejarEquilibrio(todos, ["A", "B"], 1).movimentos.length, 1);
  assert.equal(planejarEquilibrio(todos, ["A"]).movimentos.length, 0);
  assert.equal(planejarEquilibrio(todos, []).movimentos.length, 0);
});

test("equilíbrio: nomes casam sem acento, caixa ou espaço sobrando", () => {
  assert.equal(chaveNome("  Letícia   LIMA "), "leticia lima");
  const plano = planejarEquilibrio([...fila("Letícia Lima", 1, 0)], ["leticia  lima"]);
  assert.equal(plano.pessoas[0].antes, 1);
});

test("mesclarConfig: equipe do equilíbrio", () => {
  assert.equal(mesclarConfig({}).equipeEquilibrio, "Suporte Especializado");
  assert.equal(mesclarConfig({ equipeEquilibrio: " Cobrança " }).equipeEquilibrio, "Cobrança");
  assert.equal(mesclarConfig({ equipeEquilibrio: " " }).equipeEquilibrio, "Suporte Especializado");
});

test("equilíbrio: pendente sem id conta no total mas não é movido", () => {
  const semId = [{ id: "", usuario: "A", pendente: true }, { id: "", usuario: "A", pendente: true }, { id: "x", usuario: "A", pendente: true }];
  const plano = planejarEquilibrio(semId, ["A", "B"]);
  assert.equal(plano.pessoas[0].pendentes, 3);
  assert.deepEqual(plano.movimentos.map((m) => m.atendimento.id), ["x"]);
});

test("equilíbrio: pendentes de offline vão todos para quem está online, para quem tem menos", () => {
  const todos = [...fila("A", 3, 0), ...fila("B", 1, 0), ...fila("Off", 2, 4)];
  const plano = planejarEquilibrio(todos, ["A", "B"], 0, ["Off"]);
  assert.deepEqual(depois(plano), { A: 4, B: 4, Off: 2 });
  assert.ok(plano.movimentos.every((m) => m.de === "Off" && m.para !== "Off"));
});

test("equilíbrio: offline não recebe, vale com um só online e desmarcado fica de fora", () => {
  const todos = [...fila("A", 0, 9), ...fila("Off", 0, 2)];
  const plano = planejarEquilibrio(todos, ["A"], 0, ["Off"]);
  assert.deepEqual(plano.trocas, [{ de: "Off", para: "A", n: 2 }]);
  assert.equal(planejarEquilibrio(todos, ["A"]).movimentos.length, 0);
  assert.equal(planejarEquilibrio(todos, [], 0, ["Off"]).movimentos.length, 0);
});

test("equilíbrio: com limite, os de offline vêm primeiro", () => {
  const todos = [...fila("A", 0, 9), ...fila("B", 0, 0), ...fila("Off", 0, 2)];
  assert.deepEqual(planejarEquilibrio(todos, ["A", "B"], 2, ["Off"]).trocas, [{ de: "Off", para: "B", n: 2 }]);
});

test("trocas ajustadas à mão: refaz os totais, respeita os pendentes e vai do mais antigo", () => {
  const todos = [...fila("A", 1, 3), ...fila("B", 0, 0), ...fila("C", 0, 0)];
  const r = aplicarTrocas(todos, ["A", "B", "C"], [{ de: "A", para: "B", n: 1 }, { de: "A", para: "C", n: 1 }]);
  assert.deepEqual(depois(r), { A: 2, B: 1, C: 1 });
  assert.equal(r.pessoas[0].livres, 1);
  assert.deepEqual(r.movimentos.map((m) => m.atendimento.id), ["A-p3", "A-p2"]);
  const demais = aplicarTrocas(todos, ["A", "B"], [{ de: "A", para: "B", n: 99 }]);
  assert.equal(demais.movimentos.length, 3);
  assert.equal(aplicarTrocas(todos, ["A", "B"], [{ de: "A", para: "B", n: 0 }]).movimentos.length, 0);
});

test("prepararRodizio: só fica disponível quem vai receber e está online agora", () => {
  const membros = [["Ana", true], ["João", true], ["Bia", true], ["Rui", false]].map(([nome, online]) => ({ nome, online }));
  const { faltam, desligar } = prepararRodizio([{ para: "joão" }, { para: "João" }, { para: "Bia" }, { para: "Rui" }], membros);
  assert.deepEqual([...faltam], [["joao", 2], ["bia", 1]]);
  assert.deepEqual(desligar, ["Ana"]);
});

test("equipePassagem: padrão Entrada Central, aceita outra", () => {
  assert.equal(mesclarConfig({}).equipePassagem, "Entrada Central");
  assert.equal(mesclarConfig({ equipePassagem: " Triagem " }).equipePassagem, "Triagem");
});
