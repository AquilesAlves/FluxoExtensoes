const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MSG_LINK_PADRAO, normalizarAtalho, configPadrao, mesclarConfig, preencherModelo, casaPalavras,
  numerosDasOpcoes, htmlParaTexto, lerDadosOnu, nivelOffline, escolherOpcaoPon, opcoesDePon, horarioDaQueda, textoAlerta,
  planoDoTexto, classeStatus,
} = require("../core.js");

test("opcoesDePon separa OLT, slot e PON do filtro da consulta", () => {
  const lista = opcoesDePon([
    { valor: "", texto: "---------" },
    { valor: "33", texto: "OLT: CKNET - 45.6.28.128 - Slot: 1 - PON: 0" },
    { valor: "600039", texto: "OLT: JD NACOES/CUMBICA - 45.6.28.128 - Slot: 2 - PON: 15" },
    { valor: "9", texto: "CTO-10" },
  ]);
  assert.deepEqual(lista, [
    { valor: "33", olt: "CKNET", slot: 1, pon: 0 },
    { valor: "600039", olt: "JD NACOES/CUMBICA", slot: 2, pon: 15 },
  ]);
});

test("planoDoTexto lê os dois layouts da aba Contratos", () => {
  assert.deepEqual(planoDoTexto("Plano de Internet: Fibra -\n 500 Megas / Valor: 79,90"), { plano: "500 Megas", valor: "79,90" });
  assert.deepEqual(planoDoTexto("Plano: Fibra - 100MB A.exp.260929 · R$ 89,90"), { plano: "100MB A.exp.260929", valor: "89,90" });
  assert.deepEqual(planoDoTexto("Plano: 300 Megas"), { plano: "300 Megas", valor: "" });
  assert.deepEqual(planoDoTexto("Plano de Internet: Fibra 1G"), { plano: "Fibra 1G", valor: "" });
  assert.deepEqual(planoDoTexto("outra coisa"), { plano: "", valor: "" });
});

test("classeStatus", () => {
  assert.equal(classeStatus("Ativo"), "ok");
  assert.equal(classeStatus("Ativo V. Reduzida"), "alerta");
  assert.equal(classeStatus("Suspenso"), "alerta");
  assert.equal(classeStatus("Cancelado"), "erro");
  assert.equal(classeStatus("Inviabilidade Técnica"), "erro");
  assert.equal(classeStatus(""), "neutro");
});

test("preencherModelo troca os campos", () => {
  const agora = new Date(2026, 10, 2);
  const r = preencherModelo("Mês {mes} | {numero} | {link}", { numero: "11 9999", link: "https://x/y", agora });
  assert.equal(r, "Mês 11 | 11 9999 | https://x/y");
});

test("{rand} respeita casas decimais e intervalo", () => {
  assert.equal(preencherModelo("{rand:-31.99:-27.00}", { aleatorio: () => 0 }), "-31.99");
  assert.equal(preencherModelo("{rand:-31.99:-27.00}", { aleatorio: () => 0.25 }), "-30.74");
  assert.equal(preencherModelo("{rand:1:3}", { aleatorio: () => 0.999 }), "3");
  assert.equal(preencherModelo("{rand:5:1}", { aleatorio: () => 0 }), "1");
  for (let i = 0; i < 200; i++) {
    const n = Number(preencherModelo("{rand:-31.99:-27.00}"));
    assert.ok(n >= -31.99 && n <= -27, String(n));
  }
});

test("casaPalavras", () => {
  assert.ok(casaPalavras("Reparos - Offline", "reparo offline"));
  assert.ok(!casaPalavras("Reparo Lentidão", "reparo offline"));
  assert.ok(casaPalavras("Suspensão", "sus"));
  assert.ok(casaPalavras("WhatsApp", "whatsapp"));
  assert.ok(!casaPalavras("qualquer", ""));
});

test("numerosDasOpcoes tira o rótulo depois do último ' - '", () => {
  assert.equal(
    numerosDasOpcoes(["", "(11) 99999-0000 - Celular", "11 4000-1234 - Fixo - Casa", "  ", "11988887777"]),
    "(11) 99999-0000\n11 4000-1234 - Fixo\n11988887777");
});

test("lerDadosOnu ignora 'Modelo OLT' e 'OLT PON'", () => {
  const texto = "Modelo OLT: Huawei\nOLT: OLT ITAQUA 10.0.0.1\nOLT PON: 9\nSlot: 2\nPON: 7\n";
  assert.deepEqual(lerDadosOnu(texto), { olt: "OLT ITAQUA 10.0.0.1", slot: "2", pon: "7" });
  assert.equal(lerDadosOnu("OLT: X\nSlot: 1"), null);
  assert.deepEqual(lerDadosOnu("Slot: 3\nPON: 12"), { olt: "", slot: "3", pon: "12" });
});

test("htmlParaTexto + lerDadosOnu no HTML do painel FTTx", () => {
  const html = "<div><b>Modelo OLT:</b> Huawei<br><b>OLT:</b> OLT&nbsp;CENTRO<br/>Slot: 1<br>PON: 4</div>";
  assert.deepEqual(lerDadosOnu(htmlParaTexto(html)), { olt: "OLT CENTRO", slot: "1", pon: "4" });
});

