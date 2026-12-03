import ExcelJS from 'exceljs';
import {
  Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, WidthType, AlignmentType, HeadingLevel,
} from 'docx';
import { mesExtenso, moedaBR } from '../datas.js';

const COLUNAS_RESUMO = [
  ['CAVALO', 'placa', 12], ['FROTA', 'frota', 8], ['DATA CHECK LIST', 'data', 14],
  ['SITUAÇÃO CHECK LIST', 'situacao', 18], ['OBSERVAÇÃO', 'observacao', 42],
  ['ORDEM DE SERVIÇO REALIZADA', 'os', 52],
];

export async function excelResumo(dados) {
  const wb = new ExcelJS.Workbook();
  const borda = { style: 'thin', color: { argb: 'FF333333' } };
  const montar = (nome, colunas, linhas) => {
    const ws = wb.addWorksheet(nome, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = colunas.map(([header, key, width, numFmt]) => ({ header, key, width, style: numFmt ? { numFmt } : {} }));
    ws.addRows(linhas);
    ws.eachRow((linha, n) => {
      linha.eachCell({ includeEmpty: true }, (celula) => {
        celula.border = { top: borda, bottom: borda, left: borda, right: borda };
        celula.alignment = { vertical: 'middle', wrapText: true, horizontal: n === 1 ? 'center' : celula.alignment?.horizontal };
        if (n === 1) {
          celula.font = { bold: true };
          celula.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8ECF1' } };
        }
      });
    });
    ws.autoFilter = { from: 'A1', to: { row: 1, column: colunas.length } };
    return ws;
  };

  montar('Resumo', COLUNAS_RESUMO, dados.linhas);
  const os = montar('OS do mês', [
    ['OS', 'numero', 10], ['FROTA', 'frota', 8], ['CAVALO', 'placa', 12], ['DATA', 'data', 12],
    ['SERVIÇO', 'descricao', 60], ['VALOR (R$)', 'valor', 14, '#,##0.00'],
  ], dados.ordensMes);
  if (dados.ordensMes.length) {
    const ultima = os.rowCount;
    const total = os.addRow({ descricao: 'TOTAL' });
    total.getCell('valor').value = { formula: `SUM(F2:F${ultima})`, result: dados.totalOs };
    total.font = { bold: true };
  }
  montar('Sem checklist', [['FROTA', 'frota', 8], ['CAVALO', 'placa', 12], ['JUSTIFICATIVA', 'justificativa', 70]],
    dados.semChecklist);
  return wb.xlsx.writeBuffer();
}

function tabelaWord(titulos, larguras, linhas) {
  const celula = (texto, i, negrito) => new TableCell({
    width: { size: larguras[i], type: WidthType.DXA },
    shading: negrito ? { fill: 'E8ECF1' } : undefined,
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
    children: String(texto ?? '').split('\n').map((t) => new Paragraph({
      alignment: negrito ? AlignmentType.CENTER : AlignmentType.LEFT,
      children: [new TextRun({ text: t, bold: negrito, size: 16, font: 'Arial' })],
    })),
  });
  return new Table({
    width: { size: larguras.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: larguras,
    rows: [
      new TableRow({ tableHeader: true, children: titulos.map((t, i) => celula(t, i, true)) }),
      ...linhas.map((l) => new TableRow({ cantSplit: true, children: l.map((v, i) => celula(v, i, false)) })),
    ],
  });
}

export async function wordResumo(dados) {
  const titulo = (texto) => new Paragraph({
    heading: HeadingLevel.HEADING_2, spacing: { before: 360, after: 160 },
    children: [new TextRun({ text: texto, bold: true, size: 22, font: 'Arial', color: '000000' })],
  });
  const filhos = [
    new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { after: 240 },
      children: [new TextRun({ text: `RESUMO CHECK-LIST ${mesExtenso(dados.mes)}`, bold: true, size: 28, font: 'Arial' })],
    }),
    tabelaWord(COLUNAS_RESUMO.map((c) => c[0]), [1150, 800, 1200, 1350, 2500, 3200],
      dados.linhas.map((l) => COLUNAS_RESUMO.map((c) => l[c[1]]))),
    titulo('ORDENS DE SERVIÇO REALIZADAS NO MÊS'),
    tabelaWord(['OS', 'FROTA', 'CAVALO', 'DATA', 'SERVIÇO', 'VALOR'], [1000, 800, 1150, 1200, 4550, 1500], [
      ...dados.ordensMes.map((o) => [o.numero, o.frota, o.placa, o.data, o.descricao, moedaBR(o.valor)]),
      ['', '', '', '', 'TOTAL', moedaBR(dados.totalOs)],
    ]),
    titulo('CAVALOS SEM CHECK-LIST NO MÊS'),
    tabelaWord(['FROTA', 'CAVALO', 'JUSTIFICATIVA'], [800, 1150, 8250],
      dados.semChecklist.map((s) => [s.frota, s.placa, s.justificativa])),
  ];
  const doc = new Document({
    sections: [{
      properties: { page: { margin: { top: 850, bottom: 850, left: 850, right: 850 } } },
      children: filhos,
    }],
  });
  return Packer.toBuffer(doc);
}
