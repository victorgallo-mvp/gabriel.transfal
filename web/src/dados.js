import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

/** Busca dados da API e recarrega quando a fila offline termina de enviar algo. */
export function useDados(caminho, { cache = false } = {}) {
  const [estado, setEstado] = useState({ dados: null, erro: null, carregando: true, offline: false });

  const carregar = useCallback(async () => {
    if (!caminho) return;
    try {
      const dados = await api(caminho);
      if (cache) localStorage.setItem(`cache:${caminho}`, JSON.stringify(dados));
      setEstado({ dados, erro: null, carregando: false, offline: false });
    } catch (erro) {
      // listas essenciais do pátio caem para a última cópia guardada no aparelho
      let guardado = null;
      if (cache) try { guardado = JSON.parse(localStorage.getItem(`cache:${caminho}`)); } catch { /* sem cópia */ }
      setEstado((anterior) => ({
        dados: guardado ?? anterior.dados, erro: guardado ? null : erro.message, carregando: false, offline: Boolean(guardado),
      }));
    }
  }, [caminho, cache]);

  useEffect(() => {
    setEstado((e) => ({ ...e, carregando: true }));
    carregar();
    window.addEventListener('fila-enviada', carregar);
    window.addEventListener('online', carregar);
    return () => {
      window.removeEventListener('fila-enviada', carregar);
      window.removeEventListener('online', carregar);
    };
  }, [carregar]);

  return { ...estado, recarregar: carregar };
}
