import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { lerObjeto } from '../armazenamento.js';
import { dataBR, mesExtenso, moedaBR } from '../datas.js';
import { EMPRESA } from './empresa.js';

const LOGO = fileURLToPath(new URL('../../assets/logo.png', import.meta.url));

const MARGEM = 40;
const LARGURA = 595.28 - MARGEM * 2;
const BASE = 841.89 - MARGEM;

/** Tabela com quebra de página e cabeçalho repetido. colunas: [{titulo, largura, chave, alinhar}] */
function tabela(doc, colunas, linhas) {
  const pad = 4;
  const altura = (valores, fonte) => {
    doc.font(fonte).fontSize(8);
    return Math.max(18, ...valores.map((v, i) =>
      doc.heightOfString(String(v ?? ''), { width: colunas[i].largura - pad * 2 }) + pad * 2));
  };
  const desenhar = (valores, fonte, fundo) => {
    const h = altura(valores, fonte);
    if (doc.y + h > BASE) {
      doc.addPage();
      if (fonte !== 'Helvetica-Bold') desenhar(colunas.map((c) => c.titulo), 'Helvetica-Bold', '#e8ecf1');
    }
    const y = doc.y;
    let x = MARGEM;
    valores.forEach((v, i) => {
      const c = colunas[i];
      if (fundo) doc.rect(x, y, c.largura, h).fill(fundo);
      doc.rect(x, y, c.largura, h).lineWidth(0.5).stroke('#333');
      doc.fillColor('#000').font(fonte).fontSize(8).text(String(v ?? ''), x + pad, y + pad, {
        width: c.largura - pad * 2,
        align: fonte === 'Helvetica-Bold' ? 'center' : c.alinhar ?? 'left',
      });
      x += c.largura;
    });
    doc.x = MARGEM;
    doc.y = y + h;
  };
  desenhar(colunas.map((c) => c.titulo), 'Helvetica-Bold', '#e8ecf1');
  for (const linha of linhas) desenhar(colunas.map((c) => linha[c.chave]), 'Helvetica');
}

function secao(doc, titulo) {
  if (doc.y + 60 > BASE) doc.addPage();
  doc.moveDown(1.2).font('Helvetica-Bold').fontSize(11).fillColor('#000').text(titulo, MARGEM, doc.y);
  doc.moveDown(0.4);
}

export function pdfResumo(dados, saida) {
  const doc = new PDFDocument({ size: 'A4', margin: MARGEM, info: { Title: `Resumo check-list ${dados.mes}` } });
  doc.pipe(saida);
  doc.font('Helvetica-Bold').fontSize(14).text(`RESUMO CHECK-LIST ${mesExtenso(dados.mes)}`, { align: 'center' });
  const r = dados.resumo;
  doc.moveDown(0.3).font('Helvetica').fontSize(9).fillColor('#444')
    .text(`${r.vistoriados} de ${r.total_ativos} cavalos vistoriados · ${dados.ordensMes.length} ordens de serviço realizadas`,
      { align: 'center' });
  doc.moveDown(0.8);

  tabela(doc, [
    { titulo: 'CAVALO', largura: 62, chave: 'placa', alinhar: 'center' },
    { titulo: 'FROTA', largura: 42, chave: 'frota', alinhar: 'center' },
    { titulo: 'DATA CHECK LIST', largura: 62, chave: 'data', alinhar: 'center' },
    { titulo: 'SITUAÇÃO CHECK LIST', largura: 74, chave: 'situacao', alinhar: 'center' },
    { titulo: 'OBSERVAÇÃO', largura: 125, chave: 'observacao' },
    { titulo: 'ORDEM DE SERVIÇO REALIZADA', largura: LARGURA - 365, chave: 'os' },
  ], dados.linhas);

  secao(doc, 'ORDENS DE SERVIÇO REALIZADAS NO MÊS');
  if (dados.ordensMes.length) {
    tabela(doc, [
      { titulo: 'OS', largura: 52, chave: 'numero', alinhar: 'center' },
      { titulo: 'FROTA', largura: 42, chave: 'frota', alinhar: 'center' },
      { titulo: 'CAVALO', largura: 62, chave: 'placa', alinhar: 'center' },
      { titulo: 'DATA', largura: 62, chave: 'data', alinhar: 'center' },
      { titulo: 'SERVIÇO', largura: LARGURA - 298, chave: 'descricao' },
      { titulo: 'VALOR', largura: 80, chave: 'valorFmt', alinhar: 'right' },
    ], [
      ...dados.ordensMes.map((o) => ({ ...o, valorFmt: moedaBR(o.valor) })),
      { descricao: 'TOTAL', valorFmt: moedaBR(dados.totalOs) },
    ]);
  } else {
    doc.font('Helvetica').fontSize(9).text('Nenhuma ordem de serviço concluída no mês.');
  }

  secao(doc, 'CAVALOS SEM CHECK-LIST NO MÊS');
  if (dados.semChecklist.length) {
    tabela(doc, [
      { titulo: 'FROTA', largura: 42, chave: 'frota', alinhar: 'center' },
      { titulo: 'CAVALO', largura: 62, chave: 'placa', alinhar: 'center' },
      { titulo: 'JUSTIFICATIVA', largura: LARGURA - 104, chave: 'justificativa' },
    ], dados.semChecklist);
  } else {
    doc.font('Helvetica').fontSize(9).text('Todos os cavalos ativos foram vistoriados.');
  }
  doc.end();
}

