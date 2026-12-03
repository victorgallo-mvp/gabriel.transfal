import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Em dev o front fala com a API e com o storage local pelo mesmo endereço (proxy),
// então funciona igual no computador e no celular pela rede local.
const proxy = {
  '/api': 'http://localhost:3040',
  '/_storage': { target: 'http://localhost:3041', rewrite: (p) => p.replace(/^\/_storage/, '') },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5240, strictPort: true, host: true, proxy },
  preview: { port: 5241, strictPort: true, host: true, proxy },
});
