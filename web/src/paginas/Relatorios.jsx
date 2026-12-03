import { useState } from 'react';
import { useDados } from '../dados.js';
import { urlApi } from '../api.js';
import { buscaCavalo, dataBR, mesAtual, mesExtenso } from '../util.js';
import { Aviso, Chip, SeletorMes } from '../componentes/comuns.jsx';

export default function Relatorios() {
  const [mes, setMes] = useState(mesAtual());
  const [busca, setBusca] = useState('');
  const { dados, erro } = useDados(`/api/cavalos?mes=${mes}`);
  const comChecklist = (dados?.cavalos ?? []).filter((c) => c.checklist_id && c.situacao !== 'sem_checklist' && buscaCavalo(c, busca));
  const resumo = (ext) => urlApi(`/api/relatorios/resumo/${mes}.${ext}`);

  return (
    <div className="pagina pagina-media">
      <div className="cabecalho-pagina">
        <div>
          <h1>Relatórios</h1>
          <p className="suave">Gerados na hora, para qualquer mês.</p>
        </div>
        <SeletorMes mes={mes} aoMudar={setMes} maximo={mesAtual()} />
      </div>
      <Aviso>{erro}</Aviso>

      <section className="cartao">
        <h2>Resumo mensal · {mesExtenso(mes)}</h2>
        <p className="suave">Uma linha por cavalo, ordens de serviço realizadas no mês e cavalos sem checklist.</p>
        <div className="acoes">
          <a className="botao botao-primario" href={resumo('pdf')} target="_blank" rel="noreferrer">Abrir PDF</a>
          <a className="botao" href={resumo('xlsx')}>Baixar Excel</a>
          <a className="botao" href={resumo('docx')}>Baixar Word</a>
        </div>
      </section>

      <section className="cartao">
        <h2>Checklists individuais ({comChecklist.length})</h2>
        <input className="busca" type="search" placeholder="Buscar por frota ou placa" value={busca}
          onChange={(e) => setBusca(e.target.value)} aria-label="Buscar por frota ou placa" />
        <ul className="lista">
          {comChecklist.map((c) => (
            <li key={c.id}>
              <a className="linha-cavalo" href={urlApi(`/api/relatorios/checklist/${c.checklist_id}.pdf`)} target="_blank" rel="noreferrer">
                <span className="frota-numero">{c.frota}</span>
                <span className="linha-cavalo-meio"><span className="placa">{c.placa}</span><span className="suave pequeno">{dataBR(c.data_vistoria)}</span></span>
                <Chip status={c.situacao} />
                <span className="botao botao-pequeno">PDF</span>
              </a>
            </li>
          ))}
        </ul>
        {dados && !comChecklist.length && <p className="vazio">Nenhum checklist com fotos neste mês.</p>}
      </section>
    </div>
  );
}
