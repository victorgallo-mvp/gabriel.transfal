import { Router } from 'express';
import { query } from '../db.js';
import { exigir, inteiro } from '../erros.js';
import { MES_RE, mesAtualSP } from '../datas.js';
import { comUrls, urlPublica } from '../armazenamento.js';
import { carregarOrdens } from './ordens.js';
import { FOTOS_PENDENTES, soCompletos } from './checklists.js';

export const cavalosRouter = Router();

/**
 * Situação atual do cavalo (derivada, nunca gravada):
 * OS aguardando peça -> pendente; OS aberta -> irregular; sem OS em aberto -> vale o
 * checklist do mês (irregular com todas as OS concluídas volta a regular).
 * Irregular sem nenhuma OS ligada (histórico importado) continua irregular: nada foi consertado.
 */
export function statusAtual({ situacao, os_abertas, os_aguardando, os_do_checklist }) {
  if (os_aguardando > 0) return 'pendente';
  if (os_abertas > 0) return 'irregular';
  if (!situacao) return 'a_vistoriar';
  if (situacao === 'irregular') return os_do_checklist === 0 ? 'irregular' : 'regular';
  return situacao;
}

/** completos = true esconde checklist cujas fotos ainda não chegaram (visão do viewer e dos relatórios dele). */
export async function listarFrota(mes, completos = false) {
  const { rows } = await query(
    `SELECT c.id, c.frota, c.placa, c.ativo, c.ponto_atencao, c.baixado_em,
            ck.id AS checklist_id, ck.data_vistoria, ck.situacao, ck.observacao, ck.justificativa, ck.origem,
            ${FOTOS_PENDENTES} AS fotos_pendentes,
            (SELECT count(*)::int FROM ordens_servico WHERE checklist_id = ck.id) AS os_do_checklist,
            coalesce(o.abertas, 0) AS os_abertas, coalesce(o.aguardando, 0) AS os_aguardando,
            f.thumb_key
       FROM cavalos c
       LEFT JOIN checklists ck ON ck.cavalo_id = c.id AND ck.mes_ref = $1 AND ($2 = false OR ${FOTOS_PENDENTES} = 0)
       LEFT JOIN LATERAL (
         SELECT count(*) FILTER (WHERE status = 'aberta')::int AS abertas,
                count(*) FILTER (WHERE status = 'aguardando_peca')::int AS aguardando
           FROM ordens_servico WHERE cavalo_id = c.id AND status <> 'concluida') o ON true
       LEFT JOIN LATERAL (
         SELECT thumb_key FROM fotos_checklist
          WHERE checklist_id = ck.id AND tipo = 'dianteira' LIMIT 1) f ON true
      WHERE c.ativo OR ck.id IS NOT NULL
      ORDER BY c.frota`,
    [mes, completos],
  );
  const cavalos = rows.map(({ thumb_key, ...c }) => ({
    ...c,
    thumb_url: urlPublica(thumb_key),
    status: statusAtual(c),
  }));
  const ativos = cavalos.filter((c) => c.ativo);
  const resumo = {
    total_ativos: ativos.length,
    vistoriados: ativos.filter((c) => c.situacao && c.situacao !== 'sem_checklist').length,
    sem_checklist: ativos.filter((c) => c.situacao === 'sem_checklist').length,
    a_vistoriar: ativos.filter((c) => !c.situacao).length,
    irregulares: ativos.filter((c) => c.status === 'irregular').length,
    aguardando_peca: ativos.filter((c) => c.status === 'pendente').length,
    os_abertas: cavalos.reduce((s, c) => s + c.os_abertas + c.os_aguardando, 0),
  };
  return { mes, resumo, cavalos };
}

cavalosRouter.get('/', async (req, res) => {
  const mes = req.query.mes ?? mesAtualSP();
  exigir(MES_RE.test(mes), 'mes inválido (use AAAA-MM)');
  res.json(await listarFrota(mes, soCompletos(req)));
});

// Cadastro completo (inclui baixados), para a tela de gestão da frota.
cavalosRouter.get('/cadastro', async (req, res) => {
  const { rows } = await query('SELECT * FROM cavalos ORDER BY ativo DESC, frota');
  res.json({ cavalos: rows });
});

