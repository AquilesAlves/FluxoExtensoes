// Fluxo SGP — abre as Opções (pelo ⚙ da barra ou pelo ícone da extensão) e faz a atualização.

const CHAVE_ABAS = "fluxoSgpRecarregar";
const VALIDADE_MS = 60 * 1000;

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || sender.id !== chrome.runtime.id) return;
  if (msg.abrir === "opcoes") chrome.runtime.openOptionsPage();
  // Botão Atualizar das Opções: recarrega a extensão com os arquivos da pasta. As abas do SGP
  // a recarregar ficam anotadas porque a recarga encerra este script e fecha as Opções.
  if (msg.atualizar) {
    chrome.storage.local.set({ [CHAVE_ABAS]: { abas: msg.abas || [], em: Date.now() } })
      .then(() => chrome.runtime.reload());
  }
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// Roda quando a extensão volta. O onInstalled garante que este script seja chamado.
chrome.runtime.onInstalled.addListener(() => {});
chrome.storage.local.get(CHAVE_ABAS).then(async (r) => {
  const pedido = r[CHAVE_ABAS];
  if (!pedido) return;
  await chrome.storage.local.remove(CHAVE_ABAS);
  if (Date.now() - pedido.em > VALIDADE_MS) return;
  for (const id of pedido.abas) chrome.tabs.reload(id).catch(() => {});
  chrome.runtime.openOptionsPage();
});
