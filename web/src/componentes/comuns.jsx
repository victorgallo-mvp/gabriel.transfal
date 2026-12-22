import { useEffect, useRef, useState } from 'react';
import { STATUS, STATUS_OS } from '../util.js';
import { comoBlob, prepararFoto } from '../fotos.js';
import { Recorte } from './recorte.jsx';
import { dataDoArquivo } from '../dataFoto.js';

export const Chip = ({ status, os = false }) => (
  <span className={`chip chip-${status}`}>{(os ? STATUS_OS : STATUS)[status] ?? status}</span>
);

export const Atencao = ({ texto }) =>
  texto ? <span className="atencao" title={texto} aria-label={`Ponto de atenção: ${texto}`}>!</span> : null;

export const Aviso = ({ tipo = 'erro', children }) =>
  children ? <p className={`aviso aviso-${tipo}`} role={tipo === 'erro' ? 'alert' : 'status'}>{children}</p> : null;

/** Miniaturas vindas do servidor; toque abre a foto original. */
export function Miniaturas({ fotos, legenda }) {
  const [aberta, setAberta] = useState(null);
  useEffect(() => {
    if (!aberta) return undefined;
    const fechar = (e) => e.key === 'Escape' && setAberta(null);
    window.addEventListener('keydown', fechar);
    return () => window.removeEventListener('keydown', fechar);
  }, [aberta]);
  if (!fotos?.length) return null;
  return (
    <>
      <div className="miniaturas">
        {fotos.map((f) => (
          <button key={f.r2_key} className="miniatura" onClick={() => setAberta(f)} aria-label="Ampliar foto">
            <img src={f.thumb_url} alt="" loading="lazy" />
            {legenda && <span>{legenda(f)}</span>}
          </button>
        ))}
      </div>
      {aberta && (
        <div className="ampliada" onClick={() => setAberta(null)} role="dialog" aria-label="Foto ampliada">
          <img src={aberta.url} alt="" />
          <button className="ampliada-fechar" aria-label="Fechar">×</button>
        </div>
      )}
    </>
  );
}

/** Mostra uma foto que ainda está só no aparelho (Blob). */
export function FotoLocal({ blob, className }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!blob) return undefined;
    const u = URL.createObjectURL(comoBlob(blob));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <img src={url} alt="" className={className} /> : null;
}

const CHAVE_ORIGEM = 'foto:origem';
const origemGuardada = () => {
  try { return localStorage.getItem(CHAVE_ORIGEM) === 'galeria' ? 'galeria' : 'camera'; } catch { return 'camera'; }
};
/** Date -> valor de <input type="datetime-local"> no horário do aparelho. */
const paraCampo = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const CHAVE_ULTIMA = 'foto:ultima-data';
const hojeLocal = () => new Date().toDateString();
/** Data informada na primeira foto do lote de hoje: vale para as fotos seguintes que não trazem data. */
const lerLote = () => {
  try {
    const { valor, definidaEm } = JSON.parse(localStorage.getItem(CHAVE_ULTIMA)) ?? {};
    const d = new Date(valor);
    return Number.isNaN(d.getTime()) ? null : { quando: d, deHoje: definidaEm === hojeLocal() };
  } catch { return null; }
};
const DIAS_PLAUSIVEIS = 60; // foto mais antiga que isso (ou no futuro) precisa de confirmação
const plausivel = (d) => d.getTime() <= Date.now() + 60_000 && Date.now() - d.getTime() < DIAS_PLAUSIVEIS * 86_400_000;
const porExtenso = (d) => d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Abre a câmera ou a galeria (a pessoa escolhe em `origem`), passa pelo recorte, comprime e
 * devolve { blob, thumb, content_type, capturada_em }. Foto da galeria leva a data em que foi
 * tirada: a gravada no arquivo pelo celular; sem ela (ou se parecer errada), a pessoa informa.
 * `referencia` é a data das fotos que este registro já tem, oferecida como atalho.
 * Uso: const { abrir, campo, origem, daGaleria, processando, erro } = useCamera(aoCapturar, { referencia })
 */
