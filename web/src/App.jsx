import { useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useSessao } from './sessao.jsx';
import { fotosPausadas, pendentes, progressoFotos, sincronizar, useFila } from './fila.js';
import Login from './paginas/Login.jsx';
import Vistoria from './paginas/Vistoria.jsx';
import VistoriaFluxo from './paginas/VistoriaFluxo.jsx';
import Painel from './paginas/Painel.jsx';
import Historico from './paginas/Historico.jsx';
import Ordens from './paginas/Ordens.jsx';
import OrdemNova from './paginas/OrdemNova.jsx';
import OrdemDetalhe from './paginas/OrdemDetalhe.jsx';
import Relatorios from './paginas/Relatorios.jsx';
import Frota from './paginas/Frota.jsx';
import ChecklistEditar from './paginas/ChecklistEditar.jsx';
import Envios from './paginas/Envios.jsx';
import Indicadores from './paginas/Indicadores.jsx';
import { VisorArquivo } from './componentes/arquivo.jsx';
import { aplicarVersaoNova } from './versao.js';

const Icone = ({ d }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const ICONES = {
  vistoria: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  painel: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  os: 'M14.5 5.5a4 4 0 0 0-5 5L4 16v4h4l5.500-5.500a4 4 0 0 0 5-5l-2.500 2.500-2.500-.5-.5-2.500z',
  relatorios: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  indicadores: 'M4 19h16M5 15l4-5 4 3 6-8M19 5v4M19 5h-4',
  frota: 'M3 7h11v9H3zM14 10h4l3 3v3h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
};

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const mudar = () => setOnline(navigator.onLine);
    window.addEventListener('online', mudar);
    window.addEventListener('offline', mudar);
    return () => { window.removeEventListener('online', mudar); window.removeEventListener('offline', mudar); };
  }, []);
  return online;
}

function Casca() {
  const { usuario, admin, sair } = useSessao();
  const online = useOnline();
  const tarefas = useFila();
  const fila = pendentes(tarefas);
  const progresso = progressoFotos(tarefas);
  const itens = [
    admin && ['/vistoria', 'Vistoria', ICONES.vistoria],
    ['/painel', 'Painel', ICONES.painel],
    ['/os', 'Ordens', ICONES.os],
    ['/relatorios', 'Relatórios', ICONES.relatorios],
    ['/indicadores', 'Indicadores', ICONES.indicadores],
    admin && ['/frota', 'Frota', ICONES.frota],
  ].filter(Boolean);

  return (
    <div className="casca">
      <header className="topo">
        <div className="topo-marca">
          <span className="logo">potentia</span>
          <span className="topo-sub">Checklist de Frota</span>
        </div>
        <div className="conta">
          <span className="avatar" aria-hidden="true">{usuario.nome[0]}</span>
          <span className="conta-nome">{usuario.nome}{!admin && ', acesso de visualização'}</span>
          <button className="botao-texto" onClick={sair}>Sair</button>
        </div>
      </header>
      <nav className="menu" aria-label="Seções">
        {itens.map(([para, rotulo, icone]) => (
          <NavLink key={para} to={para}><Icone d={icone} /><span>{rotulo}</span></NavLink>
        ))}
      </nav>
      {(!online || fila.length > 0) && (
        <NavLink to={admin ? '/envios' : '#'} className={`faixa ${online ? 'faixa-fila' : 'faixa-offline'}`}
          onClick={() => sincronizar({ forcar: true })}>
          {!online && 'Sem internet. '}
          {fila.length === 0 && 'O que você registrar fica guardado e é enviado quando a conexão voltar.'}
          {fila.length > 0 && (online && progresso.total > 0
            ? (fotosPausadas()
              ? `Sinal fraco: ${progresso.total - progresso.enviadas} fotos guardadas no aparelho. Toque para tentar enviar agora.`
              : `Enviando fotos: ${progresso.enviadas} de ${progresso.total}. Mantenha o app aberto.`)
            : `${fila.length} ${fila.length === 1 ? 'registro guardado' : 'registros guardados'} no aparelho, aguardando envio.`)}
          {fila.length > 0 && progresso.total > 0 && (
            <span className="faixa-barra" aria-hidden="true"><span style={{ width: `${(100 * progresso.enviadas) / progresso.total}%` }} /></span>
          )}
        </NavLink>
      )}
      <main className="conteudo"><Outlet /></main>
    </div>
  );
}

const SoAdmin = () => (useSessao().admin ? <Outlet /> : <Navigate to="/painel" replace />);

export default function App() {
  const { usuario, admin } = useSessao();
  const { pathname } = useLocation();
  useEffect(() => { aplicarVersaoNova(); }, [pathname]); // versão nova entra ao sair de uma tela de trabalho
  if (usuario === undefined) return <div className="carregando-tela">Carregando…</div>;
  if (!usuario) return <Login />;
  return (
    <>
    <VisorArquivo />
    <Routes>
      <Route element={<Casca />}>
        <Route index element={<Navigate to={admin ? '/vistoria' : '/painel'} replace />} />
        <Route path="painel" element={<Painel />} />
        <Route path="cavalos/:id" element={<Historico />} />
        <Route path="os" element={<Ordens />} />
        <Route path="os/:id" element={<OrdemDetalhe />} />
        <Route path="relatorios" element={<Relatorios />} />
        <Route path="indicadores" element={<Indicadores />} />
        <Route element={<SoAdmin />}>
          <Route path="vistoria" element={<Vistoria />} />
          <Route path="vistoria/:id" element={<VistoriaFluxo />} />
          <Route path="os/nova" element={<OrdemNova />} />
          <Route path="frota" element={<Frota />} />
          <Route path="checklists/:id/editar" element={<ChecklistEditar />} />
          <Route path="envios" element={<Envios />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
    </>
  );
}
