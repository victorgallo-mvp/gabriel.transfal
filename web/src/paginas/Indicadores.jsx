import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDados } from '../dados.js';
import { moeda } from '../util.js';
import { Aviso } from '../componentes/comuns.jsx';

const PERIODOS = [['3', '3 meses'], ['6', '6 meses'], ['12', '12 meses'], ['ano', 'Este ano']];
const virgula = (n) => String(n).replace('.', ',');

/** Barras empilhadas por mês: irregulares embaixo, regulares com observação em cima. */
function GraficoMensal({ meses }) {
  const [aberto, setAberto] = useState(null);
  const teto = Math.max(1, ...meses.map((m) => m.irregular + m.regular_obs));
  const escolhido = meses.find((m) => m.mes === aberto) ?? meses.at(-1);
  return (
    <>
      <ul className="legenda" aria-hidden="true">
        <li><i className="cor-irregular" />Irregular</li>
        <li><i className="cor-obs" />Regular com observação</li>
      </ul>
      <div className="grafico-meses" role="group" aria-label="Vistorias com problema por mês">
        {meses.map((m) => (
          <button key={m.mes} type="button" className={`coluna-mes ${m.mes === escolhido.mes ? 'ativa' : ''}`}
            onClick={() => setAberto(m.mes)} onMouseEnter={() => setAberto(m.mes)}
            aria-label={`${m.rotulo}: ${m.irregular} irregulares, ${m.regular_obs} com observação, ${m.vistoriados} vistorias`}>
            <span className="coluna-valor">{m.irregular}</span>
            <span className="coluna-barras" style={{ height: `${(100 * (m.irregular + m.regular_obs)) / teto}%` }}>
              {m.regular_obs > 0 && <span className="cor-obs" style={{ flexGrow: m.regular_obs }} />}
              {m.irregular > 0 && <span className="cor-irregular" style={{ flexGrow: m.irregular }} />}
            </span>
            <span className="coluna-rotulo">{m.rotulo.slice(0, 3)}</span>
          </button>
        ))}
      </div>
      <p className="grafico-detalhe" aria-live="polite">
        <strong>{escolhido.rotulo}</strong>: {escolhido.irregular} irregulares e {escolhido.regular_obs} com observação em {escolhido.vistoriados} vistorias
        {' '}({virgula(escolhido.vistoriados ? Math.round((1000 * escolhido.irregular) / escolhido.vistoriados) / 10 : 0)}% irregulares). {escolhido.os} OS abertas no mês.
      </p>
      <details className="tabela-dados">
        <summary>Ver os números em tabela</summary>
        <div className="tabela-rolagem">
          <table>
            <thead><tr><th>Mês</th><th>Vistorias</th><th>Regular</th><th>Com obs.</th><th>Irregular</th><th>Sem checklist</th><th>OS</th></tr></thead>
            <tbody>
              {meses.map((m) => (
                <tr key={m.mes}><th>{m.rotulo}</th><td>{m.vistoriados}</td><td>{m.regular}</td><td>{m.regular_obs}</td><td>{m.irregular}</td><td>{m.sem_checklist}</td><td>{m.os}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function Barras({ itens, total }) {
  const teto = Math.max(1, ...itens.map((i) => i.valor));
  return (
    <ul className="barras">
      {itens.map((i) => (
        <li key={i.nome} title={i.dica}>
          <span className="barras-nome">{i.nome}</span>
          <span className="barras-trilho"><span style={{ width: `${(100 * i.valor) / teto}%` }} /></span>
          <span className="barras-valor">{i.valor}{total ? <small> · {Math.round((100 * i.valor) / total)}%</small> : null}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Indicadores() {
  const [periodo, setPeriodo] = useState('12');
  const { dados: d, erro, carregando } = useDados(`/api/indicadores?periodo=${periodo}`);
  const t = d?.totais;
  const tetoOs = Math.max(1, ...(d?.ranking ?? []).map((c) => c.os));

  return (
    <div className="pagina pagina-media">
      <div className="cabecalho-pagina">
        <div>
          <h1>Indicadores</h1>
          <p className="suave">
            {d ? `Meses fechados de ${d.periodo.rotulo}` : 'Calculados na hora, a cada abertura'}
            {d && d.periodo.meses < d.periodo.meses_pedidos && ` (o sistema tem dados a partir de ${d.periodo.rotulo.split(' a ')[0]})`}
          </p>
        </div>
      </div>
      <div className="filtros" role="group" aria-label="Período">
        {PERIODOS.map(([id, rotulo]) => (
          <button key={id} className={periodo === id ? 'ativo' : ''} aria-pressed={periodo === id} onClick={() => setPeriodo(id)}>{rotulo}</button>
        ))}
      </div>
      <Aviso>{erro}</Aviso>
      {carregando && !d && <p className="suave">Carregando…</p>}

      {d && (
        <div className={`indicadores-pagina ${carregando ? 'atualizando' : ''}`}>
          <section className="cartao agora">
            <h2>Agora · {d.agora.rotulo}</h2>
            <p>
              <strong>{d.agora.vistoriados} de {d.agora.total_ativos}</strong> cavalos vistoriados no mês em andamento
              {' · '}<Link to="/os">{d.agora.os_abertas} OS em aberto</Link>
              {d.agora.aguardando_peca > 0 && ` · ${d.agora.aguardando_peca} aguardando peça`}
            </p>
            <p className="suave pequeno">O mês em andamento fica fora dos números abaixo para não distorcer as tendências.</p>
          </section>

          <div className="indicadores">
            <div className="indicador indicador-destaque">
              <span className="indicador-titulo">Vistorias no período</span>
              <strong>{t.vistorias}</strong>
              <span className="suave pequeno">em {d.periodo.meses} {d.periodo.meses === 1 ? 'mês' : 'meses'}</span>
            </div>
            <div className="indicador indicador-irregular">
              <span className="indicador-titulo">Irregulares</span>
              <strong>{virgula(t.pct_irregulares)}<small>%</small></strong>
              <span className="suave pequeno">{t.irregulares} vistorias · {t.com_observacao} com observação</span>
            </div>
            <div className="indicador">
              <span className="indicador-titulo">Ordens de serviço</span>
              <strong>{t.os}</strong>
              <span className="suave pequeno">em {t.cavalos_com_os} cavalos · {t.os_concluidas} concluídas</span>
            </div>
            <div className="indicador">
              <span className="indicador-titulo">Valor em serviços</span>
              <strong>{t.os_com_valor ? moeda(t.valor_total) : '—'}</strong>
              <span className="suave pequeno">
                {t.os_com_valor ? `${t.os_com_valor} de ${t.os} OS com valor` : 'o histórico importado não tem valores'}
                {t.prazo_medio_dias != null && ` · conserto em ${virgula(t.prazo_medio_dias)} dias, em média`}
              </span>
            </div>
          </div>

          {d.insights.length > 0 && (
            <section className="cartao">
              <h2>O que os números mostram</h2>
              <ul className="insights">{d.insights.map((frase) => <li key={frase}>{frase}</li>)}</ul>
            </section>
          )}

          <section className="cartao">
            <h2>Vistorias com problema, mês a mês</h2>
            <GraficoMensal meses={d.por_mes} />
          </section>

          <section className="cartao">
            <h2>Cavalos que mais deram serviço</h2>
            {d.ranking.length ? (
              <ol className="ranking">
                {d.ranking.map((c, i) => (
                  <li key={c.cavalo_id}>
                    <Link to={`/cavalos/${c.cavalo_id}`}>
                      <span className="ranking-posicao">{i + 1}</span>
                      <span className="ranking-quem">
                        <strong>Frota {c.frota}</strong>
                        <span className="suave pequeno">{c.placa}{c.principal && ` · mais comum: ${c.principal.toLowerCase()}`}{!c.ativo && ' · baixado'}</span>
                        <span className="barras-trilho"><span style={{ width: `${(100 * c.os) / tetoOs}%` }} /></span>
                      </span>
                      <span className="ranking-numeros">
                        <strong>{c.os} OS</strong>
                        <span className="suave pequeno">{c.meses_irregulares} {c.meses_irregulares === 1 ? 'mês irregular' : 'meses irregulares'}</span>
                        {c.valor > 0 && <span className="suave pequeno">{moeda(c.valor)}</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            ) : <p className="vazio">Nenhuma OS nem irregularidade no período.</p>}
          </section>

          <section className="cartao">
            <h2>Reincidentes ({d.reincidentes.length})</h2>
            <p className="suave pequeno">Cavalos ativos irregulares em 3 ou mais meses, ou com a mesma peça consertada 3 ou mais vezes.</p>
            {d.reincidentes.length ? (
              <ul className="lista-simples">
                {d.reincidentes.map((c) => (
                  <li key={c.cavalo_id}>
                    <Link to={`/cavalos/${c.cavalo_id}`}><strong>Frota {c.frota}</strong></Link>
                    <span>{c.motivos.join('; ')}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="vazio">Nenhum cavalo reincidente no período.</p>}
          </section>

          <section className="cartao">
            <h2>Consertos mais comuns</h2>
            <p className="suave pequeno">Classificação automática pela descrição da OS; uma OS com duas peças conta nas duas.</p>
            {d.defeitos.length
              ? <Barras total={t.os} itens={d.defeitos.map((x) => ({ nome: x.categoria, valor: x.os, dica: `${x.os} OS em ${x.cavalos} cavalos` }))} />
              : <p className="vazio">Nenhuma OS no período.</p>}
          </section>

          {d.sem_vistoria.cavalos > 0 && (
            <section className="cartao">
              <h2>Meses sem vistoria</h2>
              <p className="suave pequeno">{d.sem_vistoria.cavalos} cavalos ativos ficaram sem checklist com fotos em algum mês do período. Cavalo que entrou na frota no meio do período também aparece aqui.</p>
              <ul className="lista-simples">
                {d.sem_vistoria.lista.map((c) => (
                  <li key={c.cavalo_id}>
                    <Link to={`/cavalos/${c.cavalo_id}`}><strong>Frota {c.frota}</strong></Link>
                    <span>{c.meses_sem} de {d.periodo.meses} {c.meses_sem === 1 ? 'mês' : 'meses'} sem vistoria</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
