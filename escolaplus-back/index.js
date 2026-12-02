import './config/env.js';
import express from 'express';
import cors from 'cors';

const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' }));

const porta = process.env.PORT;

app.get('/', (req, res) => {
    res.send('Api funcionando');
})

import usuario from './routes/usuario.js'
app.use('/usuario', usuario);

import calendario from './routes/calendario.js'
app.use('/calendario', calendario);

import aluno from './routes/aluno.js'
app.use('/aluno', aluno);

import turma from './routes/turma.js'
app.use('/turma', turma);

import funcionario from './routes/funcionario.js'
app.use('/funcionario', funcionario);

import impressao from './routes/impressao.js'
app.use('/impressao', impressao);

import diario from './routes/diario.js'
app.use('/diario', diario);

import medalhista from './routes/medalhista.js'
app.use('/medalhista', medalhista);

app.listen(porta, () => {
    console.log('Servidor rodando em http://localhost:'+porta);
})
