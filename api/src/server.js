import { config } from './config.js';
import { app } from './app.js';
import { usandoR2 } from './armazenamento.js';

app.listen(config.porta, () => {
  console.log(`API em http://localhost:${config.porta} · fotos: ${usandoR2 ? 'Cloudflare R2' : 'storage local (dev)'}`);
});
