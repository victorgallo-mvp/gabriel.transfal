import { Router } from 'express';
import { exigir, inteiro } from '../erros.js';
import { MES_RE } from '../datas.js';
import { carregarChecklist, soCompletos } from './checklists.js';
import { dadosResumo } from '../relatorios/dados.js';
import { pdfChecklist, pdfResumo } from '../relatorios/pdf.js';
import { excelResumo, wordResumo } from '../relatorios/planilhas.js';

// Nada é armazenado: todo relatório é montado na hora, para qualquer mês.
export const relatoriosRouter = Router();

const TIPOS = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

function cabecalho(res, nome, ext, baixar) {
  res.setHeader('Content-Type', TIPOS[ext]);
  res.setHeader('Content-Disposition', `${baixar ? 'attachment' : 'inline'}; filename="${nome}.${ext}"`);
  res.setHeader('Cache-Control', 'no-store');
}

relatoriosRouter.get('/checklist/:id.pdf', async (req, res) => {
  const checklist = await carregarChecklist(inteiro(req.params.id, 'id'));
  exigir(checklist && !(soCompletos(req) && checklist.fotos_pendentes), 'Checklist não encontrado', 404);
  exigir(checklist.situacao !== 'sem_checklist', 'Este registro não tem fotos (cavalo não vistoriado)');
  cabecalho(res, `checklist-${checklist.mes_ref}-frota-${checklist.frota}`, 'pdf', false);
  await pdfChecklist(checklist, res);
});

relatoriosRouter.get('/resumo/:mes.:ext', async (req, res) => {
  const { mes, ext } = req.params;
  exigir(MES_RE.test(mes), 'mes inválido (use AAAA-MM)');
  exigir(TIPOS[ext], 'Formato não suportado', 404);
  const dados = await dadosResumo(mes, soCompletos(req));
  const nome = `resumo-checklist-${mes}`;
  if (ext === 'pdf') {
    cabecalho(res, nome, ext, false);
    return pdfResumo(dados, res);
  }
  const buffer = ext === 'xlsx' ? await excelResumo(dados) : await wordResumo(dados);
  cabecalho(res, nome, ext, true);
  res.end(Buffer.from(buffer));
});