const limparPlaca = (placa) => String(placa ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const limparTexto = (t) => (t == null || String(t).trim() === '' ? null : String(t).trim());

cavalosRouter.post('/', async (req, res) => {
  const frota = inteiro(req.body?.frota, 'Número de frota');
  const placa = limparPlaca(req.body?.placa);
  exigir(placa.length === 7, 'Placa deve ter 7 caracteres');
  const { rows } = await query(
    'INSERT INTO cavalos (frota, placa, ponto_atencao) VALUES ($1, $2, $3) RETURNING *',
    [frota, placa, limparTexto(req.body?.ponto_atencao)],
  );
  res.status(201).json({ cavalo: rows[0] });
});

cavalosRouter.patch('/:id', async (req, res) => {
  const id = inteiro(req.params.id, 'id');
  const b = req.body ?? {};
  const campos = [];
  const valores = [];
  const definir = (coluna, valor) => { valores.push(valor); campos.push(`${coluna} = $${valores.length}`); };
  if (b.frota !== undefined) definir('frota', inteiro(b.frota, 'Número de frota'));
  if (b.placa !== undefined) {
    const placa = limparPlaca(b.placa);
    exigir(placa.length === 7, 'Placa deve ter 7 caracteres');
    definir('placa', placa);
  }
  if (b.ponto_atencao !== undefined) definir('ponto_atencao', limparTexto(b.ponto_atencao));
  exigir(campos.length, 'Nada para alterar');
  valores.push(id);
  const { rows } = await query(
    `UPDATE cavalos SET ${campos.join(', ')} WHERE id = $${valores.length} RETURNING *`, valores);
  exigir(rows[0], 'Cavalo não encontrado', 404);
  res.json({ cavalo: rows[0] });
});

// Baixa = soft delete. O histórico nunca é apagado.
cavalosRouter.post('/:id/baixa', async (req, res) => {
  const { rows } = await query(
    'UPDATE cavalos SET ativo = false, baixado_em = now() WHERE id = $1 RETURNING *',
    [inteiro(req.params.id, 'id')]);
  exigir(rows[0], 'Cavalo não encontrado', 404);
  res.json({ cavalo: rows[0] });
});

cavalosRouter.post('/:id/reativar', async (req, res) => {
  const { rows } = await query(
    'UPDATE cavalos SET ativo = true, baixado_em = NULL WHERE id = $1 RETURNING *',
    [inteiro(req.params.id, 'id')]);
  exigir(rows[0], 'Cavalo não encontrado', 404);
  res.json({ cavalo: rows[0] });
});

cavalosRouter.get('/:id/historico', async (req, res) => {
  const id = inteiro(req.params.id, 'id');
  const { rows: [cavalo] } = await query('SELECT * FROM cavalos WHERE id = $1', [id]);
  exigir(cavalo, 'Cavalo não encontrado', 404);
  const { rows: checklists } = await query(
    `SELECT ck.*, ${FOTOS_PENDENTES} AS fotos_pendentes FROM checklists ck
      WHERE ck.cavalo_id = $1 AND ($2 = false OR ${FOTOS_PENDENTES} = 0) ORDER BY ck.mes_ref DESC`, [id, soCompletos(req)]);
  const { rows: fotos } = await query(
    `SELECT f.* FROM fotos_checklist f JOIN checklists c ON c.id = f.checklist_id
      WHERE c.cavalo_id = $1 ORDER BY f.id`, [id]);
  for (const c of checklists) {
    c.fotos = fotos.filter((f) => f.checklist_id === c.id).map(comUrls);
  }
  const ordens = await carregarOrdens('o.cavalo_id = $1', [id]);
  const abertas = ordens.filter((o) => o.status === 'aberta').length;
  const aguardando = ordens.filter((o) => o.status === 'aguardando_peca').length;
  const doMes = checklists.find((c) => c.mes_ref === mesAtualSP());
  res.json({
    cavalo: {
      ...cavalo,
      status: statusAtual({
        situacao: doMes?.situacao, os_abertas: abertas, os_aguardando: aguardando,
        os_do_checklist: doMes ? ordens.filter((o) => o.checklist_id === doMes.id).length : undefined,
      }),
    },
    checklists,
    ordens,
  });
});
