<script setup>
import { computed, onMounted, ref } from "vue";
import { apiFetch } from "@/services/http.js";
import { formatarMedia } from "@shared/notas.js";
import AlertMessage from "@/components/AlertMessage.vue";

const calendarios  = ref([])
const calendarioId = ref('')
const dados        = ref(null)
const carregando   = ref(false)
const erro         = ref('')
const abertas      = ref(new Set())   // turmas com a classificação completa visível

const MEDALHAS = {
  1: { rotulo: '1º lugar', classe: 'ouro' },
  2: { rotulo: '2º lugar', classe: 'prata' },
  3: { rotulo: '3º lugar', classe: 'bronze' },
}

// Turmas sem diário (ex.: educação infantil) não têm notas para classificar
const turmas = computed(() => (dados.value?.turmas ?? []).filter(t => t.disciplinas > 0))

onMounted(async () => {
  try {
    const r = await apiFetch('/calendario/listar')
    if (!r.ok) throw new Error((await r.json()).message)
    calendarios.value = (await r.json()).sort((a, b) => b.ano - a.ano)
    const ativo = calendarios.value.find(c => c.status === 1) ?? calendarios.value[0]
    if (ativo) {
      calendarioId.value = ativo.id
      await carregar()
    }
  } catch (err) {
    erro.value = err.message
  }
})

async function carregar() {
  if (!calendarioId.value) return
  carregando.value = true
  erro.value = ''
  abertas.value = new Set()
  try {
    const r = await apiFetch('/medalhista/' + calendarioId.value)
    if (!r.ok) throw new Error((await r.json()).message)
    dados.value = await r.json()
  } catch (err) {
    dados.value = null
    erro.value = err.message
  } finally {
    carregando.value = false
  }
}

function alternar(id) {
  const s = new Set(abertas.value)
  s.has(id) ? s.delete(id) : s.add(id)
  abertas.value = s
}

function motivosTexto(motivos) {
  return motivos.map(m => `${m.disciplina} (${m.momento})`).join(', ')
}
</script>

