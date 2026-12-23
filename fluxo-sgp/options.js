// Fluxo SGP — página de configurações: atalhos, mensagem do PIX/Boleto e backup.

const { configPadrao, mesclarConfig, normalizarAtalho, VERSAO_CONFIG } = globalThis.FluxoSgpCore;
const CHAVE_CONFIG = "fluxoSgp";

const $ = (sel) => document.querySelector(sel);
const lista = $("#atalhos");
const modelo = $("#modelo-atalho");

function mostrarStatus(msg, erro = false) {
  const el = $("#status");
  el.textContent = msg;
  el.classList.toggle("erro", erro);
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.textContent = ""; }, 3500);
}

function cartaoDoAtalho(atalho) {
  const cartao = modelo.content.firstElementChild.cloneNode(true);
  cartao.dataset.id = atalho.id;
  for (const campo of cartao.querySelectorAll("[data-campo]")) {
    const valor = atalho[campo.dataset.campo];
    if (campo.type === "checkbox") campo.checked = !!valor;
    else campo.value = valor;
  }
  const sincronizarFicha = () => {
    cartao.querySelector(".ficha").hidden = !cartao.querySelector('[data-campo="preencherFicha"]').checked;
  };
  cartao.querySelector('[data-campo="preencherFicha"]').addEventListener("change", sincronizarFicha);
  sincronizarFicha();
  return cartao;
}

function atalhoDoCartao(cartao) {
  const atalho = { id: cartao.dataset.id };
  for (const campo of cartao.querySelectorAll("[data-campo]")) {
    atalho[campo.dataset.campo] = campo.type === "checkbox" ? campo.checked : campo.value;
  }
  return normalizarAtalho(atalho);
}

// Como a tela estava ao abrir ou salvar, para saber se há mudança sem salvar.
let telaSalva = "";

function mostrarConfig(cfg) {
  lista.replaceChildren(...cfg.atalhos.map(cartaoDoAtalho));
  $("#mensagem-link").value = cfg.mensagemLink;
  telaSalva = JSON.stringify(configDaTela());
}

function configDaTela() {
  // Vem com a versão atual: o que está na tela já é a config nova, sem ajustes a fazer.
  return mesclarConfig({
    atalhos: [...lista.children].map(atalhoDoCartao),
    mensagemLink: $("#mensagem-link").value,
    versao: VERSAO_CONFIG,
  });
}

async function salvar(cfg = configDaTela()) {
  await chrome.storage.local.set({ [CHAVE_CONFIG]: cfg });
  telaSalva = JSON.stringify(configDaTela());
  mostrarStatus("Salvo ✓");
}

lista.addEventListener("click", (e) => {
  const botao = e.target.closest("[data-acao]");
  if (!botao) return;
  const cartao = botao.closest(".atalho");
  const acao = botao.dataset.acao;
  if (acao === "subir" && cartao.previousElementSibling) cartao.previousElementSibling.before(cartao);
  if (acao === "descer" && cartao.nextElementSibling) cartao.nextElementSibling.after(cartao);
  if (acao === "excluir") {
    const nome = cartao.querySelector('[data-campo="nome"]').value || "este atalho";
    if (confirm(`Excluir "${nome}"?`)) cartao.remove();
  }
});

$("#novo-atalho").addEventListener("click", () => {
  const cartao = cartaoDoAtalho(normalizarAtalho({ nome: "Novo atalho", tipo: "", mensagem: "{numero}" }));
  lista.append(cartao);
  cartao.querySelector('[data-campo="nome"]').select();
  cartao.scrollIntoView({ behavior: "smooth", block: "center" });
});

$("#salvar").addEventListener("click", () => salvar());

$("#exportar").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(configDaTela(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `fluxo-sgp-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$("#importar").addEventListener("click", () => $("#arquivo").click());

$("#arquivo").addEventListener("change", async (e) => {
  const arquivo = e.target.files[0];
  e.target.value = "";
  if (!arquivo) return;
  try {
    const dados = JSON.parse(await arquivo.text());
    if (!dados || !Array.isArray(dados.atalhos)) throw new Error("o arquivo não tem a lista de atalhos");
    const cfg = mesclarConfig(dados);
    mostrarConfig(cfg);
    await salvar(cfg);
    mostrarStatus(`Importado: ${cfg.atalhos.length} atalho(s) ✓`);
  } catch (err) {
    mostrarStatus("Não consegui importar: " + err.message, true);
  }
});

$("#restaurar").addEventListener("click", async () => {
  if (!confirm("Trocar todos os atalhos e o texto dos links pelo padrão?")) return;
  const cfg = configPadrao();
  mostrarConfig(cfg);
  await salvar(cfg);
});

// Atualizar: recarrega a extensão com os arquivos novos da pasta (background.js). Só as abas do
// SGP respondem à pergunta; as que têm algo digitado não são recarregadas.
$("#atualizar").textContent = `Atualizar · v${chrome.runtime.getManifest().version}`;
$("#atualizar").addEventListener("click", async () => {
  const abas = await chrome.tabs.query({});
  const respostas = await Promise.all(abas.map((a) =>
    chrome.tabs.sendMessage(a.id, { podeRecarregar: true }).then((r) => r && { id: a.id, livre: r.livre }, () => null)));
  const doSgp = respostas.filter(Boolean);
  const ocupadas = doSgp.filter((a) => !a.livre).length;
  const avisos = [
    JSON.stringify(configDaTela()) !== telaSalva && "Há mudanças nesta tela que você ainda não salvou e vão se perder.",
    ocupadas && `${ocupadas} aba(s) do SGP têm algo digitado e não vão ser recarregadas: termine e aperte F5 nelas.`,
  ].filter(Boolean);
  if (avisos.length && !confirm(`${avisos.join("\n")}\n\nAtualizar agora?`)) return;
  await chrome.runtime.sendMessage({ atualizar: true, abas: doSgp.filter((a) => a.livre).map((a) => a.id) });
});

chrome.storage.local.get(CHAVE_CONFIG).then((r) => mostrarConfig(mesclarConfig(r[CHAVE_CONFIG])));
