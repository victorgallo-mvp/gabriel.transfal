import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const ler = (chave) => {
  try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; }
};
const gravar = (chave, valor) => {
  try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* aparelho sem espaço: segue sem cópia */ }
};

const CHAVE_FROTA = 'cache:frota';

/**
 * Lista da frota sem depender do mês: no dia 1º, sem internet, ainda não existe cópia do
 * mês novo. Devolve os cavalos da última lista vista, todos como "a vistoriar".
 */
export function frotaGuardada(caminho) {
  const cavalos = ler(CHAVE_FROTA);
  const mes = new URLSearchParams(caminho.split('?')[1]).get('mes');
  if (!cavalos || !mes) return null;
  return {
    mes,
    resumo: null,
    cavalos: cavalos.map((c) => ({
      ...c, checklist_id: null, situacao: null, data_vistoria: null, fotos_pendentes: 0,
      os_abertas: 0, os_aguardando: 0, status: 'a_vistoriar',
    })),
  };
}

/**
 * Busca dados da API e recarrega quando a fila offline termina de enviar algo.
 * Com cache, mostra na hora a última cópia do aparelho e atualiza por trás; `offline`
 * fica true enquanto o que está na tela não veio do servidor nesta abertura.
 */
export function useDados(caminho, { cache = false, reserva } = {}) {
  const copia = useCallback(
    () => (cache && caminho ? ler(`cache:${caminho}`) ?? reserva?.(caminho) ?? null : null),
    [caminho, cache, reserva],
  );
  const [estado, setEstado] = useState(() => {
    const dados = copia();
    return { caminho, dados, erro: null, carregando: true, offline: false };
  });

  const carregar = useCallback(async () => {
    if (!caminho) return;
    try {
      const dados = await api(caminho);
      if (cache) {
        gravar(`cache:${caminho}`, dados);
        if (caminho.startsWith('/api/cavalos?') && Array.isArray(dados?.cavalos)) {
          gravar(CHAVE_FROTA, dados.cavalos.map(({ id, frota, placa, ativo, ponto_atencao }) => ({ id, frota, placa, ativo, ponto_atencao })));
        }
      }
      setEstado({ caminho, dados, erro: null, carregando: false, offline: false });
    } catch (erro) {
      // listas essenciais do pátio ficam com a cópia guardada no aparelho
      const guardado = copia();
      setEstado((anterior) => {
        const dados = guardado ?? (anterior.caminho === caminho ? anterior.dados : null);
        return { caminho, dados, erro: dados && cache ? null : erro.message, carregando: false, offline: Boolean(dados && cache) };
      });
    }
  }, [caminho, cache, copia]);

  useEffect(() => {
    // troca de endereço (ex.: outro mês): mostra a cópia desse endereço enquanto busca
    setEstado((e) => (e.caminho === caminho ? { ...e, carregando: true }
      : { caminho, dados: copia() ?? (cache ? null : e.dados), erro: null, carregando: true, offline: false }));
    carregar();
    window.addEventListener('fila-enviada', carregar);
    window.addEventListener('online', carregar);
    return () => {
      window.removeEventListener('fila-enviada', carregar);
      window.removeEventListener('online', carregar);
    };
  }, [carregar, caminho, copia]);

  return { ...estado, recarregar: carregar };
}
