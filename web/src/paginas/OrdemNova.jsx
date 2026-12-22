import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useDados } from '../dados.js';
import { atualizar, sincronizarPorAte } from '../fila.js';
import { buscaCavalo, mesAtual, novoId } from '../util.js';
import { Aviso, FotosLocais, useCamera } from '../componentes/comuns.jsx';

export default function OrdemNova() {
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const { dados } = useDados(`/api/cavalos?mes=${mesAtual()}`, { cache: true });
  const [cavaloId, setCavaloId] = useState(Number(params.get('cavalo')) || null);
  const [busca, setBusca] = useState('');
  const [descricao, setDescricao] = useState('');
  const [fotos, setFotos] = useState([]);
  const [salvando, setSalvando] = useState(false);

  const cavalos = (dados?.cavalos ?? []).filter((c) => c.ativo);
  const cavalo = cavalos.find((c) => c.id === cavaloId);
  const sugestoes = busca.trim() ? cavalos.filter((c) => buscaCavalo(c, busca)).slice(0, 6) : [];

  const camera = useCamera(async (foto) => setFotos((f) => [...f, { ...foto, uid: novoId(), momento: 'antes', enviado: false }]), { referencia: fotos.at(-1)?.capturada_em });

  const salvar = async () => {
    setSalvando(true);
    const id = `os_nova:${novoId()}`;
    await atualizar(id, () => {}, {
      tipo: 'os_nova', finalizado: true, cavalo_id: cavalo.id, descricao: descricao.trim(),
      rotulo: `Nova OS · Frota ${cavalo.frota}`, fotos: fotos.map((f, i) => ({ ...f, n: i + 1 })),
    });
    await sincronizarPorAte(8000); // sinal fraco: a OS fica guardada e segue sozinha
    navegar('/os');
  };

  return (
    <div className="pagina pagina-estreita com-barra">
      <Link to="/os" className="voltar">‹ Ordens de serviço</Link>
      <h1>Marcar irregular e abrir OS</h1>
      <p className="suave">Para dano que aparece fora do checklist do mês, como um pneu estourado depois da vistoria. O cavalo fica irregular até a OS ser concluída.</p>
      {camera.campo}

      <section className="cartao">
        <h2>Cavalo</h2>
        {cavalo ? (
          <div className="selecionado">
            <span><span className="frota-numero">{cavalo.frota}</span> <span className="placa">{cavalo.placa}</span></span>
            <button className="botao-texto" onClick={() => { setCavaloId(null); setBusca(''); }}>Trocar</button>
          </div>
        ) : (
          <>
            <input className="busca" type="search" placeholder="Digite a frota ou a placa" value={busca}
              onChange={(e) => setBusca(e.target.value)} aria-label="Buscar cavalo" autoFocus />
            <ul className="lista">
              {sugestoes.map((c) => (
                <li key={c.id}>
                  <button className="linha-cavalo" onClick={() => setCavaloId(c.id)}>
                    <span className="frota-numero">{c.frota}</span><span className="placa">{c.placa}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="cartao">
        <label>Problema e serviço a fazer
          <textarea rows="3" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: trocar pneu dianteiro direito" />
        </label>
        <h3>Fotos da irregularidade (até 4)</h3>
        {camera.origem}
        <FotosLocais fotos={fotos} maximo={4} processando={camera.processando} rotulo="Foto"
          aoAdicionar={() => camera.abrir()} aoRemover={(f) => setFotos((l) => l.filter((x) => x.uid !== f.uid))} />
        <Aviso>{camera.erro}</Aviso>
      </section>

      <div className="barra-acao">
        <button className="botao botao-primario botao-grande" disabled={!cavalo || !descricao.trim() || salvando || camera.processando} onClick={salvar}>
          {salvando ? 'Salvando…' : !cavalo ? 'Escolha o cavalo' : !descricao.trim() ? 'Descreva o serviço' : 'Abrir OS'}
        </button>
      </div>
    </div>
  );
}
