// Carrega no banco e no storage o histórico extraído por scripts/historico/extrair.py.
// Idempotente: checklist já existente no mês e OS já importada são pulados.
//
//   node scripts/importar-historico.js [pasta do historico] [--simular]
import crypto from 'node:crypto';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import '../src/config.js';
import { pool, transacao } from '../src/db.js';
import { migrar } from '../src/migrate.js';
import { gravarObjeto, usandoR2 } from '../src/armazenamento.js';

const args = process.argv.slice(2);
const simular = args.includes('--simular');
const pasta = path.resolve(args.find((a) => !a.startsWith('--')) ?? fileURLToPath(new URL('../.historico', import.meta.url)));
const historico = JSON.parse(await readFile(path.join(pasta, 'historico.json'), 'utf8'));

await migrar();

const avisos = [];
const aviso = (mes, frota, texto) => avisos.push(`${mes} · frota ${frota ?? '?'} · ${texto}`);
const meioDia = (data) => new Date(`${data}T12:00:00-03:00`); // horário não consta nos documentos antigos
const SITUACAO_OK = /^SITUA[CÇ][AÃ]O\s*:?\s*OK\.?$/i;

const { rows: cadastro } = await pool.query('SELECT id, frota, placa FROM cavalos');
const porFrota = new Map(cadastro.map((c) => [c.frota, c]));
const porPlaca = new Map(cadastro.map((c) => [c.placa, c]));
// placa que não está no cadastro: vale a frota em que ela mais aparece nos próprios PDFs
const votos = new Map();
for (const pdf of historico.checklists) {
  if (!pdf.frota_arquivo || !pdf.placa || porPlaca.has(pdf.placa)) continue;
  const chave = `${pdf.placa}|${pdf.frota_arquivo}`;
  votos.set(chave, (votos.get(chave) ?? 0) + 1);
}
for (const [chave, n] of [...votos].sort((x, y) => x[1] - y[1])) {
  const [placa, frota] = chave.split('|');
  if (n >= 2 && porFrota.has(Number(frota))) porPlaca.set(placa, porFrota.get(Number(frota)));
}
const { rows: [admin] } = await pool.query(`SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`);

// ---- 1. junta PDF individual + linha do resumo em um registro por cavalo/mês
const registros = new Map(); // "mes|frota" -> registro
const ultimoMes = new Map(); // frota -> último mês em que apareceu
const placaVista = new Map(); // frota -> placa no resumo mais recente
const ordens = new Map();

const linhasResumo = new Map();
for (const [mes, resumo] of Object.entries(historico.resumos).sort()) {
  for (const linha of resumo.linhas) {
    const frota = linha.frota ?? porPlaca.get(linha.placa)?.frota;
    if (!frota) { aviso(mes, null, `linha do resumo sem número de frota (placa ${linha.placa}) ignorada`); continue; }
    linhasResumo.set(`${mes}|${frota}`, linha);
    ultimoMes.set(frota, mes);
    placaVista.set(frota, linha.placa);
    for (const os of linha.ordens) {
      if (!os.descricao) continue;
      const data = os.data ?? `${mes}-28`;
      if (!os.data) aviso(mes, frota, `OS sem data no resumo, gravada em ${data}: ${os.descricao}`);
      const chave = 'hist-' + crypto.createHash('sha1').update(`${frota}|${data}|${os.descricao}`).digest('hex').slice(0, 24);
      ordens.set(chave, { chave, frota, data, descricao: os.descricao });
    }
  }
}

