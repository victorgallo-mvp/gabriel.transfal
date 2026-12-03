import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDados } from '../dados.js';
import { useSessao } from '../sessao.jsx';
import { useFila } from '../fila.js';
import { diaBR, moeda, numeroOS } from '../util.js';
import { Aviso, Chip } from '../componentes/comuns.jsx';

const ABAS = [['em_aberto', 'Em aberto'], ['aberta', 'Abertas'], ['aguardando_peca', 'Aguardando peça'], ['concluida', 'Concluídas']];

export default function Ordens() {
  const { admin } = useSessao();
  const [aba, setAba] = useState('em_aberto');
  const { dados, erro, carregando } = useDados(`/api/ordens?status=${aba}`);
  const naFila = useFila().filter((t) => t.tipo === 'os_nova');

  return (
    <div className="pagina pagina-media">
      <div className="cabecalho-pagina">
        <h1>Ordens de serviço</h1>
        {admin && <Link className="botao botao-primario" to="/os/nova">Nova OS</Link>}
      </div>
      <div className="filtros filtros-rolagem">
        {ABAS.map(([id, rotulo]) => (
          <button key={id} className={aba === id ? 'ativo' : ''} aria-pressed={aba === id} onClick={() => setAba(id)}>{rotulo}</button>
        ))}
      </div>
      <Aviso>{erro}</Aviso>
      {naFila.map((t) => (
        <div key={t.id} className="cartao cartao-fila">
          <strong>{t.rotulo}</strong>
          <p>{t.descricao}</p>
          <span className="chip chip-enviando">{t.falha ? `Recusada: ${t.falha}` : 'Aguardando envio'}</span>
        </div>
      ))}
      {carregando && !dados && <p className="suave">Carregando…</p>}
      <ul className="lista lista-cartoes">
        {dados?.ordens.map((o) => (
          <li key={o.id}>
            <Link to={`/os/${o.id}`} className="cartao cartao-os">
              {(o.fotos_depois[0] ?? o.fotos_antes[0]) && <img src={(o.fotos_depois[0] ?? o.fotos_antes[0]).thumb_url} alt="" loading="lazy" />}
              <div className="cartao-os-texto">
                <div className="evento-topo">
                  <strong>{numeroOS(o.numero)} · Frota {o.frota}</strong>
                  <Chip status={o.status} os />
                </div>
                <p>{o.descricao}</p>
                <span className="suave pequeno">
                  {o.placa} · aberta em {diaBR(o.aberta_em)}
                  {o.status === 'concluida' && ` · concluída em ${diaBR(o.concluida_em)} · ${o.valor == null ? 'sem valor registrado' : moeda(o.valor)}`}
                  {!o.checklist_id && ' · avulsa'}
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {dados && !dados.ordens.length && !naFila.length && <p className="vazio">Nenhuma ordem de serviço nesta lista.</p>}
    </div>
  );
}
