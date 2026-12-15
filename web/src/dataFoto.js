import { api } from './api.js';
// Descobre quando uma foto escolhida da galeria foi tirada, sem internet:
// 1) data gravada no arquivo pela câmera (EXIF); 2) data carimbada na imagem (lida no aparelho).

/* ---------- 1) data gravada no arquivo ---------- */

function lerExif(dv) {
  if (dv.byteLength < 4 || dv.getUint16(0) !== 0xffd8) return null; // só JPEG
  let p = 2;
  while (p + 4 <= dv.byteLength) {
    if (dv.getUint8(p) !== 0xff) return null;
    const marca = dv.getUint8(p + 1);
    const tamanho = dv.getUint16(p + 2);
    if (marca === 0xe1 && dv.getUint32(p + 4) === 0x45786966) { // "Exif"
      const base = p + 10;
      const pequeno = dv.getUint16(base) === 0x4949;
      const u16 = (o) => dv.getUint16(base + o, pequeno);
      const u32 = (o) => dv.getUint32(base + o, pequeno);
      const texto = (o, n) => {
        let s = '';
        for (let i = 0; i < n && base + o + i < dv.byteLength; i++) s += String.fromCharCode(dv.getUint8(base + o + i));
        return s;
      };
      const achados = {};
      const percorrer = (ifd) => {
        const n = u16(ifd);
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12;
          const tag = u16(e);
          if (tag === 0x8769) percorrer(u32(e + 8)); // bloco com os dados da câmera
          else if (tag === 0x9003 || tag === 0x9004 || tag === 0x0132) achados[tag] = texto(u32(e + 8), 19);
        }
      };
      percorrer(u32(4));
      return achados[0x9003] ?? achados[0x9004] ?? achados[0x0132] ?? null;
    }
    if (marca === 0xda) return null; // começou a imagem: não há EXIF
    p += 2 + tamanho;
  }
  return null;
}

async function dataDoArquivo(arquivo) {
  try {
    const dv = new DataView(await arquivo.slice(0, 256 * 1024).arrayBuffer());
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(lerExif(dv) ?? '');
    return m ? montar(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]) : null;
  } catch {
    return null;
  }
}

/* ---------- interpretação de texto como data ---------- */

const MESES = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8,
  set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 };

/** Data válida (existe no calendário, de 2015 para cá e não no futuro) ou null. */
function montar(ano, mes, dia, hora = 12, minuto = 0, segundo = 0) {
  const d = new Date(ano, mes - 1, dia, hora, minuto, segundo);
  const existe = d.getFullYear() === ano && d.getMonth() === mes - 1 && d.getDate() === dia && hora < 24 && minuto < 60;
  if (!existe || ano < 2015 || d.getTime() > Date.now() + 60_000) return null;
  return d;
}

/** Acha data (e hora, se houver) num texto como "15/12/2026 08:33" ou "15 de dez. de 2026 8h33". */
export function dataNoTexto(bruto) {
  // letras que a leitura confunde com números, só quando coladas em números
  const texto = bruto
    .replace(/(?<=\d)[Oo](?=[\d\/:.\-])|(?<=[\d\/:.\-])[Oo](?=\d)/g, '0')
    .replace(/(?<=\d)[lI|](?=[\d\/:.\-])|(?<=[\d\/:.\-])[lI|](?=\d)/g, '1');
  const ano4 = (a) => (a.length === 2 ? 2000 + Number(a) : Number(a));
  let partes = null;
  let m;
  if ((m = /(?<!\d)(\d{1,2})\s?[\/.\-]\s?(\d{1,2})\s?[\/.\-]\s?(\d{4}|\d{2})(?!\d)/.exec(texto))) {
    partes = [ano4(m[3]), +m[2], +m[1]]; // dia/mês/ano
  } else if ((m = /(?<!\d)(\d{4})\s?[\/.\-]\s?(\d{1,2})\s?[\/.\-]\s?(\d{1,2})(?!\d)/.exec(texto))) {
    partes = [+m[1], +m[2], +m[3]]; // ano-mês-dia
  } else if ((m = /(?<!\d)(\d{1,2})\s*(?:de\s+)?([a-zç]{3})[a-zç]*\.?,?\s*(?:de\s+)?(\d{4})/i.exec(texto))) {
    partes = [+m[3], MESES[m[2].toLowerCase()], +m[1]]; // 15 de dez. de 2026
  } else if ((m = /([a-zç]{3})[a-zç]*\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(texto))) {
    partes = [+m[3], MESES[m[1].toLowerCase()], +m[2]]; // Dec 15, 2026
  }
  if (!partes || !partes[1]) return null;
  const resto = texto.slice(0, m.index) + ' ' + texto.slice(m.index + m[0].length);
  const h = /(?<!\d)(\d{1,2})\s?[:h]\s?(\d{2})(?:\s?[:m]\s?(\d{2}))?(?!\d)(?:\s*([AP])\.?M)?/i.exec(resto);
  let hora = h ? +h[1] : 12;
  if (h?.[4]) hora = (hora % 12) + (h[4].toUpperCase() === 'P' ? 12 : 0);
  const data = montar(...partes, hora, h ? +h[2] : 0, h?.[3] ? +h[3] : 0);
  if (data) data.comHora = Boolean(h);
  return data;
}

