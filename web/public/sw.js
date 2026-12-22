// Service worker: guarda a "casca" do app (HTML + JS + CSS) para abrir sem internet.
// Nunca intercepta API nem fotos; os envios pendentes ficam na fila (IndexedDB) do próprio app.
const CACHE = 'casca-v7';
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

/** Avisa as janelas abertas que há versão nova guardada; o app recarrega quando for seguro. */
async function avisarVersaoNova() {
  const janelas = await self.clients.matchAll({ type: 'window' });
  for (const janela of janelas) janela.postMessage({ tipo: 'versao-nova' });
}

/** Busca a casca atual no servidor e guarda. Devolve true se ela mudou em relação à guardada. */
async function atualizarCasca() {
  const resposta = await fetch('/', { cache: 'no-store' });
  if (!resposta.ok) return false;
  const nova = await resposta.clone().text();
  const guardada = await caches.match('/');
  const antiga = guardada ? await guardada.text() : null;
  if (antiga === nova) return false;
  await guardarCasca(resposta);
  return antiga != null;
}
const conferirVersao = () => atualizarCasca().then((mudou) => mudou && avisarVersaoNova()).catch(() => {});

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
    const antigos = nomes.filter((n) => n !== CACHE);
    await Promise.all(antigos.map((n) => caches.delete(n)));
    await self.clients.claim();
    if (!antigos.length) return; // primeira instalação: nada a trocar
    // Versões até a casca-v6 não ouvem o aviso: recarrega a janela direto (rascunhos ficam no aparelho).
    if (antigos.some((n) => /^casca-v[1-6]$/.test(n))) {
      // sem esperar: a recarga só anda depois que esta ativação termina (esperar aqui travaria as duas)
      const janelas = await self.clients.matchAll({ type: 'window' });
      for (const janela of janelas) janela.navigate(janela.url).catch(() => {});
    } else {
      await avisarVersaoNova();
    }
  })());
});

self.addEventListener('fetch', (evento) => {
  const { request } = evento;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/_storage')) return;

  if (request.mode === 'navigate') {
    // casca guardada primeiro: o app abre na hora, com ou sem sinal. A versão nova é baixada
    // por trás e o app é avisado para recarregar. Sem nada guardado ainda, vai à rede.
    evento.respondWith((async () => {
      const guardada = await caches.match('/');
      if (guardada) {
        evento.waitUntil(conferirVersao());
        return guardada;
      }
      try {
        const resposta = await fetch('/', { cache: 'no-store' });
        await guardarCasca(resposta.clone());
        return resposta;
      } catch {
        return Response.error();
      }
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
      evento.waitUntil(caches.open(CACHE).then((c) => c.put(url.pathname, copia)));
    }
    return resposta;
  })());
});

// O app pede para conferir a versão de tempos em tempos (aba que fica aberta por dias).
self.addEventListener('message', (evento) => {
  if (evento.data === 'conferir-versao') evento.waitUntil(conferirVersao());
});
