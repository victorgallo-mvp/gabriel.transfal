import { useState } from 'react';
import { atualizar, pendentes, remover, sincronizarAgora, useFila } from '../fila.js';
import { dataHoraBR } from '../util.js';
import { Aviso } from '../componentes/comuns.jsx';

/** O que está guardado no aparelho esperando envio. */
export default function Envios() {
  const fila = pendentes(useFila());
  const [enviando, setEnviando] = useState(false);

  const tentar = async () => {
    setEnviando(true);
    for (const t of fila.filter((x) => x.falha)) await atualizar(t.id, (x) => { x.falha = null; });
    await sincronizarAgora();
    setEnviando(false);
  };
  const descartar = (t) => window.confirm(`Descartar "${t.rotulo}"? As fotos guardadas no aparelho serão apagadas.`) && remover(t.id);

  return (
    <div className="pagina pagina-estreita">
      <div className="cabecalho-pagina">
        <h1>Envios pendentes</h1>
        {fila.length > 0 && <button className="botao botao-primario" onClick={tentar} disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar agora'}</button>}
      </div>
      {!fila.length && <p className="vazio">Tudo enviado. Nada guardado no aparelho.</p>}
      <ul className="lista lista-cartoes">
        {fila.map((t) => {
          const enviadas = t.fotos.filter((f) => f.enviado).length;
          return (
            <li key={t.id} className="cartao">
              <strong>{t.rotulo}</strong>
              <p className="suave pequeno">
                {t.checklist_id ? 'Checklist já registrado no servidor' : `Registrado em ${dataHoraBR(t.criado_em)}`}
                {t.fotos.length > 0 && ` · ${enviadas} de ${t.fotos.length} fotos enviadas`}
              </p>
              {t.falha
                ? <Aviso>O servidor recusou: {t.falha}</Aviso>
                : t.ultima_falha
                  ? <Aviso tipo="info">Última tentativa ({dataHoraBR(t.ultima_falha.em)}) falhou: {t.ultima_falha.mensagem}. {t.tentativas} {t.tentativas === 1 ? 'tentativa' : 'tentativas'} até agora; o envio continua sozinho.</Aviso>
                  : <Aviso tipo="info">Aguardando conexão. O envio é automático.</Aviso>}
              <button className="botao-texto perigo" onClick={() => descartar(t)}>Descartar</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
