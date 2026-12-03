import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useDados } from '../dados.js';
import { buscaCavalo, diaBR } from '../util.js';
import { Atencao, Aviso } from '../componentes/comuns.jsx';

export default function Frota() {
  const { dados, erro, recarregar } = useDados('/api/cavalos/cadastro');
  const [busca, setBusca] = useState('');
  const [novo, setNovo] = useState({ frota: '', placa: '' });
  const [editando, setEditando] = useState(null);
  const [falha, setFalha] = useState(null);
  const [ok, setOk] = useState(null);

  const executar = async (fn, mensagem) => {
    setFalha(null);
    setOk(null);
    try {
      await fn();
      setOk(mensagem);
      await recarregar();
      return true;
    } catch (e) {
      setFalha(e.message);
      return false;
    }
  };

  const adicionar = async (evento) => {
    evento.preventDefault();
    const feito = await executar(() => api('/api/cavalos', { metodo: 'POST', corpo: novo }), `Frota ${novo.frota} cadastrada.`);
    if (feito) setNovo({ frota: '', placa: '' });
  };
  const salvarEdicao = async (evento) => {
    evento.preventDefault();
    const { id, frota, placa, ponto_atencao } = editando;
    const feito = await executar(() => api(`/api/cavalos/${id}`, { metodo: 'PATCH', corpo: { frota, placa, ponto_atencao } }), `Frota ${frota} atualizada.`);
    if (feito) setEditando(null);
  };
  const baixar = (c) => window.confirm(`Dar baixa na frota ${c.frota} (${c.placa})? O histórico é mantido.`)
    && executar(() => api(`/api/cavalos/${c.id}/baixa`, { metodo: 'POST' }), `Frota ${c.frota} baixada.`);
  const reativar = (c) => executar(() => api(`/api/cavalos/${c.id}/reativar`, { metodo: 'POST' }), `Frota ${c.frota} reativada.`);

  const cavalos = (dados?.cavalos ?? []).filter((c) => buscaCavalo(c, busca));
  const ativos = (dados?.cavalos ?? []).filter((c) => c.ativo).length;

  return (
    <div className="pagina pagina-media">
      <div className="cabecalho-pagina">
        <div>
          <h1>Frota</h1>
          <p className="suave">{ativos} cavalos ativos · {(dados?.cavalos.length ?? 0) - ativos} baixados</p>
        </div>
      </div>

      <form className="cartao form-linha" onSubmit={adicionar}>
        <h2>Cadastrar cavalo</h2>
        <label>Frota
          <input inputMode="numeric" value={novo.frota} onChange={(e) => setNovo({ ...novo, frota: e.target.value })} required />
        </label>
        <label>Placa
          <input value={novo.placa} maxLength={8} onChange={(e) => setNovo({ ...novo, placa: e.target.value.toUpperCase() })} required />
        </label>
        <button className="botao botao-primario">Cadastrar</button>
      </form>

      <Aviso>{erro || falha}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>

      <input className="busca" type="search" placeholder="Buscar por frota ou placa" value={busca}
        onChange={(e) => setBusca(e.target.value)} aria-label="Buscar por frota ou placa" />

      <ul className="lista">
        {cavalos.map((c) => editando?.id === c.id ? (
          <li key={c.id}>
            <form className="cartao form-linha" onSubmit={salvarEdicao}>
              <label>Frota
                <input inputMode="numeric" value={editando.frota} onChange={(e) => setEditando({ ...editando, frota: e.target.value })} required />
              </label>
              <label>Placa
                <input value={editando.placa} maxLength={8} onChange={(e) => setEditando({ ...editando, placa: e.target.value.toUpperCase() })} required />
              </label>
              <label className="form-largo">Ponto de atenção (deixe vazio quando resolvido)
                <input value={editando.ponto_atencao ?? ''} onChange={(e) => setEditando({ ...editando, ponto_atencao: e.target.value })} />
              </label>
              <button className="botao botao-primario">Salvar</button>
              <button type="button" className="botao" onClick={() => setEditando(null)}>Cancelar</button>
            </form>
          </li>
        ) : (
          <li key={c.id} className={`linha-cavalo linha-frota ${c.ativo ? '' : 'baixado'}`}>
            <Link to={`/cavalos/${c.id}`} className="frota-numero">{c.frota}</Link>
            <span className="linha-cavalo-meio">
              <span className="placa">{c.placa} <Atencao texto={c.ponto_atencao} /></span>
              {c.ponto_atencao && <span className="pequeno texto-alerta">{c.ponto_atencao}</span>}
              {!c.ativo && <span className="suave pequeno">Baixado em {diaBR(c.baixado_em)}</span>}
            </span>
            <button className="botao botao-pequeno" onClick={() => setEditando(c)}>Editar</button>
            {c.ativo
              ? <button className="botao botao-pequeno perigo" onClick={() => baixar(c)}>Dar baixa</button>
              : <button className="botao botao-pequeno" onClick={() => reativar(c)}>Reativar</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