test("nivelOffline", () => {
  assert.equal(nivelOffline(0), "baixo");
  assert.equal(nivelOffline(5), "baixo");
  assert.equal(nivelOffline(6), "medio");
  assert.equal(nivelOffline(7), "medio");
  assert.equal(nivelOffline(8), "alto");
});

test("escolherOpcaoPon casa OLT + slot + PON", () => {
  const onu = { olt: "OLT ITAQUA 10.0.0.1", slot: "2", pon: "7" };
  const opcoes = [
    { valor: "", texto: "---------" },
    { valor: "10", texto: "OLT CENTRO - Slot 2 PON 7" },
    { valor: "11", texto: "OLT ITAQUA - Slot 2 PON 17" },
    { valor: "12", texto: "OLT ITAQUA - Slot 2 PON 7" },
  ];
  assert.equal(escolherOpcaoPon(opcoes, onu), "12");
  assert.equal(escolherOpcaoPon([{ valor: "5", texto: "itaqua 0/2/7" }], onu), "5");
  assert.equal(escolherOpcaoPon([{ valor: "5", texto: "itaqua 2/8" }], onu), null);
});

test("horarioDaQueda ignora quedas isoladas", () => {
  const texto = [
    "Offline Desde: 02/11/2026 08:00:00",
    "Offline Desde: 02/11/2026 13:00:00",
    "Offline Desde: 02/11/2026 13:10:00",
    "Offline Desde: 02/11/2026 13:20:00",
  ].join("\n");
  const d = horarioDaQueda(texto);
  assert.equal(d.getHours(), 13);
  assert.equal(d.getMinutes(), 10);
  assert.equal(horarioDaQueda("nada"), null);
});

test("textoAlerta", () => {
  const t = textoAlerta({ olt: "OLT ITAQUA - 10.0.0.1", slot: "2", pon: "7" }, 5, new Date(2026, 10, 2, 13, 5, 9));
  assert.equal(t, "Queda na PON 7 · slot 2 · OLT ITAQUA\nClientes offline: 5\nCaiu por volta de 13:05:09 em 02/11/2026");
  assert.match(textoAlerta({ olt: "X", slot: "1", pon: "2" }, 1, null), /não informado/);
});

test("config v2: atalho Rompimento e Comprovante com tipo comprovante", () => {
  const p = configPadrao();
  assert.deepEqual(p.atalhos.map((a) => a.nome).slice(0, 2), ["OFF LOSI/LOBI", "Rompimento"]);
  assert.equal(p.atalhos.find((a) => a.nome === "Rompimento").tipo, "rompimento");
  assert.equal(p.atalhos.find((a) => a.nome === "Comprovante").tipo, "comprovante");

  // Config salva antes da v2: entra o Rompimento depois do LOSI e o Comprovante troca de tipo.
  const antiga = {
    atalhos: [
      { nome: "OFF LOSI/LOBI", mensagem: "OFF LOSI/LOBI\n\n{numero}", tipo: "reparo offline" },
      { nome: "Meu atalho", mensagem: "x", tipo: "outro" },
      { nome: "Comprovante", mensagem: "c", tipo: "sus", desmarcarOS: true },
    ],
  };
  const m = mesclarConfig(antiga);
  assert.deepEqual(m.atalhos.map((a) => a.nome), ["OFF LOSI/LOBI", "Rompimento", "Meu atalho", "Comprovante"]);
  assert.equal(m.atalhos[1].mensagem, "OFF LOSI/LOBI\n\n{numero}");
  assert.equal(m.atalhos[3].tipo, "comprovante");
  assert.equal(m.versao, 2);
  // Já na v2 (salva depois), nada é reposto: quem apagou o Rompimento não o vê voltar.
  assert.deepEqual(mesclarConfig({ ...antiga, versao: 2 }).atalhos.map((a) => a.nome), ["OFF LOSI/LOBI", "Meu atalho", "Comprovante"]);
  // Aplicar de novo não duplica.
  assert.equal(mesclarConfig({ atalhos: m.atalhos }).atalhos.filter((a) => a.nome === "Rompimento").length, 1);
});

test("config: padrão, mescla e normalização", () => {
  const p = configPadrao();
  assert.equal(p.atalhos.length, 6);
  assert.equal(p.mensagemLink, MSG_LINK_PADRAO);
  assert.deepEqual(mesclarConfig({ atalhos: [], versao: 2 }).atalhos, []);
  assert.equal(mesclarConfig({ atalhos: [{}] }).mensagemLink, MSG_LINK_PADRAO);

  const b = normalizarAtalho({ nome: "  X ", cor: "vermelho", ativa: false, preencherFicha: false, origem: "" });
  assert.equal(b.nome, "X");
  assert.equal(b.cor, "#1D9E75");
  assert.equal(b.ativa, false);
  assert.equal(b.preencherFicha, false);
  assert.equal(b.origem, "");
  assert.ok(b.id);
  assert.equal(normalizarAtalho({}).origem, "whatsapp");
  assert.notEqual(normalizarAtalho({}).id, normalizarAtalho({}).id);
});
