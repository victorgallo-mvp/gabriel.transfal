// Service worker: guarda a "casca" do app (HTML + JS + CSS) para abrir sem internet.
// Nunca intercepta API nem fotos; os envios pendentes ficam na fila (IndexedDB) do próprio app.
const CACHE = 'casca-v5';
const CACHE_OCR = 'ocr-v1'; // leitura da data carimbada: arquivos grandes, não mudam a cada versão
const FIXOS = ['/manifest.webmanifest', '/icone.svg', '/icone-192.png'];

/** Guarda o index.html e todos os arquivos /assets/ que ele referencia. */
async function guardarCasca(resposta) {
  if (!resposta.ok) return;
  const html = await resposta.clone().text();
  const cache = await caches.open(CACHE);
  await cache.put('/', resposta.clone());
  const arquivos = [...new Set(html.match(/\/assets\/[^"'\s)]+/g) ?? [])];
  await Promise.all(arquivos.map(async (caminho) => {
    if (!(await cache.match(caminho))) await cache.add(caminho);
  }));
}

self.addEventListener('install', (evento) => {
  evento.waitUntil((async () => {
    await guardarCasca(await fetch('/', { cache: 'no-store' }));
    await (await caches.open(CACHE)).addAll(FIXOS);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes.filter((n) => n !== CACHE && n !== CACHE_OCR).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (evento) => {
  const { request } = evento;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/_storage')) return;

  if (request.mode === 'navigate') {
    // casca guardada primeiro: o app abre na hora, com ou sem sinal. A versão nova é
    // baixada por trás e vale na próxima abertura. Sem nada guardado ainda, vai à rede.
    evento.respondWith((async () => {
      const guardada = await caches.match('/');
      const atualizar = fetch('/', { cache: 'no-store' }).then((r) => guardarCasca(r.clone()).then(() => r));
      if (guardada) {
        evento.waitUntil(atualizar.catch(() => {}));
        return guardada;
      }
      return atualizar.catch(() => Response.error());
    })());
    return;
  }

  // demais arquivos (nomes com hash nunca mudam): cache primeiro
  evento.respondWith((async () => {
    const emCache = await caches.match(url.pathname);
    if (emCache) return emCache;
    const resposta = await fetch(request);
    if (resposta.ok) {
      const copia = resposta.clone();
      evento.waitUntil(caches.open(url.pathname.startsWith('/ocr/') ? CACHE_OCR : CACHE).then((c) => c.put(url.pathname, copia)));
    }
    return resposta;
  })());
});
