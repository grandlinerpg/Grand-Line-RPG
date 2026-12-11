import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getDatabase, ref, get, set, push, update, onValue } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

// Firebase principal (dados dos jogadores, habilidades, efeitos, ranking, coliseu)
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyC4kgy_L79WYFqr9XZhoDuZBfqG4AGTVUQ",
  authDomain: "grand-line-rpg-dcda9.firebaseapp.com",
  projectId: "grand-line-rpg-dcda9",
  storageBucket: "grand-line-rpg-dcda9.appspot.com",
  messagingSenderId: "172042779786",
  appId: "1:172042779786:web:ecdff9eaf4fee36eca8173",
  measurementId: "G-1H48YJSFXQ",
  databaseURL: "https://grand-line-rpg-dcda9-default-rtdb.firebaseio.com"
};

// Nó exclusivo das lutas criadas no site (não toca em arenas_ativas do WhatsApp)
const NODE_LUTAS_SITE = 'combates_site';

const RECOMPENSA_ARENA_SALDO = 50000;
const RECOMPENSA_ARENA_EXP = 100;

const CLOUDINARY_BASE = 'https://res.cloudinary.com/djh45admn/image/upload/v1778334616';
const CLOUDINARY_HABILIDADES = 'https://res.cloudinary.com/djh45admn/image/upload/v1781908673';
const IMAGEM_PADRAO = 'https://res.cloudinary.com/djh45admn/image/upload/v1778336777/Picsart_26-05-07_12-17-03-057_nkedrn.png';

const ATRIBUTOS_RANK = {
  1: { stm: 2, atk: 2, def: 2 },
  2: { stm: 4, atk: 4, def: 4 },
  3: { stm: 8, atk: 8, def: 8 },
  4: { stm: 15, atk: 10, def: 10 },
  5: { stm: 20, atk: 15, def: 15 }
};

const ATRIBUTOS_EQUIPAMENTO_RANK = {
  1: { atk: 2, def: 2, stm: 2 },
  2: { atk: 4, def: 4, stm: 4 },
  3: { atk: 6, def: 6, stm: 6 },
  4: { atk: 8, def: 8, stm: 8 },
  5: { atk: 10, def: 10, stm: 10 }
};

const MAESTRIA_VALORES = {
  1: { 1: 2, 2: 5, 3: 10 },
  2: { 1: 4, 2: 10, 3: 20 },
  3: { 1: 8, 2: 15, 3: 30 },
  4: { 1: 10, 2: 20, 3: 40 },
  5: { 1: 15, 2: 30, 3: 50 }
};

const ESSENCIAS_RANK = { 1: 1, 2: 2, 3: 3, 4: 5, 5: 6 };

const PERCENTUAL_PROPRIEDADE = {
  cortante: 0.12,
  perfurante: 0.12,
  sobrenatural: 0.10,
  contundente: 0.10
};

const ORDEM_ATRIBUTOS = ['str', 'res', 'dex', 'agi', 'sta', 'hp'];
const ATRIBUTOS_REVERTIVEIS_EFEITO = ['str', 'res', 'dex', 'agi'];

const app = initializeApp(FIREBASE_CONFIG);
const db = getDatabase(app);
const auth = getAuth(app);

const state = {
  players: {},
  habilidades: {},
  efeitos: {},
  lutaId: null,
  arena: null,
  authUid: null,
  actingUid: '',
  selectedP1: null,
  selectedP2: null,
  filtroJogador: '',
  categoriaAtiva: 'todas',
  buscaSkill: '',
  comboQueue: [],
  unsubLuta: null,
  timerInterval: null,
  processandoTimeout: false
};

const el = {
  badgeLutaId: document.getElementById('badgeLutaId'),
  selectAtuando: document.getElementById('selectAtuando'),
  badgeTipo: document.getElementById('badgeTipo'),
  badgeFase: document.getElementById('badgeFase'),
  lblTurno: document.getElementById('lblTurno'),
  lblTimer: document.getElementById('lblTimer'),
  btnCopiarLink: document.getElementById('btnCopiarLink'),
  btnNovaLuta: document.getElementById('btnNovaLuta'),
  btnDeclararWin: document.getElementById('btnDeclararWin'),
  btnFimCombate: document.getElementById('btnFimCombate'),
  cardP1: document.getElementById('cardP1'),
  cardP2: document.getElementById('cardP2'),
  bannerVez: document.getElementById('bannerVez'),
  alertaAtaquePendente: document.getElementById('alertaAtaquePendente'),
  battleLog: document.getElementById('battleLog'),
  comboQueueList: document.getElementById('comboQueueList'),
  chkComboProx: document.getElementById('chkComboProx'),
  btnLimparFila: document.getElementById('btnLimparFila'),
  btnExecutarFila: document.getElementById('btnExecutarFila'),
  btnProxTurno: document.getElementById('btnProxTurno'),
  skillTabs: document.getElementById('skillTabs'),
  inputBuscaSkill: document.getElementById('inputBuscaSkill'),
  skillsGrid: document.getElementById('skillsGrid'),
  menuJogadores: document.getElementById('menuJogadores'),
  btnFecharMenu: document.getElementById('btnFecharMenu'),
  btnCancelarMenu: document.getElementById('btnCancelarMenu'),
  btnComecarLuta: document.getElementById('btnComecarLuta'),
  selectTipoLuta: document.getElementById('selectTipoLuta'),
  inputBuscaJogador: document.getElementById('inputBuscaJogador'),
  listaP1: document.getElementById('listaP1'),
  listaP2: document.getElementById('listaP2'),
  lblSelecionadoP1: document.getElementById('lblSelecionadoP1'),
  lblSelecionadoP2: document.getElementById('lblSelecionadoP2'),
  toastContainer: document.getElementById('toastContainer')
};

