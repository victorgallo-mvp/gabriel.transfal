import { Router } from 'express';
import { query, transacao } from '../db.js';
import { exigir, inteiro } from '../erros.js';
import { MES_RE, dataSP, hojeSP, mesAtualSP } from '../datas.js';
import { comUrls } from '../armazenamento.js';

export const checklistsRouter = Router();

const PADRAO = ['dianteira', 'lateral_esq', 'lateral_dir', 'traseira'];
const texto = (t) => String(t ?? '').trim();
const chaveDoCavalo = (frota, f) => {
  const prefixo = new RegExp(`^checklists/\\d{4}-\\d{2}/${frota}/`);
  return prefixo.test(f.r2_key ?? '') && prefixo.test(f.thumb_key ?? '');
};

/** SQL: quantas fotos o aparelho ainda não entregou (0 = checklist completo). */
export const FOTOS_PENDENTES = `greatest(coalesce(ck.fotos_esperadas, 0) - (SELECT count(*)::int FROM fotos_checklist WHERE checklist_id = ck.id), 0)`;

/** Viewer (Transfal) só enxerga checklist completo. */
export const soCompletos = (req) => req.usuario?.role !== 'admin';

export async function carregarChecklist(id) {
  const { rows: [checklist] } = await query(
    `SELECT ck.*, c.frota, c.placa, u.nome AS inspetor
       FROM checklists ck JOIN cavalos c ON c.id = ck.cavalo_id LEFT JOIN users u ON u.id = ck.criado_por
      WHERE ck.id = $1`, [id]);
  if (!checklist) return null;
  const { rows: fotos } = await query('SELECT * FROM fotos_checklist WHERE checklist_id = $1 ORDER BY id', [id]);
  checklist.fotos = fotos.map(comUrls);
  checklist.fotos_pendentes = Math.max((checklist.fotos_esperadas ?? 0) - fotos.length, 0);
  return checklist;
}

checklistsRouter.get('/:id', async (req, res) => {
  const checklist = await carregarChecklist(inteiro(req.params.id, 'id'));
  exigir(checklist && !(soCompletos(req) && checklist.fotos_pendentes), 'Checklist não encontrado', 404);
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
      // Foto sem chave = ainda no aparelho, chega depois por POST /:id/fotos.
      // Com chave, só aceita as geradas pelo presign para ESTE cavalo.
      if (f.r2_key || f.thumb_key) exigir(chaveDoCavalo(cavalo.frota, f), 'Chave de foto inválida');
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

  // Reenvio da fila (resposta perdida): devolve o que já existe para o aparelho seguir com as fotos.
  const { rows: [jaExiste] } = await query(
    `SELECT ck.id, ${FOTOS_PENDENTES} AS fotos_pendentes FROM checklists ck WHERE ck.cavalo_id = $1 AND ck.mes_ref = $2`,
    [cavaloId, mesRef]);
  if (jaExiste) {
    return res.status(409).json({
      erro: 'Este cavalo já tem checklist neste mês', checklist_id: jaExiste.id, fotos_pendentes: jaExiste.fotos_pendentes,
    });
  }

  const prontas = fotos.filter((f) => f.r2_key);
  const resultado = await transacao(async (db) => {
    const { rows: [checklist] } = await db.query(
      `INSERT INTO checklists (cavalo_id, mes_ref, data_vistoria, situacao, observacao, justificativa, criado_por, fotos_esperadas)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [cavaloId, mesRef, dataVistoria, situacao, observacao, justificativa, req.usuario.id,
        prontas.length < fotos.length ? fotos.length : null]);
    checklist.fotos_pendentes = fotos.length - prontas.length;
    for (const f of prontas) {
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

// Fotos que ficaram no aparelho chegam depois do checklist. Seguro repetir: foto já gravada é ignorada.
checklistsRouter.post('/:id/fotos', async (req, res) => {
  const atual = await carregarChecklist(inteiro(req.params.id, 'id'));
  exigir(atual, 'Checklist não encontrado', 404);
  const fotos = Array.isArray(req.body?.fotos) ? req.body.fotos : [];
  for (const f of fotos) {
    exigir(f && [...PADRAO, 'detalhe'].includes(f.tipo), 'Tipo de foto inválido');
    exigir(!Number.isNaN(Date.parse(f.capturada_em)), 'Foto sem data/hora de captura');
    exigir(chaveDoCavalo(atual.frota, f), 'Chave de foto inválida');
  }
  // checklist já completo (ou corrigido pelo admin nesse meio tempo): nada a fazer
  if (atual.fotos_pendentes > 0) {
    await transacao(async (db) => {
      let vagas = atual.fotos_pendentes;
      const gravadas = new Set(atual.fotos.map((f) => f.r2_key));
      for (const f of fotos) {
        if (vagas <= 0 || gravadas.has(f.r2_key)) continue;
        const { rowCount } = await db.query(
          `INSERT INTO fotos_checklist (checklist_id, tipo, r2_key, thumb_key, capturada_em)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
          [atual.id, f.tipo, f.r2_key, f.thumb_key, new Date(f.capturada_em)]);
        vagas -= rowCount;
        gravadas.add(f.r2_key);
      }
    });
  }
  const checklist = await carregarChecklist(atual.id);
  res.json({ checklist_id: checklist.id, fotos_pendentes: checklist.fotos_pendentes });
});

