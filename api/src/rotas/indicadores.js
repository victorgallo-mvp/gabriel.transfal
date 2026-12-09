import { Router } from 'express';
import { query } from '../db.js';
import { exigir } from '../erros.js';
import { mesAtualSP } from '../datas.js';
import { categoriasDoDefeito } from '../defeitos.js';
import { listarFrota } from './cavalos.js';
import { FOTOS_PENDENTES, soCompletos } from './checklists.js';

export const indicadoresRouter = Router();

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const nomeMes = (mes) => `${MESES_CURTOS[Number(mes.slice(5)) - 1]}/${mes.slice(2, 4)}`;
const somarMes = (mes, n) => {
  const d = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const pct = (parte, total) => (total ? Math.round((1000 * parte) / total) / 10 : 0);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Meses fechados do período: os N anteriores ao mês atual, ou o ano corrente até o mês passado. */
export function mesesDoPeriodo(periodo, atual = mesAtualSP()) {
  if (periodo === 'ano') {
    const meses = [];
    for (let m = `${atual.slice(0, 4)}-01`; m < atual; m = somarMes(m, 1)) meses.push(m);
    // em janeiro o ano corrente ainda não tem mês fechado: mostra o ano anterior
    return meses.length ? meses : Array.from({ length: 12 }, (_, i) => somarMes(atual, i - 12));
  }
  const n = Number(periodo);
  return Array.from({ length: n }, (_, i) => somarMes(atual, i - n));
}

function gerarInsights({ meses, totais, porMes, ranking, defeitos, ativos, cavalosComOs }) {
  const frases = [];
  const lider = ranking[0];
  if (lider && lider.os >= 2 && totais.os > 0) {
    const media = totais.os / Math.max(cavalosComOs, 1);
    frases.push(`A frota ${lider.frota} é a que mais deu serviço: ${plural(lider.os, 'OS', 'OS')} em ${plural(meses.length, 'mês', 'meses')}, contra uma média de ${media.toFixed(1).replace('.', ',')} entre os cavalos que tiveram OS.`);
  }
  if (totais.os >= 4) {
    // quantos cavalos concentram metade das OS
    const ordenado = ranking.map((r) => r.os).sort((a, b) => b - a);
    let soma = 0;
    let n = 0;
    while (n < ordenado.length && soma < totais.os / 2) { soma += ordenado[n]; n += 1; }
    frases.push(`${plural(n, 'cavalo concentra', 'cavalos concentram')} metade das OS do período (${pct(n, ativos)}% da frota ativa).`);
  }
  if (porMes.length >= 6) {
    const taxa = (lista) => pct(lista.reduce((s, m) => s + m.irregular, 0), lista.reduce((s, m) => s + m.vistoriados, 0));
    const recente = taxa(porMes.slice(-3));
    const anterior = taxa(porMes.slice(-6, -3));
    const dif = Math.round((recente - anterior) * 10) / 10;
    if (Math.abs(dif) >= 1) {
      frases.push(`Irregulares ${dif > 0 ? 'subiram' : 'caíram'} nos últimos 3 meses: ${String(recente).replace('.', ',')}% das vistorias, contra ${String(anterior).replace('.', ',')}% nos 3 meses anteriores.`);
    } else {
      frases.push(`A taxa de irregulares ficou estável nos últimos 3 meses, em torno de ${String(recente).replace('.', ',')}% das vistorias.`);
    }
  }
  const principal = defeitos.find((d) => d.categoria !== 'Outros');
  if (principal && totais.os > 0) {
    frases.push(`${principal.categoria} é o conserto mais comum: aparece em ${principal.os} das ${totais.os} OS (${pct(principal.os, totais.os)}%), em ${plural(principal.cavalos, 'cavalo', 'cavalos')}.`);
  }
  const pior = [...porMes].sort((a, b) => b.irregular - a.irregular)[0];
  if (pior && pior.irregular > 0 && porMes.length >= 3) {
    frases.push(`${nomeMes(pior.mes)} foi o mês com mais irregulares: ${pior.irregular} de ${pior.vistoriados} vistorias.`);
  }
  if (totais.cavalos_sem_irregularidade > 0) {
    frases.push(`${plural(totais.cavalos_sem_irregularidade, 'cavalo ativo passou', 'cavalos ativos passaram')} o período inteiro sem nenhuma irregularidade nem OS.`);
  }
  return frases;
}

/** completos = true (viewer): checklist com fotos ainda a caminho não entra na conta. */
export async function calcularIndicadores(periodo, completos = false) {
  const atual = mesAtualSP();
  // meses anteriores ao primeiro registro do sistema ficam de fora (não são "meses sem problema")
  const { rows: [{ primeiro }] } = await query('SELECT min(mes_ref) AS primeiro FROM checklists');
  const pedidos = mesesDoPeriodo(periodo, atual);
  const comDados = pedidos.filter((m) => primeiro && m >= primeiro);
  const meses = comDados.length ? comDados : pedidos.slice(-1);
  const [inicio, fim] = [meses[0], meses.at(-1)];

  const [{ rows: cavalos }, { rows: checklists }, { rows: ordens }, frota] = await Promise.all([
    query('SELECT id, frota, placa, ativo FROM cavalos'),
    query(
      `SELECT ck.cavalo_id, ck.mes_ref, ck.situacao FROM checklists ck
        WHERE ck.mes_ref BETWEEN $1 AND $2 AND ($3 = false OR ${FOTOS_PENDENTES} = 0)`, [inicio, fim, completos]),
    query(
      `SELECT id, cavalo_id, descricao, valor, status, origem,
              to_char(aberta_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS mes,
              extract(epoch FROM concluida_em - aberta_em) / 86400 AS dias
         FROM ordens_servico
        WHERE to_char(aberta_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') BETWEEN $1 AND $2`, [inicio, fim]),
    listarFrota(atual, completos),
  ]);

  const porCavalo = new Map(cavalos.map((c) => [c.id, {
    cavalo_id: c.id, frota: c.frota, placa: c.placa, ativo: c.ativo,
    os: 0, meses_irregulares: 0, meses_obs: 0, meses_vistoriados: 0, valor: 0, categorias: {},
  }]));
  const porMes = new Map(meses.map((mes) => [mes, {
    mes, rotulo: nomeMes(mes), regular: 0, regular_obs: 0, irregular: 0, sem_checklist: 0, vistoriados: 0, os: 0,
  }]));

  for (const k of checklists) {
    const m = porMes.get(k.mes_ref);
    const c = porCavalo.get(k.cavalo_id);
    m[k.situacao] += 1;
    if (k.situacao === 'sem_checklist') continue;
    m.vistoriados += 1;
    c.meses_vistoriados += 1;
    if (k.situacao === 'irregular') c.meses_irregulares += 1;
    if (k.situacao === 'regular_obs') c.meses_obs += 1;
  }

  const categorias = new Map();
  let valorTotal = 0;
  let comValor = 0;
  const prazos = [];
  for (const o of ordens) {
    const c = porCavalo.get(o.cavalo_id);
    porMes.get(o.mes).os += 1;
    c.os += 1;
    if (o.valor != null) { valorTotal += Number(o.valor); c.valor += Number(o.valor); comValor += 1; }
    // histórico importado não guarda a data real de abertura: prazo só vale para OS do sistema
    if (o.status === 'concluida' && o.origem !== 'importado' && o.dias != null) prazos.push(Number(o.dias));
    for (const nome of categoriasDoDefeito(o.descricao)) {
      const cat = categorias.get(nome) ?? { categoria: nome, os: 0, frotas: new Set() };
      cat.os += 1;
      cat.frotas.add(c.frota);
      categorias.set(nome, cat);
      c.categorias[nome] = (c.categorias[nome] ?? 0) + 1;
    }
  }

  const lista = [...porCavalo.values()];
  const comProblema = lista.filter((c) => c.os > 0 || c.meses_irregulares > 0);
  const ranking = comProblema
    .sort((a, b) => b.os - a.os || b.meses_irregulares - a.meses_irregulares || b.meses_obs - a.meses_obs || a.frota - b.frota)
    .map(({ categorias: cats, ...c }) => ({
      ...c,
      valor: Math.round(c.valor * 100) / 100,
      principal: Object.entries(cats).filter(([n]) => n !== 'Outros').sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      repetido: Object.entries(cats).filter(([n, q]) => n !== 'Outros' && q >= 3).sort((a, b) => b[1] - a[1])
        .map(([categoria, vezes]) => ({ categoria, vezes })),
    }));

  const reincidentes = ranking
    .filter((c) => c.ativo && (c.meses_irregulares >= 3 || c.repetido.length))
    .map((c) => ({
      cavalo_id: c.cavalo_id, frota: c.frota, placa: c.placa,
      motivos: [
        c.meses_irregulares >= 3 && `irregular em ${c.meses_irregulares} dos ${meses.length} meses`,
        ...c.repetido.map((r) => `${r.categoria.toLowerCase()}: ${r.vezes} consertos`),
      ].filter(Boolean).slice(0, 3),
    }));

  const ativos = lista.filter((c) => c.ativo);
  const semVistoria = ativos
    .filter((c) => c.meses_vistoriados < meses.length)
    .map((c) => ({ cavalo_id: c.cavalo_id, frota: c.frota, placa: c.placa, meses_sem: meses.length - c.meses_vistoriados }))
    .sort((a, b) => b.meses_sem - a.meses_sem || a.frota - b.frota);

  const serieMensal = [...porMes.values()];
  const soma = (campo) => serieMensal.reduce((s, m) => s + m[campo], 0);
  const defeitos = [...categorias.values()]
    .map((c) => ({ categoria: c.categoria, os: c.os, cavalos: c.frotas.size }))
    .sort((a, b) => (a.categoria === 'Outros') - (b.categoria === 'Outros') || b.os - a.os);

  const totais = {
    vistorias: soma('vistoriados'),
    regulares: soma('regular'),
    com_observacao: soma('regular_obs'),
    irregulares: soma('irregular'),
    sem_checklist: soma('sem_checklist'),
    pct_irregulares: pct(soma('irregular'), soma('vistoriados')),
    os: ordens.length,
    os_concluidas: ordens.filter((o) => o.status === 'concluida').length,
    os_com_valor: comValor,
    valor_total: Math.round(valorTotal * 100) / 100,
    prazo_medio_dias: prazos.length ? Math.round((10 * prazos.reduce((s, d) => s + d, 0)) / prazos.length) / 10 : null,
    os_com_prazo: prazos.length,
    cavalos_com_os: lista.filter((c) => c.os > 0).length,
    cavalos_sem_irregularidade: ativos.filter((c) => c.os === 0 && c.meses_irregulares === 0 && c.meses_vistoriados > 0).length,
  };

  return {
    periodo: { tipo: String(periodo), inicio, fim, meses: meses.length, meses_pedidos: pedidos.length, rotulo: `${nomeMes(inicio)} a ${nomeMes(fim)}` },
    agora: { mes: atual, rotulo: nomeMes(atual), ...frota.resumo },
    totais,
    por_mes: serieMensal,
    ranking: ranking.slice(0, 10),
    reincidentes,
    defeitos,
    sem_vistoria: { cavalos: semVistoria.length, lista: semVistoria.slice(0, 10) },
    insights: gerarInsights({
      meses, totais, porMes: serieMensal, ranking, defeitos, ativos: ativos.length, cavalosComOs: totais.cavalos_com_os,
    }),
  };
}

indicadoresRouter.get('/', async (req, res) => {
  const periodo = req.query.periodo ?? '12';
  exigir(['3', '6', '12', 'ano'].includes(periodo), 'periodo inválido (use 3, 6, 12 ou ano)');
  res.json(await calcularIndicadores(periodo, soCompletos(req)));
});
