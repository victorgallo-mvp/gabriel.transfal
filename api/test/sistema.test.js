// Testes de integração contra um banco separado (checklist_frota_test), recriado a cada execução.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { config } from '../src/config.js';

const urlTeste = new URL(config.databaseUrl);
const urlAdmin = new URL(config.databaseUrl);
urlTeste.pathname = '/checklist_frota_test';
urlAdmin.pathname = '/postgres';
process.env.DATABASE_URL = urlTeste.href;
config.databaseUrl = urlTeste.href;

let base, servidor, pool, admin, viewer;
const FROTA_A = 9001, FROTA_B = 9002;
const pastaFotos = (mes) => path.join(config.storageLocal.pasta, 'checklists', mes);

async function sessao(email, senha) {
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, senha }),
  });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return async (metodo, caminho, corpo) => {
    const resposta = await fetch(base + caminho, {
      method: metodo,
      headers: { Cookie: cookie, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const tipo = resposta.headers.get('content-type') ?? '';
    return {
      status: resposta.status,
      tipo,
      corpo: tipo.includes('json') ? await resposta.json() : Buffer.from(await resposta.arrayBuffer()),
    };
  };
}

before(async () => {
  const adm = new pg.Client({ connectionString: urlAdmin.href });
  await adm.connect();
  await adm.query('DROP DATABASE IF EXISTS checklist_frota_test WITH (FORCE)');
  await adm.query('CREATE DATABASE checklist_frota_test');
  await adm.end();

  ({ pool } = await import('../src/db.js'));
  const { migrar } = await import('../src/migrate.js');
  await migrar();
  const hash = await bcrypt.hash('senha-teste', 4);
  await pool.query(
    `INSERT INTO users (nome, email, senha_hash, role) VALUES
     ('Admin', 'admin@teste', $1, 'admin'), ('Viewer', 'viewer@teste', $1, 'viewer')`, [hash]);
  await pool.query(`INSERT INTO cavalos (frota, placa) VALUES ($1, 'AAA1A11'), ($2, 'BBB2B22')`, [FROTA_A, FROTA_B]);

  const { app } = await import('../src/app.js');
  servidor = app.listen(0);
  base = `http://localhost:${servidor.address().port}`;
  admin = await sessao('admin@teste', 'senha-teste');
  viewer = await sessao('viewer@teste', 'senha-teste');
});

after(async () => {
  servidor?.close();
  await pool?.end();
  const mes = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  for (const f of [FROTA_A, FROTA_B]) await rm(path.join(pastaFotos(mes), String(f)), { recursive: true, force: true });
});

const idDe = async (frota) => (await pool.query('SELECT id FROM cavalos WHERE frota = $1', [frota])).rows[0].id;

/** Pede presign e grava uma imagem de verdade no storage local (como o celular faria). */
async function fotosDoChecklist(cavaloId, tipos) {
  const agora = new Date().toISOString();
  const mes = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  const img = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#3a6ea5' } }).webp().toBuffer();
  const fotos = [];
  let n = 0;
  for (const tipo of tipos) {
    const r = await admin('POST', '/api/uploads/presign', {
      contexto: 'checklist', cavalo_id: cavaloId, mes_ref: mes, tipo, n: tipo === 'detalhe' ? ++n : undefined,
      content_type: 'image/webp',
    });
    assert.equal(r.status, 200);
    for (const key of [r.corpo.r2_key, r.corpo.thumb_key]) {
      const destino = path.join(config.storageLocal.pasta, key);
      await mkdir(path.dirname(destino), { recursive: true });
      await writeFile(destino, img);
    }
    fotos.push({ tipo, r2_key: r.corpo.r2_key, thumb_key: r.corpo.thumb_key, capturada_em: agora });
  }
  return fotos;
}
const PADRAO = ['dianteira', 'lateral_esq', 'lateral_dir', 'traseira'];

test('sem sessão não acessa nada', async () => {
  for (const caminho of ['/api/cavalos', '/api/ordens', '/api/relatorios/resumo/2026-11.pdf']) {
    assert.equal((await fetch(base + caminho)).status, 401);
  }
});

test('viewer lê, mas jamais escreve', async () => {
  assert.equal((await viewer('GET', '/api/cavalos')).status, 200);
  assert.equal((await viewer('GET', '/api/ordens')).status, 200);
  const id = await idDe(FROTA_A);
  const escritas = [
    ['POST', '/api/cavalos', { frota: 9999, placa: 'ZZZ9Z99' }],
    ['PATCH', `/api/cavalos/${id}`, { placa: 'ZZZ9Z99' }],
    ['POST', `/api/cavalos/${id}/baixa`],
    ['POST', `/api/cavalos/${id}/reativar`],
    ['POST', '/api/checklists', { cavalo_id: id, situacao: 'sem_checklist', justificativa: 'x' }],
    ['POST', '/api/ordens', { cavalo_id: id, descricao: 'x' }],
    ['PATCH', '/api/ordens/1', { status: 'aguardando_peca' }],
    ['POST', '/api/ordens/1/fotos', { fotos: [] }],
    ['POST', '/api/ordens/1/concluir', { valor: 10 }],
    ['DELETE', '/api/ordens/1'],
    ['POST', '/api/uploads/presign', { contexto: 'checklist', cavalo_id: id }],
    ['DELETE', `/api/cavalos/${id}`],
    ['PUT', '/api/qualquer/rota/futura', {}],
  ];
  const antes = await pool.query('SELECT (SELECT count(*) FROM cavalos) c, (SELECT count(*) FROM checklists) k, (SELECT count(*) FROM ordens_servico) o');
  for (const [metodo, caminho, corpo] of escritas) {
    const r = await viewer(metodo, caminho, corpo);
    assert.equal(r.status, 403, `${metodo} ${caminho} deveria ser 403, veio ${r.status}`);
  }
  const depois = await pool.query('SELECT (SELECT count(*) FROM cavalos) c, (SELECT count(*) FROM checklists) k, (SELECT count(*) FROM ordens_servico) o');
  assert.deepEqual(depois.rows[0], antes.rows[0]);
  const { rows } = await pool.query('SELECT ativo, placa FROM cavalos WHERE id = $1', [id]);
  assert.deepEqual(rows[0], { ativo: true, placa: 'AAA1A11' });
});

test('checklist regular exige as 4 fotos', async () => {
  const id = await idDe(FROTA_A);
  const fotos = await fotosDoChecklist(id, PADRAO.slice(0, 3));
  const r = await admin('POST', '/api/checklists', { cavalo_id: id, situacao: 'regular', fotos });
  assert.equal(r.status, 400);
  assert.match(r.corpo.erro, /traseira/);
});

test('irregular gera OS; concluir devolve o cavalo a regular', async () => {
  const id = await idDe(FROTA_A);
  const fotos = await fotosDoChecklist(id, [...PADRAO, 'detalhe']);

  const semDescricao = await admin('POST', '/api/checklists', { cavalo_id: id, situacao: 'irregular', fotos });
  assert.equal(semDescricao.status, 400);

  const r = await admin('POST', '/api/checklists', {
    cavalo_id: id, situacao: 'irregular', observacao: 'Para-choque danificado', fotos,
  });
  assert.equal(r.status, 201);
  assert.equal(r.corpo.ordem.status, 'aberta');
  assert.equal(r.corpo.ordem.checklist_id, r.corpo.checklist.id);
  const osId = r.corpo.ordem.id;

  const status = async () => (await admin('GET', '/api/cavalos')).corpo.cavalos.find((c) => c.id === id).status;
  assert.equal(await status(), 'irregular');

  // segundo checklist no mesmo mês é barrado
  const dup = await admin('POST', '/api/checklists', { cavalo_id: id, situacao: 'regular', fotos: fotos.slice(0, 4) });
  assert.equal(dup.status, 409);

  assert.equal((await admin('PATCH', `/api/ordens/${osId}`, { status: 'aguardando_peca' })).status, 200);
  assert.equal(await status(), 'pendente');

  // OS avulsa no mesmo cavalo: concluir a primeira NÃO pode liberar o cavalo
  const avulsa = await admin('POST', '/api/ordens', { cavalo_id: id, descricao: 'Pneu estourado', chave_cliente: 'k1' });
  assert.equal(avulsa.status, 201);
  const repetida = await admin('POST', '/api/ordens', { cavalo_id: id, descricao: 'Pneu estourado', chave_cliente: 'k1' });
  assert.equal(repetida.status, 200);
  assert.equal(repetida.corpo.ordem.id, avulsa.corpo.ordem.id, 'reenvio da fila não duplica OS');

  assert.equal((await admin('POST', `/api/ordens/${osId}/concluir`, {})).status, 400, 'valor é obrigatório');
  const concluida = await admin('POST', `/api/ordens/${osId}/concluir`, { valor: 850.5 });
  assert.equal(concluida.status, 200);
  assert.equal(concluida.corpo.ordem.status, 'concluida');
  assert.equal(concluida.corpo.ordem.valor, 850.5);
  assert.equal(concluida.corpo.ordem.fotos_antes.length, 1, 'detalhe do checklist vira o "antes"');
  assert.equal(await status(), 'irregular', 'ainda há OS avulsa aberta');

  assert.equal((await admin('POST', `/api/ordens/${avulsa.corpo.ordem.id}/concluir`, { valor: '120,00' })).status, 200);
  assert.equal(await status(), 'regular');

  // OS aberta por engano pode ser excluída pelo admin
  const engano = await admin('POST', '/api/ordens', { cavalo_id: id, descricao: 'Lançada no cavalo errado' });
  assert.equal(await status(), 'irregular');
  assert.equal((await admin('DELETE', `/api/ordens/${engano.corpo.ordem.id}`)).status, 200);
  assert.equal((await admin('GET', `/api/ordens/${engano.corpo.ordem.id}`)).status, 404);
  assert.equal((await admin('DELETE', `/api/ordens/${engano.corpo.ordem.id}`)).status, 404);
  assert.equal(await status(), 'regular');
});

test('unicidade de checklist por cavalo/mês é do banco, não só da API', async () => {
  const id = await idDe(FROTA_A);
  const { rows: [{ mes_ref }] } = await pool.query('SELECT mes_ref FROM checklists WHERE cavalo_id = $1', [id]);
  await assert.rejects(
    pool.query(`INSERT INTO checklists (cavalo_id, mes_ref, data_vistoria, situacao) VALUES ($1, $2, current_date, 'regular')`, [id, mes_ref]),
    (erro) => erro.code === '23505' && erro.constraint === 'checklist_unico_por_mes');
});

test('sem checklist exige justificativa', async () => {
  const id = await idDe(FROTA_B);
  assert.equal((await admin('POST', '/api/checklists', { cavalo_id: id, situacao: 'sem_checklist' })).status, 400);
  const r = await admin('POST', '/api/checklists', { cavalo_id: id, situacao: 'sem_checklist', justificativa: 'Em viagem' });
  assert.equal(r.status, 201);
  assert.equal(r.corpo.checklist.data_vistoria, null);
});

test('baixa é soft delete e mantém histórico', async () => {
  const id = await idDe(FROTA_B);
  assert.equal((await admin('POST', `/api/cavalos/${id}/baixa`)).status, 200);
  const h = await admin('GET', `/api/cavalos/${id}/historico`);
  assert.equal(h.corpo.cavalo.ativo, false);
  assert.equal(h.corpo.checklists.length, 1);
  assert.equal((await admin('POST', `/api/cavalos/${id}/reativar`)).status, 200);
});

test('foto não passa pela API', async () => {
  const r = await admin('POST', '/api/checklists', { cavalo_id: 1, situacao: 'regular', lixo: 'x'.repeat(300_000) });
  assert.equal(r.status, 413);
  const { rows } = await pool.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND data_type = 'bytea'`);
  assert.equal(rows.length, 0, 'nenhuma coluna binária no banco');
});

test('relatórios são gerados sob demanda para o viewer', async () => {
  const mes = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  const pdf = await viewer('GET', `/api/relatorios/resumo/${mes}.pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.corpo.subarray(0, 5).toString(), '%PDF-');
  const xlsx = await viewer('GET', `/api/relatorios/resumo/${mes}.xlsx`);
  assert.equal(xlsx.status, 200);
  assert.equal(xlsx.corpo.subarray(0, 2).toString(), 'PK');
  const docx = await viewer('GET', `/api/relatorios/resumo/${mes}.docx`);
  assert.equal(docx.status, 200);
  assert.equal(docx.corpo.subarray(0, 2).toString(), 'PK');

  const id = await idDe(FROTA_A);
  const { rows: [ck] } = await pool.query('SELECT id FROM checklists WHERE cavalo_id = $1', [id]);
  const individual = await viewer('GET', `/api/relatorios/checklist/${ck.id}.pdf`);
  assert.equal(individual.status, 200);
  assert.equal(individual.corpo.subarray(0, 5).toString(), '%PDF-');
  assert.ok(individual.corpo.length > 5000, 'PDF individual contém as fotos');
  await writeFile(process.env.SAIDA_PDF_TESTE || '/dev/null', individual.corpo);
  await writeFile(process.env.SAIDA_RESUMO_TESTE || '/dev/null', pdf.corpo);
});

test('admin corrige checklist enviado; viewer não; OS acompanha a situação', async () => {
  await pool.query(`INSERT INTO cavalos (frota, placa) VALUES (9003, 'CCC3C33')`);
  const id = await idDe(9003);
  const mes = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  try {
    const criado = await admin('POST', '/api/checklists', { cavalo_id: id, situacao: 'regular', fotos: await fotosDoChecklist(id, PADRAO) });
    assert.equal(criado.status, 201);
    const ck = criado.corpo.checklist.id;
    const { corpo: { checklist: original } } = await admin('GET', `/api/checklists/${ck}`);

    assert.equal((await viewer('PATCH', `/api/checklists/${ck}`, { situacao: 'regular_obs', observacao: 'x' })).status, 403);
    assert.equal((await viewer('DELETE', `/api/checklists/${ck}`)).status, 403);

    // vira irregular: exige foto de detalhe e descrição, e gera a OS
    const semFoto = await admin('PATCH', `/api/checklists/${ck}`, { situacao: 'irregular', observacao: 'Para-choque danificado' });
    assert.equal(semFoto.status, 400);
    const nova = await admin('POST', '/api/uploads/presign', {
      contexto: 'checklist', cavalo_id: id, mes_ref: mes, tipo: 'detalhe', n: 1, revisao: 'abc123', content_type: 'image/webp',
    });
    assert.match(nova.corpo.r2_key, /detalhe-1-rabc123\.webp$/);
    const fotos = [...original.fotos, { tipo: 'detalhe', r2_key: nova.corpo.r2_key, thumb_key: nova.corpo.thumb_key, capturada_em: new Date().toISOString() }];
    const irregular = await admin('PATCH', `/api/checklists/${ck}`, { situacao: 'irregular', observacao: 'Para-choque danificado', fotos });
    assert.equal(irregular.status, 200);
    assert.equal(irregular.corpo.checklist.fotos.length, 5);
    assert.ok(irregular.corpo.checklist.editado_em);
    assert.equal(irregular.corpo.ordem.status, 'aberta');

    // corrigir a descrição atualiza a OS ainda aberta
    await admin('PATCH', `/api/checklists/${ck}`, { observacao: 'Para-choque esquerdo danificado' });
    const { rows: [os] } = await pool.query('SELECT descricao FROM ordens_servico WHERE checklist_id = $1', [ck]);
    assert.equal(os.descricao, 'Para-choque esquerdo danificado');

    // data fora do mês é recusada; chave de outro cavalo também
    assert.equal((await admin('PATCH', `/api/checklists/${ck}`, { data_vistoria: '2020-01-01' })).status, 400);
    const alheia = fotos.map((f, i) => (i === 4 ? { ...f, r2_key: f.r2_key.replace('/9003/', '/9001/') } : f));
    assert.equal((await admin('PATCH', `/api/checklists/${ck}`, { fotos: alheia })).status, 400);

    // volta a regular: a OS aberta sai junto e o detalhe é removido
    const regular = await admin('PATCH', `/api/checklists/${ck}`, { situacao: 'regular', fotos: original.fotos });
    assert.equal(regular.status, 200);
    assert.equal(regular.corpo.checklist.observacao, null);
    assert.equal((await pool.query('SELECT 1 FROM ordens_servico WHERE checklist_id = $1', [ck])).rowCount, 0);

    assert.equal((await admin('DELETE', `/api/checklists/${ck}`)).status, 200);
    assert.equal((await pool.query('SELECT 1 FROM checklists WHERE id = $1', [ck])).rowCount, 0);
  } finally {
    await rm(path.join(pastaFotos(mes), '9003'), { recursive: true, force: true });
  }
});

test('dados primeiro, fotos depois: OS nasce na hora, viewer só vê checklist completo', async () => {
  await pool.query(`INSERT INTO cavalos (frota, placa) VALUES (9004, 'DDD4D44')`);
  const id = await idDe(9004);
  try {
    const todas = await fotosDoChecklist(id, [...PADRAO, 'detalhe']);
    const meta = ({ tipo, capturada_em }) => ({ tipo, capturada_em });
    // só a dianteira já subiu; as outras 4 ainda estão no aparelho
    const corpo = { cavalo_id: id, situacao: 'irregular', observacao: 'Estribo solto', fotos: [todas[0], ...todas.slice(1).map(meta)] };

    // as regras continuam valendo sobre a lista completa
    assert.equal((await admin('POST', '/api/checklists', { ...corpo, fotos: corpo.fotos.slice(0, 3) })).status, 400);

    const criado = await admin('POST', '/api/checklists', corpo);
    assert.equal(criado.status, 201);
    assert.equal(criado.corpo.checklist.fotos_pendentes, 4);
    assert.equal(criado.corpo.ordem.status, 'aberta');
    const ck = criado.corpo.checklist.id;

    // reenvio da fila: 409 com o id, para o aparelho continuar
    const repetido = await admin('POST', '/api/checklists', corpo);
    assert.equal(repetido.status, 409);
    assert.equal(repetido.corpo.checklist_id, ck);
    assert.equal(repetido.corpo.fotos_pendentes, 4);

    // admin vê com as fotos a caminho; viewer ainda não vê o checklist (a OS, sim)
    const doAdmin = (await admin('GET', '/api/cavalos')).corpo.cavalos.find((c) => c.id === id);
    assert.equal(doAdmin.fotos_pendentes, 4);
    const doViewer = (await viewer('GET', '/api/cavalos')).corpo.cavalos.find((c) => c.id === id);
    assert.equal(doViewer.checklist_id, null);
    assert.equal(doViewer.status, 'irregular');
    assert.equal((await viewer('GET', `/api/checklists/${ck}`)).status, 404);
    assert.equal((await viewer('GET', `/api/relatorios/checklist/${ck}.pdf`)).status, 404);
    assert.equal((await viewer('GET', `/api/cavalos/${id}/historico`)).corpo.checklists.length, 0);
    assert.equal((await viewer('POST', `/api/checklists/${ck}/fotos`, { fotos: todas.slice(1) })).status, 403);

    // fotos chegam aos poucos; repetir não duplica; chave de outro cavalo é recusada
    const alheia = { ...todas[1], r2_key: todas[1].r2_key.replace('/9004/', '/9001/') };
    assert.equal((await admin('POST', `/api/checklists/${ck}/fotos`, { fotos: [alheia] })).status, 400);
    assert.equal((await admin('POST', `/api/checklists/${ck}/fotos`, { fotos: todas.slice(1, 3) })).corpo.fotos_pendentes, 2);
    assert.equal((await admin('POST', `/api/checklists/${ck}/fotos`, { fotos: todas.slice(1, 3) })).corpo.fotos_pendentes, 2);
    assert.equal((await admin('POST', `/api/checklists/${ck}/fotos`, { fotos: todas.slice(3) })).corpo.fotos_pendentes, 0);

    const completo = await viewer('GET', `/api/checklists/${ck}`);
    assert.equal(completo.status, 200);
    assert.equal(completo.corpo.checklist.fotos.length, 5);
    assert.equal((await viewer('GET', '/api/cavalos')).corpo.cavalos.find((c) => c.id === id).checklist_id, ck);
  } finally {
    await pool.query('DELETE FROM ordens_servico WHERE cavalo_id = $1', [id]);
    await pool.query('DELETE FROM checklists WHERE cavalo_id = $1', [id]);
    await pool.query('DELETE FROM cavalos WHERE id = $1', [id]);
  }
});

test('indicadores: admin e viewer leem, período validado, números batem com o banco', async () => {
  assert.equal((await viewer('GET', '/api/indicadores')).status, 200);
  assert.equal((await admin('GET', '/api/indicadores?periodo=7')).status, 400);
  const { mesesDoPeriodo } = await import('../src/rotas/indicadores.js');
  assert.deepEqual(mesesDoPeriodo('3', '2026-02'), ['2025-11', '2025-12', '2026-01']);
  assert.deepEqual(mesesDoPeriodo('ano', '2026-03'), ['2026-01', '2026-02']);
  assert.equal(mesesDoPeriodo('ano', '2026-01').length, 12);

  const id = await idDe(FROTA_B);
  const mesPassado = mesesDoPeriodo('3').at(-1);
  await pool.query(
    `INSERT INTO checklists (cavalo_id, mes_ref, data_vistoria, situacao, observacao, origem)
     VALUES ($1, $2, $3, 'irregular', 'Estribo amassado', 'importado')`, [id, mesPassado, `${mesPassado}-10`]);
  for (const d of ['Recuperar estribo direito', 'Pintar estribo esquerdo', 'Trocar estribo e para-choque']) {
    await pool.query(
      `INSERT INTO ordens_servico (cavalo_id, descricao, status, valor, aberta_em, concluida_em)
       VALUES ($1, $2, 'concluida', 100, $3, $3)`, [id, d, `${mesPassado}-12T12:00:00-03:00`]);
  }
  try {
    const r = await admin('GET', '/api/indicadores?periodo=3');
    assert.equal(r.status, 200);
    const eu = r.corpo.ranking.find((c) => c.frota === FROTA_B);
    assert.equal(eu.os, 3);
    assert.equal(eu.meses_irregulares, 1);
    assert.equal(eu.principal, 'Estribo');
    assert.equal(eu.valor, 300);
    assert.equal(r.corpo.defeitos.find((d) => d.categoria === 'Estribo').os, 3);
    assert.equal(r.corpo.defeitos.find((d) => d.categoria === 'Para-choque').os, 1);
    assert.ok(r.corpo.reincidentes.some((c) => c.frota === FROTA_B));
    assert.equal(r.corpo.por_mes.at(-1).mes, mesPassado);
    assert.ok(r.corpo.por_mes.at(-1).irregular >= 1);
    assert.ok(r.corpo.insights.length > 0);
  } finally {
    await pool.query('DELETE FROM ordens_servico WHERE cavalo_id = $1 AND valor = 100 AND descricao ILIKE $2', [id, '%estribo%']);
    await pool.query('DELETE FROM checklists WHERE cavalo_id = $1 AND mes_ref = $2', [id, mesPassado]);
  }
});
