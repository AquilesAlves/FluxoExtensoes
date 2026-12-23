// Fluxo Papervines — botão Atualizar: recarrega a extensão com os arquivos da pasta e, quando ela
// volta, a aba de onde veio o clique. A aba fica anotada porque a recarga encerra este script.
const CHAVE_ABAS = "fluxoPvRecarregar";
const VALIDADE_MS = 60 * 1000;

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || !msg.atualizar || sender.id !== chrome.runtime.id || !sender.tab) return;
  chrome.storage.local.set({ [CHAVE_ABAS]: { abas: [sender.tab.id], em: Date.now() } })
    .then(() => chrome.runtime.reload());
});

// Roda quando a extensão volta. O onInstalled garante que este script seja chamado.
chrome.runtime.onInstalled.addListener(() => {});
chrome.storage.local.get(CHAVE_ABAS).then(async (r) => {
  const pedido = r[CHAVE_ABAS];
  if (!pedido) return;
  await chrome.storage.local.remove(CHAVE_ABAS);
  if (Date.now() - pedido.em > VALIDADE_MS) return;
  for (const id of pedido.abas) chrome.tabs.reload(id).catch(() => {});
});
