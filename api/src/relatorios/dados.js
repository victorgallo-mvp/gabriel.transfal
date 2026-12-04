import { listarFrota } from '../rotas/cavalos.js';
import { carregarOrdens } from '../rotas/ordens.js';
import { dataBR, dataSP } from '../datas.js';

export const ROTULO_SITUACAO = {
  regular: 'REGULAR',
  regular_obs: 'REGULAR', // observação aparece na coluna própria, como no modelo da Transfal
  irregular: 'IRREGULAR',
  sem_checklist: 'SEM CHECK-LIST',
};

/** Tudo que o resumo mensal precisa, já formatado para PDF/Excel/Word. */
export async function dadosResumo(mes, completos = false) {
  const { cavalos, resumo } = await listarFrota(mes, completos);
  const ordens = (await carregarOrdens(
    `o.status = 'concluida' AND to_char(o.concluida_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') = $1`,
    [mes])).reverse();

  const linhas = cavalos.map((c) => {
    const doCavalo = ordens.filter((o) => o.cavalo_id === c.id);
    return {
      placa: c.placa,
      frota: c.frota,
      data: c.situacao === 'sem_checklist' ? '' : dataBR(c.data_vistoria),
      situacao: ROTULO_SITUACAO[c.situacao] ?? '',
      observacao: c.observacao ?? '',
      os: doCavalo.map((o) => `${dataBR(dataSP(o.concluida_em))}\n${o.descricao}`).join('\n'),
    };
  });

  const ordensMes = ordens.map((o) => ({
    numero: `OS #${String(o.numero).padStart(3, '0')}`,
    frota: o.frota,
    placa: o.placa,
    data: dataBR(dataSP(o.concluida_em)),
    descricao: o.descricao,
    valor: o.valor,
  }));

  const semChecklist = cavalos
    .filter((c) => c.ativo && (!c.situacao || c.situacao === 'sem_checklist'))
    .map((c) => ({
      frota: c.frota,
      placa: c.placa,
      justificativa: c.justificativa ?? 'Sem registro no mês',
    }));

  return {
    mes,
    resumo,
    linhas,
    ordensMes,
    totalOs: ordensMes.reduce((s, o) => s + (o.valor ?? 0), 0),
    semChecklist,
  };
}
