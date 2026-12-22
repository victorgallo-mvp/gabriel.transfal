// Atualização automática: o service worker avisa quando guardou uma versão nova e o app
// recarrega sozinho assim que não houver nada em andamento na tela.
const EM_ANDAMENTO = /^\/(vistoria\/\d+|os\/nova|os\/\d+|checklists\/\d+\/editar)/;
const INTERVALO = 15 * 60_000;
let pendente = false;

/** Dá para recarregar agora? Não no meio de uma vistoria/OS, com foto ou relatório aberto, nem digitando. */
const livre = () => !EM_ANDAMENTO.test(location.pathname)
  && !document.querySelector('.recorte, .visor, .ampliada, dialog[open]')
  && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName); // ninguém digitando

/** Recarrega se há versão nova esperando e a tela está livre. Chamado também a cada troca de página. */
export function aplicarVersaoNova() {
  if (pendente && livre()) {
    pendente = false;
    location.reload();
  }
}

export function iniciarAtualizacao() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (evento) => {
    if (evento.data?.tipo !== 'versao-nova') return;
    pendente = true;
    aplicarVersaoNova();
  });
  const conferir = async () => {
    if (!navigator.onLine || document.visibilityState !== 'visible') return;
    aplicarVersaoNova();
    const registro = await navigator.serviceWorker.getRegistration().catch(() => null);
    registro?.update().catch(() => {}); // sw.js novo
    navigator.serviceWorker.controller?.postMessage('conferir-versao'); // app novo
  };
  setInterval(conferir, INTERVALO);
  document.addEventListener('visibilitychange', conferir);
  window.addEventListener('online', conferir);
}
