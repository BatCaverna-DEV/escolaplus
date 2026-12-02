import { Op } from 'sequelize'
import Calendario from '../models/Calendario.js'
import Turma from '../models/Turma.js'
import Diario from '../models/Diario.js'
import Matricula from '../models/Matricula.js'
import Aluno from '../models/Aluno.js'
import Nota from '../models/Nota.js'
import { classificarMedalhistas, MEDIA_PADRAO } from '../../shared/notas.js'

class MedalhistaController {

    // GET /medalhista/:id — id do calendário.
    // Para cada turma do ano letivo devolve o pódio (1º ao 3º lugar) e a
    // classificação completa, com o motivo de quem não é elegível.
    // A regra está em shared/notas.js (classificarMedalhistas).
    listar = async (req, res) => {
        try {
            const calendario = await Calendario.findByPk(req.params.id)
            if (!calendario) return res.status(404).json({ message: 'Ano letivo não encontrado' })

            const mediaMinima = Number(calendario.media) || MEDIA_PADRAO

            const turmas = await Turma.findAll({
                where: { calendario_id: calendario.id },
                order: [['ordem', 'ASC'], ['descricao', 'ASC']],
            })
            const turmaIds = turmas.map(t => t.id)

            const [diarios, matriculas] = await Promise.all([
                Diario.findAll({ where: { turma_id: { [Op.in]: turmaIds } } }),
                Matricula.findAll({
                    where: { turma_id: { [Op.in]: turmaIds }, status: 1 },
                    include: [{ model: Aluno, as: 'aluno', attributes: ['id', 'nome', 'foto'] }],
                }),
            ])

            // Uma consulta só para todas as notas do ano
            const notas = matriculas.length
                ? await Nota.findAll({
                    where: { matricula_id: { [Op.in]: matriculas.map(m => m.id) } },
                    attributes: ['matricula_id', 'diario_id', 'descricao', 'valor', 'semestre', 'ordem'],
                    order: [['semestre', 'ASC'], ['ordem', 'ASC']],
                    raw: true,
                })
                : []

            const notasPorChave = new Map()
            for (const n of notas) {
                const chave = n.matricula_id + '|' + n.diario_id
                if (!notasPorChave.has(chave)) notasPorChave.set(chave, [])
                notasPorChave.get(chave).push(n)
            }

            const resultado = turmas.map(turma => {
                const diariosDaTurma = diarios.filter(d => d.turma_id === turma.id)
                const alunos = matriculas
                    .filter(m => m.turma_id === turma.id)
                    .map(m => ({
                        matricula_id: m.id,
                        matricula: m.matricula,
                        aluno_id: m.aluno?.id,
                        nome: m.aluno?.nome,
                        foto: m.aluno?.foto,
                        disciplinas: diariosDaTurma.map(d => ({
                            descricao: d.descricao,
                            notas: notasPorChave.get(m.id + '|' + d.id) ?? [],
                        })),
                    }))

                const classificacao = classificarMedalhistas(alunos, { mediaMinima })
                    .map(({ disciplinas, foto, ...aluno }) => ({
                        ...aluno,
                        // foto só para quem está no pódio — evita trafegar base64 da turma inteira
                        foto: aluno.lugar ? foto : null,
                    }))

                return {
                    turma: { id: turma.id, descricao: turma.descricao, sigla: turma.sigla, status: turma.status },
                    disciplinas: diariosDaTurma.length,
                    alunos: classificacao.length,
                    elegiveis: classificacao.filter(a => a.elegivel).length,
                    podio: classificacao.filter(a => a.lugar),
                    classificacao,
                }
            })

            return res.status(200).json({
                calendario: { id: calendario.id, descricao: calendario.descricao, ano: calendario.ano, media: mediaMinima },
                turmas: resultado,
            })
        } catch (err) {
            console.error(err)
            return res.status(500).json({ message: 'Falha ao calcular os medalhistas' })
        }
    }
}

export default new MedalhistaController()
