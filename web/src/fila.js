// Fila de envio offline. Tudo que o Gabriel registra no pátio (fotos, checklist, OS)
// é gravado primeiro no aparelho (IndexedDB) e só sai da fila depois que o servidor
// confirma. Sem internet, fica guardado e é reenviado sozinho quando a conexão volta.
import { useEffect, useState } from 'react';
import { api, erroTemporario } from './api.js';

const BANCO = 'checklist-frota';
const LOJA = 'tarefas';
// As fotos em tamanho cheio ficam numa loja separada: a tela relê a lista de tarefas o tempo
// todo, e com as fotos dentro isso eram dezenas de MB a cada leitura (o app ia ficando lento).
const FOTOS = 'fotos';
let bancoPromessa;

const abrir = (versao, aoSubir) => new Promise((ok, falha) => {
  const pedido = versao ? indexedDB.open(BANCO, versao) : indexedDB.open(BANCO);
  pedido.onupgradeneeded = (e) => aoSubir?.(pedido.result, pedido.transaction, e.oldVersion);
  pedido.onsuccess = () => { pedido.result.onversionchange = () => pedido.result.close(); ok(pedido.result); };
  pedido.onerror = () => falha(pedido.error);
});

/** v1 -> v2: tira as fotos de dentro das tarefas, na mesma transação (ou muda tudo, ou nada). */
function migrar(db, transacao, versaoAnterior) {
  if (versaoAnterior < 1) db.createObjectStore(LOJA, { keyPath: 'id' });
  if (versaoAnterior >= 2) return;
  const fotos = db.createObjectStore(FOTOS, { keyPath: 'uid' });
  if (versaoAnterior < 1) return;
  transacao.objectStore(LOJA).openCursor().onsuccess = (e) => {
    const cursor = e.target.result;
    if (!cursor) return;
    const tarefa = cursor.value;
    let mudou = false;
    for (const f of tarefa.fotos ?? []) {
      if (!f.blob) continue;
      f.uid ??= `m${Date.now()}${Math.random().toString(36).slice(2)}`;
      fotos.put({ uid: f.uid, blob: f.blob });
      delete f.blob;
      mudou = true;
    }
    if (mudou) cursor.update(tarefa);
    cursor.continue();
  };
}

function banco() {
  // se a migração falhar (ex.: falta de espaço), segue no formato antigo em vez de travar a fila
  bancoPromessa ??= abrir(2, migrar).catch(() => abrir());
  return bancoPromessa;
}

async function tx(modo, fn) {
  const db = await banco();
  const lojas = db.objectStoreNames.contains(FOTOS) ? [LOJA, FOTOS] : [LOJA];
  return new Promise((ok, falha) => {
    const t = db.transaction(lojas, modo);
    let resultado;
    t.oncomplete = () => ok(resultado);
    t.onerror = t.onabort = () => falha(t.error);
    fn(t.objectStore(LOJA), (r) => { resultado = r; }, lojas.length > 1 ? t.objectStore(FOTOS) : null);
  });
}

const ouvintes = new Set();
const avisar = () => ouvintes.forEach((fn) => fn());

export const listar = () => tx('readonly', (loja, ok) => { loja.getAll().onsuccess = (e) => ok(e.target.result); });
export const obter = (id) => tx('readonly', (loja, ok) => { loja.get(id).onsuccess = (e) => ok(e.target.result); });

export async function remover(id) {
  await tx('readwrite', (loja, ok, fotos) => {
    loja.get(id).onsuccess = (e) => {
      for (const f of e.target.result?.fotos ?? []) fotos?.delete(f.uid);
      loja.delete(id);
    };
  });
  avisar();
}

/** Bytes da foto em tamanho cheio (a miniatura fica na própria tarefa). */
export const lerFoto = (foto) => (foto.blob
  ? Promise.resolve(foto.blob) // formato antigo
  : tx('readonly', (loja, ok, fotos) => {
    if (fotos) fotos.get(foto.uid).onsuccess = (e) => ok(e.target.result?.blob ?? null);
  }));