// pdfkit não lê WebP: converte para JPEG só em memória, na hora de gerar.
async function imagem(key, largura) {
  if (!key) return null;
  try {
    const original = await lerObjeto(key);
    return await sharp(original).rotate().resize({ width: largura, withoutEnlargement: true })
      .jpeg({ quality: 82 }).toBuffer();
  } catch {
    return null;
  }
}

// ---------- checklist individual (layout do modelo da oficina) ----------
const PW = 595.28;
const PH = 841.89;
const B = 14; // borda lateral
const NAVY = '#13224a';
const AZUL = '#2f80e4';
const AZUL_CLARO = '#6aa9f2';
const FAIXA = '#dde7f5';
const SELO = {
  regular: { situacao: 'REGULAR', selo: 'APROVADO', cor: '#1a9a47' },
  regular_obs: { situacao: 'REGULAR', selo: 'APROVADO C/ OBS.', cor: '#1a9a47' },
  irregular: { situacao: 'IRREGULAR', selo: 'REPROVADO', cor: '#c0392b' },
};
const LEGENDA = {
  dianteira: 'Foto Central', lateral_esq: 'Foto Lateral Esquerda', lateral_dir: 'Foto Lateral Direita', traseira: 'Foto Traseira',
};

/** Listras diagonais azuis no canto direito de uma faixa (recortadas pela faixa). */
function listras(doc, x, y, w, h, raio) {
  doc.save();
  doc.roundedRect(x, y, w, h, raio).clip();
  const fim = x + w;
  [[118, 26, AZUL], [78, 22, AZUL_CLARO], [44, 22, AZUL]].forEach(([recuo, larg, cor]) => {
    const x0 = fim - recuo;
    doc.polygon([x0, y + h], [x0 + h * 0.8, y], [x0 + h * 0.8 + larg, y], [x0 + larg, y + h]).fill(cor);
  });
  doc.restore();
}