// Correção de um checklist já enviado (só admin, pela regra geral de escrita).
// O mês de referência e o cavalo não mudam: para isso, exclua e registre de novo.
checklistsRouter.patch('/:id', async (req, res) => {
  const atual = await carregarChecklist(inteiro(req.params.id, 'id'));
  exigir(atual, 'Checklist não encontrado', 404);
  const b = req.body ?? {};
  const importado = atual.origem === 'importado';

  if (atual.situacao === 'sem_checklist') {
    const justificativa = texto(b.justificativa);
    exigir(justificativa, 'Informe a justificativa');
    await query(
      'UPDATE checklists SET justificativa = $2, editado_em = now(), editado_por = $3 WHERE id = $1',
      [atual.id, justificativa, req.usuario.id]);
    return res.json({ checklist: await carregarChecklist(atual.id) });
  }

  const situacao = b.situacao ?? atual.situacao;
  exigir(['regular', 'regular_obs', 'irregular'].includes(situacao), 'Situação inválida');
  let observacao = b.observacao === undefined ? atual.observacao : texto(b.observacao) || null;
  if (situacao === 'regular') observacao = null;
  const dataVistoria = b.data_vistoria ?? atual.data_vistoria;
  exigir(/^\d{4}-\d{2}-\d{2}$/.test(dataVistoria) && !Number.isNaN(Date.parse(dataVistoria)), 'Data inválida');
  exigir(dataVistoria.startsWith(atual.mes_ref), 'A data precisa ficar dentro do mês do checklist');
  exigir(dataVistoria <= hojeSP(), 'A data não pode estar no futuro');

  // fotos: a lista enviada é o estado final. Foto já existente é reconhecida pela chave.
  const existentes = new Map(atual.fotos.map((f) => [f.r2_key, f]));
  const prefixo = new RegExp(`^checklists/${atual.mes_ref}/${atual.frota}/`);
  const fotos = (Array.isArray(b.fotos) ? b.fotos : atual.fotos).map((f) => {
    exigir(f && [...PADRAO, 'detalhe'].includes(f.tipo), 'Tipo de foto inválido');
    const antiga = existentes.get(f.r2_key);
    if (antiga) return { ...antiga, tipo: f.tipo };
    exigir(prefixo.test(f.r2_key ?? '') && prefixo.test(f.thumb_key ?? ''), 'Chave de foto inválida');
    exigir(!Number.isNaN(Date.parse(f.capturada_em)), 'Foto sem data/hora de captura');
    return { tipo: f.tipo, r2_key: f.r2_key, thumb_key: f.thumb_key, capturada_em: new Date(f.capturada_em) };
  });
  exigir(new Set(fotos.map((f) => f.r2_key)).size === fotos.length, 'Foto repetida');
  const detalhes = fotos.filter((f) => f.tipo === 'detalhe').length;
  for (const tipo of PADRAO) {
    const n = fotos.filter((f) => f.tipo === tipo).length;
    exigir(n <= 1, `Mais de uma foto para ${tipo}`);
    // histórico importado pode ter vindo sem alguma foto; não dá para exigir depois
    const jaFaltava = !atual.fotos.some((f) => f.tipo === tipo);
    exigir(n === 1 || (importado && jaFaltava), `Falta a foto obrigatória: ${tipo}`);
  }
  const maxDetalhes = Math.max(4, atual.fotos.filter((f) => f.tipo === 'detalhe').length);
  exigir(detalhes <= maxDetalhes, `No máximo ${maxDetalhes} fotos de detalhe`);
  if (situacao !== 'regular') exigir(observacao, situacao === 'irregular' ? 'Checklist irregular exige a descrição do problema' : 'Informe a observação');
  if (!importado) {
    if (situacao === 'irregular') exigir(detalhes >= 1, 'Checklist irregular exige de 1 a 4 fotos de detalhe');
    if (situacao === 'regular') exigir(detalhes === 0, 'Checklist regular não leva fotos de detalhe');
  }

  const { rows: ordens } = await query('SELECT id, numero, status, descricao FROM ordens_servico WHERE checklist_id = $1', [atual.id]);
  const deixouDeSerIrregular = atual.situacao === 'irregular' && situacao !== 'irregular';
  if (deixouDeSerIrregular) {
    const emAndamento = ordens.find((o) => o.status === 'aguardando_peca');
    exigir(!emAndamento, `A OS #${String(emAndamento?.numero).padStart(3, '0')} deste checklist está aguardando peça. Conclua a OS antes de mudar a situação.`, 409);
  }

  const ordem = await transacao(async (db) => {
    await db.query(
      `UPDATE checklists SET situacao = $2, observacao = $3, data_vistoria = $4, editado_em = now(), editado_por = $5,
              fotos_esperadas = NULL
        WHERE id = $1`, [atual.id, situacao, observacao, dataVistoria, req.usuario.id]);

    const finais = new Set(fotos.map((f) => f.r2_key));
    await db.query('DELETE FROM fotos_checklist WHERE checklist_id = $1 AND NOT (r2_key = ANY($2))', [atual.id, [...finais]]);
    for (const f of fotos) {
      if (existentes.has(f.r2_key)) {
        await db.query('UPDATE fotos_checklist SET tipo = $3 WHERE checklist_id = $1 AND r2_key = $2', [atual.id, f.r2_key, f.tipo]);
      } else {
        await db.query(
          `INSERT INTO fotos_checklist (checklist_id, tipo, r2_key, thumb_key, capturada_em) VALUES ($1, $2, $3, $4, $5)`,
          [atual.id, f.tipo, f.r2_key, f.thumb_key, f.capturada_em]);
      }
    }

    let nova = null;
    if (deixouDeSerIrregular) {
      // OS aberta nasceu da marcação errada: sai junto. OS já concluída fica no histórico.
      await db.query(`DELETE FROM ordens_servico WHERE checklist_id = $1 AND status = 'aberta'`, [atual.id]);
    } else if (situacao === 'irregular' && atual.situacao !== 'irregular') {
      ({ rows: [nova] } = await db.query(
        `INSERT INTO ordens_servico (cavalo_id, checklist_id, descricao, criado_por) VALUES ($1, $2, $3, $4) RETURNING *`,
        [atual.cavalo_id, atual.id, observacao, req.usuario.id]));
    } else if (situacao === 'irregular') {
      // descrição corrigida acompanha a OS que ainda não foi mexida
      await db.query(
        `UPDATE ordens_servico SET descricao = $2 WHERE checklist_id = $1 AND status = 'aberta' AND descricao = $3`,
        [atual.id, observacao, atual.observacao]);
    }
    return nova;
  });

  res.json({ checklist: await carregarChecklist(atual.id), ordem });
});

// Exclusão: para checklist lançado no cavalo errado. OS aberta gerada por ele sai junto.
checklistsRouter.delete('/:id', async (req, res) => {
  const id = inteiro(req.params.id, 'id');
  const { rows: [atual] } = await query('SELECT id FROM checklists WHERE id = $1', [id]);
  exigir(atual, 'Checklist não encontrado', 404);
  const { rows: presas } = await query(
    `SELECT numero FROM ordens_servico WHERE checklist_id = $1 AND status <> 'aberta'`, [id]);
  exigir(!presas.length, `Este checklist tem a OS #${String(presas[0]?.numero).padStart(3, '0')} em andamento ou concluída e não pode ser excluído. Corrija os dados em vez de excluir.`, 409);
  await transacao(async (db) => {
    await db.query(`DELETE FROM ordens_servico WHERE checklist_id = $1`, [id]);
    await db.query('DELETE FROM checklists WHERE id = $1', [id]);
  });
  res.json({ ok: true });
});
