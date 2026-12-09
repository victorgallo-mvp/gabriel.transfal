import { Link, useParams } from 'react-router-dom';
import { useDados } from '../dados.js';
import { useSessao } from '../sessao.jsx';
import { urlApi } from '../api.js';
import { NOME_FOTO, STATUS, dataBR, diaBR, mesExtenso, moeda, numeroOS } from '../util.js';
import { Atencao, Aviso, Chip, Miniaturas } from '../componentes/comuns.jsx';
import { LinkArquivo } from '../componentes/arquivo.jsx';

export default function Historico() {
  const { id } = useParams();
  const { admin } = useSessao();
  const { dados, erro } = useDados(`/api/cavalos/${id}/historico`);
  if (erro) return <div className="pagina"><Aviso>{erro}</Aviso></div>;
  if (!dados) return <div className="pagina"><p className="suave">Carregando…</p></div>;
  const { cavalo, checklists, ordens } = dados;

  // linha do tempo única: checklists e OS, do mais recente para o mais antigo
  const eventos = [
    ...checklists.map((c) => ({ tipo: 'checklist', quando: c.data_vistoria ?? `${c.mes_ref}-01`, item: c })),
    ...ordens.map((o) => ({ tipo: 'os', quando: new Date(o.aberta_em).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }), item: o })),
  ].sort((a, b) => (a.quando < b.quando ? 1 : -1));

  return (
    <div className="pagina pagina-media">
      <Link to="/painel" className="voltar">‹ Painel</Link>
      <div className="cabecalho-pagina">
        <div>
          <h1>Frota {cavalo.frota}</h1>
          <p className="placa">{cavalo.placa} <Atencao texto={cavalo.ponto_atencao} /></p>
        </div>
        {cavalo.ativo ? <Chip status={cavalo.status} /> : <span className="chip chip-a_vistoriar">Baixado em {diaBR(cavalo.baixado_em)}</span>}
      </div>
      {cavalo.ponto_atencao && <Aviso tipo="alerta">{cavalo.ponto_atencao}</Aviso>}
      {admin && cavalo.ativo && (
        <div className="acoes">
          <Link className="botao" to={`/os/nova?cavalo=${cavalo.id}`}>Marcar irregular e abrir OS</Link>
        </div>
      )}

      <h2>Histórico</h2>
      {!eventos.length && <p className="vazio">Nenhum checklist ou ordem de serviço registrado ainda.</p>}
      <ol className="linha-tempo">
        {eventos.map(({ tipo, item }) => tipo === 'checklist' ? (
          <li key={`c${item.id}`} className="cartao">
            <div className="evento-topo">
              <div>
                <span className="evento-tipo">Checklist · {mesExtenso(item.mes_ref)}{item.origem === 'importado' && ' · importado do histórico'}{item.fotos_pendentes > 0 && ` · ${item.fotos_pendentes} ${item.fotos_pendentes === 1 ? 'foto' : 'fotos'} a caminho`}</span>
                <strong>{item.situacao === 'sem_checklist' ? 'Não vistoriado' : dataBR(item.data_vistoria)}</strong>
              </div>
              <span className={`chip chip-${item.situacao}`}>{STATUS[item.situacao]}</span>
            </div>
            {item.observacao && <p>{item.observacao}</p>}
            {item.justificativa && <p><span className="suave">Justificativa:</span> {item.justificativa}</p>}
            <Miniaturas fotos={item.fotos} legenda={(f) => NOME_FOTO[f.tipo]} />
            {item.situacao !== 'sem_checklist' && (
              <LinkArquivo className="botao botao-pequeno" href={urlApi(`/api/relatorios/checklist/${item.id}.pdf`)} nome={`checklist-frota-${cavalo.frota}-${item.mes_ref}.pdf`}>
                PDF do checklist
              </LinkArquivo>
            )}
            {admin && <Link className="botao botao-pequeno" to={`/checklists/${item.id}/editar`}>Corrigir</Link>}
            {item.editado_em && <span className="suave pequeno"> corrigido em {diaBR(item.editado_em)}</span>}
          </li>
        ) : (
          <li key={`o${item.id}`} className="cartao">
            <div className="evento-topo">
              <div>
                <span className="evento-tipo">{item.checklist_id ? 'Ordem de serviço (do checklist)' : 'Ordem de serviço avulsa'}</span>
                <strong><Link to={`/os/${item.id}`}>{numeroOS(item.numero)}</Link> · aberta em {diaBR(item.aberta_em)}</strong>
              </div>
              <Chip status={item.status} os />
            </div>
            <p>{item.descricao}</p>
            {item.status === 'concluida' && <p className="suave">Concluída em {diaBR(item.concluida_em)} · {item.valor == null ? 'valor não registrado (histórico)' : moeda(item.valor)}</p>}
            <div className="antes-depois">
              {item.fotos_antes.length > 0 && <div><span className="suave pequeno">Antes</span><Miniaturas fotos={item.fotos_antes} /></div>}
              {item.fotos_depois.length > 0 && <div><span className="suave pequeno">Depois</span><Miniaturas fotos={item.fotos_depois} /></div>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