/* ---------- 2) data carimbada na imagem ---------- */

const ONDE = `${location.origin}/ocr`;
let leitor = null;
let desligar = null;

/** Liga o leitor de texto (baixa ~7 MB na primeira vez; depois fica guardado no aparelho). */
export function prepararLeitura() {
  leitor ??= import('tesseract.js')
    .then(({ createWorker }) => createWorker('eng', 1, {
      workerPath: `${ONDE}/worker.min.js`, corePath: ONDE, langPath: ONDE, gzip: true, workerBlobURL: false,
    }))
    .then(async (w) => { await w.setParameters({ tessedit_pageseg_mode: '6' }); return w; })
    .catch((e) => { leitor = null; throw e; });
  clearTimeout(desligar);
  desligar = setTimeout(() => { leitor?.then((w) => w.terminate()).catch(() => {}); leitor = null; }, 180_000);
  return leitor;
}

async function abrirImagem(arquivo) {
  try {
    return await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(arquivo);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** Faixa horizontal da foto (frações y0..y1), ampliada e tratada para o texto do carimbo sobressair. */
function faixa(fonte, y0, y1, modo) {
  const largura = fonte.naturalWidth ?? fonte.width;
  const altura = fonte.naturalHeight ?? fonte.height;
  const canvas = document.createElement('canvas');
  canvas.width = 2000; // carimbo pequeno (foto vinda do WhatsApp) precisa ser ampliado para ser lido
  canvas.height = Math.round(((y1 - y0) * altura * canvas.width) / largura);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(fonte, 0, y0 * altura, largura, (y1 - y0) * altura, 0, 0, canvas.width, canvas.height);
  if (modo === 'original') return canvas;
  const imagem = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = imagem.data;
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    // número: letras brancas (mais claras que o corte); 'cor': amarelas, laranjas ou vermelhas. Viram preto sobre branco.
    const letra = modo === 'cor' ? r > 185 && b < 110 && r - b > 110 : Math.min(r, g, b) > modo;
    px[i] = px[i + 1] = px[i + 2] = letra ? 0 : 255;
  }
  ctx.putImageData(imagem, 0, 0);
  return canvas;
}

async function dataDoCarimbo(arquivo, lidos) {
  const fonte = await abrirImagem(arquivo);
  try {
    const w = await prepararLeitura();
    // carimbo costuma ficar no topo; se não achar, tenta o rodapé
    for (const [y0, y1] of [[0, 0.1], [0, 0.22], [0.88, 1]]) {
      let soData = null; // achou o dia mas não a hora: tenta os outros tratamentos antes de aceitar
      // corte alto primeiro: separa a letra branca de fundo claro (céu, telhado)
      for (const modo of [235, 205, 'cor', 'original']) {
        const { data } = await w.recognize(faixa(fonte, y0, y1, modo));
        const achada = dataNoTexto(data.text.replace(/\n/g, ' '));
        lidos.push(data.text.trim().slice(0, 60));
        if (achada?.comHora) return achada;
        soData ??= achada;
      }
      if (soData) return soData;
    }
    return null;
  } finally {
    fonte.close?.();
  }
}

const limite = (promessa, ms) => Promise.race([promessa, new Promise((ok) => setTimeout(() => ok(null), ms))]);

/**
 * Data em que a foto foi tirada: { quando: Date, origem: 'arquivo' | 'carimbo' } ou
 * { quando: null } quando não dá para saber (aí vale a hora atual, e a pessoa pode corrigir).
 */
export async function detectarData(arquivo) {
  const doArquivo = await dataDoArquivo(arquivo);
  if (doArquivo) return { quando: doArquivo, origem: 'arquivo' };
  const lidos = [];
  const inicio = Date.now();
  let falha = null;
  const doCarimbo = await limite(dataDoCarimbo(arquivo, lidos).catch((e) => { falha = String(e?.message ?? e); return null; }), 25_000);
  if (!doCarimbo) {
    // sem data: registra no log do servidor o que o aparelho leu, para ajustar a leitura
    api('/api/diagnostico', {
      metodo: 'POST',
      corpo: { etapa: 'data-foto', mensagem: falha ?? 'sem data', ms: Date.now() - inicio, tamanho: arquivo.size, tipo: arquivo.type, online: navigator.onLine, lidos: lidos.slice(0, 8) },
    }).catch(() => {});
  }
  return doCarimbo ? { quando: doCarimbo, origem: 'carimbo' } : { quando: null, origem: null };
}