/* ───────── UTILITÁRIOS ───────── */
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizar(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function entradasObjeto(obj) {
  if (!obj || typeof obj !== 'object') return [];
  return Object.entries(obj).filter(([, v]) => v && typeof v === 'object');
}

function asArray(raw) {
  if (!raw) return [];
  return Array.isArray(raw) ? raw : Object.values(raw);
}

function showToast(msg, tipo = 'info') {
  const div = document.createElement('div');
  div.className = `toast ${tipo}`;
  div.textContent = msg;
  el.toastContainer.appendChild(div);
  setTimeout(() => div.remove(), 4200);
}

function calcularEssencias(turno) { return Math.min(10, (Number(turno) || 1) + 3); }
function obterCustoEssencia(rank) { const r = Number(rank) || 1; return ESSENCIAS_RANK[r] || r; }

function normalizarChaveAtributo(chave) {
  const k = normalizar(chave);
  if (['for', 'str', 'forca'].includes(k)) return 'str';
  if (['res', 'resistencia'].includes(k)) return 'res';
  if (['dex', 'destreza'].includes(k)) return 'dex';
  if (['agi', 'agilidade'].includes(k)) return 'agi';
  if (['stm', 'sta', 'stamina'].includes(k)) return 'sta';
  if (['hp', 'vida'].includes(k)) return 'hp';
  return null;
}

function obterRotuloAtributo(k) {
  return ({ str: 'For', res: 'Res', dex: 'Dex', agi: 'Agi', sta: 'Stm', hp: 'HP' })[k] || k;
}

function parseValorAtributo(v) {
  if (v === undefined || v === null || v === '') return NaN;
  if (typeof v === 'number') return v;
  return Number(String(v).trim().replace('%', '').replace(',', '.'));
}

function extrairModsAtributos(attrsObj) {
  const mods = {};
  if (!attrsObj || typeof attrsObj !== 'object') return mods;
  for (const [kRaw, vRaw] of Object.entries(attrsObj)) {
    const k = normalizarChaveAtributo(kRaw);
    if (!k) continue;
    const mod = parseValorAtributo(vRaw);
    if (!Number.isFinite(mod) || mod === 0) continue;
    mods[k] = (mods[k] || 0) + mod;
  }
  return mods;
}

function gerarSlugPersonagem(charName) {
  return (charName || 'default').toLowerCase().replaceAll(' ', '-').replaceAll('.', '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function obterUrlImagemPersonagem(character) {
  const card = String(character?.card || '').trim();
  if (card) return card;
  const img = String(character?.imagem || '').trim();
  if (img) return /^https?:\/\//i.test(img) ? img : `${CLOUDINARY_BASE}/${img}${/\.[a-z0-9]{3,4}$/i.test(img) ? '' : '.png'}`;
  return `${CLOUDINARY_BASE}/${gerarSlugPersonagem(character?.charName)}.png`;
}

function obterUrlImagemHabilidade(skill) {
  const img = String(skill?.img || '').trim();
  if (!img) return null;
  if (/^https?:\/\//i.test(img)) return img;
  return `${CLOUDINARY_HABILIDADES}/${img}${/\.[a-z0-9]{3,4}$/i.test(img) ? '' : '.jpg'}`;
}

function formatarHoraUtc3(ms) {
  const d = new Date(ms - 3 * 60 * 60 * 1000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/* ───────── HABILIDADES, EQUIPAMENTOS E EFEITOS ───────── */
function obterPropriedadesSkill(skill) {
  const prop = skill?.propriedade;
  if (!prop) return [];
  const valores = Array.isArray(prop) ? prop : (typeof prop === 'object' ? Object.values(prop) : [prop]);
  return valores.map(v => normalizar(v)).filter(Boolean);
}

function obterPercentualResPorPropriedades(props) {
  if (!props || !props.length) return 0.10;
  let maior = null;
  for (const p of props) {
    if (PERCENTUAL_PROPRIEDADE[p] !== undefined && (maior === null || PERCENTUAL_PROPRIEDADE[p] > maior)) {
      maior = PERCENTUAL_PROPRIEDADE[p];
    }
  }
  return maior !== null ? maior : 0.10;
}

function buscarHabilidadePorNome(banco, nomeBusca) {
  const termo = normalizar(nomeBusca);
  let encontrada = null;
  for (const [, subs] of entradasObjeto(banco)) {
    for (const [, skills] of entradasObjeto(subs)) {
      for (const [id, skill] of entradasObjeto(skills)) {
        if (skill.nome && normalizar(skill.nome) === termo) return { skill, id };
        if (skill.nome && normalizar(skill.nome).includes(termo) && !encontrada) encontrada = { skill, id };
      }
    }
  }
  return encontrada;
}

function obterPropriedadesEfetivasSkill(skill, equipRes, bancoHabilidades) {
  const propsSkill = obterPropriedadesSkill(skill);
  if (!propsSkill.includes('equipamento')) return propsSkill;
  const selecionados = Array.isArray(equipRes?.selecionados) ? equipRes.selecionados : [];
  const propsFinais = [];
  for (const p of propsSkill) {
    if (p === 'equipamento') {
      for (const eq of selecionados) {
        let propsEq = obterPropriedadesSkill(eq);
        if (!propsEq.length && bancoHabilidades && eq?.nome) {
          const enc = buscarHabilidadePorNome(bancoHabilidades, eq.nome);
          if (enc?.skill) propsEq = obterPropriedadesSkill(enc.skill);
        }
        for (const pe of propsEq) if (!propsFinais.includes(pe)) propsFinais.push(pe);
      }
    } else if (!propsFinais.includes(p)) {
      propsFinais.push(p);
    }
  }
  return propsFinais;
}

function obterEfeitosSkill(skill) {
  const node = skill?.efeito ?? skill?.efeitos;
  if (!node) return [];
  const valores = Array.isArray(node) ? node : (typeof node === 'object' ? Object.values(node) : [node]);
  return valores.map(v => (typeof v === 'object' && v !== null ? (v.nome || v.tipo || '') : v)).map(v => String(v || '').trim()).filter(Boolean);
}

function buscarEfeitoNoBanco(bancoEfeitos, nomeOuChave) {
  const termo = normalizar(nomeOuChave);
  if (!termo) return null;
  for (const [chave, efeito] of entradasObjeto(bancoEfeitos)) {
    if (normalizar(chave) === termo || (efeito.nome && normalizar(efeito.nome) === termo)) return efeito;
  }
  return null;
}

function obterEntradaSkillJogador(jogadorInfo, idSkill, nomeSkill) {
  const skillsObj = jogadorInfo?.skills || jogadorInfo?.player?.skills;
  if (!skillsObj || typeof skillsObj !== 'object') return null;
  if (idSkill && Object.prototype.hasOwnProperty.call(skillsObj, idSkill) && skillsObj[idSkill]) return skillsObj[idSkill];
  const alvo = normalizar(nomeSkill);
  const enc = Object.entries(skillsObj).find(([chave, valor]) => {
    if (!valor) return false;
    if (normalizar(chave) === alvo) return true;
    if (typeof valor === 'string' && normalizar(valor) === alvo) return true;
    if (typeof valor === 'object' && valor.nome && normalizar(valor.nome) === alvo) return true;
    return false;
  });
  return enc ? enc[1] : null;
}

function listarTodasSkillsJogador(playerInfo, bancoHabilidades) {
  const lista = [];
  const vistas = new Set();
  if (!playerInfo) return lista;
  for (const [, subs] of entradasObjeto(bancoHabilidades)) {
    for (const [, skills] of entradasObjeto(subs)) {
      for (const [id, skill] of entradasObjeto(skills)) {
        if (vistas.has(id)) continue;
        const entrada = obterEntradaSkillJogador(playerInfo, id, skill.nome);
        if (!entrada) continue;
        vistas.add(id);
        const rawLevel = typeof entrada === 'object' ? entrada.level : 1;
        const level = Math.min(3, Math.max(1, Math.floor(Number(rawLevel) || 1)));
        lista.push({ id, skill, level });
      }
    }
  }
  return lista.sort((a, b) => (Number(a.skill.rank) || 1) - (Number(b.skill.rank) || 1) || String(a.skill.nome).localeCompare(String(b.skill.nome)));
}

function obterLevelSkillJogador(jogadorInfo, idSkill, nomeSkill) {
  const entrada = obterEntradaSkillJogador(jogadorInfo, idSkill, nomeSkill);
  const num = Number(typeof entrada === 'object' && entrada !== null ? entrada.level : 1);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.min(3, Math.floor(num));
}

function obterAtributoBaseSkill(skill, tipo = 'atk', levelSkill = 1) {
  const rank = Number(skill.rank) || 1;
  const rankValido = MAESTRIA_VALORES[rank] ? rank : 1;
  const levelValido = Math.min(3, Math.max(1, Number(levelSkill) || 1));
  if (tipo === 'atk' || tipo === 'def') return Number(MAESTRIA_VALORES[rankValido][levelValido]) || 0;
  const baseRank = ATRIBUTOS_RANK[rankValido] || {};
  const attrs = skill.atributos || {};
  if (tipo === 'stm') {
    const temEfeito = obterEfeitosSkill(skill).length > 0;
    if (!temEfeito && attrs.stm !== undefined && attrs.stm !== null && attrs.stm !== '') {
      const valStm = Number(attrs.stm);
      if (Number.isFinite(valStm) && valStm > 0) return valStm;
    }
    return Number(baseRank.stm) || 0;
  }
  if (attrs[tipo] !== undefined && attrs[tipo] !== null && attrs[tipo] !== '') return Number(attrs[tipo]) || 0;
  return Number(baseRank[tipo]) || 0;
}

function obterAtributoEquipamento(skill, tipo = 'atk') {
  const rank = Number(skill?.rank) || 1;
  const rankValido = ATRIBUTOS_EQUIPAMENTO_RANK[rank] ? rank : 1;
  const valAttr = Number(skill?.atributos?.[tipo]);
  if (Number.isFinite(valAttr) && valAttr > 0) return valAttr;
  return Number(ATRIBUTOS_EQUIPAMENTO_RANK[rankValido][tipo]) || 0;
}

/* ───────── NORMALIZAÇÃO & LOG ───────── */
function normalizarJogadorArena(p) {
  if (!p || typeof p !== 'object') return p;
  p.cooldowns = p.cooldowns && typeof p.cooldowns === 'object' ? p.cooldowns : {};
  p.gastosStmTurno = asArray(p.gastosStmTurno).filter(i => i && i.skill).map(i => ({ skill: String(i.skill).trim(), gasto: Number(i.gasto) || 0 }));
  p.equipamentosAtivos = asArray(p.equipamentosAtivos).filter(i => i && i.nome).map(i => ({
    id: i.id || '', nome: String(i.nome).trim(), modo: normalizar(i.modo || i.tipo), tipo: normalizar(i.tipo),
    propriedade: i.propriedade ?? null, atkBase: Number(i.atkBase) || 0, defBase: Number(i.defBase ?? i.atkBase) || 0,
    description: String(i.description || '').trim(), img: String(i.img || '').trim(), turnoEquipado: Number(i.turnoEquipado) || 1
  }));
  p.suportesAtivos = asArray(p.suportesAtivos).filter(i => i && i.nome && Number(i.duracao) >= 1).map(i => ({
    id: i.id || '', nome: String(i.nome).trim(), img: String(i.img || '').trim(), duracao: Number(i.duracao) || 0, turnoAtivado: Number(i.turnoAtivado) || 1
  }));
  p.efeitosAtivos = asArray(p.efeitosAtivos).filter(i => i && i.nome && Number(i.duracao) >= 1).map(i => ({
    chave: String(i.chave || normalizar(i.nome)).trim(), nome: String(i.nome).trim(), emoji: String(i.emoji || '').trim(),
    duracao: Math.floor(Number(i.duracao) || 0), turnoAtivado: Number(i.turnoAtivado) || 1,
    turnoEfeito: Number(i.turnoEfeito) >= 1 ? Math.floor(Number(i.turnoEfeito)) : 1,
    origemSkill: String(i.origemSkill || '').trim(),
    atributos: i.atributos && typeof i.atributos === 'object' ? i.atributos : null,
    deltasAplicados: i.deltasAplicados && typeof i.deltasAplicados === 'object' ? i.deltasAplicados : null
  }));
  p.equipamentosDesequipadosTurno = p.equipamentosDesequipadosTurno && typeof p.equipamentosDesequipadosTurno === 'object'
    ? p.equipamentosDesequipadosTurno : {};
  return p;
}

function normalizarArena(arena) {
  if (!arena || typeof arena !== 'object') return arena;
  if (arena.p1) normalizarJogadorArena(arena.p1);
  if (arena.p2) normalizarJogadorArena(arena.p2);
  if (arena.ataquePendentePropriedades && !Array.isArray(arena.ataquePendentePropriedades)) {
    arena.ataquePendentePropriedades = Object.values(arena.ataquePendentePropriedades);
  }
  arena.log = asArray(arena.log).filter(Boolean);
  return arena;
}

function clonarArena(arena) { return normalizarArena(JSON.parse(JSON.stringify(arena))); }

function registrarLog(arena, { tipo = 'system', autor = 'Sistema', titulo = '', texto = '', img = null }) {
  if (!Array.isArray(arena.log)) arena.log = [];
  arena.log.push({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ts: Date.now(), tipo, autor, titulo, texto, img: img || null
  });
  if (arena.log.length > 160) arena.log = arena.log.slice(-160);
}

/* ───────── PASSIVAS, EFEITOS & EQUIPAMENTOS ───────── */
function aplicarPassivasNoJogador(playerInfo, arenaPlayer, bancoHabilidades) {
  const statsBase = playerInfo?.player?.stats || playerInfo?.stats || {};
  arenaPlayer.str = Number(arenaPlayer.str ?? statsBase.str ?? 0);
  arenaPlayer.res = Number(arenaPlayer.res ?? statsBase.res ?? 0);
  arenaPlayer.dex = Number(arenaPlayer.dex ?? statsBase.dex ?? 0);
  arenaPlayer.agi = Number(arenaPlayer.agi ?? statsBase.agi ?? 0);
  arenaPlayer.sta = Number(arenaPlayer.sta ?? statsBase.sta ?? statsBase.stm ?? 100);
  arenaPlayer.hp = Number(arenaPlayer.hp ?? statsBase.hp ?? 100);

  const passivas = listarTodasSkillsJogador(playerInfo, bancoHabilidades).filter(i => normalizar(i.skill.categoria) === 'passiva');
  const cards = [];

  for (const { skill } of passivas) {
    const linhasAtributos = [];
    const mods = extrairModsAtributos(skill.atributos);
    for (const k of ORDEM_ATRIBUTOS) {
      const mod = mods[k];
      if (!mod) continue;
      const antes = Number(arenaPlayer[k]) || 0;
      const depois = antes + mod;
      arenaPlayer[k] = depois;
      linhasAtributos.push(`> ${obterRotuloAtributo(k)}: ${antes} ${mod > 0 ? '+' : '-'} ${Math.abs(mod)} = ${depois}`);
    }
    cards.push({ skill, linhasAtributos });
  }
  return cards;
}

function aplicarEFormatarEfeitosSkill(skill, bancoEfeitos, alvoArena, turnoAtual = 1) {
  const listaEfeitos = obterEfeitosSkill(skill);
  if (!listaEfeitos.length) return '';

  const blocos = [];
  const vistos = new Set();
  let skillAtributosUsados = false;
  let algumComAtributos = false;
  const modsSkill = extrairModsAtributos(skill?.atributos);

  for (const item of listaEfeitos) {
    const norm = normalizar(item);
    if (!norm || vistos.has(norm)) continue;
    vistos.add(norm);

    const dadosEf = buscarEfeitoNoBanco(bancoEfeitos, item);
    const emoji = String(dadosEf?.emoji || '').trim();
    const nome = String(dadosEf?.nome || item).trim();
    const durRaw = dadosEf?.duration;
    const duracao = (durRaw === undefined || durRaw === null || durRaw === '') ? 0 : Math.floor(Number(durRaw) || 0);

    const sufixo = duracao > 0 ? ` (1/${duracao})` : '';
    const linhasBloco = [emoji ? `> ${emoji} ${nome}${sufixo}` : `> ${nome}${sufixo}`];

    let mods = extrairModsAtributos(dadosEf?.atributos);
    if (!Object.keys(mods).length && !skillAtributosUsados && Object.keys(modsSkill).length) {
      mods = modsSkill;
      skillAtributosUsados = true;
    }

    const deltasAplicados = {};
    if (alvoArena && Object.keys(mods).length) {
      for (const k of ORDEM_ATRIBUTOS) {
        const mod = mods[k];
        if (!mod) continue;
        const antes = Number(alvoArena[k]) || 0;
        const rotulo = obterRotuloAtributo(k);
        let depois = antes;

        if (mod > 0) {
          depois = antes + mod;
          alvoArena[k] = depois;
          linhasBloco.push(`> ${rotulo}: ${antes} + ${mod} = ${depois}`);
        } else {
          const absMod = Math.abs(mod);
          if (k === 'hp') {
            depois = Math.max(0, antes - absMod);
            alvoArena[k] = depois;
            linhasBloco.push(`> ${rotulo}: ${antes} - ${absMod} = ${depois}`);
          } else {
            const reducao = Math.floor(antes * (absMod / 100));
            depois = Math.max(0, antes - reducao);
            alvoArena[k] = depois;
            linhasBloco.push(`> ${rotulo}: ${antes} - ${absMod}% = ${depois}`);
          }
        }
        deltasAplicados[k] = depois - antes;
        algumComAtributos = true;
      }
    }

    if (alvoArena && duracao > 0) {
      alvoArena.efeitosAtivos.push({
        chave: norm, nome, emoji, duracao, turnoAtivado: Number(turnoAtual) || 1, turnoEfeito: 1,
        origemSkill: String(skill?.nome || '').trim(),
        atributos: Object.keys(mods).length ? mods : null,
        deltasAplicados: Object.keys(deltasAplicados).length ? deltasAplicados : null
      });
    }
    blocos.push(linhasBloco.join('\n'));
  }
  return blocos.join(algumComAtributos ? '\n\n' : '\n');
}

function avancarEfeitosAtivosJogador(arenaPlayer) {
  const efeitos = arenaPlayer.efeitosAtivos || [];
  if (!efeitos.length) return;
  const restantes = [];
  for (const ef of efeitos) {
    const proximo = (Number(ef.turnoEfeito) || 1) + 1;
    if (proximo <= ef.duracao) {
      restantes.push({ ...ef, turnoEfeito: proximo });
    } else if (ef.deltasAplicados) {
      for (const k of ATRIBUTOS_REVERTIVEIS_EFEITO) {
        const delta = Number(ef.deltasAplicados[k]);
        if (Number.isFinite(delta) && delta !== 0) arenaPlayer[k] = Math.max(0, (Number(arenaPlayer[k]) || 0) - delta);
      }
    }
  }
  arenaPlayer.efeitosAtivos = restantes;
}

function obterRequisitosEquipamento(skill) {
  const eqNode = skill?.equipamento;
  if (!eqNode || typeof eqNode !== 'object') return [];
  const reqs = [];
  for (const [tipoRaw, qtdRaw] of Object.entries(eqNode)) {
    const tipoNorm = normalizar(tipoRaw);
    const qtd = Number(qtdRaw);
    if (tipoNorm && Number.isFinite(qtd) && qtd > 0) reqs.push({ tipoOriginal: String(tipoRaw).trim(), tipoNorm, quantidade: Math.floor(qtd) });
  }
  return reqs;
}

function resolverEquipamentoSkill(skill, jogadorArena, atributo = 'atk') {
  const reqs = obterRequisitosEquipamento(skill);
  if (!reqs.length) return { valido: true, valores: [], soma: 0, selecionados: [] };
  const ativos = jogadorArena.equipamentosAtivos || [];
  const getVal = eq => atributo === 'def' ? (Number(eq?.defBase ?? eq?.atkBase) || 0) : (Number(eq?.atkBase) || 0);

  let melhor = null;
  for (const req of reqs) {
    const comp = ativos.filter(eq => eq && normalizar(eq.tipo) === req.tipoNorm).sort((a, b) => getVal(b) - getVal(a));
    if (comp.length >= req.quantidade) {
      const sel = comp.slice(0, req.quantidade);
      const vals = sel.map(getVal);
      const soma = vals.reduce((a, b) => a + b, 0);
      if (!melhor || soma > melhor.soma) melhor = { valido: true, valores: vals, soma, selecionados: sel };
    }
  }
  return melhor || { valido: false, requisitos: reqs };
}

function formatarErroEquipamento(nomeSkill, reqs) {
  if (reqs.length === 1) return `A habilidade ${nomeSkill} exige ${reqs[0].quantidade}x ${reqs[0].tipoOriginal} equipado(a)!`;
  return `A habilidade ${nomeSkill} exige: ${reqs.map(r => `${r.quantidade}x ${r.tipoOriginal}`).join(' ou ')}.`;
}

function montarTextoCardPersonagem(playerInfo, arenaPlayer) {
  const charName = (playerInfo?.character?.charName || arenaPlayer?.nome || 'Lutador').toUpperCase();
  let txt = `*${charName}*\n\n` +
    `> For: ${arenaPlayer.str ?? 0} | Res: ${arenaPlayer.res ?? 0}\n` +
    `> Dex: ${arenaPlayer.dex ?? 0} | Agi: ${arenaPlayer.agi ?? 0}\n` +
    `> Stm: ${arenaPlayer.sta ?? 0} | HP: ${arenaPlayer.hp ?? 0}`;

  const efeitos = (arenaPlayer.efeitosAtivos || []).filter(ef => ef.duracao >= 1 && ef.turnoEfeito <= ef.duracao);
  if (efeitos.length) {
    txt += '\n\n' + efeitos.map(ef => ef.emoji ? `> ${ef.emoji} ${ef.nome} (${ef.turnoEfeito}/${ef.duracao})` : `> ${ef.nome} (${ef.turnoEfeito}/${ef.duracao})`).join('\n');
  }
  const gastos = arenaPlayer.gastosStmTurno || [];
  if (gastos.length) txt += '\n\n' + gastos.map(g => `-${g.gasto} Stm ${g.skill}`).join('\n');
  return txt;
}

/* ───────── MOTOR DE COMBATE (REGRAS COMPLETAS) ───────── */
function executarAcaoNaArena(arenaAtiva, acao) {
  const ehAtk = acao.tipo === 'atk';
  const ehDef = acao.tipo === 'def';
  const ehClash = acao.tipo === 'clash';
  const ehEquip = acao.tipo === 'equip';
  const ehSup = acao.tipo === 'sup';

  const habResult = buscarHabilidadePorNome(state.habilidades, acao.nomeHabilidade);
  if (!habResult) return { ok: false, erro: `Habilidade "${acao.nomeHabilidade}" não encontrada!` };

  const { skill, id: skillId } = habResult;
  const categoriaSkill = normalizar(skill.categoria);
  const skillRank = Number(skill.rank) || 1;
  const skillNomeFmt = String(skill.nome).toUpperCase();

  const numVez = arenaAtiva.jogadorVez || 1;
  const jogadorArena = numVez === 1 ? arenaAtiva.p1 : arenaAtiva.p2;
  const oponenteArena = numVez === 1 ? arenaAtiva.p2 : arenaAtiva.p1;

  const jogadorInfo = state.players[jogadorArena.uid];
  if (!obterEntradaSkillJogador(jogadorInfo, skillId, skill.nome)) {
    return { ok: false, erro: `Você não possui a habilidade "${skill.nome}"!` };
  }

  const levelSkill = obterLevelSkillJogador(jogadorInfo, skillId, skill.nome);
  const forAtual = Number(jogadorArena.str) || 0;
  const turnoAtual = Number(arenaAtiva.turnoAtual) || 1;

  // EQUIPAMENTO
  if (ehEquip) {
    if (categoriaSkill !== 'equipamento') return { ok: false, erro: `"${skill.nome}" não é da categoria Equipamento!` };
    const listaEquip = jogadorArena.equipamentosAtivos;
    const chaveEquip = String(skillId || normalizar(skill.nome)).replace(/[.#$\[\]\/]/g, '_');
    const idx = listaEquip.findIndex(eq => eq && (eq.id === skillId || normalizar(eq.nome) === normalizar(skill.nome)));

    if (idx !== -1) {
      if (Number(listaEquip[idx].turnoEquipado) === turnoAtual) {
        return { ok: false, erro: `Você não pode desequipar ${skill.nome} no mesmo turno em que o equipou!` };
      }
      listaEquip.splice(idx, 1);
      jogadorArena.equipamentosDesequipadosTurno[chaveEquip] = turnoAtual;
      return { ok: true, tipo: 'equip', skill, legenda: `*${skillNomeFmt}*\n\nDesequipado.`, checarDerrota: false };
    }

    if (Number(jogadorArena.equipamentosDesequipadosTurno[chaveEquip]) === turnoAtual) {
      return { ok: false, erro: `Você não pode equipar ${skill.nome} novamente no mesmo turno em que o desequipou!` };
    }

    const modoEquip = normalizar(skill.modo);
    const tipoEquip = normalizar(skill.tipo);
    if (!['ofensivo', 'defensivo', 'suporte'].includes(modoEquip)) {
      return { ok: false, erro: `O equipamento "${skill.nome}" possui modo inválido.` };
    }
    const atkBase = obterAtributoEquipamento(skill, 'atk');
    const defBase = obterAtributoEquipamento(skill, 'def');
    const stmEquip = obterAtributoEquipamento(skill, 'stm');
    const descricao = String(skill.description || skill.descricao || '').trim();

    delete jogadorArena.equipamentosDesequipadosTurno[chaveEquip];
    jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmEquip);
    jogadorArena.gastosStmTurno.push({ skill: skill.nome, gasto: stmEquip });

    listaEquip.push({
      id: skillId, nome: String(skill.nome).trim(), modo: modoEquip, tipo: tipoEquip,
      propriedade: skill.propriedade ?? null, atkBase, defBase, description: descricao,
      img: skill.img || '', turnoEquipado: turnoAtual
    });

    if (modoEquip === 'defensivo') return { ok: true, tipo: 'equip', skill, legenda: null, checarDerrota: true };
    const legenda = modoEquip === 'ofensivo'
      ? `*${skillNomeFmt}*\n\n> Atk: ${atkBase} + ${forAtual} (For) = ${atkBase + forAtual}`
      : `*${skillNomeFmt}*\n\n${descricao}`;
    return { ok: true, tipo: 'equip', skill, legenda, checarDerrota: true };
  }

  // SUPORTE / SUPLEMENTAR
  if (ehSup) {
    if (categoriaSkill !== 'suporte' && categoriaSkill !== 'suplementar') {
      return { ok: false, erro: `"${skill.nome}" não é Suporte ou Suplementar!` };
    }
    const essenciaNec = obterCustoEssencia(skillRank);
    if (jogadorArena.essencias === undefined) jogadorArena.essencias = calcularEssencias(turnoAtual);
    if (jogadorArena.essencias < essenciaNec) {
      return { ok: false, erro: `Essências insuficientes! ${skill.nome} custa ${essenciaNec}, você possui ${jogadorArena.essencias}.` };
    }
    const nomeCd = String(skill.nome).trim();
    const cdAtual = Number(jogadorArena.cooldowns[nomeCd] || 0);
    if (cdAtual > 0) return { ok: false, erro: `${skill.nome} está em cooldown por mais ${cdAtual} turno(s)!` };

    const stmConsumo = Number(obterAtributoBaseSkill(skill, 'stm', levelSkill)) || 2;
    jogadorArena.essencias -= essenciaNec;
    jogadorArena.cooldowns[nomeCd] = skillRank + 1;
    jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
    jogadorArena.gastosStmTurno.push({ skill: skill.nome, gasto: stmConsumo });

    const desc = String(skill.description || skill.descricao || '').trim();
    const duracao = (skill.duration === undefined || skill.duration === null || skill.duration === '') ? 0 : Math.floor(Number(skill.duration) || 0);

    let legenda = `*${skillNomeFmt}*`;
    if (desc) legenda += `\n\n${desc}`;
    if (duracao >= 1) {
      legenda += `\n\n> Turno 1/${duracao}`;
      jogadorArena.suportesAtivos.push({ id: skillId, nome: String(skill.nome).trim(), img: skill.img || '', duracao, turnoAtivado: turnoAtual });
    }
    const alvoEfeito = categoriaSkill === 'suporte' ? jogadorArena : oponenteArena;
    const blocoEf = aplicarEFormatarEfeitosSkill(skill, state.efeitos, alvoEfeito, turnoAtual);
    if (blocoEf) legenda += `\n\n${blocoEf}`;
    return { ok: true, tipo: 'sup', skill, legenda, checarDerrota: true };
  }

  // ATK / DEF / CLASH
  if (ehAtk && categoriaSkill !== 'ofensivo') return { ok: false, erro: `"${skill.nome}" não é Ofensivo!` };
  if (ehDef && categoriaSkill !== 'defensivo') return { ok: false, erro: `"${skill.nome}" não é Defensivo!` };
  if (ehClash && categoriaSkill !== 'ofensivo') return { ok: false, erro: `Clash exige habilidade Ofensiva!` };

  const essenciaNec = obterCustoEssencia(skillRank);
  if (jogadorArena.essencias === undefined) jogadorArena.essencias = calcularEssencias(turnoAtual);
  if (jogadorArena.essencias < essenciaNec) {
    return { ok: false, erro: `Essências insuficientes! ${skill.nome} custa ${essenciaNec}, você possui ${jogadorArena.essencias}.` };
  }

  if (!arenaAtiva.acoesTurno || arenaAtiva.turnoAtual !== arenaAtiva.ultimoTurnoRegistrado) {
    arenaAtiva.acoesTurno = { p1: { atk: false, def: false, clash: false }, p2: { atk: false, def: false, clash: false } };
    arenaAtiva.ultimoTurnoRegistrado = arenaAtiva.turnoAtual;
  }
  const chaveJ = numVez === 1 ? 'p1' : 'p2';
  if (ehAtk && arenaAtiva.acoesTurno[chaveJ].atk) return { ok: false, erro: 'Você já utilizou um Ataque neste turno!' };
  if (ehDef && arenaAtiva.acoesTurno[chaveJ].def) return { ok: false, erro: 'Você já utilizou uma Defesa neste turno!' };
  if (ehClash && arenaAtiva.acoesTurno[chaveJ].def) return { ok: false, erro: 'Não é permitido usar Defesa e Clash no mesmo turno!' };
  if (ehDef && arenaAtiva.acoesTurno[chaveJ].clash) return { ok: false, erro: 'Não é permitido usar Defesa e Clash no mesmo turno!' };
  if (ehClash && arenaAtiva.acoesTurno[chaveJ].clash) return { ok: false, erro: 'Você já utilizou um Clash neste turno!' };

  const temAtaqueRecebido = Boolean(arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid);
  if ((ehDef || ehClash) && !temAtaqueRecebido) {
    return { ok: false, erro: `Você não recebeu nenhum ataque para usar ${ehDef ? 'Defesa' : 'Clash'}!` };
  }

  const equipRes = resolverEquipamentoSkill(skill, jogadorArena, ehDef ? 'def' : 'atk');
  if (!equipRes.valido) return { ok: false, erro: formatarErroEquipamento(skill.nome, equipRes.requisitos) };

  const propsEfetivas = obterPropriedadesEfetivasSkill(skill, equipRes, state.habilidades);
  if (ehClash) {
    const propsAtk = Array.isArray(arenaAtiva.ataquePendentePropriedades) ? arenaAtiva.ataquePendentePropriedades : [];
    if (propsAtk.length > 0 && !propsEfetivas.some(p => propsAtk.includes(p))) {
      return { ok: false, erro: `${skill.nome} não possui propriedade em comum com o ataque recebido para Clash!` };
    }
  }

  const stmConsumo = Number(obterAtributoBaseSkill(skill, 'stm', levelSkill)) || 2;
  const nomeCd = String(skill.nome).trim();
  const cdSkill = Number(jogadorArena.cooldowns[nomeCd] || 0);
  if (cdSkill > 0) return { ok: false, erro: `${skill.nome} está em cooldown por mais ${cdSkill} turno(s)!` };
  if (ehClash && Number(jogadorArena.cooldowns['Counter-Clash'] || 0) > 0) {
    return { ok: false, erro: `Counter-Clash está em cooldown por mais ${jogadorArena.cooldowns['Counter-Clash']} turno(s)!` };
  }

  jogadorArena.essencias -= essenciaNec;
  const percSkill = obterPercentualResPorPropriedades(propsEfetivas);
  const percLabel = Math.round(percSkill * 100);

  if (ehAtk) {
    const atkSkill = obterAtributoBaseSkill(skill, 'atk', levelSkill);
    const ataqueTotal = atkSkill + equipRes.soma + forAtual;

    if (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === oponenteArena.uid) {
      const atkAntigo = arenaAtiva.ataquePendente;
      const percAntigo = Number(arenaAtiva.ataquePendentePerc) || 0.10;
      const resAntiga = Number(oponenteArena.res);
      const hpAntigo = Number(oponenteArena.hp);
      const danoAntigo = atkAntigo > resAntiga ? atkAntigo - resAntiga : 0;
      oponenteArena.res = Math.max(0, resAntiga - Math.floor(atkAntigo * percAntigo));
      oponenteArena.hp = Math.max(0, hpAntigo - danoAntigo);
    }

    arenaAtiva.ataquePendente = ataqueTotal;
    arenaAtiva.ataquePendenteAlvo = oponenteArena.uid;
    arenaAtiva.ataquePendentePropriedades = propsEfetivas;
    arenaAtiva.ataquePendentePerc = percSkill;

    const resOp = Number(oponenteArena.res);
    const hpOp = Number(oponenteArena.hp);
    const reducaoRes = Math.floor(ataqueTotal * percSkill);
    const resRestante = Math.max(0, resOp - reducaoRes);
    const passouRes = ataqueTotal > resOp;
    const danoHp = passouRes ? ataqueTotal - resOp : 0;
    const hpRestante = Math.max(0, hpOp - danoHp);

    oponenteArena.res = resRestante;
    oponenteArena.hp = hpRestante;

    arenaAtiva.acoesTurno[chaveJ].atk = true;
    jogadorArena.cooldowns[nomeCd] = skillRank + 1;
    jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
    jogadorArena.gastosStmTurno.push({ skill: skill.nome, gasto: stmConsumo });

    const partes = [atkSkill, ...equipRes.valores, `${forAtual} (For)`];
    let legenda = `*${skillNomeFmt}*\n\n` +
      `> Atk: ${partes.join(' + ')} = ${ataqueTotal}\n\n` +
      `${passouRes ? 'O ataque passou a Res do adversário e atingiu o HP.' : 'O ataque não superou a Res do adversário e não causou dano ao HP.'}\n\n` +
      `> Res: ${resOp} - ${reducaoRes} (${percLabel}%) = ${resRestante}\n` +
      `> HP: ${hpOp} - ${danoHp} = ${hpRestante}`;

    const blocoEf = aplicarEFormatarEfeitosSkill(skill, state.efeitos, oponenteArena, turnoAtual);
    if (blocoEf) legenda += `\n\n${blocoEf}`;
    return { ok: true, tipo: 'atk', skill, legenda, checarDerrota: false };
  }

  if (ehDef) {
    const defSkill = obterAtributoBaseSkill(skill, 'def', levelSkill);
    const metadeFor = Math.floor(forAtual * 0.5);
    const defTotal = defSkill + equipRes.soma + metadeFor;

    let ataqueRecebido = 0, percAtk = percSkill;
    if (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid) {
      ataqueRecebido = arenaAtiva.ataquePendente;
      percAtk = Number(arenaAtiva.ataquePendentePerc) || percSkill;
      delete arenaAtiva.ataquePendente;
      delete arenaAtiva.ataquePendenteAlvo;
      delete arenaAtiva.ataquePendentePropriedades;
      delete arenaAtiva.ataquePendentePerc;
    }

    const percDefLabel = Math.round(percAtk * 100);
    let resAtual = Number(jogadorArena.res);
    if (ataqueRecebido > 0) {
      resAtual = Math.min(100, resAtual + Math.floor(ataqueRecebido * percAtk));
      const danoAnt = ataqueRecebido > resAtual ? ataqueRecebido - resAtual : 0;
      jogadorArena.hp = Math.min(100, Number(jogadorArena.hp) + danoAnt);
    }

    const hpAtual = Number(jogadorArena.hp);
    let danoHp = 0, reducaoRes = 0, resRestante = resAtual, hpRestante = hpAtual;
    let resumo = 'Sua Defesa absorveu completamente o ataque recebido!';

    if (ataqueRecebido > defTotal) {
      const sobra = ataqueRecebido - defTotal;
      reducaoRes = Math.floor(sobra * percAtk);
      resRestante = Math.max(0, resAtual - reducaoRes);
      if (sobra > resAtual) {
        danoHp = sobra - resAtual;
        hpRestante = Math.max(0, hpAtual - danoHp);
      }
      jogadorArena.res = resRestante;
      jogadorArena.hp = hpRestante;
      resumo = danoHp > 0
        ? `O ataque passou a Defesa e tirou ${danoHp} pontos de HP!`
        : 'O ataque superou a Defesa, mas atingiu apenas a Resistência!';
    }

    arenaAtiva.acoesTurno[chaveJ].def = true;
    jogadorArena.cooldowns[nomeCd] = skillRank + 1;
    jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
    jogadorArena.gastosStmTurno.push({ skill: skill.nome, gasto: stmConsumo });

    const partes = [defSkill, ...equipRes.valores, `${metadeFor} (50% For)`];
    const legenda = `*${skillNomeFmt}*\n\n> Def: ${partes.join(' + ')} = ${defTotal}\n\n${resumo}\n\n` +
      `> Res: ${resAtual} - ${reducaoRes} (${percDefLabel}%) = ${resRestante}\n` +
      `> HP: ${hpAtual} - ${danoHp} = ${hpRestante}`;
    return { ok: true, tipo: 'def', skill, legenda, checarDerrota: true };
  }

  if (ehClash) {
    const atkSkill = obterAtributoBaseSkill(skill, 'atk', levelSkill);
    const clashTotal = atkSkill + equipRes.soma + forAtual;

    let ataqueRecebido = 0, percAtk = percSkill;
    if (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid) {
      ataqueRecebido = arenaAtiva.ataquePendente;
      percAtk = Number(arenaAtiva.ataquePendentePerc) || percSkill;
      delete arenaAtiva.ataquePendente;
      delete arenaAtiva.ataquePendenteAlvo;
      delete arenaAtiva.ataquePendentePropriedades;
      delete arenaAtiva.ataquePendentePerc;
    }

    const percClashLabel = Math.round(percAtk * 100);
    let resAtual = Number(jogadorArena.res);
    if (ataqueRecebido > 0) {
      resAtual = Math.min(100, resAtual + Math.floor(ataqueRecebido * percAtk));
      const danoAnt = ataqueRecebido > resAtual ? ataqueRecebido - resAtual : 0;
      jogadorArena.hp = Math.min(100, Number(jogadorArena.hp) + danoAnt);
    }

    const hpAtual = Number(jogadorArena.hp);
    let danoHp = 0, reducaoRes = 0, resRestante = resAtual, hpRestante = hpAtual;
    let resumo = 'Sua investida anulou completamente o ataque rival!';

    if (ataqueRecebido > clashTotal) {
      const dif = ataqueRecebido - clashTotal;
      reducaoRes = Math.floor(dif * percAtk);
      resRestante = Math.max(0, resAtual - reducaoRes);
      if (dif > resAtual) {
        danoHp = dif - resAtual;
        hpRestante = Math.max(0, hpAtual - danoHp);
      }
      jogadorArena.res = resRestante;
      jogadorArena.hp = hpRestante;
      resumo = danoHp > 0
        ? `O ataque rival era mais forte, causando ${danoHp} de dano ao HP!`
        : 'O ataque rival superou o seu clash, atingindo apenas sua Resistência.';
    }

    arenaAtiva.acoesTurno[chaveJ].clash = true;
    jogadorArena.cooldowns[nomeCd] = skillRank + 1;
    jogadorArena.cooldowns['Counter-Clash'] = 2;
    jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
    jogadorArena.gastosStmTurno.push({ skill: skill.nome, gasto: stmConsumo });

    const partes = [atkSkill, ...equipRes.valores, `${forAtual} (For)`];
    const legenda = `*${skillNomeFmt}*\n\n> Atk: ${partes.join(' + ')} = ${clashTotal}\n\n${resumo}\n\n` +
      `> Res: ${resAtual} - ${reducaoRes} (${percClashLabel}%) = ${resRestante}\n` +
      `> HP: ${hpAtual} - ${danoHp} = ${hpRestante}`;
    return { ok: true, tipo: 'clash', skill, legenda, checarDerrota: true };
  }

  return { ok: false, erro: 'Ação inválida.' };
}

/* ───────── CRIAÇÃO DE NOVA ARENA PRÓPRIA NO FIREBASE ───────── */
async function salvarLuta(lutaId, dados) {
  normalizarArena(dados);
  await set(ref(db, `${NODE_LUTAS_SITE}/${lutaId}`), dados);
}

async function iniciarNovaLutaNoFirebase() {
  const uid1 = state.selectedP1;
  const uid2 = state.selectedP2;
  const tipo = el.selectTipoLuta.value;

  if (!uid1 || !uid2 || uid1 === uid2) {
    return showToast('Selecione dois jogadores diferentes!', 'error');
  }

  const p1Info = state.players[uid1];
  const p2Info = state.players[uid2];
  const novaRef = push(ref(db, NODE_LUTAS_SITE));
  const lutaId = novaRef.key;
  const essencias = calcularEssencias(1);

  const bat = {
    id: lutaId,
    criadaEm: Date.now(),
    tipo,
    fase: 'em_combate',
    turnoAtual: 1,
    jogadorVez: 1,
    primeiroDoCombate: 1,
    p1: {
      uid: uid1, nome: p1Info?.character?.charName || p1Info?.nome || uid1,
      cooldowns: {}, essencias, gastosStmTurno: [], equipamentosAtivos: [], suportesAtivos: [], efeitosAtivos: []
    },
    p2: {
      uid: uid2, nome: p2Info?.character?.charName || p2Info?.nome || uid2,
      cooldowns: {}, essencias, gastosStmTurno: [], equipamentosAtivos: [], suportesAtivos: [], efeitosAtivos: []
    },
    log: []
  };

  // Aplica passivas de ambos e calcula iniciativa (Agi + Dex)
  const passivasP1 = aplicarPassivasNoJogador(p1Info, bat.p1, state.habilidades);
  const passivasP2 = aplicarPassivasNoJogador(p2Info, bat.p2, state.habilidades);

  const ini1 = (Number(bat.p1.agi) || 0) + (Number(bat.p1.dex) || 0);
  const ini2 = (Number(bat.p2.agi) || 0) + (Number(bat.p2.dex) || 0);
  let primeiro = 1;
  let txtIni = '';

  if (ini1 > ini2) {
    primeiro = 1;
    txtIni = `⚡ ${bat.p1.nome} possui a maior soma de Agi + Dex (${ini1} contra ${ini2}) e começa atacando!`;
  } else if (ini2 > ini1) {
    primeiro = 2;
    txtIni = `⚡ ${bat.p2.nome} possui a maior soma de Agi + Dex (${ini2} contra ${ini1}) e começa atacando!`;
  } else {
    primeiro = Math.random() < 0.5 ? 1 : 2;
    txtIni = `⚖️ Empate na soma de Agi + Dex (${ini1} x ${ini2}). No sorteio, ${primeiro === 1 ? bat.p1.nome : bat.p2.nome} começa!`;
  }

  bat.jogadorVez = primeiro;
  bat.primeiroDoCombate = primeiro;
  bat.turnoExpiraEm = Date.now() + 30 * 60 * 1000;

  registrarLog(bat, {
    tipo: 'system',
    titulo: `NOVA ARENA CRIADA (${tipo})`,
    texto: `*${bat.p1.nome}* ———VS——— *${bat.p2.nome}*`
  });

  registrarLog(bat, { tipo: 'system', autor: bat.p1.nome, texto: montarTextoCardPersonagem(p1Info, bat.p1), img: obterUrlImagemPersonagem(p1Info?.character) });
  for (const item of passivasP1) {
    const desc = String(item.skill.description || item.skill.descricao || '').trim();
    let cap = `*${String(item.skill.nome).toUpperCase()}*`;
    if (desc) cap += `\n\n${desc}`;
    if (item.linhasAtributos.length) cap += `\n\n${item.linhasAtributos.join('\n')}`;
    registrarLog(bat, { tipo: 'sup', autor: bat.p1.nome, texto: cap, img: obterUrlImagemHabilidade(item.skill) });
  }

  registrarLog(bat, { tipo: 'system', autor: bat.p2.nome, texto: montarTextoCardPersonagem(p2Info, bat.p2), img: obterUrlImagemPersonagem(p2Info?.character) });
  for (const item of passivasP2) {
    const desc = String(item.skill.description || item.skill.descricao || '').trim();
    let cap = `*${String(item.skill.nome).toUpperCase()}*`;
    if (desc) cap += `\n\n${desc}`;
    if (item.linhasAtributos.length) cap += `\n\n${item.linhasAtributos.join('\n')}`;
    registrarLog(bat, { tipo: 'sup', autor: bat.p2.nome, texto: cap, img: obterUrlImagemHabilidade(item.skill) });
  }

  registrarLog(bat, { tipo: 'system', texto: txtIni });

  const vezObj = primeiro === 1 ? bat.p1 : bat.p2;
  registrarLog(bat, {
    tipo: 'turn',
    titulo: `TURNO 1`,
    texto: `VEZ DE *${vezObj.nome.toUpperCase()}*\n\n> Essências: ${vezObj.essencias}\n> Término: ${formatarHoraUtc3(bat.turnoExpiraEm)} (UTC-3)`
  });

  await salvarLuta(lutaId, bat);
  conectarLuta(lutaId);
  fecharMenuJogadores();
  showToast('Nova arena criada e combate iniciado!', 'success');
}

function conectarLuta(lutaId) {
  if (!lutaId) return;
  if (state.unsubLuta) state.unsubLuta();
  state.lutaId = lutaId;
  state.comboQueue = [];
  renderComboQueue();

  const url = new URL(window.location.href);
  url.searchParams.set('luta', lutaId);
  window.history.replaceState({}, '', url);

  state.unsubLuta = onValue(ref(db, `${NODE_LUTAS_SITE}/${lutaId}`), snap => {
    const val = snap.val();
    if (!val) {
      showToast('Luta não encontrada.', 'error');
      state.arena = null;
      renderArenaGeral();
      abrirMenuJogadores(false);
      return;
    }
    state.arena = normalizarArena(val);
    atualizarSelectAtuando();
    renderArenaGeral();
  });
}

/* ───────── EXECUÇÃO DE AÇÕES, TURNO E VITÓRIA ───────── */
function validarPermissaoTurno(bat) {
  if (!bat || bat.fase !== 'em_combate') {
    showToast('Não há combate em andamento.', 'error');
    return false;
  }
  const jogadorVez = bat.jogadorVez === 1 ? bat.p1 : bat.p2;
  if (state.actingUid && state.actingUid !== jogadorVez.uid) {
    showToast(`Aguarde! Agora é a vez de ${jogadorVez.nome}.`, 'error');
    return false;
  }
  return true;
}

async function executarComboLista(acoes, comProx = false) {
  if (!state.arena || !state.lutaId) return;
  if (!validarPermissaoTurno(state.arena)) return;
  if (!acoes.length) return showToast('Nenhuma ação para executar.', 'error');

  const arenaClone = clonarArena(state.arena);
  const numVez = arenaClone.jogadorVez || 1;
  const ator = numVez === 1 ? arenaClone.p1 : arenaClone.p2;
  const resultados = [];
  let deveChecarDerrota = false;

  for (const acao of acoes) {
    const res = executarAcaoNaArena(arenaClone, acao);
    if (!res.ok) {
      showToast(`${acoes.length > 1 ? 'Combo anulado! ' : ''}${res.erro}`, 'error');
      return;
    }
    resultados.push(res);
    if (res.checarDerrota) deveChecarDerrota = true;
  }

  for (const item of resultados) {
    if (!item.legenda) continue;
    registrarLog(arenaClone, { tipo: item.tipo, autor: ator.nome, texto: item.legenda, img: obterUrlImagemHabilidade(item.skill) });
  }

  state.comboQueue = [];
  renderComboQueue();

  if (deveChecarDerrota && (Number(ator.hp) <= 0 || Number(ator.sta) <= 0)) {
    const vencedor = numVez === 1 ? arenaClone.p2 : arenaClone.p1;
    await finalizarComVitoria(arenaClone, vencedor, ator);
    return;
  }

  if (comProx) aplicarPassagemDeTurno(arenaClone);
  await salvarLuta(state.lutaId, arenaClone);
}

function aplicarPassagemDeTurno(bat) {
  const vezAnterior = bat.jogadorVez;
  const quemCombou = bat[`p${vezAnterior}`];
  bat.jogadorVez = vezAnterior === 1 ? 2 : 1;

  const completouCiclo = bat.jogadorVez === (bat.primeiroDoCombate || 1);
  const proximo = bat[`p${bat.jogadorVez}`];

  if (proximo?.cooldowns) {
    for (const k of Object.keys(proximo.cooldowns)) {
      proximo.cooldowns[k] -= 1;
      if (proximo.cooldowns[k] <= 0) delete proximo.cooldowns[k];
    }
  }

  const turnoNum = Number(bat.turnoAtual) || 1;
  const supRestantes = [];
  for (const sup of (quemCombou.suportesAtivos || [])) {
    const turnoSkill = (turnoNum - Number(sup.turnoAtivado || 1)) + 1;
    if (turnoSkill > sup.duracao) continue;
    if (Number(sup.turnoAtivado) !== turnoNum && turnoSkill >= 1 && turnoSkill <= sup.duracao) {
      registrarLog(bat, { tipo: 'sup', autor: quemCombou.nome, texto: `*${sup.nome.toUpperCase()}*\n\n> Turno ${turnoSkill}/${sup.duracao}`, img: obterUrlImagemHabilidade(sup) });
    }
    if (turnoSkill < sup.duracao) supRestantes.push(sup);
  }
  quemCombou.suportesAtivos = supRestantes;

  const forAtual = Number(quemCombou.str) || 0;
  for (const eq of (quemCombou.equipamentosAtivos || [])) {
    if (Number(eq.turnoEquipado) === turnoNum) continue;
    let cap = '';
    if (eq.modo === 'ofensivo') cap = `*${eq.nome.toUpperCase()}*\n\n> Atk: ${eq.atkBase} + ${forAtual} (For) = ${(Number(eq.atkBase) || 0) + forAtual}`;
    else if (eq.modo === 'suporte') cap = `*${eq.nome.toUpperCase()}*\n\nEquipado.`;
    else continue;
    registrarLog(bat, { tipo: 'equip', autor: quemCombou.nome, texto: cap, img: obterUrlImagemHabilidade(eq) });
  }

  const infoCombou = state.players[quemCombou.uid];
  registrarLog(bat, {
    tipo: 'system', autor: quemCombou.nome,
    texto: montarTextoCardPersonagem(infoCombou, quemCombou),
    img: infoCombou ? obterUrlImagemPersonagem(infoCombou.character) : IMAGEM_PADRAO
  });

  avancarEfeitosAtivosJogador(quemCombou);

  if (completouCiclo) {
    bat.turnoAtual = turnoNum + 1;
    const novasEss = calcularEssencias(bat.turnoAtual);
    bat.p1.essencias = novasEss;
    bat.p2.essencias = novasEss;
    bat.p1.gastosStmTurno = [];
    bat.p2.gastosStmTurno = [];
  }

  bat.turnoExpiraEm = Date.now() + 30 * 60 * 1000;

  registrarLog(bat, {
    tipo: 'turn', titulo: `TURNO ${bat.turnoAtual}`,
    texto: `VEZ DE *${proximo.nome.toUpperCase()}*\n\n> Essências: ${proximo.essencias ?? calcularEssencias(bat.turnoAtual)}\n> Término: ${formatarHoraUtc3(bat.turnoExpiraEm)} (UTC-3)`
  });

  const cds = Object.entries(proximo.cooldowns || {});
  registrarLog(bat, {
    tipo: 'system', autor: proximo.nome, titulo: 'COOLDOWN LIST',
    texto: cds.length ? cds.map(([n, t]) => `➔ *${n}*: ${t} turno(s)`).join('\n') : 'Nenhuma habilidade em recarga.'
  });
}

async function passarTurno() {
  if (!state.arena || !state.lutaId) return;
  if (!validarPermissaoTurno(state.arena)) return;
  const bat = clonarArena(state.arena);
  aplicarPassagemDeTurno(bat);
  await salvarLuta(state.lutaId, bat);
}

async function finalizarComVitoria(bat, vencedor, perdedor, motivoExtra = '') {
  let alterouRanking = false;
  const uidV = vencedor?.uid;
  const uidP = perdedor?.uid;

  if (bat.tipo === 'COLISEU') {
    try {
      const tempAtual = (await get(ref(db, 'coliseu/temporada_atual'))).val() || 1;
      const colData = (await get(ref(db, `coliseu/temporadas/temporada_${tempAtual}/jogadores`))).val() || {};
      if (uidV && colData[uidV]) {
        await update(ref(db, `coliseu/temporadas/temporada_${tempAtual}/jogadores/${uidV}`), {
          vitorias: (colData[uidV].vitorias || 0) + 1, pontos: (colData[uidV].pontos || 0) + 2
        });
      }
      if (uidP && colData[uidP]) {
        await update(ref(db, `coliseu/temporadas/temporada_${tempAtual}/jogadores/${uidP}`), {
          derrotas: (colData[uidP].derrotas || 0) + 1, pontos: (colData[uidP].pontos || 0) + 1
        });
      }
    } catch (e) { console.error('Erro Coliseu:', e); }
  } else if (bat.tipo === 'PVP') {
    try {
      const [rankSnap, infoSnap] = await Promise.all([get(ref(db, 'ranking')), get(ref(db, `players/${uidV}/info`))]);
      const rankingObj = rankSnap.val() || {};
      const infoV = infoSnap.val() || {};
      if (uidV) {
        await update(ref(db, `players/${uidV}/info`), {
          saldo: (infoV.saldo || 0) + RECOMPENSA_ARENA_SALDO, exp: (infoV.exp || 0) + RECOMPENSA_ARENA_EXP
        });
        const posVStr = Object.keys(rankingObj).find(pos => rankingObj[pos] === uidV);
        const posPStr = uidP ? Object.keys(rankingObj).find(pos => rankingObj[pos] === uidP) : null;
        if (posVStr && posPStr) {
          const posV = parseInt(posVStr, 10);
          const posP = parseInt(posPStr, 10);
          if (posV > posP && posV - 1 >= 1) {
            const posNova = posV - 1;
            const acima = rankingObj[String(posNova)];
            const updates = { [String(posNova)]: uidV };
            if (acima) updates[String(posV)] = acima;
            await update(ref(db, 'ranking'), updates);
            alterouRanking = true;
          }
        }
      }
    } catch (e) { console.error('Erro PVP Ranking:', e); }
  }

  let msgWin = bat.tipo === 'AMISTOSO'
    ? `O jogador *${vencedor.nome}* venceu o amistoso após ${bat.turnoAtual || 1} rodada(s)!`
    : `O jogador *${vencedor.nome}* venceu o combate após ${bat.turnoAtual || 1} rodada(s)${alterouRanking ? ' e subiu 1 posição no ranking!' : '!'}\n\n💰 +฿ ${RECOMPENSA_ARENA_SALDO.toLocaleString('pt-BR')}\n✨ +${RECOMPENSA_ARENA_EXP} EXP`;

  if (motivoExtra) msgWin = `${motivoExtra}\n\n${msgWin}`;

  bat.fase = 'finalizado';
  bat.vencedorNome = vencedor.nome;
  delete bat.turnoExpiraEm;
  registrarLog(bat, { tipo: 'win', titulo: 'VITÓRIA DECLARADA', texto: msgWin });
  await salvarLuta(state.lutaId, bat);
  showToast(`Vitória de ${vencedor.nome}!`, 'success');
}

async function encerrarLuta() {
  if (!state.lutaId || !state.arena) return;
  const bat = clonarArena(state.arena);
  bat.fase = 'encerrado';
  delete bat.turnoExpiraEm;
  registrarLog(bat, { tipo: 'system', titulo: 'COMBATE ENCERRADO', texto: 'Esta luta foi encerrada. Selecione jogadores para criar uma nova arena.' });
  await salvarLuta(state.lutaId, bat);
  showToast('Combate encerrado.', 'info');
}

/* ───────── MENU DE SELEÇÃO DE JOGADORES ───────── */
function abrirMenuJogadores(permitirFechar = true) {
  el.menuJogadores.classList.remove('hidden');
  el.btnFecharMenu.classList.toggle('hidden', !permitirFechar || !state.arena);
  el.btnCancelarMenu.classList.toggle('hidden', !permitirFechar || !state.arena);
  renderMenuJogadores();
}

function fecharMenuJogadores() {
  el.menuJogadores.classList.add('hidden');
}

function renderMenuJogadores() {
  const termo = normalizar(state.filtroJogador);
  const lista = Object.entries(state.players)
    .map(([uid, p]) => ({
      uid,
      nome: p?.character?.charName || p?.nome || uid,
      img: obterUrlImagemPersonagem(p?.character),
      stats: p?.player?.stats || p?.stats || {}
    }))
    .filter(p => !termo || normalizar(p.nome).includes(termo))
    .sort((a, b) => a.nome.localeCompare(b.nome));

  const renderCol = (container, lado) => {
    const selecionado = lado === 1 ? state.selectedP1 : state.selectedP2;
    const outro = lado === 1 ? state.selectedP2 : state.selectedP1;

    if (!lista.length) {
      container.innerHTML = '<div class="muted">Nenhum jogador encontrado.</div>';
      return;
    }

    container.innerHTML = lista.map(p => {
      const isSel = selecionado === p.uid;
      const isOutro = outro === p.uid;
      return `
        <button type="button" class="player-option ${isSel ? 'selected' : ''}" data-pick-side="${lado}" data-uid="${esc(p.uid)}" ${isOutro ? 'disabled' : ''}>
          <img class="player-opt-img" src="${esc(p.img)}" alt="" onerror="this.src='${IMAGEM_PADRAO}'">
          <div class="player-opt-info">
            <div class="player-opt-name">${esc(p.nome)}</div>
            <div class="player-opt-stats">HP ${p.stats.hp ?? 100} • Stm ${p.stats.sta ?? p.stats.stm ?? 100} • For ${p.stats.str ?? 0} • Res ${p.stats.res ?? 0} • Dex ${p.stats.dex ?? 0} • Agi ${p.stats.agi ?? 0}</div>
          </div>
        </button>
      `;
    }).join('');

    container.querySelectorAll('[data-pick-side]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (lado === 1) state.selectedP1 = btn.dataset.uid;
        else state.selectedP2 = btn.dataset.uid;
        renderMenuJogadores();
      });
    });
  };

  renderCol(el.listaP1, 1);
  renderCol(el.listaP2, 2);

  const p1 = state.selectedP1 ? state.players[state.selectedP1] : null;
  const p2 = state.selectedP2 ? state.players[state.selectedP2] : null;
  el.lblSelecionadoP1.textContent = p1 ? (p1.character?.charName || p1.nome || state.selectedP1) : 'Nenhum';
  el.lblSelecionadoP2.textContent = p2 ? (p2.character?.charName || p2.nome || state.selectedP2) : 'Nenhum';
  el.btnComecarLuta.disabled = !(state.selectedP1 && state.selectedP2 && state.selectedP1 !== state.selectedP2);
}

/* ───────── RENDERIZAÇÃO DA ARENA ───────── */
function atualizarSelectAtuando() {
  const bat = state.arena;
  if (!bat) {
    el.selectAtuando.innerHTML = '<option value="">Livre (Quem está na vez)</option>';
    return;
  }
  const opts = [
    `<option value="">Livre (Controlar quem está na vez)</option>`,
    bat.p1?.uid ? `<option value="${esc(bat.p1.uid)}">P1: ${esc(bat.p1.nome)}</option>` : '',
    bat.p2?.uid ? `<option value="${esc(bat.p2.uid)}">P2: ${esc(bat.p2.nome)}</option>` : ''
  ].join('');
  el.selectAtuando.innerHTML = opts;

  if (state.authUid && (state.authUid === bat.p1?.uid || state.authUid === bat.p2?.uid)) {
    state.actingUid = state.authUid;
  } else if (state.actingUid !== bat.p1?.uid && state.actingUid !== bat.p2?.uid) {
    state.actingUid = '';
  }
  el.selectAtuando.value = state.actingUid;
}

function formatarTextoLogHtml(texto) {
  return String(texto || '').split('\n').map(linha => {
    const html = esc(linha).replace(/\*([^*]+)\*/g, '<strong>$1</strong>');
    if (linha.startsWith('> ')) return `<div class="log-quote">${html.slice(2)}</div>`;
    return linha.trim() === '' ? '<div style="height:5px"></div>' : `<div>${html}</div>`;
  }).join('');
}

function renderFighterPanel(container, arenaPlayer, slotNum) {
  if (!arenaPlayer || !arenaPlayer.nome) {
    container.classList.remove('active-turn');
    container.innerHTML = `<div class="fighter-empty">Lutador ${slotNum} não selecionado.</div>`;
    return;
  }

  const isVez = state.arena?.fase === 'em_combate' && state.arena.jogadorVez === slotNum;
  container.classList.toggle('active-turn', isVez);

  const pInfo = state.players[arenaPlayer.uid];
  const imgUrl = pInfo ? obterUrlImagemPersonagem(pInfo.character) : IMAGEM_PADRAO;
  const hp = Number(arenaPlayer.hp ?? 100);
  const sta = Number(arenaPlayer.sta ?? 100);
  const res = Number(arenaPlayer.res ?? 0);

  const efeitos = (arenaPlayer.efeitosAtivos || []).filter(ef => ef.duracao >= 1 && ef.turnoEfeito <= ef.duracao);
  const equips = arenaPlayer.equipamentosAtivos || [];
  const suportes = arenaPlayer.suportesAtivos || [];
  const cds = Object.entries(arenaPlayer.cooldowns || {});
  const gastos = arenaPlayer.gastosStmTurno || [];

  container.innerHTML = `
    <div class="fighter-head">
      <img class="fighter-avatar" src="${esc(imgUrl)}" alt="${esc(arenaPlayer.nome)}" onerror="this.src='${IMAGEM_PADRAO}'">
      <div class="fighter-meta">
        <div class="fighter-name">${esc(arenaPlayer.nome)}</div>
        <div class="fighter-sub">
          <span>P${slotNum}${isVez ? ' • SUA VEZ' : ''}</span>
          <span class="essencia-tag">⚡ ${arenaPlayer.essencias ?? 0} Ess</span>
        </div>
      </div>
    </div>

    <div class="bars">
      <div class="bar-row">
        <div class="bar-label"><span>HP</span><span>${hp}</span></div>
        <div class="bar-track"><div class="bar-fill bar-hp" style="width:${Math.max(0, Math.min(100, hp))}%"></div></div>
      </div>
      <div class="bar-row">
        <div class="bar-label"><span>Stamina</span><span>${sta}</span></div>
        <div class="bar-track"><div class="bar-fill bar-stm" style="width:${Math.max(0, Math.min(100, sta))}%"></div></div>
      </div>
      <div class="bar-row">
        <div class="bar-label"><span>Resistência</span><span>${res}</span></div>
        <div class="bar-track"><div class="bar-fill bar-res" style="width:${Math.max(0, Math.min(100, res))}%"></div></div>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-box"><span>FOR</span><strong>${arenaPlayer.str ?? 0}</strong></div>
      <div class="stat-box"><span>RES</span><strong>${res}</strong></div>
      <div class="stat-box"><span>DEX</span><strong>${arenaPlayer.dex ?? 0}</strong></div>
      <div class="stat-box"><span>AGI</span><strong>${arenaPlayer.agi ?? 0}</strong></div>
    </div>

    <div class="fighter-section">
      <div class="fighter-section-title">Efeitos Ativos</div>
      <div class="chip-list">
        ${efeitos.length ? efeitos.map(ef => `<span class="chip chip-effect">${esc(ef.emoji)} ${esc(ef.nome)} (${ef.turnoEfeito}/${ef.duracao})</span>`).join('') : '<span class="muted">Nenhum</span>'}
      </div>
    </div>

    <div class="fighter-section">
      <div class="fighter-section-title">Equipamentos &amp; Suportes</div>
      <div class="chip-list">
        ${equips.map(eq => `<span class="chip chip-equip">⚔ ${esc(eq.nome)}</span>`).join('')}
        ${suportes.map(s => `<span class="chip chip-sup">✦ ${esc(s.nome)} (${(Number(state.arena?.turnoAtual || 1) - Number(s.turnoAtivado || 1)) + 1}/${s.duracao})</span>`).join('')}
        ${(!equips.length && !suportes.length) ? '<span class="muted">Nenhum</span>' : ''}
      </div>
    </div>

    <div class="fighter-section">
      <div class="fighter-section-title">Cooldowns &amp; Gastos de Stm</div>
      <div class="chip-list">
        ${cds.map(([n, t]) => `<span class="chip chip-cd">⏳ ${esc(n)}: ${t}t</span>`).join('')}
        ${gastos.map(g => `<span class="chip chip-stm">-${g.gasto} Stm ${esc(g.skill)}</span>`).join('')}
        ${(!cds.length && !gastos.length) ? '<span class="muted">Nenhum</span>' : ''}
      </div>
    </div>
  `;
}

function renderBattleLog() {
  const logs = state.arena?.log || [];
  if (!logs.length) {
    el.battleLog.innerHTML = '<div class="fighter-empty">O histórico do combate aparecerá aqui.</div>';
    return;
  }
  el.battleLog.innerHTML = logs.map(item => `
    <article class="log-card log-${esc(item.tipo || 'system')}">
      ${item.img ? `<img class="log-img" src="${esc(item.img)}" alt="" onerror="this.style.display='none'">` : ''}
      <div class="log-body">
        <div class="log-meta">
          <span>${esc(item.autor || 'Sistema')}</span>
          <span>${item.ts ? formatarHoraUtc3(item.ts) : ''}</span>
        </div>
        ${item.titulo ? `<div class="log-title">${esc(item.titulo)}</div>` : ''}
        <div>${formatarTextoLogHtml(item.texto)}</div>
      </div>
    </article>
  `).join('');
  el.battleLog.scrollTop = el.battleLog.scrollHeight;
}

function renderComboQueue() {
  if (!state.comboQueue.length) {
    el.comboQueueList.innerHTML = '<span class="muted">Nenhuma ação enfileirada.</span>';
    return;
  }
  el.comboQueueList.innerHTML = state.comboQueue.map((item, idx) => `
    <span class="queue-chip">
      <strong>!${esc(item.tipo)}</strong> ${esc(item.nomeHabilidade)}
      <button data-remove-idx="${idx}" title="Remover">&times;</button>
    </span>
  `).join('');
  el.comboQueueList.querySelectorAll('[data-remove-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.comboQueue.splice(Number(btn.dataset.removeIdx), 1);
      renderComboQueue();
    });
  });
}

