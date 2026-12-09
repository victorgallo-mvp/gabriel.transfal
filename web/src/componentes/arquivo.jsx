import { useEffect, useRef, useState } from 'react';

// No app instalado (tela inicial do celular) não existe barra do navegador: um PDF aberto
// direto toma a tela e não há como voltar. Por isso, ali, o relatório abre neste visor.
export const appInstalado = () =>
  window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

const EVENTO = 'abrir-arquivo';
export const abrirArquivo = (url, nome) => window.dispatchEvent(new CustomEvent(EVENTO, { detail: { url, nome } }));

/** Link de relatório: no navegador abre em nova aba; no app instalado abre no visor. */
export function LinkArquivo({ href, nome, children, ...resto }) {
  const aoClicar = (e) => {
    if (!appInstalado()) return;
    e.preventDefault();
    abrirArquivo(href, nome);
  };
  return <a href={href} target="_blank" rel="noreferrer" onClick={aoClicar} {...resto}>{children}</a>;
}

async function desenharPdf(blob, destino, cancelado) {
  const [pdfjs, { default: urlWorker }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = urlWorker;
  const tarefa = pdfjs.getDocument({ data: await blob.arrayBuffer() });
  const pdf = await tarefa.promise;
  try {
    const largura = Math.min(destino.clientWidth || 360, 900) * Math.min(window.devicePixelRatio || 1, 2);
    for (let n = 1; n <= pdf.numPages && !cancelado(); n += 1) {
      const pagina = await pdf.getPage(n);
      const base = pagina.getViewport({ scale: 1 });
      const viewport = pagina.getViewport({ scale: largura / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await pagina.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
      if (cancelado()) return;
      destino.appendChild(canvas);
    }
  } finally {
    tarefa.destroy();
  }
}

export function VisorArquivo() {
  const [pedido, setPedido] = useState(null);
  const [estado, setEstado] = useState({ fase: 'carregando' });
  const paginas = useRef(null);

  useEffect(() => {
    const abrir = (e) => setPedido(e.detail);
    window.addEventListener(EVENTO, abrir);
    return () => window.removeEventListener(EVENTO, abrir);
  }, []);

  useEffect(() => {
    if (!pedido) return undefined;
    let cancelado = false;
    setEstado({ fase: 'carregando' });
    (async () => {
      try {
        const resposta = await fetch(pedido.url, { credentials: 'include' }).catch(() => {
          throw new Error('Sem conexão com o servidor');
        });
        if (!resposta.ok) {
          const corpo = await resposta.json().catch(() => null);
          throw new Error(corpo?.erro ?? `Não foi possível gerar o arquivo (${resposta.status})`);
        }
        const blob = await resposta.blob();
        if (cancelado) return;
        const ehPdf = pedido.nome.endsWith('.pdf');
        setEstado({ fase: ehPdf ? 'desenhando' : 'pronto', blob, ehPdf });
        if (ehPdf) {
          await desenharPdf(blob, paginas.current, () => cancelado);
          if (!cancelado) setEstado({ fase: 'pronto', blob, ehPdf });
        }
      } catch (e) {
        console.error(e);
        if (!cancelado) setEstado((atual) => ({ ...atual, fase: 'erro', erro: atual.blob ? 'Não foi possível mostrar a prévia. Use “Salvar ou enviar” para abrir o arquivo.' : e.message }));
      }
    })();
    return () => { cancelado = true; };
  }, [pedido]);

  if (!pedido) return null;
  const { fase, blob, ehPdf, erro } = estado;

  const compartilhar = async () => {
    const arquivo = new File([blob], pedido.nome, { type: blob.type });
    if (navigator.canShare?.({ files: [arquivo] })) {
      try {
        await navigator.share({ files: [arquivo], title: pedido.nome });
      } catch { /* a pessoa fechou o painel de compartilhar */ }
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement('a'), { href: url, download: pedido.nome });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  return (
    <div className="visor" role="dialog" aria-modal="true" aria-label={pedido.nome}>
      <header className="visor-topo">
        <button className="botao botao-pequeno" onClick={() => setPedido(null)}>‹ Voltar</button>
        <span className="visor-nome">{pedido.nome}</span>
        <button className="botao botao-pequeno botao-primario" onClick={compartilhar} disabled={!blob}>Salvar ou enviar</button>
      </header>
      <div className="visor-corpo">
        {fase === 'carregando' && <p className="visor-aviso">Gerando o arquivo…</p>}
        {fase === 'erro' && <p className="visor-aviso visor-erro" role="alert">{erro}</p>}
        {blob && !ehPdf && fase !== 'erro' && (
          <div className="visor-aviso">
            <p><strong>Arquivo pronto.</strong></p>
            <p>Este tipo de arquivo não tem prévia aqui. Toque em “Salvar ou enviar” para guardar no celular, abrir em outro app ou mandar pelo WhatsApp.</p>
          </div>
        )}
        <div className="visor-paginas" ref={paginas} key={pedido.url} />
        {fase === 'desenhando' && <p className="visor-aviso">Abrindo as páginas…</p>}
      </div>
    </div>
  );
}
