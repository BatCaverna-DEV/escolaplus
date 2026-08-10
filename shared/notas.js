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
 * A Rec2 ainda não participa do cálculo (comportamento preservado).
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

/**
 * Média aritmética das notas de avaliação (N1..Nn) já com a regra da Rec1.
 * Rec e Final não entram na média. Retorna null se não houver nota lançada.
 *
 * @returns {number|null}
 */
export function calcularMedia(notas = [], opcoes = {}) {
    const avaliacoes = aplicarRec1(notas, opcoes)
        .filter(n => n.ehAvaliacao && n.valorEfetivo !== null)

    if (!avaliacoes.length) return null

    const soma = avaliacoes.reduce((acc, n) => acc + n.valorEfetivo, 0)
    return soma / avaliacoes.length
}

/**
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

/** Formata para o padrão brasileiro: 7.25 → "7,3". */
export function formatarMedia(media, casas = 1) {
    if (media === null || media === undefined) return '-'
    return Number(media).toFixed(casas).replace('.', ',')
}