/** Lê, altera e grava na mesma transação (a tela e o envio em segundo plano não se atropelam). */
export async function atualizar(id, alterar, inicial) {
  const resultado = await tx('readwrite', (loja, ok, fotos) => {
    loja.get(id).onsuccess = (e) => {
      const tarefa = e.target.result ?? (inicial ? { id, criado_em: Date.now(), fotos: [], ...inicial } : null);
      if (!tarefa) return ok(null);
      const sobras = new Set((e.target.result?.fotos ?? []).map((f) => f.uid));
      alterar(tarefa);
      tarefa.fotos = (tarefa.fotos ?? []).map((f) => {
        sobras.delete(f.uid);
        if (!fotos || !f.blob) return f;
        const { blob, ...leve } = f; // foto nova: os bytes vão para a loja de fotos
        fotos.put({ uid: f.uid, blob });
        return leve;
      });
      for (const uid of sobras) fotos?.delete(uid); // foto removida ou refeita
      loja.put(tarefa);
      ok(tarefa);
    };
  });
  avisar();
  return resultado;
}

const TEMPO_FOTO = 90_000; // sem limite, uma foto pendurada em sinal fraco travava a fila inteira

export async function enviarArquivo(url, conteudo, tipo) {
  let corpo;
  try {
    // lê os bytes antes de enviar: separa "foto ilegível no aparelho" de "falha de rede"
    corpo = conteudo instanceof Blob ? await conteudo.arrayBuffer() : conteudo;
  } catch (e) {
    throw Object.assign(new Error(`Foto ilegível no aparelho (${e?.message || e})`), { rede: true, etapa: 'ler-foto' });
  }
  if (!corpo) throw Object.assign(new Error('Foto não encontrada no aparelho'), { rede: true, etapa: 'ler-foto' });
  let resposta;
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), TEMPO_FOTO);
  try {
    resposta = await fetch(url, { method: 'PUT', headers: { 'Content-Type': tipo }, body: corpo, signal: controle.signal });
  } catch (e) {
    const motivo = controle.signal.aborted ? 'sinal fraco, passou do tempo limite' : (e?.message || e);
    throw Object.assign(new Error(`O armazenamento de fotos não respondeu (${motivo})`), { rede: true, etapa: 'enviar-foto' });
  } finally {
    clearTimeout(relogio);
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

const PARALELO = 2;
// Sinal fraco: depois de uma foto que não sobe, as fotos esperam um pouco (os dados continuam indo).
const PAUSA_FOTOS = 120_000;
let fotosPausadasAte = 0;
export const fotosPausadas = () => Date.now() < fotosPausadasAte;

/**
 * Envia direto ao storage (URL assinada) as fotos ainda não enviadas, até 3 ao mesmo tempo.
 * Uma foto que falha não segura as outras; o primeiro erro volta em `erro`.
 */
async function subirFotos(tarefa, contexto) {
  if (fotosPausadas()) return { tarefa, erro: null };
  const faltam = tarefa.fotos.filter((f) => !f.enviado);
  let erro = null;
  const trabalhar = async () => {
    for (let foto = faltam.shift(); foto; foto = faltam.shift()) {
      try {
        const assinatura = await api('/api/uploads/presign', {
          metodo: 'POST', corpo: { ...contexto(foto), content_type: foto.content_type },
        });
        await enviarArquivo(assinatura.url_envio, await lerFoto(foto), foto.content_type);
        await enviarArquivo(assinatura.url_envio_thumb, foto.thumb, foto.content_type);
        const uid = foto.uid;
        await atualizar(tarefa.id, (t) => {
          const alvo = t.fotos.find((f) => f.uid === uid); // pode ter sido refeita enquanto enviava
          if (alvo) Object.assign(alvo, { enviado: true, r2_key: assinatura.r2_key, thumb_key: assinatura.thumb_key });
        });
      } catch (e) {
        erro ??= e;
        if (e.etapa === 'enviar-foto') fotosPausadasAte = Date.now() + PAUSA_FOTOS;
        if ((e.rede && !e.etapa) || e.etapa === 'enviar-foto') faltam.length = 0; // sem sinal: não adianta insistir agora
      }
    }
  };
  await Promise.all(Array.from({ length: PARALELO }, trabalhar));
  return { tarefa: await obter(tarefa.id), erro };
}

/** Para as OS: só segue quando todas as fotos subiram. */
async function enviarFotos(tarefa, contexto) {
  const { tarefa: atual, erro } = await subirFotos(tarefa, contexto);
  if (erro) throw erro;
  return atual && atual.fotos.every((f) => f.enviado) ? atual : null;
}

const paraApi = (f) => ({
  tipo: f.tipo, momento: f.momento, r2_key: f.r2_key, thumb_key: f.thumb_key, capturada_em: f.capturada_em,
});

/** Resposta do servidor para cada tarefa já registrada nesta sessão (ex.: número da OS gerada). */
export const resultados = new Map();

const registrando = new Set();

/**
 * Dados primeiro: registra o checklist (e a OS, se irregular) sem esperar as fotos.
 * As que já subiram vão junto; as outras o servidor fica aguardando.
 * Devolve a tarefa atualizada, ou null se ela terminou aqui.
 */
export async function registrarChecklist(id, limite) {
  if (registrando.has(id)) return obter(id);
  registrando.add(id);
  try {
    const t = await obter(id);
    if (!t?.finalizado || t.checklist_id || t.tipo !== 'checklist') return t;
    const enviadas = new Set(t.fotos.filter((f) => f.enviado).map((f) => f.uid));
    let resposta;
    try {
      resposta = await api('/api/checklists', {
        metodo: 'POST', limite,
        corpo: {
          cavalo_id: t.cavalo_id, mes_ref: t.mes_ref, ...t.dados,
          fotos: t.fotos.map((f) => (enviadas.has(f.uid) ? paraApi(f) : { tipo: f.tipo, capturada_em: f.capturada_em })),
        },
      });
    } catch (erro) {
      // 409 = já registrado (reenvio após resposta perdida): segue mandando as fotos que faltarem
      if (erro.status !== 409 || !erro.dados?.checklist_id) throw erro;
      if (!erro.dados.fotos_pendentes) { await remover(id); return null; }
      resposta = { checklist: { id: erro.dados.checklist_id }, ordem: null };
      enviadas.clear();
    }
    resultados.set(id, resposta);
    window.dispatchEvent(new Event('fila-enviada'));
    if (enviadas.size === t.fotos.length) { await remover(id); return null; }
    return atualizar(id, (x) => {
      x.checklist_id = resposta.checklist.id;
      x.ordem = resposta.ordem ? { id: resposta.ordem.id, numero: resposta.ordem.numero } : null;
      for (const f of x.fotos) if (enviadas.has(f.uid)) f.registrada = true;
    });
  } finally {
    registrando.delete(id);
  }
}

const processadores = {
  async checklist(t) {
    let atual = t;
    if (atual.finalizado && !atual.checklist_id) {
      atual = await registrarChecklist(t.id);
      if (!atual) return true;
      if (!atual.checklist_id) return false; // outro ciclo está registrando
    }
    // rascunho: as fotos só sobem depois de finalizar, para não disputar o sinal com a vistoria
    if (!atual.finalizado) return false;
    const { tarefa: depois, erro } = await subirFotos(atual, (f) => ({
      contexto: 'checklist', cavalo_id: t.cavalo_id, mes_ref: t.mes_ref, tipo: f.tipo, n: f.n,
    }));
    if (!depois?.checklist_id) {
      if (erro) throw erro;
      return false;
    }
    // entrega ao servidor as fotos que acabaram de subir, mesmo que outras tenham falhado
    const novas = depois.fotos.filter((f) => f.enviado && !f.registrada);
    if (novas.length) {
      await api(`/api/checklists/${depois.checklist_id}/fotos`, { metodo: 'POST', corpo: { fotos: novas.map(paraApi) } });
      const uids = new Set(novas.map((f) => f.uid));
      await atualizar(t.id, (x) => { for (const f of x.fotos) if (uids.has(f.uid)) f.registrada = true; });
    }
    if (erro) throw erro;
    return depois.fotos.every((f) => f.enviado);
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

/** Mantém a tela acesa enquanto há envio em andamento (o iPhone pausa o envio se a tela apagar). */
let trava = null;
async function manterTelaAcesa(ligar) {
  try {
    if (ligar && !trava && document.visibilityState === 'visible') {
      trava = await navigator.wakeLock?.request('screen');
      trava?.addEventListener('release', () => { trava = null; });
    } else if (!ligar && trava) {
      await trava.release();
      trava = null;
    }
  } catch { /* sem suporte ou negado: segue sem */ }
}

let rodando = null;

/** Tenta enviar tudo que está pendente. Seguro chamar a qualquer momento. forcar = ignora a pausa das fotos. */
export function sincronizar({ forcar = false } = {}) {
  if (forcar === true) fotosPausadasAte = 0;
  rodando ??= (async () => {
    let concluidas = 0;
    const tratar = async (tarefa, erro) => {
      if (!erroTemporario(erro)) {
        await atualizar(tarefa.id, (t) => { t.falha = erro.message; });
        return false;
      }
      await registrarTentativa(tarefa, erro).catch(() => {});
      return Boolean(erro.rede && !erro.etapa); // API inalcançável: para o ciclo
    };
    try {
      const tarefas = (await listar()).filter((t) => !t.falha); // recusada pelo servidor espera decisão do usuário
      if (tarefas.some((t) => t.finalizado)) manterTelaAcesa(true);

      // 1ª passada, leve: registra todos os checklists finalizados antes de qualquer foto
      let semApi = false;
      for (const t of tarefas) {
        if (t.tipo !== 'checklist' || !t.finalizado || t.checklist_id) continue;
        try { await registrarChecklist(t.id); } catch (erro) { semApi = await tratar(t, erro); }
        if (semApi) break;
      }

      // 2ª passada: fotos e o restante
      for (const ref of semApi ? [] : tarefas) {
        const tarefa = await obter(ref.id);
        if (!tarefa || tarefa.falha) continue;
        try {
          const resultado = await processadores[tarefa.tipo](tarefa);
          if (resultado) {
            if (!resultados.has(tarefa.id)) resultados.set(tarefa.id, resultado);
            await remover(tarefa.id);
            concluidas += 1;
          }
        } catch (erro) {
          if (await tratar(tarefa, erro)) break;
        }
      }
    } finally {
      rodando = null;
      if (!(await listar().catch(() => [])).some((t) => t.finalizado && !t.falha)) manterTelaAcesa(false);
    }
    if (concluidas) window.dispatchEvent(new Event('fila-enviada'));
    return concluidas;
  })();
  return rodando;
}

export function iniciarFila() {
  window.addEventListener('online', () => sincronizar({ forcar: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  setInterval(() => sincronizar(), 20_000);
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

/** Tarefas que o usuário já finalizou e ainda não chegaram inteiras ao servidor. */
export const pendentes = (tarefas) => tarefas.filter((t) => t.finalizado);

/** Andamento das fotos das tarefas finalizadas: { total, enviadas }. */
export const progressoFotos = (tarefas) => pendentes(tarefas).reduce((p, t) => ({
  total: p.total + t.fotos.length, enviadas: p.enviadas + t.fotos.filter((f) => f.enviado).length,
}), { total: 0, enviadas: 0 });

export const idChecklist = (cavaloId, mes) => `checklist:${cavaloId}:${mes}`;

/** Para ações do usuário: espera um ciclo que com certeza enxergou a tarefa recém-gravada. */
export async function sincronizarAgora() {
  await sincronizar({ forcar: true }); // pode ser um ciclo que já estava em andamento
  return sincronizar({ forcar: true });
}

/** Para telas que só precisam dar uma chance ao envio, sem prender o usuário em sinal fraco. */
export const sincronizarPorAte = (ms) => Promise.race([sincronizarAgora(), new Promise((ok) => setTimeout(ok, ms))]);