const icones = {
  prancheta(doc, x, y, t, cor) {
    doc.save().lineWidth(t / 12).strokeColor(cor);
    doc.roundedRect(x, y + t * 0.1, t * 0.78, t * 0.9, t * 0.08).stroke();
    doc.roundedRect(x + t * 0.22, y, t * 0.34, t * 0.2, t * 0.05).fillAndStroke(cor, cor);
    doc.moveTo(x + t * 0.18, y + t * 0.6).lineTo(x + t * 0.34, y + t * 0.76).lineTo(x + t * 0.62, y + t * 0.42).stroke();
    doc.restore();
  },
  calendario(doc, x, y, t, cor) {
    doc.save().lineWidth(1.6).strokeColor(cor);
    doc.roundedRect(x, y + t * 0.12, t, t * 0.85, 2).stroke();
    doc.rect(x, y + t * 0.12, t, t * 0.24).fill(cor);
    doc.moveTo(x + t * 0.27, y).lineTo(x + t * 0.27, y + t * 0.24).moveTo(x + t * 0.73, y).lineTo(x + t * 0.73, y + t * 0.24).stroke();
    for (let l = 0; l < 2; l += 1) for (let c = 0; c < 3; c += 1) doc.rect(x + t * (0.18 + c * 0.26), y + t * (0.48 + l * 0.22), t * 0.13, t * 0.11).fill(cor);
    doc.restore();
  },
  caminhao(doc, x, y, t, cor) {
    doc.save().fillColor(cor);
    doc.rect(x, y + t * 0.1, t * 0.82, t * 0.52).fill();
    doc.polygon([x + t * 0.86, y + t * 0.26], [x + t * 1.12, y + t * 0.26], [x + t * 1.3, y + t * 0.44], [x + t * 1.3, y + t * 0.62], [x + t * 0.86, y + t * 0.62]).fill();
    [0.24, 1.04].forEach((cx) => { doc.circle(x + t * cx, y + t * 0.68, t * 0.14).fill(cor); doc.circle(x + t * cx, y + t * 0.68, t * 0.06).fill('#fff'); });
    doc.restore();
  },
  placa(doc, x, y, t, cor, texto) {
    doc.save().lineWidth(1.4).strokeColor(cor);
    doc.roundedRect(x, y + t * 0.14, t * 1.5, t * 0.72, 3).stroke();
    doc.font('Helvetica-Bold').fontSize(6.2).fillColor(cor).text(texto, x, y + t * 0.38, { width: t * 1.5, align: 'center', lineBreak: false });
    doc.restore();
  },
  selo(doc, x, y, t, cor, ok) {
    doc.save();
    doc.circle(x + t / 2, y + t / 2, t / 2).fill(cor);
    doc.lineWidth(t / 7).strokeColor('#fff').lineCap('round').lineJoin('round');
    if (ok) doc.moveTo(x + t * 0.27, y + t * 0.52).lineTo(x + t * 0.44, y + t * 0.68).lineTo(x + t * 0.74, y + t * 0.34).stroke();
    else doc.moveTo(x + t * 0.32, y + t * 0.32).lineTo(x + t * 0.68, y + t * 0.68).moveTo(x + t * 0.68, y + t * 0.32).lineTo(x + t * 0.32, y + t * 0.68).stroke();
    doc.restore();
  },
  camera(doc, x, y, t, cor) {
    doc.save();
    doc.roundedRect(x, y + t * 0.2, t * 1.2, t * 0.75, 2.5).fill(cor);
    doc.rect(x + t * 0.38, y + t * 0.06, t * 0.44, t * 0.2).fill(cor);
    doc.circle(x + t * 0.6, y + t * 0.58, t * 0.24).fill('#fff');
    doc.circle(x + t * 0.6, y + t * 0.58, t * 0.13).fill(cor);
    doc.restore();
  },
  pessoa(doc, x, y, t, cor) {
    doc.save().fillColor(cor);
    doc.circle(x + t / 2, y + t * 0.28, t * 0.24).fill();
    doc.path(`M ${x + t * 0.06} ${y + t} C ${x + t * 0.06} ${y + t * 0.5}, ${x + t * 0.94} ${y + t * 0.5}, ${x + t * 0.94} ${y + t} Z`).fill();
    doc.restore();
  },
  relogio(doc, x, y, t, cor) {
    doc.save().lineWidth(1.8).strokeColor(cor).lineCap('round');
    doc.circle(x + t / 2, y + t / 2, t / 2 - 1).stroke();
    doc.moveTo(x + t / 2, y + t * 0.24).lineTo(x + t / 2, y + t / 2).lineTo(x + t * 0.7, y + t * 0.62).stroke();
    doc.restore();
  },
  barras(doc, x, y, t, cor) {
    doc.save().fillColor(cor);
    [[0, 0.55], [0.36, 0.3], [0.72, 0]].forEach(([dx, topo]) => doc.rect(x + t * dx, y + t * topo, t * 0.26, t * (1 - topo)).fill());
    doc.restore();
  },
};

function fotoComLegenda(doc, buffer, x, y, w, h, legenda) {
  const barra = 15;
  doc.save();
  doc.roundedRect(x, y, w, h, 4).clip();
  doc.rect(x, y, w, h).fill('#e9edf3');
  // foto inteira dentro do quadro (sem recorte); a sobra fica na cor de fundo
  if (buffer) doc.image(buffer, x, y, { fit: [w, h - barra], align: 'center', valign: 'center' });
  else doc.font('Helvetica').fontSize(8).fillColor('#8a93a3').text('foto indisponível', x, y + h / 2 - 10, { width: w, align: 'center' });
  doc.rect(x, y + h - barra, w, barra).fill(NAVY);
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#fff').text(legenda, x, y + h - barra + 4, { width: w, align: 'center', lineBreak: false });
  doc.restore();
  doc.roundedRect(x, y, w, h, 4).lineWidth(0.6).stroke('#b9c3d3');
}