function renderSkillsDeck() {
  const bat = state.arena;
  if (!bat || bat.fase !== 'em_combate') {
    el.skillsGrid.innerHTML = '<div class="muted">Inicie uma luta para usar habilidades.</div>';
    return;
  }

  const vezObj = bat.jogadorVez === 1 ? bat.p1 : bat.p2;
  const uidExibir = state.actingUid || vezObj.uid;
  const podeAgir = uidExibir === vezObj.uid;
  const playerInfo = state.players[uidExibir];
  const arenaPlayer = uidExibir === bat.p1?.uid ? bat.p1 : (uidExibir === bat.p2?.uid ? bat.p2 : vezObj);

  if (!playerInfo) {
    el.skillsGrid.innerHTML = '<div class="muted">Dados do jogador não encontrados.</div>';
    return;
  }

  const skills = listarTodasSkillsJogador(playerInfo, state.habilidades).filter(({ skill }) => {
    const cat = normalizar(skill.categoria);
    if (state.categoriaAtiva !== 'todas') {
      if (state.categoriaAtiva === 'suporte') {
        if (cat !== 'suporte' && cat !== 'suplementar') return false;
      } else if (cat !== state.categoriaAtiva) return false;
    }
    if (state.buscaSkill && !normalizar(skill.nome).includes(normalizar(state.buscaSkill))) return false;
    return true;
  });

  if (!skills.length) {
    el.skillsGrid.innerHTML = '<div class="muted">Nenhuma habilidade nesse filtro.</div>';
    return;
  }

  const temAtaquePendente = Boolean(bat.ataquePendente && bat.ataquePendenteAlvo === arenaPlayer.uid);

  el.skillsGrid.innerHTML = skills.map(({ id, skill, level }) => {
    const cat = normalizar(skill.categoria);
    const rank = Number(skill.rank) || 1;
    const ess = cat === 'equipamento' || cat === 'passiva' ? 0 : obterCustoEssencia(rank);
    const stm = cat === 'equipamento' ? obterAtributoEquipamento(skill, 'stm') : (cat === 'passiva' ? 0 : obterAtributoBaseSkill(skill, 'stm', level));
    const cd = Number(arenaPlayer?.cooldowns?.[String(skill.nome).trim()] || 0);
    const equipado = (arenaPlayer?.equipamentosAtivos || []).some(e => e.id === id || normalizar(e.nome) === normalizar(skill.nome));
    const img = obterUrlImagemHabilidade(skill) || IMAGEM_PADRAO;
    const props = obterPropriedadesSkill(skill).join(', ');

    const btns = [];
    if (podeAgir && cat !== 'passiva') {
      if (cat === 'ofensivo') {
        btns.push(`<button class="btn btn-danger btn-xs" data-act="atk" data-skill="${esc(skill.nome)}">Atacar</button>`);
        btns.push(`<button class="btn btn-outline btn-xs" data-queue="atk" data-skill="${esc(skill.nome)}">+Atk</button>`);
        if (temAtaquePendente) {
          btns.push(`<button class="btn btn-gold btn-xs" data-act="clash" data-skill="${esc(skill.nome)}">Clash</button>`);
          btns.push(`<button class="btn btn-outline btn-xs" data-queue="clash" data-skill="${esc(skill.nome)}">+Clash</button>`);
        }
      } else if (cat === 'defensivo') {
        btns.push(`<button class="btn btn-sky btn-xs" data-act="def" data-skill="${esc(skill.nome)}" ${temAtaquePendente ? '' : 'disabled'}>Defender</button>`);
        if (temAtaquePendente) btns.push(`<button class="btn btn-outline btn-xs" data-queue="def" data-skill="${esc(skill.nome)}">+Def</button>`);
      } else if (cat === 'suporte' || cat === 'suplementar') {
        btns.push(`<button class="btn btn-purple btn-xs" data-act="sup" data-skill="${esc(skill.nome)}">Usar</button>`);
        btns.push(`<button class="btn btn-outline btn-xs" data-queue="sup" data-skill="${esc(skill.nome)}">+Sup</button>`);
      } else if (cat === 'equipamento') {
        btns.push(`<button class="btn btn-gold btn-xs" data-act="equip" data-skill="${esc(skill.nome)}">${equipado ? 'Desequipar' : 'Equipar'}</button>`);
        btns.push(`<button class="btn btn-outline btn-xs" data-queue="equip" data-skill="${esc(skill.nome)}">+Equip</button>`);
      }
    }

    return `
      <div class="skill-card ${cd > 0 ? 'on-cd' : ''} ${equipado ? 'equipped' : ''}">
        <div class="skill-top">
          <img class="skill-thumb" src="${esc(img)}" alt="" onerror="this.src='${IMAGEM_PADRAO}'">
          <div class="skill-info">
            <div class="skill-name" title="${esc(skill.nome)}">${esc(skill.nome)}</div>
            <div class="skill-tags">
              <span class="skill-tag gold">Rank ${rank} • Nv.${level}</span>
              <span class="skill-tag">${esc(skill.categoria || '')}</span>
              ${ess > 0 ? `<span class="skill-tag">⚡${ess}</span>` : ''}
              ${stm > 0 ? `<span class="skill-tag">💧${stm}</span>` : ''}
              ${props ? `<span class="skill-tag">${esc(props)}</span>` : ''}
              ${cd > 0 ? `<span class="skill-tag cd">CD ${cd}t</span>` : ''}
            </div>
          </div>
        </div>
        <div class="skill-desc">${esc(skill.description || skill.descricao || 'Sem descrição.')}</div>
        <div class="skill-actions">${btns.join('') || `<span class="muted">${cat === 'passiva' ? 'Ativada automaticamente' : 'Aguarde seu turno'}</span>`}</div>
      </div>
    `;
  }).join('');

  el.skillsGrid.querySelectorAll('[data-act]').forEach(btn => {
    btn.addEventListener('click', () => executarComboLista([{ tipo: btn.dataset.act, nomeHabilidade: btn.dataset.skill }], false));
  });
  el.skillsGrid.querySelectorAll('[data-queue]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.comboQueue.push({ tipo: btn.dataset.queue, nomeHabilidade: btn.dataset.skill });
      renderComboQueue();
    });
  });
}

