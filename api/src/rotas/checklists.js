import { Router } from 'express';
import { query, transacao } from '../db.js';
import { exigir, inteiro } from '../erros.js';
import { MES_RE, dataSP, hojeSP, mesAtualSP } from '../datas.js';
import { comUrls } from '../armazenamento.js';

export const checklistsRouter = Router();

const PADRAO = ['dianteira', 'lateral_esq', 'lateral_dir', 'traseira'];
const texto = (t) => String(t ?? '').trim();

export async function carregarChecklist(id) {
  const { rows: [checklist] } = await query(
    `SELECT ck.*, c.frota, c.placa, u.nome AS inspetor
       FROM checklists ck JOIN cavalos c ON c.id = ck.cavalo_id LEFT JOIN users u ON u.id = ck.criado_por
      WHERE ck.id = $1`, [id]);
  if (!checklist) return null;
  const { rows: fotos } = await query('SELECT * FROM fotos_checklist WHERE checklist_id = $1 ORDER BY id', [id]);
  checklist.fotos = fotos.map(comUrls);
  return checklist;
}

checklistsRouter.get('/:id', async (req, res) => {
  const checklist = await carregarChecklist(inteiro(req.params.id, 'id'));
  exigir(checklist, 'Checklist não encontrado', 404);
  res.json({ checklist });
});

checklistsRouter.post('/', async (req, res) => {
  const b = req.body ?? {};
  const cavaloId = inteiro(b.cavalo_id, 'cavalo_id');
  const { rows: [cavalo] } = await query('SELECT * FROM cavalos WHERE id = $1', [cavaloId]);
  exigir(cavalo, 'Cavalo não encontrado', 404);
  exigir(cavalo.ativo, 'Cavalo está baixado');

  const situacao = b.situacao;
  exigir(['regular', 'regular_obs', 'irregular', 'sem_checklist'].includes(situacao), 'Situação inválida');
  const observacao = texto(b.observacao) || null;
  const justificativa = texto(b.justificativa) || null;
  const fotos = Array.isArray(b.fotos) ? b.fotos : [];

  let mesRef;
  let dataVistoria = null;

  if (situacao === 'sem_checklist') {
    exigir(justificativa, 'Informe a justificativa de por que o cavalo não foi vistoriado');
    exigir(fotos.length === 0, 'Registro sem checklist não leva fotos');
    mesRef = b.mes_ref ?? mesAtualSP();
    exigir(MES_RE.test(mesRef) && mesRef <= mesAtualSP(), 'Mês de referência inválido');
  } else {
    for (const f of fotos) {
      exigir(f && [...PADRAO, 'detalhe'].includes(f.tipo), 'Tipo de foto inválido');
      exigir(!Number.isNaN(Date.parse(f.capturada_em)), 'Foto sem data/hora de captura');
      // só aceita chaves geradas pelo presign para ESTE cavalo
      const prefixo = new RegExp(`^checklists/\\d{4}-\\d{2}/${cavalo.frota}/`);
      exigir(prefixo.test(f.r2_key ?? '') && prefixo.test(f.thumb_key ?? ''), 'Chave de foto inválida');
    }
    for (const tipo of PADRAO) {
      exigir(fotos.filter((f) => f.tipo === tipo).length === 1, `Falta a foto obrigatória: ${tipo}`);
    }
    const detalhes = fotos.filter((f) => f.tipo === 'detalhe').length;
    exigir(detalhes <= 4, 'No máximo 4 fotos de detalhe');
    if (situacao === 'irregular') {
      exigir(detalhes >= 1, 'Checklist irregular exige de 1 a 4 fotos de detalhe');
      exigir(observacao, 'Checklist irregular exige a descrição do problema');
    }
    if (situacao === 'regular_obs') exigir(observacao, 'Informe a observação');
    if (situacao === 'regular') exigir(detalhes === 0, 'Checklist regular não leva fotos de detalhe');

    // O checklist vale para o mês em que as fotos foram tiradas (não o de envio).
    const primeira = Math.min(...fotos.map((f) => Date.parse(f.capturada_em)));
    dataVistoria = dataSP(primeira);
    exigir(dataVistoria <= hojeSP(), 'Data das fotos está no futuro');
    mesRef = dataVistoria.slice(0, 7);
  }

  const resultado = await transacao(async (db) => {
    const { rows: [checklist] } = await db.query(
      `INSERT INTO checklists (cavalo_id, mes_ref, data_vistoria, situacao, observacao, justificativa, criado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [cavaloId, mesRef, dataVistoria, situacao, observacao, justificativa, req.usuario.id]);
    for (const f of fotos) {
      await db.query(
        `INSERT INTO fotos_checklist (checklist_id, tipo, r2_key, thumb_key, capturada_em)
         VALUES ($1, $2, $3, $4, $5)`,
        [checklist.id, f.tipo, f.r2_key, f.thumb_key, new Date(f.capturada_em)]);
    }
    let ordem = null;
    if (situacao === 'irregular') {
      ({ rows: [ordem] } = await db.query(
        `INSERT INTO ordens_servico (cavalo_id, checklist_id, descricao, criado_por)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [cavaloId, checklist.id, observacao, req.usuario.id]));
    }
    return { checklist, ordem };
  });

  res.status(201).json(resultado);
});
