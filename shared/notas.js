/**
 * Cálculo de notas do EscolaPlus — fonte única compartilhada entre o backend
 * (ImpressaoController) e o frontend (tela de diário do professor).
 *
 * Módulo puro: sem dependências, sem acesso a banco, sem efeito colateral.
 *
 * REGRA DA RECUPERAÇÃO 1
 * ----------------------
 * Quando a Rec1 tem valor lançado, cada nota de avaliação do MESMO semestre
 * passa a valer a Rec1 no cálculo se, e somente se, atender às duas condições:
 *
 *     nota < mediaMinima   E   nota < Rec1
 *
 * A segunda condição garante que a recuperação nunca rebaixe o aluno: uma Rec1
 * pior que a nota original é ignorada. Notas que já atingiram a média não são
 * alteradas, mesmo com uma Rec1 mais alta.
 *
 * A substituição é APENAS de cálculo — o valor original permanece intacto no
 * banco e continua disponível em `valorOriginal` para exibição.
 *
 * A Rec2 não entra na média: ela é um veredito de fim de ano (ver abaixo).
 */

/** Notas de avaliação seguem o padrão N1, N2, ... Nn. */
export const PADRAO_AVALIACAO = /^N\d+$/i

/** Média mínima usada quando o calendário não define uma. */
export const MEDIA_PADRAO = 7

/** Aceita instância do Sequelize ou objeto simples. */
function plano(nota) {
    if (nota && typeof nota.toJSON === 'function') return nota.toJSON()
    return { ...nota }
}

function descricaoNormalizada(nota) {
    return String(nota?.descricao ?? '').trim().toLowerCase()
}

/**
 * Converte o valor de uma nota para número.
 * DECIMAL do MySQL chega como string via Sequelize; vazio/nulo vira null.
 */
export function valorNumerico(valor) {
    if (valor === null || valor === undefined || valor === '') return null
    const n = parseFloat(valor)
    return Number.isFinite(n) ? n : null
}

/**
 * Aplica a regra da Rec1 e devolve TODAS as notas enriquecidas, preservando a
 * ordem recebida. Nenhuma nota é gravada nem modificada na origem.
 *
 * Cada item ganha:
 *   ehAvaliacao   — se entra no cálculo da média (N1..Nn)
 *   valorOriginal — o que está no banco, como número ou null
 *   valorEfetivo  — o valor que vale para o cálculo (pode ser a Rec1)
 *   substituida   — true quando a Rec1 assumiu o lugar da nota
 *
 * @param {Array} notas
 * @param {{mediaMinima?: number}} opcoes
 */
export function aplicarRec1(notas = [], { mediaMinima = MEDIA_PADRAO } = {}) {
    const lista = (notas ?? []).map(plano)

    const rec1 = lista.find(n => descricaoNormalizada(n) === 'rec1')
    const valorRec1 = rec1 ? valorNumerico(rec1.valor) : null
    const semestreRec1 = rec1 ? Number(rec1.semestre) : null

    const minima = Number(mediaMinima)
    const limite = Number.isFinite(minima) ? minima : MEDIA_PADRAO

    return lista.map(nota => {
        const valorOriginal = valorNumerico(nota.valor)
        const ehAvaliacao = PADRAO_AVALIACAO.test(String(nota.descricao ?? '').trim())

        const elegivel =
            ehAvaliacao &&
            valorRec1 !== null &&
            valorOriginal !== null &&
            Number(nota.semestre) === semestreRec1 &&
            valorOriginal < limite &&
            valorOriginal < valorRec1

        return {
            ...nota,
            ehAvaliacao,
            valorOriginal,
            valorEfetivo: elegivel ? valorRec1 : valorOriginal,
            substituida: elegivel,
        }
    })
}

/** Casas decimais usadas na média — no cálculo da situação e na exibição. */
export const CASAS_MEDIA = 2

/**
 * Trunca (não arredonda) para CASAS_MEDIA casas. Assim a média exibida é
 * exatamente a usada na situação: 6,999 vira 6,99 (RECUPERAÇÃO) e nunca
 * aparece como "7,0" reprovado. O epsilon absorve o ruído de ponto flutuante
 * (ex.: (6.9 + 7.1) / 2 = 6.9999999… deve valer 7,00).
 */
function truncarMedia(media) {
    const fator = 10 ** CASAS_MEDIA
    return Math.floor(media * fator + 1e-6) / fator
}

/**
 * Média aritmética das notas de avaliação (N1..Nn) já com a regra da Rec1,
 * truncada em CASAS_MEDIA casas decimais.
 * Rec e Final não entram na média. Retorna null se não houver nota lançada.
 *
 * @returns {number|null}
 */
