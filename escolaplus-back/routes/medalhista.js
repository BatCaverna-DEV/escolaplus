import express from 'express';
const router = express.Router();
import auth from '../helpers/auth.js';
import { allow, categoria } from '../helpers/permissao.js';
import Medalhista from '../controllers/MedalhistaController.js'

const sec = [categoria.SECRETARIA]

router.get('/:id', auth, allow(...sec), Medalhista.listar)  // id = calendário

export default router
