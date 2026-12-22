import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { enviarArquivo } from '../fila.js';
import { NOME_FOTO, dataBR, hojeSP, mesExtenso, novoId } from '../util.js';
import { Aviso, FotoLocal, useCamera } from '../componentes/comuns.jsx';

const PADRAO = ['dianteira', 'lateral_esq', 'lateral_dir', 'traseira'];
const SITUACOES = [['regular', 'Regular'], ['regular_obs', 'Regular com observação'], ['irregular', 'Irregular']];
const ultimoDia = (mes) => new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0).getDate();

/** Correção de um checklist já enviado. Só funciona com conexão: altera direto no servidor. */
export default function ChecklistEditar() {
  const { id } = useParams();
  const navegar = useNavigate();
  const [original, setOriginal] = useState(null);
  const [situacao, setSituacao] = useState('regular');
  const [observacao, setObservacao] = useState('');
  const [justificativa, setJustificativa] = useState('');
  const [data, setData] = useState('');
  const [fotos, setFotos] = useState([]);
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api(`/api/checklists/${id}`).then(({ checklist: c }) => {
      setOriginal(c);
      setSituacao(c.situacao);
      setObservacao(c.observacao ?? '');
      setJustificativa(c.justificativa ?? '');
      setData(c.data_vistoria ?? '');
      setFotos(c.fotos.map((f) => ({ ...f, uid: f.r2_key })));
    }).catch((e) => setErro(e.message));
  }, [id]);

  const camera = useCamera((foto, tipo) => {
    const nova = { ...foto, tipo, uid: novoId(), nova: true };
    setFotos((atuais) => (tipo === 'detalhe' ? [...atuais, nova] : [...atuais.filter((f) => f.tipo !== tipo), nova]));
  }, { referencia: fotos.at(-1)?.capturada_em });

  if (!original) return <div className="pagina"><Aviso>{erro}</Aviso>{!erro && <p className="suave">Carregando…</p>}</div>;

  const importado = original.origem === 'importado';
  const semChecklist = original.situacao === 'sem_checklist';
  const voltar = `/cavalos/${original.cavalo_id}`;
  const detalhes = fotos.filter((f) => f.tipo === 'detalhe');
  const levaDetalhes = situacao !== 'regular' || importado;
  const maxDetalhes = Math.max(4, original.fotos.filter((f) => f.tipo === 'detalhe').length);
  const eraIrregular = original.situacao === 'irregular';

  let pendencia = null;
  if (semChecklist) {
    if (!justificativa.trim()) pendencia = 'Informe a justificativa';
  } else if (situacao !== 'regular' && !observacao.trim()) {
    pendencia = situacao === 'irregular' ? 'Descreva a irregularidade' : 'Escreva a observação';
  } else if (situacao === 'irregular' && !importado && !detalhes.length) {
    pendencia = 'Adicione a foto do dano';
  }

  const salvar = async () => {
    setOcupado(true);
    setErro(null);
    try {
      if (semChecklist) {
        await api(`/api/checklists/${id}`, { metodo: 'PATCH', corpo: { justificativa } });
      } else {
        const finais = fotos.filter((f) => f.tipo !== 'detalhe' || levaDetalhes);
        const enviadas = [];
        let n = 0;
        for (const f of finais) {
          if (f.tipo === 'detalhe') n += 1;
          if (!f.nova) { enviadas.push({ tipo: f.tipo, r2_key: f.r2_key }); continue; }
          const assinatura = await api('/api/uploads/presign', {
            metodo: 'POST',
            corpo: {
              contexto: 'checklist', cavalo_id: original.cavalo_id, mes_ref: original.mes_ref, tipo: f.tipo, n,
              revisao: novoId().replace(/[^a-z0-9]/g, '').slice(-10), content_type: f.content_type,
            },
          });
          await enviarArquivo(assinatura.url_envio, f.blob, f.content_type);
          await enviarArquivo(assinatura.url_envio_thumb, f.thumb, f.content_type);
          enviadas.push({ tipo: f.tipo, r2_key: assinatura.r2_key, thumb_key: assinatura.thumb_key, capturada_em: f.capturada_em });
        }
        await api(`/api/checklists/${id}`, {
          metodo: 'PATCH', corpo: { situacao, observacao, data_vistoria: data, fotos: enviadas },
        });
      }
      navegar(voltar);
    } catch (e) {
      setErro(e.rede ? 'Sem conexão. A correção só é gravada com internet; tente de novo quando tiver sinal.' : e.message);
      setOcupado(false);
    }
  };

  const excluir = async () => {
    if (!window.confirm(`Excluir o checklist de ${mesExtenso(original.mes_ref)} da frota ${original.frota}? O cavalo volta a ficar "a vistoriar" nesse mês.`)) return;
    setOcupado(true);
    try {
      await api(`/api/checklists/${id}`, { metodo: 'DELETE' });
      navegar(voltar);
    } catch (e) {
      setErro(e.message);
      setOcupado(false);
    }
  };

  return (
    <div className="pagina pagina-estreita">
      <Link to={voltar} className="voltar">‹ Frota {original.frota}</Link>
      <h1>Corrigir checklist</h1>
      <p className="suave">Frota {original.frota} · {original.placa} · {mesExtenso(original.mes_ref)}
        {original.editado_em && ' · já corrigido antes'}</p>
      {camera.campo}

      {semChecklist ? (
        <label className="campo">Justificativa
          <textarea rows="3" value={justificativa} onChange={(e) => setJustificativa(e.target.value)} />
        </label>
      ) : (
        <>
          <label className="campo">Data da vistoria
            <input type="date" value={data} onChange={(e) => setData(e.target.value)}
              min={`${original.mes_ref}-01`}
              max={[`${original.mes_ref}-${ultimoDia(original.mes_ref)}`, hojeSP()].sort()[0]} />
          </label>
          <p className="suave pequeno">A data fica dentro de {mesExtenso(original.mes_ref)}. Para mudar de mês ou de cavalo, exclua e registre de novo.</p>

          <h2 className="rotulo-secao">Fotos, toque para trocar</h2>
          {camera.origem}
          <div className="slots">
            {PADRAO.map((tipo) => {
              const foto = fotos.find((f) => f.tipo === tipo);
              return (
                <button key={tipo} type="button" className={`slot ${foto ? 'slot-feito' : ''}`}
                  onClick={() => camera.abrir(tipo)} disabled={camera.processando || ocupado}
                  aria-label={`${NOME_FOTO[tipo]}, ${foto ? 'trocar foto' : 'adicionar foto'}`}>
                  {foto ? (
                    <>
                      {foto.nova ? <FotoLocal blob={foto.thumb} /> : <img src={foto.thumb_url} alt="" />}
                      <span className="slot-nome">{NOME_FOTO[tipo]}</span>
                      {foto.nova && <span className="slot-envio">Nova</span>}
                    </>
                  ) : <span>+ {NOME_FOTO[tipo]}</span>}
                </button>
              );
            })}
          </div>
          <Aviso>{camera.erro}</Aviso>

          <h2 className="rotulo-secao">Situação do cavalo</h2>
          <div className="situacoes" role="radiogroup" aria-label="Situação do cavalo">
            {SITUACOES.map(([valor, titulo]) => (
              <button key={valor} type="button" role="radio" aria-checked={situacao === valor}
                className={`situacao situacao-${valor} ${situacao === valor ? 'situacao-ativa' : ''}`}
                onClick={() => setSituacao(valor)}>{titulo}</button>
            ))}
          </div>

          {situacao !== 'regular' && (
            <div className={`cartao caixa-dano ${situacao === 'irregular' ? 'caixa-irregular' : ''}`}>
              <h2 className="rotulo-secao">{situacao === 'irregular' ? 'Registro da irregularidade' : 'Observação'}</h2>
              <textarea rows="3" value={observacao} onChange={(e) => setObservacao(e.target.value)}
                aria-label={situacao === 'irregular' ? 'Descrição da irregularidade' : 'Observação'} />
            </div>
          )}

          {levaDetalhes && (
            <>
              <h2 className="rotulo-secao">Fotos de detalhe</h2>
              <div className="miniaturas">
                {detalhes.map((f) => (
                  <div key={f.uid} className="miniatura miniatura-local">
                    {f.nova ? <FotoLocal blob={f.thumb} /> : <img src={f.thumb_url} alt="" />}
                    {f.nova && <span>Nova</span>}
                    <button type="button" className="miniatura-remover" aria-label="Remover foto"
                      onClick={() => setFotos((atuais) => atuais.filter((x) => x.uid !== f.uid))}>×</button>
                  </div>
                ))}
                {detalhes.length < maxDetalhes && (
                  <button type="button" className="miniatura miniatura-nova" onClick={() => camera.abrir('detalhe')} disabled={camera.processando}>
                    {camera.processando ? 'Processando…' : '+ Foto'}
                  </button>
                )}
              </div>
            </>
          )}

          {situacao === 'irregular' && !eraIrregular && <p className="nota-os">Ao salvar, uma ordem de serviço é aberta com esta descrição.</p>}
          {situacao !== 'irregular' && eraIrregular && <p className="nota-os">Ao salvar, a ordem de serviço aberta por este checklist é removida. OS já concluída continua no histórico.</p>}
          {situacao === 'regular' && !importado && detalhes.length > 0 && <p className="suave pequeno">Checklist regular não leva fotos de detalhe: as {detalhes.length} atuais serão removidas.</p>}
        </>
      )}

      <Aviso>{erro}</Aviso>
      <div className="acoes">
        <button className="botao botao-primario" onClick={salvar} disabled={ocupado || Boolean(pendencia) || camera.processando}>
          {ocupado ? 'Salvando…' : pendencia ?? 'Salvar correção'}
        </button>
        <Link className="botao" to={voltar}>Cancelar</Link>
      </div>
      <div className="links-rodape">
        <button className="botao-texto perigo" onClick={excluir} disabled={ocupado}>Excluir este checklist</button>
      </div>
      <p className="suave pequeno">Registrado em {dataBR(original.data_vistoria ?? `${original.mes_ref}-01`)}{importado && ', importado do histórico'}.</p>
    </div>
  );
}