for (const pdf of historico.checklists) {
  const { mes } = pdf;
  const frota = pdf.frota_arquivo ?? pdf.frota ?? porPlaca.get(pdf.placa)?.frota;
  if (!frota) { aviso(mes, null, `PDF sem frota identificável (${pdf.arquivo}) ignorado`); continue; }
  if (pdf.frota && pdf.frota !== frota) aviso(mes, frota, `PDF traz frota ${pdf.frota} no texto; vale o nome do arquivo (${pdf.arquivo})`);
  const chave = `${mes}|${frota}`;
  if (registros.has(chave)) { aviso(mes, frota, `segundo PDF no mesmo mês ignorado (${pdf.arquivo})`); continue; }
  const linha = linhasResumo.get(chave);

  const doArquivo = pdf.arquivo.match(/(\d{2})(\d{2})(\d{4})\s*\.pdf$/i);
  const candidatas = [pdf.data, doArquivo && `${doArquivo[3]}-${doArquivo[2]}-${doArquivo[1]}`, linha?.data];
  const data = candidatas.find((d) => d?.startsWith(mes)) ?? `${mes}-01`;
  if (data !== pdf.data) aviso(mes, frota, `data do PDF (${pdf.data}) fora do mês; usada ${data}`);
  else if (linha?.data && linha.data !== data) aviso(mes, frota, `resumo traz data ${linha.data}; vale a do PDF (${data})`);

  const irregular = pdf.situacao?.startsWith('IRR');
  if (linha?.situacao && linha.situacao.startsWith('IRR') !== Boolean(irregular)) {
    aviso(mes, frota, `resumo diz ${linha.situacao}, PDF diz ${pdf.situacao}; vale o PDF`);
  }
  let observacao = SITUACAO_OK.test(pdf.descricao) ? '' : pdf.descricao;
  if (!observacao) observacao = linha?.observacao ?? '';
  const faltando = ['dianteira', 'lateral_esq', 'lateral_dir', 'traseira'].filter((t) => !pdf.fotos.some((f) => f.tipo === t));
  if (faltando.length) aviso(mes, frota, `PDF sem a(s) foto(s): ${faltando.join(', ')}`);

  registros.set(chave, {
    mes, frota, data, fotos: pdf.fotos,
    situacao: irregular ? 'irregular' : observacao ? 'regular_obs' : 'regular',
    observacao: observacao || (irregular ? 'Sem descrição no documento original.' : null),
  });
  ultimoMes.set(frota, [ultimoMes.get(frota) ?? '', mes].sort().pop());
}

for (const [chave, linha] of linhasResumo) {
  if (registros.has(chave)) continue;
  const [mes, frota] = [chave.slice(0, 7), Number(chave.slice(8))];
  if (linha.data) {
    const irregular = linha.situacao.startsWith('IRR');
    registros.set(chave, {
      mes, frota, data: linha.data.startsWith(mes) ? linha.data : `${mes}-01`, fotos: [],
      situacao: irregular ? 'irregular' : linha.observacao ? 'regular_obs' : 'regular',
      observacao: linha.observacao || (irregular ? 'Sem descrição no documento original.' : null),
    });
    if (!linha.data.startsWith(mes)) aviso(mes, frota, `data do resumo (${linha.data}) fora do mês`);
  } else if (linha.observacao) {
    registros.set(chave, { mes, frota, data: null, fotos: [], situacao: 'sem_checklist', justificativa: linha.observacao });
  }
}

// ---- 2. cavalos que já saíram da frota entram como baixados
const novosCavalos = [...new Set([...registros.values()].map((r) => r.frota).concat([...ordens.values()].map((o) => o.frota)))]
  .filter((f) => !porFrota.has(f)).sort((a, b) => a - b);

const lista = [...registros.values()].sort((a, b) => (a.mes + String(a.frota).padStart(5, '0')).localeCompare(b.mes + String(b.frota).padStart(5, '0')));
const conta = (s) => lista.filter((r) => r.situacao === s).length;
console.log(`storage: ${usandoR2 ? 'R2' : 'local'}${simular ? ' · SIMULAÇÃO (nada será gravado)' : ''}`);
console.log(`checklists: ${lista.length} (regular ${conta('regular')}, com observação ${conta('regular_obs')}, irregular ${conta('irregular')}, sem checklist ${conta('sem_checklist')})`);
console.log(`fotos: ${lista.reduce((s, r) => s + r.fotos.length, 0)} · sem foto: ${lista.filter((r) => r.situacao !== 'sem_checklist' && !r.fotos.length).length}`);
console.log(`OS realizadas: ${ordens.size} · cavalos fora do cadastro (entram baixados): ${novosCavalos.join(', ') || 'nenhum'}`);

