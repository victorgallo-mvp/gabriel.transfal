import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { frotaGuardada, useDados } from '../dados.js';
import { idChecklist, useFila } from '../fila.js';
import { buscaCavalo, mesAtual, mesExtenso } from '../util.js';
import { Atencao, Aviso, Chip, SeletorMes } from '../componentes/comuns.jsx';

export default function Vistoria() {
  const [mes, setMes] = useState(mesAtual());
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('fazer');
  const { dados, erro, carregando, offline } = useDados(`/api/cavalos?mes=${mes}`, { cache: true, reserva: frotaGuardada });
  const fila = useFila();

  const cavalos = useMemo(() => (dados?.cavalos ?? []).filter((c) => c.ativo).map((c) => {
    const tarefa = fila.find((t) => t.id === idChecklist(c.id, mes));
    const local = !c.situacao && tarefa ? (tarefa.finalizado ? 'enviando' : 'rascunho') : null;
    return { ...c, local, feito: Boolean(c.situacao) || local === 'enviando' };
  }), [dados, fila, mes]);

  const feitos = cavalos.filter((c) => c.feito).length;
  const visiveis = cavalos.filter((c) => buscaCavalo(c, busca)
    && (busca.trim() || filtro === 'todos' || (filtro === 'fazer' ? !c.feito : c.feito)));

  return (
    <div className="pagina pagina-estreita">
      <div className="cabecalho-pagina">
        <div>
          <h1>Vistoria</h1>
          <p className="suave">{mesExtenso(mes)}</p>
        </div>
        <SeletorMes mes={mes} aoMudar={setMes} maximo={mesAtual()} />
      </div>

      <div className="progresso" aria-label={`${feitos} de ${cavalos.length} cavalos com registro no mês`}>
        <div className="progresso-numeros"><strong>{feitos}</strong> de {cavalos.length} com registro no mês</div>
        <div className="progresso-trilho"><div style={{ width: `${cavalos.length ? (feitos / cavalos.length) * 100 : 0}%` }} /></div>
      </div>

      <input className="busca" type="search" inputMode="search" placeholder="Buscar por frota ou placa"
        value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar por frota ou placa" />

      <div className="filtros" role="tablist">
        {[['fazer', `A fazer (${cavalos.length - feitos})`], ['feitos', `Feitos (${feitos})`], ['todos', 'Todos']].map(([id, rotulo]) => (
          <button key={id} role="tab" aria-selected={filtro === id} className={filtro === id ? 'ativo' : ''}
            onClick={() => setFiltro(id)}>{rotulo}</button>
        ))}
      </div>

      {offline && <Aviso tipo="info">Sem conexão: mostrando a última lista guardada no aparelho.</Aviso>}
      <Aviso>{erro}</Aviso>
      {carregando && !dados && <p className="suave">Carregando frota…</p>}

      <ul className="lista">
        {visiveis.map((c) => (
          <li key={c.id}>
            <Link className="linha-cavalo" to={c.situacao ? `/cavalos/${c.id}` : `/vistoria/${c.id}?mes=${mes}`}>
              <span className="frota-numero">{c.frota}</span>
              <span className="linha-cavalo-meio">
                <span className="placa">{c.placa} <Atencao texto={c.ponto_atencao} /></span>
                {c.os_abertas + c.os_aguardando > 0 && <span className="suave pequeno">OS em aberto</span>}
              </span>
              {c.local === 'rascunho' && <span className="chip chip-rascunho">Rascunho</span>}
              {c.local === 'enviando' && <span className="chip chip-enviando">Aguardando envio</span>}
              {!c.local && (c.situacao
                ? <Chip status={c.situacao} />
                : <span className="chip chip-a_vistoriar">A vistoriar</span>)}
            </Link>
          </li>
        ))}
      </ul>
      {dados && !visiveis.length && (
        <p className="vazio">{busca.trim() ? 'Nenhum cavalo com essa frota ou placa.'
          : filtro === 'fazer' ? 'Todos os cavalos ativos já têm registro neste mês.' : 'Nenhum registro ainda neste mês.'}</p>
      )}
    </div>
  );
}
