import { Router } from 'express';
import { query } from '../db.js';
import { exigir, inteiro } from '../erros.js';
import { MES_RE } from '../datas.js';
import { urlDeEnvio } from '../armazenamento.js';

export const uploadsRouter = Router();

const EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg' };
const TIPOS_PADRAO = ['dianteira', 'lateral_esq', 'lateral_dir', 'traseira'];

// O servidor monta a chave; o cliente nunca escolhe onde grava.
uploadsRouter.post('/presign', async (req, res) => {
  const b = req.body ?? {};
  const ext = EXT[b.content_type];
  exigir(ext, 'Formato de imagem não aceito (use WebP ou JPEG)');

  let base;
  if (b.contexto === 'checklist') {
    exigir(MES_RE.test(b.mes_ref ?? ''), 'mes_ref inválido');
    const { rows } = await query('SELECT frota FROM cavalos WHERE id = $1', [inteiro(b.cavalo_id, 'cavalo_id')]);
    exigir(rows[0], 'Cavalo não encontrado', 404);
    let nome;
    if (b.tipo === 'detalhe') {
      const n = inteiro(b.n, 'n');
      exigir(n <= 9, 'No máximo 4 fotos de detalhe');
      nome = `detalhe-${n}`;
    } else {
      exigir(TIPOS_PADRAO.includes(b.tipo), 'tipo de foto inválido');
      nome = b.tipo;
    }
    // Correção de checklist já enviado: sufixo novo, para não sobrescrever a foto original.
    if (b.revisao !== undefined) {
      exigir(/^[a-z0-9]{4,16}$/.test(b.revisao), 'revisao inválida');
      nome += `-r${b.revisao}`;
    }
    base = `checklists/${b.mes_ref}/${rows[0].frota}/${nome}`;
  } else if (b.contexto === 'os') {
    exigir(['antes', 'depois'].includes(b.momento), 'momento inválido');
    const { rows } = await query('SELECT numero FROM ordens_servico WHERE id = $1', [inteiro(b.os_id, 'os_id')]);
    exigir(rows[0], 'OS não encontrada', 404);
    base = `os/${rows[0].numero}/${b.momento}-${inteiro(b.n, 'n')}`;
  } else {
    exigir(false, 'contexto inválido');
  }

  const r2_key = `${base}.${ext}`;
  const thumb_key = `${base}.thumb.${ext}`;
  res.json({
    r2_key,
    thumb_key,
    url_envio: await urlDeEnvio(r2_key, b.content_type),
    url_envio_thumb: await urlDeEnvio(thumb_key, b.content_type),
  });
});