export async function pdfChecklist(checklist, saida) {
  const padrao = ['dianteira', 'lateral_esq', 'lateral_dir', 'traseira']
    .map((tipo) => ({ foto: checklist.fotos.find((f) => f.tipo === tipo), legenda: LEGENDA[tipo] }));
  const detalhes = checklist.fotos.filter((f) => f.tipo === 'detalhe');
  const quadros = [
    ...padrao,
    ...detalhes.map((foto, i) => ({ foto, legenda: detalhes.length > 1 ? `Foto dos Detalhes ${i + 1}` : 'Foto dos Detalhes' })),
  ];
  // baixa e converte tudo antes de abrir o documento
  const buffers = await Promise.all(quadros.map((q) => imagem(q.foto?.r2_key, 1100)));
  const logo = existsSync(LOGO) ? LOGO : null;
  const estilo = SELO[checklist.situacao];
  // horário da inspeção: o da foto mais nova, a mesma que define a data do checklist
  const primeira = checklist.fotos.reduce((m, f) => (m && m > f.capturada_em ? m : f.capturada_em), null);

  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `Check-list frota ${checklist.frota}` } });
  doc.pipe(saida);

  // cabeçalho da oficina
  doc.rect(0, 0, PW, 82).fill(NAVY);
  if (logo) {
    doc.image(logo, B + 6, 10, { fit: [262, 62], align: 'center', valign: 'center' });
  } else {
    doc.font('Helvetica-BoldOblique').fontSize(27).fillColor('#fff').text(EMPRESA.nome, B + 6, 15, { width: 262, align: 'center', characterSpacing: 1.5 });
    doc.font('Helvetica').fontSize(8.5);
    EMPRESA.servicos.forEach((linha, i) => doc.text(linha, B + 6, 46 + i * 11, { width: 262, align: 'center' }));
  }
  doc.moveTo(298, 14).lineTo(298, 68).lineWidth(1.4).stroke('#fff');
  EMPRESA.linhas.forEach((linha, i) => {
    doc.font(i < 2 ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.8).fillColor('#fff').text(linha, 316, 15 + i * 13.5, { lineBreak: false });
  });

  // faixa de título
  let y = 90;
  doc.roundedRect(B, y, PW - B * 2, 50, 5).fill(NAVY);
  listras(doc, B, y, PW - B * 2, 50, 5);
  icones.prancheta(doc, B + 18, y + 9, 32, '#fff');
  doc.font('Helvetica-Bold').fontSize(17).fillColor('#fff').text(EMPRESA.tituloChecklist, B + 66, y + 10, { lineBreak: false });
  doc.font('Helvetica').fontSize(9.5).text(EMPRESA.lema, B + 66, y + 31, { lineBreak: false });

  // faixa de identificação
  y = 148;
  doc.roundedRect(B, y, PW - B * 2, 46, 5).fill(FAIXA);
  const campos = [
    { rotulo: 'Data da Inspeção', valor: dataBR(checklist.data_vistoria), icone: (x) => icones.calendario(doc, x, y + 11, 23, NAVY), recuo: 34 },
    { rotulo: 'Frota', valor: String(checklist.frota), icone: (x) => icones.caminhao(doc, x, y + 10, 26, NAVY), recuo: 44 },
    { rotulo: 'Placa', valor: checklist.placa, icone: (x) => icones.placa(doc, x, y + 10, 26, NAVY, checklist.placa), recuo: 48 },
    { rotulo: 'Situação', valor: estilo.situacao, icone: (x) => icones.selo(doc, x, y + 10, 26, estilo.cor, checklist.situacao !== 'irregular'), recuo: 36, cor: estilo.cor },
  ];
  const larguraCampo = (PW - B * 2) / campos.length;
  campos.forEach((c, i) => {
    const x = B + i * larguraCampo + 14;
    if (i) doc.moveTo(B + i * larguraCampo, y + 8).lineTo(B + i * larguraCampo, y + 38).lineWidth(0.8).stroke('#9fb0c9');
    c.icone(x);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(NAVY).text(c.rotulo, x + c.recuo, y + 10, { lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(c.cor ? 13.5 : 12).fillColor(c.cor ?? NAVY).text(c.valor, x + c.recuo, y + 23, { lineBreak: false });
  });

  // registro fotográfico
  y = 204;
  icones.camera(doc, B + 6, y, 14, NAVY);
  doc.font('Helvetica-Bold').fontSize(12).fillColor(NAVY).text('REGISTRO FOTOGRÁFICO', B + 32, y + 2, { lineBreak: false });
  const topoGrade = y + 22;
  const baseRodape = PH - 34;
  const yInspetor = baseRodape - 46;
  const yObs = yInspetor - 70;
  const colunas = quadros.length === 4 ? 2 : 3;
  const linhas = Math.ceil(quadros.length / colunas);
  const vao = 8;
  const larg = (PW - B * 2 - vao * (colunas - 1)) / colunas;
  const alt = Math.min(colunas === 2 ? 214 : 210, (yObs - 10 - topoGrade - vao * (linhas - 1)) / linhas);
  quadros.forEach((q, i) => {
    fotoComLegenda(doc, buffers[i], B + (i % colunas) * (larg + vao), topoGrade + Math.floor(i / colunas) * (alt + vao), larg, alt, q.legenda);
  });

  // observações + selo
  const largSelo = 172;
  const largObs = PW - B * 2 - largSelo - 12;
  doc.roundedRect(B, yObs, largObs, 60, 5).fill(NAVY);
  icones.prancheta(doc, B + 14, yObs + 15, 28, '#fff');
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#fff').text(checklist.situacao === 'irregular' ? 'Irregularidades encontradas' : 'Observações Gerais', B + 54, yObs + 9, { lineBreak: false });
  const observacao = checklist.observacao
    || 'Veículo em boas condições de uso.\nSem anomalias relevantes no momento da inspeção.';
  doc.font('Helvetica').fontSize(8.6).text(observacao, B + 54, yObs + 23, { width: largObs - 66, height: 33, ellipsis: true, lineGap: 1 });

  const xSelo = PW - B - largSelo;
  doc.roundedRect(xSelo, yObs + 1, largSelo, 58, 5).lineWidth(2).fillAndStroke('#fff', estilo.cor);
  icones.selo(doc, xSelo + 12, yObs + 16, 28, estilo.cor, checklist.situacao !== 'irregular');
  const tamanhoSelo = estilo.selo.length > 10 ? 11.5 : 17;
  doc.font('Helvetica-Bold').fontSize(tamanhoSelo).fillColor(estilo.cor)
    .text(estilo.selo, xSelo + 46, yObs + 30 - tamanhoSelo * 0.36, { width: largSelo - 52, align: 'center', lineBreak: false });

  // responsável e horário
  doc.moveTo(B, yInspetor).lineTo(PW - B, yInspetor).lineWidth(0.8).stroke('#c9d3e2');
  const rodapes = [
    ['Responsável pela Inspeção', checklist.inspetor ?? '—', icones.pessoa],
    ['Horário da Inspeção', primeira && checklist.origem !== 'importado' ? new Date(primeira).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '—', icones.relogio],
  ];
  rodapes.forEach(([rotulo, valor, icone], i) => {
    const x = B + 12 + i * ((PW - B * 2) / 2);
    if (i) doc.moveTo(x - 12, yInspetor + 9).lineTo(x - 12, yInspetor + 37).lineWidth(1.2).stroke(NAVY);
    icone(doc, x, yInspetor + 12, 22, NAVY);
    doc.font('Helvetica-Bold').fontSize(8.2).fillColor(NAVY).text(rotulo, x + 34, yInspetor + 12, { lineBreak: false });
    doc.font('Helvetica').fontSize(9.6).text(valor, x + 34, yInspetor + 24, { lineBreak: false });
  });

  // rodapé
  doc.rect(0, baseRodape, PW, 34).fill(NAVY);
  listras(doc, 0, baseRodape, PW, 34, 0);
  icones.barras(doc, B + 12, baseRodape + 9, 16, '#fff');
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#fff').text(EMPRESA.rodape, B + 42, baseRodape + 12, { lineBreak: false });
  doc.end();
}