export function calcularMedia(notas = [], opcoes = {}) {
    const avaliacoes = aplicarRec1(notas, opcoes)
        .filter(n => n.ehAvaliacao && n.valorEfetivo !== null)

    if (!avaliacoes.length) return null

    const soma = avaliacoes.reduce((acc, n) => acc + n.valorEfetivo, 0)
    return truncarMedia(soma / avaliacoes.length)
}

/* ═════════════════════════════════════════════════════════════════════
 * RESULTADO ANUAL, PROVA FINAL E RECUPERAÇÃO 2
 * ─────────────────────────────────────────────────────────────────────
 * Soma das notas N1..Nn (já com a Rec1). Se a soma atinge
 * mediaMinima × n (ex.: 7 × 8 = 56) o aluno está APROVADO.
 *
 * Para ir para a PROVA FINAL a soma precisa ter ao menos 46 pontos em 8
 * avaliações (MEDIA_MINIMA_PROVA_FINAL × n = 5,75 × 8). Abaixo disso o
 * aluno vai direto para a RECUPERAÇÃO, sem Prova Final.
 *
 * Na Prova Final ele precisa tirar o que falta para chegar ao total:
 * notaNecessaria = 56 − soma. A nota da Final é somada à soma:
 *     soma + Final ≥ 56  → APROVADO NA FINAL  (média = (soma + Final) / n)
 *     soma + Final < 56  → RECUPERAÇÃO
 *
 * Ex.: soma 51 (média 6,37) → precisa 5 na Final → 56 → média 7.
 *      soma 45             → RECUPERAÇÃO direto.
 *
 * REGRA DA RECUPERAÇÃO 2
 * ----------------------
 * A Rec2 é a última instância do ano e decide sozinha:
 *
 *     Rec2 ≥ mediaMinima → APROVADO NA REC2
 *     Rec2 < mediaMinima → REPROVADO
 *
 * Ela prevalece sobre a Prova Final: uma Rec2 lançada decide o ano mesmo
 * com a Final ainda em branco. O que a Rec2 nunca faz é rebaixar quem já
 * passou — aprovado direto ou aprovado na Final, a aprovação se mantém,
 * qualquer que seja a Rec2 (mesma invariante da Rec1).
 *
 * A Rec2 não entra na soma nem na média: é um veredito, não uma avaliação.
 * ═════════════════════════════════════════════════════════════════════ */

/** Média mínima para ter direito à Prova Final: 46 pontos ÷ 8 avaliações. */
export const MEDIA_MINIMA_PROVA_FINAL = 46 / 8

export const SITUACAO = {
    APROVADO: 'APROVADO',
    APROVADO_FINAL: 'APROVADO NA FINAL',
    APROVADO_REC2: 'APROVADO NA REC2',
    PROVA_FINAL: 'PROVA FINAL',
    RECUPERACAO: 'RECUPERAÇÃO',
    REPROVADO: 'REPROVADO',
}

const EPS = 1e-6
const arred2 = v => Math.round(v * 100) / 100

/**
 * Quanto o aluno precisa tirar na Prova Final. Arredondado para cima, para
 * que a nota necessária nunca fique abaixo do que realmente falta.
 */
function faltaParaFinal(pontosNecessarios, soma) {
    return Math.ceil((pontosNecessarios - soma) * 100 - EPS) / 100
}

/**
 * @returns {{
 *   situacao: string|null,  // um dos valores de SITUACAO, ou null sem notas
 *   media: number|null,     // média que vale: com a Final, quando ela entrou
 *   mediaAnual: number|null,// média das N1..Nn, sem a Final
 *   soma: number|null,      // soma das N1..Nn com a Rec1
 *   pontosNecessarios: number|null, // mediaMinima × n (ex.: 56)
 *   notaNecessaria: number|null,    // quanto precisa na Final (só se teve direito a ela)
 *   final: number|null,     // nota lançada na Final
 *   rec2: number|null,      // nota lançada na Rec2
 *   foiParaFinal: boolean,  // teve direito à Prova Final
 * }}
 */