function renderArenaGeral() {
  const bat = state.arena;
  if (!bat) {
    el.badgeLutaId.classList.add('hidden');
    el.btnCopiarLink.classList.add('hidden');
    el.btnDeclararWin.classList.add('hidden');
    el.btnFimCombate.classList.add('hidden');
    el.badgeTipo.textContent = '—';
    el.badgeFase.textContent = 'SEM LUTA';
    el.badgeFase.className = 'badge';
    el.lblTurno.textContent = '0';
    el.lblTimer.textContent = '--:--';
    el.bannerVez.textContent = 'Selecione os dois jogadores no menu para criar uma nova luta.';
    el.alertaAtaquePendente.classList.add('hidden');
    renderFighterPanel(el.cardP1, null, 1);
    renderFighterPanel(el.cardP2, null, 2);
    renderBattleLog();
    renderSkillsDeck();
    return;
  }

  const emCombate = bat.fase === 'em_combate';
  el.badgeLutaId.textContent = `ARENA #${String(state.lutaId || '').slice(-6).toUpperCase()}`;
  el.badgeLutaId.classList.remove('hidden');
  el.btnCopiarLink.classList.remove('hidden');
  el.badgeTipo.textContent = bat.tipo || 'PVP';
  el.badgeFase.textContent = String(bat.fase || '').toUpperCase().replace('_', ' ');
  el.badgeFase.className = `badge ${emCombate ? 'badge-live' : ''}`;
  el.lblTurno.textContent = bat.turnoAtual || 0;

  el.btnDeclararWin.classList.toggle('hidden', !emCombate);
  el.btnFimCombate.classList.toggle('hidden', !emCombate);
  el.btnProxTurno.disabled = !emCombate;
  el.btnExecutarFila.disabled = !emCombate;

  if (emCombate) {
    const vezObj = bat.jogadorVez === 1 ? bat.p1 : bat.p2;
    el.bannerVez.textContent = `TURNO ${bat.turnoAtual} — VEZ DE ${String(vezObj?.nome || '').toUpperCase()} (Essências: ${vezObj?.essencias ?? 0})`;
  } else if (bat.fase === 'finalizado') {
    el.bannerVez.textContent = `COMBATE FINALIZADO — VITÓRIA DE ${String(bat.vencedorNome || '').toUpperCase()}`;
  } else {
    el.bannerVez.textContent = 'COMBATE ENCERRADO — Clique em "Selecionar Jogadores" para criar uma nova luta.';
  }

  if (emCombate && bat.ataquePendente && bat.ataquePendenteAlvo) {
    const alvo = bat.ataquePendenteAlvo === bat.p1?.uid ? bat.p1 : bat.p2;
    const props = (bat.ataquePendentePropriedades || []).join(', ') || 'padrão';
    el.alertaAtaquePendente.textContent = `⚔️ Ataque pendente em ${alvo?.nome}: ${bat.ataquePendente} de poder (${props}) — Pode responder com Defesa ou Clash!`;
    el.alertaAtaquePendente.classList.remove('hidden');
  } else {
    el.alertaAtaquePendente.classList.add('hidden');
  }

  renderFighterPanel(el.cardP1, bat.p1, 1);
  renderFighterPanel(el.cardP2, bat.p2, 2);
  renderBattleLog();
  renderSkillsDeck();
}