if (!simular) {
  for (const frota of novosCavalos) {
    const mes = ultimoMes.get(frota);
    const [ano, m] = mes.split('-').map(Number);
    const baixa = new Date(`${m === 12 ? ano + 1 : ano}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01T00:00:00-03:00`);
    const { rows: [c] } = await pool.query(
      `INSERT INTO cavalos (frota, placa, ativo, baixado_em, ponto_atencao)
       VALUES ($1, $2, false, $3, $4) RETURNING id, frota, placa`,
      [frota, placaVista.get(frota) ?? 'SEMPLACA', baixa, `Fora da lista de novembro/2026; último registro em ${mes}. Cadastrado pela importação do histórico.`]);
    porFrota.set(frota, c);
  }

  let gravados = 0;
  let pulados = 0;
  for (const r of lista) {
    const cavalo = porFrota.get(r.frota);
    const { rowCount: existe } = await pool.query('SELECT 1 FROM checklists WHERE cavalo_id = $1 AND mes_ref = $2', [cavalo.id, r.mes]);
    if (existe) { pulados += 1; continue; }

    // fotos vão primeiro para o storage; o banco só guarda as chaves
    const fotos = [];
    let detalhe = 0;
    for (const f of r.fotos) {
      const original = await readFile(path.join(pasta, f.arquivo));
      const nome = f.tipo === 'detalhe' ? `detalhe-${(detalhe += 1)}` : f.tipo;
      const base = `checklists/${r.mes}/${r.frota}/${nome}`;
      const jpeg = f.arquivo.endsWith('.jpg') ? original : await sharp(original).jpeg({ quality: 85 }).toBuffer();
      const thumb = await sharp(original).rotate().resize(300, 300, { fit: 'inside' }).jpeg({ quality: 72 }).toBuffer();
      await gravarObjeto(`${base}.jpg`, jpeg, 'image/jpeg');
      await gravarObjeto(`${base}.thumb.jpg`, thumb, 'image/jpeg');
      fotos.push({ tipo: f.tipo, r2_key: `${base}.jpg`, thumb_key: `${base}.thumb.jpg` });
    }

    await transacao(async (db) => {
      const quando = r.data ? meioDia(r.data) : meioDia(`${r.mes}-01`);
      const { rows: [ck] } = await db.query(
        `INSERT INTO checklists (cavalo_id, mes_ref, data_vistoria, situacao, observacao, justificativa, criado_por, criado_em, origem)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'importado') RETURNING id`,
        [cavalo.id, r.mes, r.data, r.situacao, r.observacao ?? null, r.justificativa ?? null, admin?.id ?? null, quando]);
      for (const f of fotos) {
        await db.query(
          `INSERT INTO fotos_checklist (checklist_id, tipo, r2_key, thumb_key, capturada_em) VALUES ($1, $2, $3, $4, $5)`,
          [ck.id, f.tipo, f.r2_key, f.thumb_key, quando]);
      }
    });
    gravados += 1;
    if (gravados % 100 === 0) console.log(`  ${gravados} checklists gravados…`);
  }

  let osNovas = 0;
  for (const os of [...ordens.values()].sort((a, b) => (a.data + a.frota).localeCompare(b.data + b.frota))) {
    const { rowCount: existe } = await pool.query('SELECT 1 FROM ordens_servico WHERE chave_cliente = $1', [os.chave]);
    if (existe) continue;
    await pool.query(
      `INSERT INTO ordens_servico (cavalo_id, descricao, status, aberta_em, concluida_em, criado_por, chave_cliente, origem)
       VALUES ($1, $2, 'concluida', $3, $3, $4, $5, 'importado')`,
      [porFrota.get(os.frota).id, os.descricao, meioDia(os.data), admin?.id ?? null, os.chave]);
    osNovas += 1;
  }
  console.log(`gravado: ${gravados} checklists (${pulados} já existiam) · ${osNovas} OS`);
}

const relatorio = path.join(pasta, 'pontos-de-atencao.txt');
await writeFile(relatorio, avisos.sort().join('\n') + '\n');
console.log(`${avisos.length} pontos de atenção em ${relatorio}`);
await pool.end();
