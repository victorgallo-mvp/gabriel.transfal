// Compressão no aparelho antes do envio: 1920px no lado maior, WebP (JPEG onde o
// navegador não gera WebP, ex.: iPhone), qualidade 0.8, mais uma miniatura de 300px.
const QUALIDADE = 0.8;

async function carregar(arquivo) {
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

function desenhar(fonte, ladoMaior) {
  const largura = fonte.naturalWidth ?? fonte.width;
  const altura = fonte.naturalHeight ?? fonte.height;
  const escala = Math.min(1, ladoMaior / Math.max(largura, altura));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(largura * escala);
  canvas.height = Math.round(altura * escala);
  canvas.getContext('2d').drawImage(fonte, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const exportar = (canvas, tipo) => new Promise((ok) => canvas.toBlob(ok, tipo, QUALIDADE));

export async function prepararFoto(arquivo) {
  const fonte = await carregar(arquivo);
  const grande = desenhar(fonte, 1920);
  let blob = await exportar(grande, 'image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await exportar(grande, 'image/jpeg');
  const thumb = await exportar(desenhar(fonte, 300), blob.type);
  fonte.close?.();
  if (!blob || !thumb) throw new Error('Não foi possível processar a foto');
  // Guardamos os bytes (ArrayBuffer), não o Blob: no iPhone, Blob salvo no IndexedDB pode
  // ficar ilegível depois, e a foto nunca sai do aparelho.
  return { blob: await blob.arrayBuffer(), thumb: await thumb.arrayBuffer(), content_type: blob.type };
}

/** Foto guardada no aparelho (bytes, ou Blob em registros antigos) como Blob. */
export const comoBlob = (conteudo, tipo) =>
  conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: tipo || 'image/jpeg' });
