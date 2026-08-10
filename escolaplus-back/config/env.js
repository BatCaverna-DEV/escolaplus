import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

// O .env é único e fica na raiz do monorepo (dois níveis acima de config/).
const aqui = dirname(fileURLToPath(import.meta.url))
const caminho = resolve(aqui, '../../.env')

const { error } = dotenv.config({ path: caminho })

if (error) {
    console.warn(`[env] Não foi possível ler ${caminho} — copie .env.example para .env na raiz do projeto.`)
}

export default process.env