export function resultadoAnual(notas = [], { mediaMinima = MEDIA_PADRAO } = {}) {
    const minima = Number.isFinite(Number(mediaMinima)) ? Number(mediaMinima) : MEDIA_PADRAO
    const lista = aplicarRec1(notas, { mediaMinima: minima })
    const avaliacoes = lista.filter(n => n.ehAvaliacao && n.valorEfetivo !== null)

    const vazio = {
        situacao: null, media: null, mediaAnual: null, soma: null,
        pontosNecessarios: null, notaNecessaria: null, final: null, rec2: null,
        foiParaFinal: false,
    }
    if (!avaliacoes.length) return vazio

    const qtd = avaliacoes.length
    const soma = arred2(avaliacoes.reduce((acc, n) => acc + n.valorEfetivo, 0))
    const pontosNecessarios = arred2(minima * qtd)
    const mediaAnual = truncarMedia(soma / qtd)

    const valorDe = descricao => {
        const nota = lista.find(n => descricaoNormalizada(n) === descricao)
        return nota ? valorNumerico(nota.valor) : null
    }
    const final = valorDe('final')
    const rec2  = valorDe('rec2')

    const base = { ...vazio, mediaAnual, soma, pontosNecessarios, final, rec2 }

    // 1. Aprovado pela soma do ano. A Rec2 não rebaixa quem já passou.
    if (soma + EPS >= pontosNecessarios) {
        return { ...base, situacao: SITUACAO.APROVADO, media: mediaAnual }
    }

    // Abaixo de 46 pontos (em 8 avaliações) não tem direito à Prova Final
    const temDireitoFinal = soma + EPS >= arred2(MEDIA_MINIMA_PROVA_FINAL * qtd)
    const notaNecessaria  = temDireitoFinal ? faltaParaFinal(pontosNecessarios, soma) : null
    const total           = final !== null ? soma + final : null

    // 2. Aprovado na Prova Final. A Rec2 também não rebaixa.
    if (temDireitoFinal && total !== null && total + EPS >= pontosNecessarios) {
        return {
            ...base,
            foiParaFinal: true,
            notaNecessaria,
            situacao: SITUACAO.APROVADO_FINAL,
            media: truncarMedia(total / qtd),
        }
    }

    // 3. Rec2 lançada decide o ano — inclusive com a Prova Final em branco.
    if (rec2 !== null) {
        const usouFinal = temDireitoFinal && total !== null
        return {
            ...base,
            foiParaFinal: temDireitoFinal,
            notaNecessaria,
            media: usouFinal ? truncarMedia(total / qtd) : mediaAnual,
            situacao: rec2 + EPS >= minima ? SITUACAO.APROVADO_REC2 : SITUACAO.REPROVADO,
        }
    }

    // 4. Sem direito à Prova Final: recuperação direta.
    if (!temDireitoFinal) {
        return { ...base, situacao: SITUACAO.RECUPERACAO, media: mediaAnual }
    }

    const comFinal = { ...base, foiParaFinal: true, notaNecessaria }

    // 5. Prova Final pendente.
    if (total === null) {
        return { ...comFinal, situacao: SITUACAO.PROVA_FINAL, media: mediaAnual }
    }

    // 6. Final lançada e insuficiente, sem Rec2: segue para a recuperação.
    return { ...comFinal, media: truncarMedia(total / qtd), situacao: SITUACAO.RECUPERACAO }
}

/** Situação aprovada (direto, na Final ou na Rec2). */
export function estaAprovado(situacao) {
    return situacao === SITUACAO.APROVADO ||
           situacao === SITUACAO.APROVADO_FINAL ||
           situacao === SITUACAO.APROVADO_REC2
}

/**
 * @deprecated Use resultadoAnual — esta só compara a média, sem a Prova Final.
 * Situação do aluno na disciplina a partir da média já calculada.
 * @returns {'APROVADO'|'RECUPERAÇÃO'|null}
 */
export function situacao(media, mediaMinima = MEDIA_PADRAO) {
    if (media === null || media === undefined) return null
    const minima = Number(mediaMinima)
    return media >= (Number.isFinite(minima) ? minima : MEDIA_PADRAO)
        ? 'APROVADO'
        : 'RECUPERAÇÃO'
}

/* ═════════════════════════════════════════════════════════════════════
 * MEDALHISTAS
 * ─────────────────────────────────────────────────────────────────────
 * Os melhores alunos do ano em cada turma (1º ao 3º lugar).
 *
 * PONTUAÇÃO: soma das médias finais (calcularMedia) de todas as disciplinas.
 *
 * ELEGIBILIDADE: o aluno não pode ter ficado de recuperação em NENHUMA
 * disciplina, nem no meio nem no final do ano:
 *   • meio do ano  — média de N1..N4 (1º semestre) abaixo da média mínima,
 *                    ou Rec1 lançada;
 *   • final do ano — não foi aprovado direto (soma anual com a Rec1 abaixo de
 *                    mediaMinima × n: Prova Final ou Recuperação), ou
 *                    Rec2/Final lançada.
 *
 * A média do 1º semestre usa as notas originais (sem a Rec1) — é exatamente
 * o critério que leva o aluno à Rec1.
 *
 * EMPATE: alunos com a mesma soma dividem o mesmo lugar, e o lugar seguinte
 * continua a contagem (1º, 1º, 2º, 3º) — assim sempre há 1º, 2º e 3º lugar.
 * ═════════════════════════════════════════════════════════════════════ */

