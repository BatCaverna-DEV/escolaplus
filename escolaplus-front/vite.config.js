import {fileURLToPath, URL} from 'node:url'

import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

// https://vite.dev/config/
export default defineConfig({
    plugins: [
        vue(),
        vueDevTools(),
    ],
    // O .env é único e fica na raiz do monorepo (um nível acima).
    // Apenas as variáveis com prefixo VITE_ chegam ao bundle do navegador.
    envDir: fileURLToPath(new URL('..', import.meta.url)),
    //base: '/escolaplus/',
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
            // Código de cálculo compartilhado com o backend (fica na raiz do monorepo)
            '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
        },
    },
    server: {
        fs: {
            // Permite ao dev server servir arquivos de fora da pasta do frontend
            allow: [fileURLToPath(new URL('..', import.meta.url))],
        },
    },
})
