import { useEffect, useRef, useState } from 'react';

const MINIMO = 0.15; // menor lado do recorte, em fração da foto
const INTEIRA = { x0: 0, y0: 0, x1: 1, y1: 1 };
const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

/**
 * Tela de recorte logo depois da foto: arraste os cantos para escolher o que fica.
 * aoUsar(corte) recebe frações da foto ({x0,y0,x1,y1}) ou null para a foto inteira.
 * `extra` aparece acima dos botões (ex.: data da foto); `bloqueio` é o texto do botão de usar enquanto ele não pode ser tocado.
 */
export function Recorte({ arquivo, aoUsar, aoCancelar, extra, bloqueio = null }) {
  const [url, setUrl] = useState(null);
  const [corte, setCorte] = useState(INTEIRA);
  const quadro = useRef(null);
  const arrasto = useRef(null);

  useEffect(() => {
    const u = URL.createObjectURL(arquivo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo]);

  const iniciar = (alca) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    arrasto.current = { alca, x: e.clientX, y: e.clientY, inicial: corte };
  };
  const mover = (e) => {
    const a = arrasto.current;
    if (!a) return;
    const caixa = quadro.current.getBoundingClientRect();
    const dx = (e.clientX - a.x) / caixa.width;
    const dy = (e.clientY - a.y) / caixa.height;
    const c = { ...a.inicial };
    if (a.alca === 'mover') {
      const mx = limitar(dx, -c.x0, 1 - c.x1);
      const my = limitar(dy, -c.y0, 1 - c.y1);
      setCorte({ x0: c.x0 + mx, x1: c.x1 + mx, y0: c.y0 + my, y1: c.y1 + my });
      return;
    }
    if (a.alca.includes('o')) c.x0 = limitar(c.x0 + dx, 0, c.x1 - MINIMO);
    if (a.alca.includes('l')) c.x1 = limitar(c.x1 + dx, c.x0 + MINIMO, 1);
    if (a.alca.includes('n')) c.y0 = limitar(c.y0 + dy, 0, c.y1 - MINIMO);
    if (a.alca.includes('s')) c.y1 = limitar(c.y1 + dy, c.y0 + MINIMO, 1);
    setCorte(c);
  };
  const soltar = () => { arrasto.current = null; };

  const cortada = corte.x0 > 0.005 || corte.y0 > 0.005 || corte.x1 < 0.995 || corte.y1 < 0.995;
  const pct = (v) => `${v * 100}%`;

  return (
    <div className="recorte" role="dialog" aria-modal="true" aria-label="Ajustar foto">
      <header className="recorte-topo">
        <button type="button" className="botao botao-pequeno" onClick={aoCancelar}>Descartar</button>
        <span>Arraste os cantos para cortar</span>
      </header>
      <div className="recorte-palco">
        {url && (
          <div className="recorte-quadro" ref={quadro} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}>
            {/* foto que o navegador não consegue mostrar segue inteira, sem recorte */}
            <img src={url} alt="" draggable="false" onError={() => !bloqueio && aoUsar(null)} />
            <div className="recorte-area" style={{ left: pct(corte.x0), top: pct(corte.y0), width: pct(corte.x1 - corte.x0), height: pct(corte.y1 - corte.y0) }}
              onPointerDown={iniciar('mover')}>
              {['no', 'nl', 'so', 'sl'].map((alca) => (
                <span key={alca} className={`recorte-alca recorte-${alca}`} onPointerDown={iniciar(alca)} />
              ))}
            </div>
          </div>
        )}
      </div>
      {extra}
      <footer className="recorte-base">
        <button type="button" className="botao" onClick={() => setCorte(INTEIRA)} disabled={!cortada}>Foto inteira</button>
        <button type="button" className="botao botao-primario" disabled={Boolean(bloqueio)} onClick={() => aoUsar(cortada ? corte : null)}>
          {bloqueio ?? (cortada ? 'Cortar e usar' : 'Usar foto')}
        </button>
      </footer>
    </div>
  );
}
