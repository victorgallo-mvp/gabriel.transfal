import { useState } from 'react';
import { useDados } from '../dados.js';
import { urlApi } from '../api.js';
import { buscaCavalo, dataBR, mesAtual, mesExtenso } from '../util.js';
import { Aviso, Chip, SeletorMes } from '../componentes/comuns.jsx';
import { LinkArquivo } from '../componentes/arquivo.jsx';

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
          <LinkArquivo className="botao botao-primario" href={resumo('pdf')} nome={`resumo-${mes}.pdf`}>Abrir PDF</LinkArquivo>
          <LinkArquivo className="botao" href={resumo('xlsx')} nome={`resumo-${mes}.xlsx`}>Baixar Excel</LinkArquivo>
          <LinkArquivo className="botao" href={resumo('docx')} nome={`resumo-${mes}.docx`}>Baixar Word</LinkArquivo>
        </div>
      </section>

      <section className="cartao">
        <h2>Checklists individuais ({comChecklist.length})</h2>
        <input className="busca" type="search" placeholder="Buscar por frota ou placa" value={busca}
          onChange={(e) => setBusca(e.target.value)} aria-label="Buscar por frota ou placa" />
        <ul className="lista">
          {comChecklist.map((c) => (
            <li key={c.id}>
              <LinkArquivo className="linha-cavalo" href={urlApi(`/api/relatorios/checklist/${c.checklist_id}.pdf`)} nome={`checklist-frota-${c.frota}-${mes}.pdf`}>
                <span className="frota-numero">{c.frota}</span>
                <span className="linha-cavalo-meio"><span className="placa">{c.placa}</span><span className="suave pequeno">{dataBR(c.data_vistoria)}</span></span>
                <Chip status={c.situacao} />
                <span className="botao botao-pequeno">PDF</span>
              </LinkArquivo>
            </li>
          ))}
        </ul>
        {dados && !comChecklist.length && <p className="vazio">Nenhum checklist com fotos neste mês.</p>}
      </section>
    </div>
  );
}
