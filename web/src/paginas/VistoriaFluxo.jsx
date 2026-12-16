import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { frotaGuardada, useDados } from '../dados.js';
import { atualizar, idChecklist, obter, registrarChecklist, remover, resultados, sincronizar, useFila } from '../fila.js';
import { NOME_FOTO, dataHoraBR, mesAtual, mesExtenso, novoId, numeroOS } from '../util.js';
import { Atencao, Aviso, FotoLocal, FotosLocais, useCamera } from '../componentes/comuns.jsx';

const PADRAO = ['dianteira', 'lateral_esq', 'lateral_dir', 'traseira'];
const SITUACOES = [['regular', 'Regular'], ['regular_obs', 'Com observação'], ['irregular', 'Irregular']];
const ROTULO = { regular: 'regular', regular_obs: 'regular com observação', irregular: 'irregular' };

const Camera = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
  </svg>
);

export default function VistoriaFluxo() {
  const { id } = useParams();
  const cavaloId = Number(id);
  const [params] = useSearchParams();
  const mes = params.get('mes') || mesAtual();
  const mesPassado = mes !== mesAtual();
  const navegar = useNavigate();
  const { dados } = useDados(`/api/cavalos?mes=${mes}`, { cache: true, reserva: frotaGuardada });
  const cavalo = dados?.cavalos.find((c) => c.id === cavaloId);

  const idTarefa = idChecklist(cavaloId, mes);
  const tarefa = useFila().find((t) => t.id === idTarefa);
  const [situacao, setSituacao] = useState(null);
  const [observacao, setObservacao] = useState('');
  const [naoLocalizado, setNaoLocalizado] = useState(mesPassado);
  const [justificativa, setJustificativa] = useState('');
  const [salvo, setSalvo] = useState(null); // { enviado, situacao, ordem }
  const [erro, setErro] = useState(null);

  // retoma um rascunho (ex.: app fechado no meio da vistoria)
  useEffect(() => {
    obter(idTarefa).then((t) => {
      if (t?.dados?.situacao && t.dados.situacao !== 'sem_checklist') setSituacao(t.dados.situacao);
      if (t?.dados?.observacao) setObservacao(t.dados.observacao);
    });
  }, [idTarefa]);

  const fotos = tarefa?.fotos ?? [];
  const porTipo = (tipo) => fotos.find((f) => f.tipo === tipo);
  const detalhes = fotos.filter((f) => f.tipo === 'detalhe').sort((a, b) => a.n - b.n);
  const proxima = PADRAO.find((tipo) => !porTipo(tipo));
  const base = { tipo: 'checklist', cavalo_id: cavaloId, mes_ref: mes, rotulo: `Checklist frota ${cavalo?.frota ?? ''}` };

  // o checklist leva a data da foto mais nova (foto da galeria pode ser de outro dia ou mês)
  const maisNova = fotos.length ? new Date(Math.max(...fotos.map((f) => Date.parse(f.capturada_em)))) : null;
  const diaSP = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const mesDasFotos = maisNova ? diaSP(maisNova).slice(0, 7) : null;
  const diasDiferentes = new Set(fotos.map((f) => diaSP(f.capturada_em))).size > 1;

  const camera = useCamera(async (foto, alvo) => {
    await atualizar(idTarefa, (t) => {
      const nova = { ...foto, uid: novoId(), tipo: alvo, enviado: false };
      if (alvo === 'detalhe') {
        const usados = t.fotos.filter((f) => f.tipo === 'detalhe').map((f) => f.n);
        nova.n = [1, 2, 3, 4].find((n) => !usados.includes(n));
        if (!nova.n) return;
        t.fotos.push(nova);
      } else {
        t.fotos = [...t.fotos.filter((f) => f.tipo !== alvo), nova];
      }
    }, base);
  }, { referencia: maisNova?.toISOString() });

  const escolher = (valor) => {
    setSituacao(valor);
    atualizar(idTarefa, (t) => { t.dados = { ...t.dados, situacao: valor }; }, base);
  };
  const removerDetalhe = (foto) => atualizar(idTarefa, (t) => { t.fotos = t.fotos.filter((f) => f.uid !== foto.uid); });

  const precisaTexto = situacao === 'regular_obs' || situacao === 'irregular';
  const pendencia = proxima ? `Falta a foto: ${NOME_FOTO[proxima].toLowerCase()}`
    : !situacao ? 'Marque a situação do cavalo'
    : precisaTexto && !observacao.trim() ? (situacao === 'irregular' ? 'Descreva a irregularidade' : 'Escreva a observação')
    : situacao === 'irregular' && !detalhes.length ? 'Adicione a foto da irregularidade'
    : null;

  const finalizar = async (dadosFinais, semFotos = false) => {
    setErro(null);
    await atualizar(idTarefa, (t) => {
      t.finalizado = true;
      t.falha = null;
      t.dados = dadosFinais;
      if (semFotos) t.fotos = [];
      else if (dadosFinais.situacao === 'regular') t.fotos = t.fotos.filter((f) => f.tipo !== 'detalhe');
    }, base);
    // dados primeiro: registra o checklist (e a OS) já; as fotos seguem subindo em segundo plano
    let resto;
    try {
      resto = await registrarChecklist(idTarefa, 6000); // sinal fraco: não prende a tela, fica guardado
    } catch (e) {
      if (e.status && ![401, 408, 429].includes(e.status) && e.status < 500) {
        // servidor recusou: volta a ser rascunho para corrigir
        await atualizar(idTarefa, (t) => { t.finalizado = false; });
        return setErro(e.message);
      }
      resto = await obter(idTarefa); // sem conexão: fica guardado no aparelho
    }
    sincronizar();
    const registrado = !resto || Boolean(resto.checklist_id);
    setSalvo({
      registrado, situacao: dadosFinais.situacao, ordem: resultados.get(idTarefa)?.ordem,
      fotosPendentes: resto ? resto.fotos.filter((f) => !f.enviado).length : 0,
    });
  };

  const concluir = () => finalizar({ situacao, observacao: precisaTexto ? observacao.trim() : null });
  const registrarNaoLocalizado = () => finalizar({ situacao: 'sem_checklist', justificativa: justificativa.trim() }, true);

  const descartar = async () => {
    if (!window.confirm('Descartar as fotos deste rascunho?')) return;
    await remover(idTarefa);
    navegar('/vistoria');
  };

  if (salvo) {
    const irregular = salvo.situacao === 'irregular';
    return (
      <div className="pagina pagina-estreita confirmacao">
        <div className="confirmacao-icone" aria-hidden="true">✓</div>
        <h1>{salvo.situacao === 'sem_checklist' ? 'Registro salvo' : 'Checklist registrado'}</h1>
        {salvo.situacao === 'sem_checklist'
          ? <p>Frota {cavalo?.frota} registrada como não localizada neste mês.</p>
          : <p>Frota {cavalo?.frota} vistoriada e marcada como <strong className={irregular ? 'texto-vermelho' : 'texto-verde'}>{ROTULO[salvo.situacao]}</strong>.</p>}
        {irregular && (salvo.ordem
          ? <Link className="os-gerada" to={`/os/${salvo.ordem.id}`}><strong>{numeroOS(salvo.ordem.numero)}</strong> gerada automaticamente</Link>
          : <span className="os-gerada">A ordem de serviço é gerada no envio</span>)}
        {!salvo.registrado && (
          <p className="suave">Sem conexão agora. Está guardado no aparelho e é enviado quando a internet voltar.</p>
        )}
        {salvo.registrado && salvo.fotosPendentes > 0 && (
          <p className="suave">{salvo.fotosPendentes === 1 ? '1 foto ainda está subindo' : `${salvo.fotosPendentes} fotos ainda estão subindo`}. Pode seguir para o próximo cavalo; só mantenha o app aberto até terminar.</p>
        )}
        <Link className="botao botao-primario botao-grande" to="/vistoria">Próximo cavalo</Link>
      </div>
    );
  }

  return (
    <div className="pagina pagina-estreita com-barra">
      <Link to="/vistoria" className="voltar">‹ Voltar</Link>
      <div className="cartao cartao-cavalo">
        <div>
          <div className="cavalo-frota">Frota {cavalo?.frota ?? '…'}</div>
          <div className="placa">{cavalo?.placa} <Atencao texto={cavalo?.ponto_atencao} /></div>
        </div>
        <span className="chip chip-a_fazer">Checklist de {mesExtenso(mes).split(' ')[0]}</span>
      </div>
      {cavalo?.ponto_atencao && <Aviso tipo="alerta">{cavalo.ponto_atencao}</Aviso>}
      {cavalo?.situacao && <Aviso tipo="alerta">Este cavalo já tem registro neste mês.</Aviso>}
      {camera.campo}

      {naoLocalizado ? (
        <section className="cartao">
          <h2>Cavalo não localizado</h2>
          <p className="suave">{mesPassado
            ? 'Em mês anterior só é possível registrar que o cavalo não foi vistoriado. Checklist com fotos vale para o mês em que as fotos são tiradas.'
            : 'Registra que não houve checklist neste mês. A justificativa aparece no resumo mensal.'}</p>
          <label>Justificativa
            <textarea rows="3" value={justificativa} onChange={(e) => setJustificativa(e.target.value)}
              placeholder="Ex.: em viagem durante todo o mês" />
          </label>
          <Aviso>{erro}</Aviso>
          <div className="acoes">
            {!mesPassado && <button className="botao" onClick={() => setNaoLocalizado(false)}>Voltar às fotos</button>}
            <button className="botao botao-primario" disabled={!justificativa.trim()} onClick={registrarNaoLocalizado}>
              Registrar sem checklist
            </button>
          </div>
        </section>
      ) : (
        <>
          <h2 className="rotulo-secao">Fotos padronizadas, toque para registrar</h2>
          {camera.origem}
          {mesDasFotos && mesDasFotos !== mes && (
            <Aviso tipo="alerta">A foto mais nova é de {mesExtenso(mesDasFotos)}: o checklist será registrado nesse mês.</Aviso>
          )}
          {diasDiferentes && (
            <Aviso tipo="alerta">As fotos são de dias diferentes. A data do checklist será a da mais nova: {dataHoraBR(maisNova).slice(0, 10)}.</Aviso>
          )}
          <div className="slots">
            {PADRAO.map((tipo) => {
              const foto = porTipo(tipo);
              return (
                <button key={tipo} className={`slot ${foto ? 'slot-feito' : ''} ${proxima === tipo ? 'slot-proximo' : ''}`}
                  onClick={() => camera.abrir(tipo)} disabled={camera.processando}
                  aria-label={`${NOME_FOTO[tipo]}${foto ? ', refazer foto' : ''}`}>
                  {foto ? (
                    <>
                      <FotoLocal blob={foto.thumb} />
                      <span className="slot-nome">{NOME_FOTO[tipo]}</span>
                      <span className="slot-carimbo">{dataHoraBR(foto.capturada_em)}</span>
                      <span className={`slot-envio ${foto.enviado ? 'slot-envio-ok' : ''}`}>{foto.enviado ? 'Enviada' : 'No aparelho'}</span>
                    </>
                  ) : (
                    <><Camera /><span>{NOME_FOTO[tipo]}</span></>
                  )}
                </button>
              );
            })}
          </div>
          <Aviso>{camera.erro}</Aviso>

          <h2 className="rotulo-secao">Situação do cavalo</h2>
          <div className="situacoes" role="radiogroup" aria-label="Situação do cavalo">
            {SITUACOES.map(([valor, titulo]) => (
              <button key={valor} role="radio" aria-checked={situacao === valor}
                className={`situacao situacao-${valor} ${situacao === valor ? 'situacao-ativa' : ''}`}
                onClick={() => escolher(valor)}>{titulo}</button>
            ))}
          </div>

          {situacao === 'regular_obs' && (
            <div className="cartao caixa-dano">
              <h2 className="rotulo-secao">Observação</h2>
              <p className="suave pequeno">Dano pequeno, sem urgência. Não abre ordem de serviço.</p>
              <textarea rows="2" value={observacao} onChange={(e) => setObservacao(e.target.value)}
                placeholder="Ex.: grade dianteira com pequeno dano" aria-label="Observação" />
              <FotosLocais fotos={detalhes} maximo={4} processando={camera.processando}
                aoAdicionar={() => camera.abrir('detalhe')} aoRemover={removerDetalhe} rotulo="Foto" />
            </div>
          )}

          {situacao === 'irregular' && (
            <div className="cartao caixa-dano caixa-irregular">
              <h2 className="rotulo-secao">Registro da irregularidade</h2>
              <FotosLocais fotos={detalhes} maximo={4} processando={camera.processando}
                aoAdicionar={() => camera.abrir('detalhe')} aoRemover={removerDetalhe}
                rotulo={detalhes.length ? 'Mais uma foto' : 'Foto do dano'} />
              <p className="suave pequeno">{detalhes.length} de 4 fotos. Fotografe cada dano que precisa de conserto.</p>
              <textarea rows="3" value={observacao} onChange={(e) => setObservacao(e.target.value)}
                placeholder="Ex.: para-choque danificado, estribo direito solto" aria-label="Descrição da irregularidade" />
              <p className="nota-os">Ao finalizar, a ordem de serviço é gerada automaticamente com estas fotos e esta descrição.</p>
            </div>
          )}

          <Aviso>{erro}</Aviso>
          <div className="links-rodape">
            <button className="botao-texto" onClick={() => setNaoLocalizado(true)}>Cavalo não localizado</button>
            {tarefa && <button className="botao-texto perigo" onClick={descartar}>Descartar rascunho</button>}
          </div>

          <div className="barra-acao">
            {proxima ? (
              <button className="botao botao-primario botao-grande" onClick={() => camera.abrir(proxima)} disabled={camera.processando}>
                {camera.processando ? 'Processando foto…' : `${camera.daGaleria ? 'Escolher' : 'Fotografar'} ${NOME_FOTO[proxima].toLowerCase()}`}
              </button>
            ) : (
              <button className="botao botao-primario botao-grande" onClick={concluir} disabled={Boolean(pendencia) || camera.processando}>
                {pendencia ?? (situacao === 'irregular' ? 'Finalizar e gerar OS' : 'Finalizar checklist')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
