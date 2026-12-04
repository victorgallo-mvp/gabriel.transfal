// Fila de envio offline. Tudo que o Gabriel registra no pátio (fotos, checklist, OS)
// é gravado primeiro no aparelho (IndexedDB) e só sai da fila depois que o servidor
// confirma. Sem internet, fica guardado e é reenviado sozinho quando a conexão volta.
import { useEffect, useState } from 'react';
import { api, erroTemporario } from './api.js';

const BANCO = 'checklist-frota';
const LOJA = 'tarefas';
let bancoPromessa;

function banco() {
  bancoPromessa ??= new Promise((ok, falha) => {
    const pedido = indexedDB.open(BANCO, 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore(LOJA, { keyPath: 'id' });
    pedido.onsuccess = () => ok(pedido.result);
    pedido.onerror = () => falha(pedido.error);
  });
  return bancoPromessa;
}

async function tx(modo, fn) {
  const db = await banco();
  return new Promise((ok, falha) => {
    const t = db.transaction(LOJA, modo);
    let resultado;
    t.oncomplete = () => ok(resultado);
    t.onerror = t.onabort = () => falha(t.error);
    fn(t.objectStore(LOJA), (r) => { resultado = r; });
  });
}

const ouvintes = new Set();
const avisar = () => ouvintes.forEach((fn) => fn());

export const listar = () => tx('readonly', (loja, ok) => { loja.getAll().onsuccess = (e) => ok(e.target.result); });
export const obter = (id) => tx('readonly', (loja, ok) => { loja.get(id).onsuccess = (e) => ok(e.target.result); });

export async function remover(id) {
  await tx('readwrite', (loja) => loja.delete(id));
  avisar();
}

/** Lê, altera e grava na mesma transação (a tela e o envio em segundo plano não se atropelam). */
export async function atualizar(id, alterar, inicial) {
  const resultado = await tx('readwrite', (loja, ok) => {
    loja.get(id).onsuccess = (e) => {
      const tarefa = e.target.result ?? (inicial ? { id, criado_em: Date.now(), fotos: [], ...inicial } : null);
      if (!tarefa) return ok(null);
      alterar(tarefa);
      loja.put(tarefa);
      ok(tarefa);
    };
  });
  avisar();
  return resultado;
}

export async function enviarArquivo(url, conteudo, tipo) {
  let corpo;
  try {
    // lê os bytes antes de enviar: separa "foto ilegível no aparelho" de "falha de rede"
    corpo = conteudo instanceof Blob ? await conteudo.arrayBuffer() : conteudo;
  } catch (e) {
    throw Object.assign(new Error(`Foto ilegível no aparelho (${e?.message || e})`), { rede: true, etapa: 'ler-foto' });
  }
  let resposta;
  try {
    resposta = await fetch(url, { method: 'PUT', headers: { 'Content-Type': tipo }, body: corpo });
  } catch (e) {
    throw Object.assign(new Error(`O armazenamento de fotos não respondeu (${e?.message || e})`), { rede: true, etapa: 'enviar-foto' });
  }
  // falha no storage é sempre tratada como temporária (URL expirada, instabilidade)
  if (!resposta.ok) throw Object.assign(new Error(`Falha no envio da foto (${resposta.status})`), { rede: true, etapa: 'enviar-foto' });
}

/** Anota na tarefa a última falha temporária e avisa o servidor, para o motivo aparecer na tela e nos logs. */
async function registrarTentativa(tarefa, erro) {
  const atual = await atualizar(tarefa.id, (t) => {
    t.tentativas = (t.tentativas ?? 0) + 1;
    t.ultima_falha = { mensagem: erro.message, em: Date.now() };
  });
  const n = atual?.tentativas ?? 0;
  if (n > 3 && n % 10 !== 0) return; // não inunda o log
  api('/api/diagnostico', {
    metodo: 'POST',
    corpo: {
      tarefa: tarefa.id, tipo: tarefa.tipo, etapa: erro.etapa ?? (erro.status ? `api-${erro.status}` : 'api-rede'),
      mensagem: erro.message, tentativas: n, online: navigator.onLine,
      fotos: tarefa.fotos.length, enviadas: tarefa.fotos.filter((f) => f.enviado).length,
    },
  }).catch(() => {});
}

/** Envia direto ao storage (URL assinada) as fotos ainda não enviadas da tarefa. */
async function enviarFotos(tarefa, contexto) {
  for (const foto of tarefa.fotos) {
    if (foto.enviado) continue;
    const assinatura = await api('/api/uploads/presign', {
      metodo: 'POST', corpo: { ...contexto(foto), content_type: foto.content_type },
    });
    await enviarArquivo(assinatura.url_envio, foto.blob, foto.content_type);
    await enviarArquivo(assinatura.url_envio_thumb, foto.thumb, foto.content_type);
    await atualizar(tarefa.id, (t) => {
      const alvo = t.fotos.find((f) => f.uid === foto.uid); // pode ter sido refeita enquanto enviava
      if (alvo) Object.assign(alvo, { enviado: true, r2_key: assinatura.r2_key, thumb_key: assinatura.thumb_key });
    });
  }
  const atual = await obter(tarefa.id);
  return atual && atual.fotos.every((f) => f.enviado) ? atual : null;
}

const paraApi = (f) => ({
  tipo: f.tipo, momento: f.momento, r2_key: f.r2_key, thumb_key: f.thumb_key, capturada_em: f.capturada_em,
});

const processadores = {
  async checklist(t) {
    const pronta = await enviarFotos(t, (f) => ({
      contexto: 'checklist', cavalo_id: t.cavalo_id, mes_ref: t.mes_ref, tipo: f.tipo, n: f.n,
    }));
    if (!pronta?.finalizado) return false; // rascunho: fotos já sobem, checklist ainda não
    try {
      return await api('/api/checklists', {
        metodo: 'POST',
        corpo: { cavalo_id: pronta.cavalo_id, mes_ref: pronta.mes_ref, ...pronta.dados, fotos: pronta.fotos.map(paraApi) },
      });
    } catch (erro) {
      if (erro.status !== 409) throw erro; // 409 = já registrado (reenvio após resposta perdida)
      return true;
    }
  },

  async os_nova(t) {
    let atual = t;
    if (!atual.os_id) {
      const { ordem } = await api('/api/ordens', {
        metodo: 'POST', corpo: { cavalo_id: t.cavalo_id, descricao: t.descricao, chave_cliente: t.id },
      });
      atual = await atualizar(t.id, (x) => { x.os_id = ordem.id; });
    }
    const pronta = await enviarFotos(atual, (f) => ({ contexto: 'os', os_id: atual.os_id, momento: f.momento, n: f.n }));
    if (!pronta) return false;
    if (pronta.fotos.length) {
      await api(`/api/ordens/${pronta.os_id}/fotos`, { metodo: 'POST', corpo: { fotos: pronta.fotos.map(paraApi) } });
    }
    return true;
  },

  async os_concluir(t) {
    const pronta = await enviarFotos(t, (f) => ({ contexto: 'os', os_id: t.os_id, momento: f.momento, n: f.n }));
    if (!pronta) return false;
    await api(`/api/ordens/${t.os_id}/concluir`, {
      metodo: 'POST', corpo: { valor: pronta.valor, fotos: pronta.fotos.map(paraApi) },
    });
    return true;
  },
};

let rodando = null;

/** Resposta do servidor para cada tarefa já enviada nesta sessão (ex.: número da OS gerada). */
export const resultados = new Map();

/** Tenta enviar tudo que está pendente. Seguro chamar a qualquer momento. */
export function sincronizar() {
  rodando ??= (async () => {
    let concluidas = 0;
    try {
      for (const tarefa of await listar()) {
        if (tarefa.falha) continue; // recusada pelo servidor: espera decisão do usuário
        try {
          const resultado = await processadores[tarefa.tipo](tarefa);
          if (resultado) {
            resultados.set(tarefa.id, resultado);
            await remover(tarefa.id);
            concluidas += 1;
          }
        } catch (erro) {
          if (erroTemporario(erro)) {
            await registrarTentativa(tarefa, erro).catch(() => {});
            if (erro.rede) break; // sem conexão: não adianta tentar as outras agora
          } else {
            await atualizar(tarefa.id, (t) => { t.falha = erro.message; });
          }
        }
      }
    } finally {
      rodando = null;
    }
    if (concluidas) window.dispatchEvent(new Event('fila-enviada'));
    return concluidas;
  })();
  return rodando;
}

export function iniciarFila() {
  window.addEventListener('online', sincronizar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  setInterval(sincronizar, 20_000);
  sincronizar();
  navigator.storage?.persist?.(); // pede ao navegador para não descartar a fila
}

/** Tarefas da fila, atualizadas ao vivo. */
export function useFila() {
  const [tarefas, setTarefas] = useState([]);
  useEffect(() => {
    let vivo = true;
    const ler = () => listar().then((t) => vivo && setTarefas(t)).catch(() => {});
    ler();
    ouvintes.add(ler);
    return () => { vivo = false; ouvintes.delete(ler); };
  }, []);
  return tarefas;
}

/** Tarefas que o usuário já finalizou e ainda não chegaram ao servidor. */
export const pendentes = (tarefas) => tarefas.filter((t) => t.finalizado);

export const idChecklist = (cavaloId, mes) => `checklist:${cavaloId}:${mes}`;

/** Para ações do usuário: espera um ciclo que com certeza enxergou a tarefa recém-gravada. */
export async function sincronizarAgora() {
  await sincronizar(); // pode ser um ciclo que já estava em andamento
  return sincronizar();
}
