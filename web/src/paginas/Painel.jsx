import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDados } from '../dados.js';
import { buscaCavalo, dataBR, mesAtual, mesExtenso } from '../util.js';
import { Atencao, Aviso, Chip, SeletorMes } from '../componentes/comuns.jsx';

const FILTROS = [
  ['todos', 'Todos'], ['a_vistoriar', 'A vistoriar'], ['regular', 'Regular'], ['regular_obs', 'Com observação'],
  ['irregular', 'Irregular'], ['pendente', 'Aguardando peça'], ['sem_checklist', 'Sem checklist'],
];

export default function Painel() {
  const [mes, setMes] = useState(mesAtual());
  const [filtro, setFiltro] = useState('todos');
  const [busca, setBusca] = useState('');
  const { dados, erro, carregando } = useDados(`/api/cavalos?mes=${mes}`);
  const navegar = useNavigate();
  const r = dados?.resumo;
  const cavalos = (dados?.cavalos ?? []).filter((c) => buscaCavalo(c, busca) && (filtro === 'todos' || c.status === filtro));

  const cartoes = r && [
    ['Vistoriados no mês', <>{r.vistoriados}<small>/{r.total_ativos}</small></>, `${r.a_vistoriar} a vistoriar, ${r.sem_checklist} sem checklist`, 'destaque'],
    ['Irregulares', r.irregulares, 'com OS aberta', 'irregular'],
    ['Aguardando peça', r.aguardando_peca, 'OS pendente de peça', 'pendente'],
    ['OS em aberto', r.os_abertas, 'abertas e aguardando peça', ''],
  ];

  return (
    <div className="pagina">
      <div className="cabecalho-pagina">
        <div>
          <h1>Painel da frota</h1>
          <p className="suave">{mesExtenso(mes)}{mes !== mesAtual() && ' · situação atual das OS, checklist do mês selecionado'}</p>
        </div>
        <SeletorMes mes={mes} aoMudar={setMes} maximo={mesAtual()} />
      </div>
      <Aviso>{erro}</Aviso>
      {carregando && !dados && <p className="suave">Carregando…</p>}

      {cartoes && (
        <div className="indicadores">
          {cartoes.map(([titulo, valor, ajuda, tom]) => (
            <div key={titulo} className={`indicador ${tom && `indicador-${tom}`}`}>
              <span className="indicador-titulo">{titulo}</span>
              <strong>{valor}</strong>
              <span className="suave pequeno">{ajuda}</span>
            </div>
          ))}
        </div>
      )}

      {dados && (
        <>
          <div className="barra-filtros">
            <input className="busca" type="search" placeholder="Buscar por frota ou placa" value={busca}
              onChange={(e) => setBusca(e.target.value)} aria-label="Buscar por frota ou placa" />
            <div className="filtros filtros-rolagem">
              {FILTROS.map(([id, rotulo]) => (
                <button key={id} className={filtro === id ? 'ativo' : ''} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>
                  {rotulo}{id !== 'todos' && ` (${dados.cavalos.filter((c) => c.status === id).length})`}
                </button>
              ))}
            </div>
          </div>

          <div className="tabela-rolagem">
            <table className="tabela">
              <thead>
                <tr><th>Frota</th><th>Placa</th><th>Situação atual</th><th>Checklist</th><th className="col-larga">Observação</th><th>OS em aberto</th></tr>
              </thead>
              <tbody>
                {cavalos.map((c) => (
                  <tr key={c.id} onClick={() => navegar(`/cavalos/${c.id}`)} className={c.ativo ? '' : 'baixado'}>
                    <td><Link to={`/cavalos/${c.id}`} className="frota-link">{c.frota}</Link></td>
                    <td className="placa">{c.placa} <Atencao texto={c.ponto_atencao} />{!c.ativo && <span className="suave pequeno"> baixado</span>}</td>
                    <td><Chip status={c.status} /></td>
                    <td>{c.situacao === 'sem_checklist' ? '—' : dataBR(c.data_vistoria)}</td>
                    <td className="col-larga">{c.observacao || c.justificativa || ''}</td>
                    <td>{c.os_abertas + c.os_aguardando || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!cavalos.length && <p className="vazio">Nenhum cavalo neste filtro.</p>}
        </>
      )}
    </div>
  );
}
