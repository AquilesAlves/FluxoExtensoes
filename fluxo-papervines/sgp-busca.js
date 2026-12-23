// Fluxo Papervines — na guia do SGP aberta pelo botão ID/CPF da conversa,
// preenche o "Consultar Cliente" com o valor guardado pela extensão.

(async () => {
  if (location.pathname !== "/admin/") return;
  const VALIDADE_MS = 60 * 1000;

  let busca = null;
  try {
    busca = (await chrome.storage.local.get("fluxoBuscaSgp")).fluxoBuscaSgp;
  } catch (_) {
    return;
  }
  if (!busca || !busca.valor || Date.now() - busca.em > VALIDADE_MS) return;
  // Usa uma vez só: outra guia do SGP aberta depois não repete a busca.
  await chrome.storage.local.remove("fluxoBuscaSgp");

  const campo = await new Promise((resolve) => {
    let tentativas = 0;
    const procurar = () => {
      const el = document.getElementById("id_clientebusca");
      if (el || ++tentativas > 40) return resolve(el);
      setTimeout(procurar, 250);
    };
    procurar();
  });
  if (!campo) return;

  // Tipo da consulta: "contrato" (ID Contrato) ou "cpfcnpj" (CPF/CNPJ).
  const tipo = document.getElementById("id_clientebuscatipo");
  const valorTipo = busca.tipo === "ID" ? "contrato" : "cpfcnpj";
  if (tipo && [...tipo.options].some((o) => o.value === valorTipo) && tipo.value !== valorTipo) {
    tipo.value = valorTipo;
    tipo.dispatchEvent(new Event("change", { bubbles: true }));
  }

  campo.focus();
  campo.value = busca.valor;
  campo.dispatchEvent(new Event("input", { bubbles: true }));
  campo.dispatchEvent(new Event("change", { bubbles: true }));
})();
