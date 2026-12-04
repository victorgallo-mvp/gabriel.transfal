const BASE = import.meta.env.VITE_API_URL ?? '';

export const urlApi = (caminho) => BASE + caminho;

/** Chamada à API. Erros de rede vêm com .rede = true; erros HTTP com .status. */
export async function api(caminho, { metodo = 'GET', corpo } = {}) {
  let resposta;
  try {
    resposta = await fetch(BASE + caminho, {
      method: metodo,
      credentials: 'include',
      headers: corpo ? { 'Content-Type': 'application/json' } : undefined,
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    const erro = new Error('Sem conexão com o servidor');
    erro.rede = true;
    throw erro;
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
