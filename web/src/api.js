const BASE = import.meta.env.VITE_API_URL ?? '';

export const urlApi = (caminho) => BASE + caminho;

/** Chamada à API. Erros de rede vêm com .rede = true; erros HTTP com .status. */
// Sinal fraco não falha, fica pendurado: passou do limite, tratamos como sem conexão.
const TEMPO_LIMITE = 10_000;

export async function api(caminho, { metodo = 'GET', corpo, limite = TEMPO_LIMITE } = {}) {
  let resposta;
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), limite);
  try {
    resposta = await fetch(BASE + caminho, {
      method: metodo,
      credentials: 'include',
      headers: corpo ? { 'Content-Type': 'application/json' } : undefined,
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: controle.signal,
    });
  } catch {
    const erro = new Error('Sem conexão com o servidor');
    erro.rede = true;
    throw erro;
  } finally {
    clearTimeout(relogio);
  }
  const json = resposta.headers.get('content-type')?.includes('json');
  const dados = json ? await resposta.json() : null;
  if (!resposta.ok) {
    const erro = new Error(dados?.erro ?? `Servidor indisponível (${resposta.status})`);
    erro.status = resposta.status;
    erro.dados = dados;
    if (resposta.status === 401 && !caminho.startsWith('/api/auth/')) {
      window.dispatchEvent(new Event('sessao-expirada'));
    }
    throw erro;
  }
  return dados;
}

/** Falha que vale tentar de novo depois (rede, servidor fora, sessão expirada). */
export const erroTemporario = (erro) =>
  erro.rede || !erro.status || erro.status >= 500 || [401, 408, 429].includes(erro.status);