export function useCamera(aoCapturar, { referencia } = {}) {
  const refCamera = useRef(null);
  const refGaleria = useRef(null);
  const destino = useRef(null);
  const [modo, setModo] = useState(origemGuardada);
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState(null);
  const [escolhida, setEscolhida] = useState(null); // { arquivo, galeria }
  const [data, setData] = useState(null); // { lendo, valor, nota, atalhos } só para foto da galeria
  const daGaleria = modo === 'galeria';
  const [lote, setLote] = useState(lerLote);

  const trocar = (valor) => {
    setModo(valor);
    try { localStorage.setItem(CHAVE_ORIGEM, valor); } catch { /* segue sem lembrar */ }
  };

  const aoEscolher = (galeria) => async (evento) => {
    const arquivo = evento.target.files?.[0];
    evento.target.value = '';
    if (!arquivo) return;
    setErro(null);
    setEscolhida({ arquivo, galeria }); // abre a tela de recorte
    if (!galeria) return setData(null);
    setData({ lendo: true, valor: '', atalhos: [] });
    const doArquivo = await dataDoArquivo(arquivo);
    // atalhos de um toque: a data das outras fotos deste registro ou a última informada
    const loteAtual = lerLote();
    const atalhos = [];
    const sugerir = (rotulo, quando) => {
      const d = quando ? new Date(quando) : null;
      if (d && !Number.isNaN(d.getTime()) && d.getTime() <= Date.now() && !atalhos.some((x) => x.valor === paraCampo(d))) {
        atalhos.push({ rotulo: `${rotulo}: ${porExtenso(d)}`, valor: paraCampo(d) });
      }
    };
    let proxima;
    if (doArquivo && plausivel(doArquivo)) {
      proxima = { lendo: false, valor: paraCampo(doArquivo), nota: 'Data gravada pelo celular no arquivo da foto.', atalhos, doArquivo: true };
    } else if (loteAtual?.deHoje) {
      // já informou a data numa foto de hoje: vale para esta também, sem perguntar de novo
      proxima = { lendo: false, valor: paraCampo(loteAtual.quando), atalhos, nota: 'Mesma data que você informou antes. Se esta foto for de outro dia, troque aqui: a nova data passa a valer para as próximas.' };
    } else {
      if (doArquivo) sugerir('Usar a data do arquivo', doArquivo);
      sugerir('Mesma das outras fotos', referencia);
      sugerir('Última usada', loteAtual?.quando);
      proxima = {
        lendo: false, valor: '', atalhos,
        nota: doArquivo
          ? `O arquivo diz ${porExtenso(doArquivo)}, que não parece a data desta vistoria. Informe a data certa.`
          : 'Esta foto não traz a data em que foi tirada. Informe a data: ela vale para as próximas fotos também.',
      };
    }
    // só preenche se a foto na tela ainda é esta
    setEscolhida((atual) => {
      if (atual?.arquivo === arquivo) setData(proxima);
      return atual;
    });
  };

  const usar = async (corte) => {
    const { arquivo, galeria } = escolhida;
    const quando = galeria ? new Date(data?.valor) : new Date();
    const informada = galeria && !data?.doArquivo; // data digitada ou confirmada pela pessoa
    setEscolhida(null);
    setData(null);
    setProcessando(true);
    try {
      if (Number.isNaN(quando.getTime()) || quando.getTime() > Date.now() + 60_000) throw new Error('Informe a data em que a foto foi tirada.');
      const foto = await prepararFoto(arquivo, corte);
      if (informada) {
        try { localStorage.setItem(CHAVE_ULTIMA, JSON.stringify({ valor: quando.toISOString(), definidaEm: hojeLocal() })); } catch { /* pergunta de novo na próxima */ }
        setLote(lerLote());
      }
      await aoCapturar({ ...foto, capturada_em: quando.toISOString() }, destino.current);
    } catch (e) {
      setErro(e.message || 'Não foi possível usar essa foto. Tente de novo.');
    } finally {
      setProcessando(false);
    }
  };

  const campoData = data && !data.lendo && (
    <div className="recorte-data">
      <label>
        <span>Foto tirada em</span>
        <input type="datetime-local" value={data.valor} max={paraCampo(new Date())}
          onChange={(e) => setData({ ...data, valor: e.target.value, doArquivo: false, nota: 'Data informada por você. Vale para as próximas fotos sem data.' })} />
      </label>
      <small>{data.nota}</small>
      {!data.valor && data.atalhos.map((a) => (
        <button key={a.valor} type="button" className="recorte-atalho"
          onClick={() => setData({ ...data, valor: a.valor, doArquivo: false, nota: 'Confira a data antes de usar. Ela vale para as próximas fotos sem data.' })}>{a.rotulo}</button>
      ))}
    </div>
  );

  return {
    abrir: (alvo) => { destino.current = alvo; (daGaleria ? refGaleria : refCamera).current?.click(); },
    campo: (
      <>
        <input ref={refCamera} type="file" accept="image/*" capture="environment" hidden onChange={aoEscolher(false)} />
        <input ref={refGaleria} type="file" accept="image/*" hidden onChange={aoEscolher(true)} />
        {escolhida && (
          <Recorte arquivo={escolhida.arquivo} aoUsar={usar} aoCancelar={() => { setEscolhida(null); setData(null); }}
            extra={campoData} bloqueio={data && (data.lendo ? 'Lendo a data…' : !data.valor ? 'Informe a data' : null)} />
        )}
      </>
    ),
    origem: (
      <>
        <div className="origem-foto" role="radiogroup" aria-label="De onde vêm as fotos">
          {[['camera', 'Câmera'], ['galeria', 'Galeria']].map(([valor, nome]) => (
            <button key={valor} type="button" role="radio" aria-checked={modo === valor}
              className={modo === valor ? 'ativo' : ''} onClick={() => trocar(valor)}>{nome}</button>
          ))}
        </div>
        {daGaleria && (
          <p className="origem-nota suave pequeno">{lote?.deHoje
            ? `Fotos sem data própria entram como ${porExtenso(lote.quando)}. Para trocar, mude a data ao escolher a próxima foto.`
            : 'Na primeira foto sem data o app pede a data uma vez; ela vale para as seguintes.'}</p>
        )}
      </>
    ),
    daGaleria,
    processando,
    erro,
  };
}

