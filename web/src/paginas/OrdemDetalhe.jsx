import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useDados } from '../dados.js';
import { useSessao } from '../sessao.jsx';
import { atualizar, obter, remover, sincronizarPorAte, useFila } from '../fila.js';
import { dataHoraBR, diaBR, lerValor, moeda, novoId, numeroOS } from '../util.js';
import { Aviso, Chip, FotosLocais, Miniaturas, useCamera } from '../componentes/comuns.jsx';

export default function OrdemDetalhe() {
  const { id } = useParams();
  const { admin } = useSessao();
  const navegar = useNavigate();
  const { dados, erro, recarregar } = useDados(`/api/ordens/${id}`);
  const idTarefa = `os_concluir:${id}`;
  const naFila = useFila().find((t) => t.id === idTarefa);
  const [valor, setValor] = useState('');
  const [fotos, setFotos] = useState([]);
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState(null);
  const camera = useCamera(async (foto) => setFotos((f) => [...f, { ...foto, uid: novoId(), momento: 'depois', enviado: false }]), { referencia: fotos.at(-1)?.capturada_em });

  if (erro && !dados) return <div className="pagina"><Aviso>{erro}</Aviso></div>;
  if (!dados) return <div className="pagina"><p className="suave">Carregando…</p></div>;
  const o = dados.ordem;
  const valorLido = lerValor(valor);

  const mudarStatus = async (status) => {
    setOcupado(true);
    setFalha(null);
    try {
      await api(`/api/ordens/${o.id}`, { metodo: 'PATCH', corpo: { status } });
      await recarregar();
    } catch (e) {
      setFalha(e.message);
    } finally {
      setOcupado(false);
    }
  };

  const excluir = async () => {
    const aviso = o.checklist_id
      ? ' Ela foi gerada por um checklist irregular; o checklist continua registrado como irregular.'
      : '';
    if (!window.confirm(`Excluir a ${numeroOS(o.numero)} da frota ${o.frota}? As fotos dela saem junto e não dá para desfazer.${aviso}`)) return;
    setOcupado(true);
    setFalha(null);
    try {
      await api(`/api/ordens/${o.id}`, { metodo: 'DELETE' });
      navegar('/os', { replace: true });
    } catch (e) {
      setFalha(e.message);
      setOcupado(false);
    }
  };

  const concluir = async () => {
    setOcupado(true);
    setFalha(null);
    await atualizar(idTarefa, () => {}, {
      tipo: 'os_concluir', finalizado: true, os_id: o.id, valor: valorLido,
      rotulo: `Concluir ${numeroOS(o.numero)} · Frota ${o.frota}`, fotos: fotos.map((f, i) => ({ ...f, n: i + 1 })),
    });
    await sincronizarPorAte(8000);
    const resto = await obter(idTarefa);
    if (resto?.falha) {
      setFalha(resto.falha);
      await remover(idTarefa);
    } else {
      setFotos([]);
      await recarregar();
    }
    setOcupado(false);
  };

  return (
    <div className="pagina pagina-media com-barra">
      <Link to="/os" className="voltar">‹ Ordens de serviço</Link>
      <div className="cabecalho-pagina">
        <div>
          <h1>{numeroOS(o.numero)}</h1>
          <p><Link to={`/cavalos/${o.cavalo_id}`}>Frota {o.frota}</Link> · <span className="placa">{o.placa}</span></p>
        </div>
        <Chip status={o.status} os />
      </div>
      {camera.campo}

      <section className="cartao">
        <span className="evento-tipo">{o.checklist_id ? 'Gerada por checklist irregular' : 'OS avulsa'} · aberta em {dataHoraBR(o.aberta_em)}</span>
        <p className="destaque">{o.descricao}</p>
        {o.status === 'concluida' && (
          <p>Concluída em {o.origem === 'importado' ? diaBR(o.concluida_em) : dataHoraBR(o.concluida_em)} · <strong>{o.valor == null ? 'valor não registrado (histórico)' : moeda(o.valor)}</strong></p>
        )}
      </section>

      <section className="cartao antes-depois">
        <div>
          <h3>Antes</h3>
          {o.fotos_antes.length ? <Miniaturas fotos={o.fotos_antes} /> : <p className="suave">Sem fotos do antes.</p>}
        </div>
        <div>
          <h3>Depois</h3>
          {o.fotos_depois.length ? <Miniaturas fotos={o.fotos_depois} /> : <p className="suave">{o.status === 'concluida' ? 'Sem fotos do depois.' : 'Entram na conclusão.'}</p>}
        </div>
      </section>

      <Aviso>{falha}</Aviso>
      {naFila && <Aviso tipo="info">Conclusão guardada no aparelho, aguardando conexão para enviar.</Aviso>}

      {admin && o.status !== 'concluida' && !naFila && (
        <>
          <section className="cartao">
            <h2>Andamento</h2>
            <div className="acoes">
              {o.status === 'aberta'
                ? <button className="botao" disabled={ocupado} onClick={() => mudarStatus('aguardando_peca')}>Marcar como aguardando peça</button>
                : <button className="botao" disabled={ocupado} onClick={() => mudarStatus('aberta')}>Peça chegou: voltar para aberta</button>}
            </div>
          </section>
          <section className="cartao">
            <h2>Concluir serviço</h2>
            <label>Valor do serviço (R$)
              <input inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} />
            </label>
            <h3>Fotos do depois (1 a 4)</h3>
            {camera.origem}
            <FotosLocais fotos={fotos} maximo={4} processando={camera.processando} rotulo="Depois"
              aoAdicionar={() => camera.abrir()} aoRemover={(f) => setFotos((l) => l.filter((x) => x.uid !== f.uid))} />
            <Aviso>{camera.erro}</Aviso>
            <p className="suave pequeno">Ao concluir, o cavalo volta a regular se não houver outra OS em aberto.</p>
          </section>
          <div className="barra-acao">
            <button className="botao botao-primario botao-grande" onClick={concluir}
              disabled={ocupado || valorLido == null || !fotos.length || camera.processando}>
              {ocupado ? 'Enviando…' : valorLido == null ? 'Informe o valor' : !fotos.length ? 'Adicione a foto do depois' : `Concluir OS · ${moeda(valorLido)}`}
            </button>
          </div>
        </>
      )}
      {admin && !naFila && (
        <p className="zona-perigo">
          <button className="botao-texto perigo" disabled={ocupado} onClick={excluir}>Excluir esta OS</button>
        </p>
      )}
    </div>
  );
}
