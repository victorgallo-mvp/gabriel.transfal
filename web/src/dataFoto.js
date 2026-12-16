// Quando uma foto escolhida da galeria foi tirada: a data que a câmera grava no arquivo (EXIF).
// Foto sem essa informação (ex.: passou pelo WhatsApp) fica sem data e a pessoa informa na tela.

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

/** Data gravada no arquivo pela câmera (horário do aparelho), ou null quando o arquivo não traz. */
export async function dataDoArquivo(arquivo) {
  try {
    const dv = new DataView(await arquivo.slice(0, 256 * 1024).arrayBuffer());
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(lerExif(dv) ?? '');
    if (!m) return null;
    const [ano, mes, dia, hora, minuto, segundo] = m.slice(1).map(Number);
    const d = new Date(ano, mes - 1, dia, hora, minuto, segundo);
    const existe = d.getFullYear() === ano && d.getMonth() === mes - 1 && d.getDate() === dia;
    return existe ? d : null;
  } catch {
    return null;
  }
}
