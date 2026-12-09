import { Router } from 'express';
import { query, transacao } from '../db.js';
import { exigir, inteiro } from '../erros.js';
import { MES_RE } from '../datas.js';
import { comUrls } from '../armazenamento.js';

export const ordensRouter = Router();

const texto = (t) => String(t ?? '').trim();

function valorValido(v) {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  exigir(v !== null && v !== '' && v !== undefined && Number.isFinite(n) && n >= 0, 'Informe o valor (R$) do serviço');
  return Math.round(n * 100) / 100;
}

/** OS com cavalo e fotos. "Antes" inclui as fotos de detalhe do checklist que gerou a OS. */
export async function carregarOrdens(condicao = 'true', params = []) {
  const { rows: ordens } = await query(
    `SELECT o.id, o.numero, o.cavalo_id, o.checklist_id, o.descricao, o.valor, o.status, o.origem,
            o.aberta_em, o.concluida_em, c.frota, c.placa
       FROM ordens_servico o JOIN cavalos c ON c.id = o.cavalo_id
      WHERE ${condicao}
      ORDER BY o.numero DESC`, params);
  if (!ordens.length) return ordens;
  const ids = ordens.map((o) => o.id);
  const checklistIds = ordens.map((o) => o.checklist_id).filter(Boolean);
  const { rows: fotos } = await query('SELECT * FROM fotos_os WHERE os_id = ANY($1) ORDER BY id', [ids]);
  const { rows: detalhes } = await query(
    `SELECT * FROM fotos_checklist WHERE checklist_id = ANY($1) AND tipo = 'detalhe' ORDER BY id`,
    [checklistIds]);
  for (const o of ordens) {
    const doChecklist = detalhes.filter((f) => f.checklist_id === o.checklist_id)
      .map((f) => ({ ...comUrls(f), origem: 'checklist' }));
    const proprias = fotos.filter((f) => f.os_id === o.id).map(comUrls);
    o.fotos_antes = [...doChecklist, ...proprias.filter((f) => f.momento === 'antes')];
    o.fotos_depois = proprias.filter((f) => f.momento === 'depois');
  }
  return ordens;
}

async function carregarOrdem(id) {
  const [ordem] = await carregarOrdens('o.id = $1', [id]);
  exigir(ordem, 'OS não encontrada', 404);
  return ordem;
}

async function inserirFotos(db, ordem, fotos) {
  for (const f of fotos) {
    exigir(['antes', 'depois'].includes(f?.momento), 'momento da foto inválido');
    const prefixo = `os/${ordem.numero}/${f.momento}-`;
    exigir(String(f.r2_key ?? '').startsWith(prefixo) && String(f.thumb_key ?? '').startsWith(prefixo),
      'Chave de foto inválida');
    await db.query(
      `INSERT INTO fotos_os (os_id, momento, r2_key, thumb_key) VALUES ($1, $2, $3, $4)
       ON CONFLICT (os_id, r2_key) DO NOTHING`,
      [ordem.id, f.momento, f.r2_key, f.thumb_key]);
  }
}

ordensRouter.get('/', async (req, res) => {
  const condicoes = [];
  const params = [];
  const { status, mes, cavalo_id: cavaloId } = req.query;
  if (status === 'em_aberto') condicoes.push(`o.status <> 'concluida'`);
  else if (status) {
    exigir(['aberta', 'aguardando_peca', 'concluida'].includes(status), 'status inválido');
    params.push(status);
    condicoes.push(`o.status = $${params.length}`);
  }
  if (mes) {
    exigir(MES_RE.test(mes), 'mes inválido');
    params.push(mes);
    condicoes.push(`to_char(o.concluida_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') = $${params.length}`);
  }
  if (cavaloId) {
    params.push(inteiro(cavaloId, 'cavalo_id'));
    condicoes.push(`o.cavalo_id = $${params.length}`);
  }
  res.json({ ordens: await carregarOrdens(condicoes.join(' AND ') || 'true', params) });
});

ordensRouter.get('/:id', async (req, res) => {
  res.json({ ordem: await carregarOrdem(inteiro(req.params.id, 'id')) });
});

