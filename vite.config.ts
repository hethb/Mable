import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { api } from './server/api.ts';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Phones only allow camera access over https, so dev is https by default.
  return { plugins: [react(), ...(env.NO_HTTPS ? [] : [basicSsl()]), api(env)] };
});