<template>
  <div>
    <!-- Cabeçalho -->
    <div class="page-header">
      <div>
        <h4 class="page-title">
          <font-awesome-icon icon="fa-solid fa-medal" class="me-2 text-success" />Medalhistas
        </h4>
        <p class="text-muted small mb-0">
          Melhores alunos do ano por turma: maior soma das médias, sem recuperação no meio nem no final do ano.
        </p>
      </div>
      <div class="page-actions d-flex gap-2 align-items-center">
        <select v-model="calendarioId" class="form-select form-select-sm" style="min-width:180px" @change="carregar">
          <option v-for="c in calendarios" :key="c.id" :value="c.id">{{ c.descricao }}</option>
        </select>
        <RouterLink class="btn btn-outline-secondary btn-sm" to="/">
          <font-awesome-icon icon="fa-solid fa-caret-left" class="me-1" />Voltar
        </RouterLink>
      </div>
    </div>

    <AlertMessage :msg="erro" tipo="danger" />

    <div v-if="carregando" class="text-center text-muted py-5">
      <div class="spinner-border spinner-border-sm me-2"></div>Calculando…
    </div>

    <div v-else-if="dados && turmas.length === 0" class="card border-0 shadow-sm">
      <div class="text-center text-muted py-5">
        <font-awesome-icon icon="fa-solid fa-inbox" class="d-block mx-auto mb-2 fs-3" />
        Nenhuma turma com notas neste ano letivo
      </div>
    </div>

    <div v-else-if="dados" class="row g-3">
      <div v-for="t in turmas" :key="t.turma.id" class="col-12 col-xl-6">
        <div class="card border-0 shadow-sm h-100">
          <div class="card-header bg-white d-flex justify-content-between align-items-center">
            <div>
              <span v-if="t.turma.sigla" class="badge bg-success bg-opacity-10 text-success fw-bold me-2">{{ t.turma.sigla }}</span>
              <span class="fw-semibold">{{ t.turma.descricao }}</span>
            </div>
            <span class="small text-muted">{{ t.elegiveis }} de {{ t.alunos }} elegíveis</span>
          </div>

          <div class="card-body">
            <!-- Pódio -->
            <div v-if="t.podio.length" class="d-flex flex-column gap-2">
              <div v-for="a in t.podio" :key="a.matricula_id" :class="['ep-podio', MEDALHAS[a.lugar].classe]">
                <div class="ep-podio-medalha">
                  <font-awesome-icon icon="fa-solid fa-medal" />
                  <span>{{ a.lugar }}º</span>
                </div>
                <img v-if="a.foto" :src="a.foto" class="ep-podio-foto" alt="Foto">
                <div v-else class="ep-podio-foto ep-podio-inicial">{{ a.nome?.charAt(0) }}</div>
                <div class="flex-grow-1 min-w-0">
                  <RouterLink :to="'/aluno/ficha/' + a.aluno_id" class="fw-semibold text-reset text-decoration-none d-block text-truncate">
                    {{ a.nome }}
                  </RouterLink>
                  <span class="small text-muted">{{ a.disciplinasComMedia }} disciplinas</span>
                </div>
                <div class="text-end">
                  <div class="ep-podio-soma">{{ formatarMedia(a.soma) }}</div>
                  <div class="small text-muted">soma das médias</div>
                </div>
              </div>
            </div>
            <div v-else class="text-center text-muted small py-3">
              Nenhum aluno elegível — todos ficaram de recuperação em ao menos uma disciplina.
            </div>

            <!-- Classificação completa -->
            <button class="btn btn-link btn-sm px-0 mt-2" @click="alternar(t.turma.id)">
              <font-awesome-icon :icon="abertas.has(t.turma.id) ? 'fa-solid fa-chevron-up' : 'fa-solid fa-chevron-down'" class="me-1" />
              {{ abertas.has(t.turma.id) ? 'Ocultar' : 'Ver' }} classificação completa
            </button>

            <div v-if="abertas.has(t.turma.id)" class="table-responsive mt-1">
              <table class="table table-sm align-middle mb-0 small">
                <thead>
                  <tr>
                    <th class="text-center" style="width:48px">Lugar</th>
                    <th>Aluno</th>
                    <th class="text-end">Soma</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="a in t.classificacao" :key="a.matricula_id">
                    <td class="text-center fw-bold">{{ a.lugar ? a.lugar + 'º' : '' }}</td>
                    <td>{{ a.nome }}</td>
                    <td class="text-end">{{ formatarMedia(a.soma) }}</td>
                    <td>
                      <span v-if="a.elegivel" class="text-success">Elegível</span>
                      <span v-else-if="a.soma === null" class="text-muted">Sem notas</span>
                      <span v-else class="text-danger" :title="motivosTexto(a.motivos)">
                        Recuperação: {{ motivosTexto(a.motivos) }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ep-podio {
  display: flex;
  align-items: center;
  gap: .75rem;
  padding: .5rem .75rem;
  border-radius: .5rem;
  border: 1px solid var(--cor-borda);
  background: var(--cor-fundo);
}
.ep-podio.ouro   { --cor-medalha: #b8860b; --cor-fundo: #fff8e1; --cor-borda: #f5d76e; }
.ep-podio.prata  { --cor-medalha: #6b7280; --cor-fundo: #f5f6f8; --cor-borda: #d1d5db; }
.ep-podio.bronze { --cor-medalha: #a0522d; --cor-fundo: #fdf1e8; --cor-borda: #e8b996; }

.ep-podio-medalha {
  display: flex;
  flex-direction: column;
  align-items: center;
  color: var(--cor-medalha);
  font-weight: 700;
  font-size: .8rem;
  width: 2rem;
}
.ep-podio-medalha svg { font-size: 1.35rem; }

.ep-podio-foto {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  object-fit: cover;
  border: 2px solid var(--cor-medalha);
  flex-shrink: 0;
}
.ep-podio-inicial {
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  color: var(--cor-medalha);
  background: #fff;
}
.ep-podio-soma {
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--cor-medalha);
}
.min-w-0 { min-width: 0; }
</style>