function iniciarRelogioTurno() {
  if (state.timerInterval) clearInterval(state.timerInterval);
  state.timerInterval = setInterval(async () => {
    const bat = state.arena;
    if (!bat || bat.fase !== 'em_combate' || !bat.turnoExpiraEm) {
      el.lblTimer.textContent = '--:--';
      return;
    }
    const restanteMs = bat.turnoExpiraEm - Date.now();
    if (restanteMs <= 0) {
      el.lblTimer.textContent = '00:00';
      if (!state.processandoTimeout) {
        state.processandoTimeout = true;
        const perdedor = bat.jogadorVez === 1 ? bat.p1 : bat.p2;
        const vencedor = bat.jogadorVez === 1 ? bat.p2 : bat.p1;
        await finalizarComVitoria(clonarArena(bat), vencedor, perdedor, `⏰ TEMPO ESGOTADO! ${perdedor.nome} excedeu os 30 minutos do turno.`);
        state.processandoTimeout = false;
      }
      return;
    }
    const min = Math.floor(restanteMs / 60000);
    const seg = Math.floor((restanteMs % 60000) / 1000);
    el.lblTimer.textContent = `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
  }, 1000);
}

/* ───────── EVENTOS & BOOTSTRAP ───────── */
el.selectAtuando.addEventListener('change', () => {
  state.actingUid = el.selectAtuando.value;
  renderSkillsDeck();
});

el.btnNovaLuta.addEventListener('click', () => abrirMenuJogadores(true));
el.btnFecharMenu.addEventListener('click', fecharMenuJogadores);
el.btnCancelarMenu.addEventListener('click', fecharMenuJogadores);
el.btnComecarLuta.addEventListener('click', iniciarNovaLutaNoFirebase);

el.inputBuscaJogador.addEventListener('input', e => {
  state.filtroJogador = e.target.value;
  renderMenuJogadores();
});

el.btnCopiarLink.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    showToast('Link da luta copiado! Envie para o outro jogador.', 'success');
  } catch {
    showToast('Copie o link diretamente na barra do navegador.', 'info');
  }
});

el.btnProxTurno.addEventListener('click', passarTurno);
el.btnLimparFila.addEventListener('click', () => { state.comboQueue = []; renderComboQueue(); });
el.btnExecutarFila.addEventListener('click', () => executarComboLista([...state.comboQueue], el.chkComboProx.checked));

el.btnDeclararWin.addEventListener('click', async () => {
  if (!state.arena || state.arena.fase !== 'em_combate') return;
  const bat = clonarArena(state.arena);
  const vencedor = (state.actingUid && state.actingUid === bat.p2?.uid)
    ? bat.p2
    : (state.actingUid && state.actingUid === bat.p1?.uid ? bat.p1 : bat[`p${bat.jogadorVez}`]);
  const perdedor = vencedor === bat.p1 ? bat.p2 : bat.p1;
  await finalizarComVitoria(bat, vencedor, perdedor);
});

el.btnFimCombate.addEventListener('click', encerrarLuta);

el.skillTabs.addEventListener('click', e => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  el.skillTabs.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  state.categoriaAtiva = btn.dataset.cat;
  renderSkillsDeck();
});

el.inputBuscaSkill.addEventListener('input', e => {
  state.buscaSkill = e.target.value;
  renderSkillsDeck();
});

async function bootstrap() {
  onAuthStateChanged(auth, user => {
    state.authUid = user ? user.uid : null;
    if (state.arena) {
      atualizarSelectAtuando();
      renderSkillsDeck();
    }
  });

  const [playersSnap, habSnap, efSnap] = await Promise.all([
    get(ref(db, 'players')),
    get(ref(db, 'habilidades')),
    get(ref(db, 'efeitos'))
  ]);

  state.players = playersSnap.val() || {};
  state.habilidades = habSnap.val() || {};
  state.efeitos = efSnap.val() || {};

  const lutaParam = new URLSearchParams(window.location.search).get('luta');
  if (lutaParam) {
    fecharMenuJogadores();
    conectarLuta(lutaParam);
  } else {
    renderArenaGeral();
    abrirMenuJogadores(false);
  }

  iniciarRelogioTurno();
}

bootstrap().catch(err => {
  console.error('Erro ao inicializar combate:', err);
  showToast('Erro ao conectar no Firebase. Verifique o FIREBASE_CONFIG.', 'error');
});
