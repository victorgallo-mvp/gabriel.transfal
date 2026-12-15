import { createContext, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const Contexto = createContext(null);
export const useSessao = () => useContext(Contexto);

const CHAVE = 'usuario';
const guardado = () => {
  try { return JSON.parse(localStorage.getItem(CHAVE)); } catch { return null; }
};

export function ProvedorSessao({ children }) {
  // abre na hora com o último usuário guardado; a conferência com o servidor acontece por trás
  const [usuario, setUsuario] = useState(() => guardado() ?? undefined); // undefined = carregando

  const definir = (u) => {
    if (u) localStorage.setItem(CHAVE, JSON.stringify(u));
    else localStorage.removeItem(CHAVE);
    setUsuario(u);
  };

  useEffect(() => {
    api('/api/auth/me')
      .then((r) => definir(r.usuario))
      // sem internet, mantém o último usuário para o app continuar abrindo no pátio
      .catch((erro) => (erro.status === 401 ? definir(null) : setUsuario(guardado())));
    // (sem sessão guardada e sem rede, cai na tela de login depois do limite de tempo)
    const expirou = () => definir(null);
    window.addEventListener('sessao-expirada', expirou);
    return () => window.removeEventListener('sessao-expirada', expirou);
  }, []);

  const entrar = async (email, senha) => {
    const r = await api('/api/auth/login', { metodo: 'POST', corpo: { email, senha } });
    definir(r.usuario);
  };
  const sair = async () => {
    await api('/api/auth/logout', { metodo: 'POST' }).catch(() => {});
    definir(null);
  };

  return (
    <Contexto.Provider value={{ usuario, admin: usuario?.role === 'admin', entrar, sair }}>
      {children}
    </Contexto.Provider>
  );
}