/** Quantos lugares a premiação tem. */
export const LUGARES_MEDALHA = 3

function temValor(lista, descricao) {
    return lista.some(n => descricaoNormalizada(n) === descricao && valorNumerico(n.valor) !== null)
}

/**
 * Média (truncada) das notas de avaliação de um semestre, sem a Rec1.
 * @returns {number|null} null se o semestre não tem nota lançada
 */
export function mediaSemestre(notas = [], semestre) {
    const valores = (notas ?? []).map(plano)
        .filter(n => Number(n.semestre) === Number(semestre))
        .filter(n => PADRAO_AVALIACAO.test(String(n.descricao ?? '').trim()))
        .map(n => valorNumerico(n.valor))
        .filter(v => v !== null)
    if (!valores.length) return null
    return truncarMedia(valores.reduce((a, v) => a + v, 0) / valores.length)
}

/**
 * Indica se, numa disciplina, o aluno ficou de recuperação.
 * @returns {{meioAno: boolean, fimAno: boolean}}
 */
export function recuperacaoNaDisciplina(notas = [], { mediaMinima = MEDIA_PADRAO } = {}) {
    const lista = (notas ?? []).map(plano)
    const minima = Number.isFinite(Number(mediaMinima)) ? Number(mediaMinima) : MEDIA_PADRAO
    const abaixo = v => v !== null && v < minima

    const meioAno = abaixo(mediaSemestre(lista, 1)) || temValor(lista, 'rec1')
    // Final do ano: não foi aprovado direto (foi para a Prova Final ou
    // direto para a Recuperação)
    const fimAno =
        resultadoAnual(lista, { mediaMinima: minima }).situacao !== SITUACAO.APROVADO ||
        temValor(lista, 'rec2') ||
        temValor(lista, 'final')

    return { meioAno, fimAno }
}

/**
 * Classifica os alunos de UMA turma.
 *
 * @param {Array<{disciplinas: Array<{descricao?: string, notas: Array}>}>} alunos
 *        Cada aluno traz suas disciplinas, cada uma com as notas daquela matrícula.
 *        Os demais campos do aluno (id, nome...) são repassados intactos.
 * @param {{mediaMinima?: number, lugares?: number}} opcoes
 * @returns {Array} todos os alunos com: soma, elegivel, motivos, lugar (1..lugares ou null)
 *          ordenados por lugar e soma.
 */
export function classificarMedalhistas(alunos = [], { mediaMinima = MEDIA_PADRAO, lugares = LUGARES_MEDALHA } = {}) {
    const avaliados = (alunos ?? []).map(aluno => {
        let soma = 0
        let disciplinasComMedia = 0
        const motivos = []

        for (const disciplina of aluno.disciplinas ?? []) {
            const media = calcularMedia(disciplina.notas, { mediaMinima })
            if (media !== null) {
                soma += media
                disciplinasComMedia++
            }
            const rec = recuperacaoNaDisciplina(disciplina.notas, { mediaMinima })
            if (rec.meioAno) motivos.push({ disciplina: disciplina.descricao, momento: 'meio do ano' })
            if (rec.fimAno) motivos.push({ disciplina: disciplina.descricao, momento: 'final do ano' })
        }

        // Soma arredondada em 2 casas só para eliminar ruído de ponto flutuante
        // (as médias somadas já estão truncadas em 2 casas).
        soma = disciplinasComMedia ? Math.round(soma * 100) / 100 : null

        return {
            ...aluno,
            soma,
            disciplinasComMedia,
            elegivel: soma !== null && motivos.length === 0,
            motivos,
            lugar: null,
        }
    })

    const elegiveis = avaliados
        .filter(a => a.elegivel)
        .sort((a, b) => b.soma - a.soma)

    let lugar = 0
    let somaAnterior = null
    for (const aluno of elegiveis) {
        if (aluno.soma !== somaAnterior) {
            lugar++
            somaAnterior = aluno.soma
        }
        if (lugar > lugares) break
        aluno.lugar = lugar
    }

    return avaliados.sort((a, b) =>
        (a.lugar ?? Infinity) - (b.lugar ?? Infinity) ||
        (b.elegivel - a.elegivel) ||
        ((b.soma ?? -1) - (a.soma ?? -1))
    )
}

/** Formata para o padrão brasileiro: 7.25 → "7,25". */
export function formatarMedia(media, casas = CASAS_MEDIA) {
    if (media === null || media === undefined) return '-'
    return Number(media).toFixed(casas).replace('.', ',')
}