// OS avulsa (não depende de checklist irregular).
ordensRouter.post('/', async (req, res) => {
  const b = req.body ?? {};
  const cavaloId = inteiro(b.cavalo_id, 'cavalo_id');
  const descricao = texto(b.descricao);
  exigir(descricao, 'Descreva o serviço');
  const chave = texto(b.chave_cliente) || null;
  const { rows: [cavalo] } = await query('SELECT id FROM cavalos WHERE id = $1', [cavaloId]);
  exigir(cavalo, 'Cavalo não encontrado', 404);

  const { rows: [nova] } = await query(
    `INSERT INTO ordens_servico (cavalo_id, descricao, criado_por, chave_cliente)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (chave_cliente) DO NOTHING RETURNING id`,
    [cavaloId, descricao, req.usuario.id, chave]);
  let id = nova?.id;
  if (!id) {
    // reenvio da fila offline: devolve a OS que já foi criada
    ({ rows: [{ id }] } = await query('SELECT id FROM ordens_servico WHERE chave_cliente = $1', [chave]));
  }
  res.status(nova ? 201 : 200).json({ ordem: await carregarOrdem(id) });
});

ordensRouter.patch('/:id', async (req, res) => {
  const ordem = await carregarOrdem(inteiro(req.params.id, 'id'));
  const b = req.body ?? {};
  const campos = [];
  const valores = [];
  const definir = (coluna, valor) => { valores.push(valor); campos.push(`${coluna} = $${valores.length}`); };
  if (b.status !== undefined) {
    exigir(ordem.status !== 'concluida', 'OS concluída não muda de status');
    exigir(['aberta', 'aguardando_peca'].includes(b.status), 'Para concluir, use a ação de conclusão');
    definir('status', b.status);
  }
  if (b.descricao !== undefined) {
    exigir(texto(b.descricao), 'Descreva o serviço');
    definir('descricao', texto(b.descricao));
  }
  if (b.valor !== undefined) definir('valor', b.valor === null && ordem.status !== 'concluida' ? null : valorValido(b.valor));
  exigir(campos.length, 'Nada para alterar');
  valores.push(ordem.id);
  await query(`UPDATE ordens_servico SET ${campos.join(', ')} WHERE id = $${valores.length}`, valores);
  res.json({ ordem: await carregarOrdem(ordem.id) });
});

ordensRouter.post('/:id/fotos', async (req, res) => {
  const ordem = await carregarOrdem(inteiro(req.params.id, 'id'));
  const fotos = Array.isArray(req.body?.fotos) ? req.body.fotos : [];
  exigir(fotos.length, 'Nenhuma foto informada');
  await transacao((db) => inserirFotos(db, ordem, fotos));
  res.json({ ordem: await carregarOrdem(ordem.id) });
});

// Concluir: valor obrigatório + fotos do depois. Sem outra OS em aberto, o cavalo
// volta a regular (situação derivada em cavalos.js/statusAtual).
ordensRouter.post('/:id/concluir', async (req, res) => {
  const id = inteiro(req.params.id, 'id');
  const fotos = Array.isArray(req.body?.fotos) ? req.body.fotos : [];
  await transacao(async (db) => {
    const { rows: [ordem] } = await db.query('SELECT * FROM ordens_servico WHERE id = $1 FOR UPDATE', [id]);
    exigir(ordem, 'OS não encontrada', 404);
    if (ordem.status === 'concluida') return; // reenvio da fila: já concluída
    const valor = valorValido(req.body?.valor);
    exigir(fotos.every((f) => f?.momento === 'depois'), 'Na conclusão só entram fotos do depois');
    await inserirFotos(db, ordem, fotos);
    await db.query(
      `UPDATE ordens_servico SET status = 'concluida', valor = $2, concluida_em = now() WHERE id = $1`,
      [id, valor]);
  });
  res.json({ ordem: await carregarOrdem(id) });
});

// Exclusão: para OS aberta por engano. As fotos saem junto (ON DELETE CASCADE).
ordensRouter.delete('/:id', async (req, res) => {
  const { rowCount } = await query('DELETE FROM ordens_servico WHERE id = $1', [inteiro(req.params.id, 'id')]);
  exigir(rowCount, 'OS não encontrada', 404);
  res.json({ ok: true });
});
