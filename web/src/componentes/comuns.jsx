import { useEffect, useRef, useState } from 'react';
import { STATUS, STATUS_OS } from '../util.js';
import { comoBlob, prepararFoto } from '../fotos.js';
import { Recorte } from './recorte.jsx';
import { detectarData, prepararLeitura } from '../dataFoto.js';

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
const DE_ONDE = { arquivo: 'Data lida do arquivo da foto.', carimbo: 'Data lida do carimbo na imagem. Confira.' };

/**
 * Abre a câmera ou a galeria (a pessoa escolhe em `origem`), passa pelo recorte, comprime e
 * devolve { blob, thumb, content_type, capturada_em }. Foto da galeria leva a data em que foi
 * tirada: a gravada no arquivo ou a carimbada na imagem; a pessoa confere antes de usar.
 * Uso: const { abrir, campo, origem, daGaleria, processando, erro } = useCamera(aoCapturar)
 */
export function useCamera(aoCapturar) {
  const refCamera = useRef(null);
  const refGaleria = useRef(null);
  const destino = useRef(null);
  const [modo, setModo] = useState(origemGuardada);
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState(null);
  const [escolhida, setEscolhida] = useState(null); // { arquivo, galeria }
  const [data, setData] = useState(null); // { lendo, valor, origem } só para foto da galeria
  const daGaleria = modo === 'galeria';

  // deixa o leitor do carimbo pronto (e guardado no aparelho) enquanto há internet
  useEffect(() => {
    if (daGaleria && navigator.onLine) prepararLeitura().catch(() => {});
  }, [daGaleria]);

  const trocar = (valor) => {
    setModo(valor);
    try { localStorage.setItem(CHAVE_ORIGEM, valor); } catch { /* segue sem lembrar */ }
  };

  const aoEscolher = (galeria) => (evento) => {
    const arquivo = evento.target.files?.[0];
    evento.target.value = '';
    if (!arquivo) return;
    setErro(null);
    setEscolhida({ arquivo, galeria }); // abre a tela de recorte
    if (!galeria) return setData(null);
    setData({ lendo: true, valor: '', origem: null });
    detectarData(arquivo).then(({ quando, origem }) => {
      // só preenche se a pessoa ainda não digitou e a foto na tela ainda é esta
      setEscolhida((atual) => {
        if (atual?.arquivo === arquivo) {
          setData((d) => (d?.lendo ? { lendo: false, valor: paraCampo(quando ?? new Date()), origem } : d));
        }
        return atual;
      });
    });
  };

  const usar = async (corte) => {
    const { arquivo } = escolhida;
    const quando = data?.valor ? new Date(data.valor) : new Date();
    setEscolhida(null);
    setData(null);
    setProcessando(true);
    try {
      const foto = await prepararFoto(arquivo, corte);
      const valida = !Number.isNaN(quando.getTime()) && quando.getTime() <= Date.now();
      await aoCapturar({ ...foto, capturada_em: (valida ? quando : new Date()).toISOString() }, destino.current);
    } catch (e) {
      setErro(e.message || 'Não foi possível usar essa foto. Tente de novo.');
    } finally {
      setProcessando(false);
    }
  };

  const campoData = data && (
    <label className="recorte-data">
      <span>Foto tirada em</span>
      {data.lendo
        ? <span className="recorte-data-lendo" role="status">Lendo a data da foto…</span>
        : <input type="datetime-local" value={data.valor} max={paraCampo(new Date())}
            onChange={(e) => setData({ lendo: false, valor: e.target.value, origem: 'manual' })} />}
      {!data.lendo && (
        <small>{DE_ONDE[data.origem] ?? (data.origem === 'manual' ? 'Data informada por você.' : 'Não achei data na foto: usei a de agora. Corrija se precisar.')}</small>
      )}
      {data.lendo && <button type="button" className="botao-texto" onClick={() => setData({ lendo: false, valor: paraCampo(new Date()), origem: 'manual' })}>Informar a data eu mesmo</button>}
    </label>
  );

  return {
    abrir: (alvo) => { destino.current = alvo; (daGaleria ? refGaleria : refCamera).current?.click(); },
    campo: (
      <>
        <input ref={refCamera} type="file" accept="image/*" capture="environment" hidden onChange={aoEscolher(false)} />
        <input ref={refGaleria} type="file" accept="image/*" hidden onChange={aoEscolher(true)} />
        {escolhida && (
          <Recorte arquivo={escolhida.arquivo} aoUsar={usar} aoCancelar={() => { setEscolhida(null); setData(null); }}
            extra={campoData} ocupado={Boolean(data?.lendo)} />
        )}
      </>
    ),
    origem: (
      <div className="origem-foto" role="radiogroup" aria-label="De onde vêm as fotos">
        {[['camera', 'Câmera'], ['galeria', 'Galeria']].map(([valor, nome]) => (
          <button key={valor} type="button" role="radio" aria-checked={modo === valor}
            className={modo === valor ? 'ativo' : ''} onClick={() => trocar(valor)}>{nome}</button>
        ))}
      </div>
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