/** Lista de fotos locais (ainda no aparelho) com botão de adicionar e remover. */
export function FotosLocais({ fotos, maximo, aoAdicionar, aoRemover, processando, rotulo = 'Adicionar foto' }) {
  return (
    <div className="miniaturas">
      {fotos.map((f) => (
        <div key={f.uid} className="miniatura miniatura-local">
          <FotoLocal blob={f.thumb} />
          {'enviado' in f && <span className={f.enviado ? 'envio-ok' : ''}>{f.enviado ? 'Enviada' : 'No aparelho'}</span>}
          <button type="button" className="miniatura-remover" onClick={() => aoRemover(f)} aria-label="Remover foto">×</button>
        </div>
      ))}
      {fotos.length < maximo && (
        <button type="button" className="miniatura miniatura-nova" onClick={aoAdicionar} disabled={processando}>
          {processando ? 'Processando…' : `+ ${rotulo}`}
        </button>
      )}
    </div>
  );
}

const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/** Botão com o mês escolhido; o toque abre um painel com os 12 meses e a troca de ano. */
export function SeletorMes({ mes, aoMudar, maximo }) {
  const dialogo = useRef(null);
  const [ano, setAno] = useState(Number(mes.slice(0, 4)));
  const anoMaximo = maximo ? Number(maximo.slice(0, 4)) : Infinity;

  const abrir = () => { setAno(Number(mes.slice(0, 4))); dialogo.current?.showModal(); };
  const fechar = () => dialogo.current?.close();
  const escolher = (valor) => { fechar(); if (valor !== mes) aoMudar(valor); };

  return (
    <>
      <button type="button" className="seletor-mes" onClick={abrir} aria-haspopup="dialog">
        <span>{MESES_CURTOS[Number(mes.slice(5)) - 1]} {mes.slice(0, 4)}</span>
        <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <dialog ref={dialogo} className="painel-mes" aria-label="Escolher mês" onClick={(e) => e.target === dialogo.current && fechar()}>
        <div className="painel-mes-ano">
          <button type="button" onClick={() => setAno(ano - 1)} aria-label="Ano anterior">‹</button>
          <strong aria-live="polite">{ano}</strong>
          <button type="button" onClick={() => setAno(ano + 1)} disabled={ano >= anoMaximo} aria-label="Próximo ano">›</button>
        </div>
        <div className="painel-mes-grade">
          {MESES_CURTOS.map((nome, i) => {
            const valor = `${ano}-${String(i + 1).padStart(2, '0')}`;
            return (
              <button key={valor} type="button" className={valor === mes ? 'ativo' : ''} aria-pressed={valor === mes}
                disabled={Boolean(maximo) && valor > maximo} onClick={() => escolher(valor)}>
                {nome}
              </button>
            );
          })}
        </div>
        {maximo && mes !== maximo && (
          <button type="button" className="botao-texto" onClick={() => escolher(maximo)}>Voltar para o mês atual</button>
        )}
      </dialog>
    </>
  );
}
