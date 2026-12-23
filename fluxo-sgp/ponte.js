// Fluxo SGP — roda no contexto da própria página (world MAIN) para usar o jQuery
// do SGP: os selects são Select2 e só atualizam com .val().trigger("change").
// Recebe pedidos do content script por window.postMessage.

(() => {
  if (window.__fluxoSgpPonte) return;
  window.__fluxoSgpPonte = true;

  function definirCampos(campos) {
    if (typeof window.jQuery !== "function") return { ok: false, erro: "jQuery não encontrado na página" };
    const faltando = [];
    for (const [id, valor] of campos) {
      const $el = window.jQuery(document.getElementById(id));
      if (!$el.length) {
        faltando.push(id);
        continue;
      }
      $el.val(valor).trigger("change");
    }
    return faltando.length ? { ok: false, erro: "campos não encontrados: " + faltando.join(", ") } : { ok: true };
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.fluxoSgp !== "pedido") return;
    const { id, campos } = e.data;
    let resposta;
    try {
      resposta = Array.isArray(campos) ? definirCampos(campos) : { ok: false, erro: "pedido inválido" };
    } catch (err) {
      resposta = { ok: false, erro: String((err && err.message) || err) };
    }
    window.postMessage({ fluxoSgp: "resposta", id, ...resposta }, location.origin);
  });
})();
