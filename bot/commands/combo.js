const axios = require('axios');
const { FIREBASE_URL, obterJidEfetivo } = require('../index');
const { obterArenaAtiva, buscarUidPlayer, limparId, salvarArenaAtiva, handleCombatesCommands, calcularEssencias } = require('./combates');
const { obterEfeitosSkill } = require('./combo_efeitos');
const { executarAtk } = require('./combo_atk');
const { executarDefClash } = require('./combo_def');
const { executarSupEquip } = require('./combo_sup');

const CLOUDINARY_HABILIDADES = 'https://res.cloudinary.com/djh45admn/image/upload/v1781908673';

let ATRIBUTOS_RANK = {};
let ATRIBUTOS_EQUIPAMENTO_RANK = {};
let MAESTRIA_VALORES = {};
let ESSENCIAS_RANK = {};
let PERCENTUAL_PROPRIEDADE = {};

function normalizarMapaPorIndice(dados) {
    const resultado = {};
    if (!dados || typeof dados !== 'object') return resultado;
    for (const [k, v] of Object.entries(dados)) {
        if (v === null || v === undefined) continue;
        resultado[k] = v;
    }
    return resultado;
}

function aplicarDadosBase(baseData) {
    if (!baseData || typeof baseData !== 'object') {
        throw new Error('Nó /base não encontrado ou vazio no Firebase.');
    }

    const ranks = normalizarMapaPorIndice(baseData.ATRIBUTOS_RANK);
    const equipRanks = normalizarMapaPorIndice(baseData.ATRIBUTOS_EQUIPAMENTO_RANK);
    const essencias = normalizarMapaPorIndice(baseData.ESSENCIAS_RANK);
    const props = {};
    const maestrias = {};

    for (const [rankKey, rankObj] of Object.entries(ranks)) {
        if (rankObj && typeof rankObj === 'object' && rankObj.maestria) {
            maestrias[rankKey] = normalizarMapaPorIndice(rankObj.maestria);
        }
    }

    if (baseData.PERCENTUAL_PROPRIEDADE && typeof baseData.PERCENTUAL_PROPRIEDADE === 'object') {
        for (const [k, v] of Object.entries(baseData.PERCENTUAL_PROPRIEDADE)) {
            const num = Number(v);
            if (Number.isFinite(num)) {
                props[normalizar(k)] = num;
            }
        }
    }

    ATRIBUTOS_RANK = ranks;
    ATRIBUTOS_EQUIPAMENTO_RANK = equipRanks;
    MAESTRIA_VALORES = maestrias;
    ESSENCIAS_RANK = essencias;
    PERCENTUAL_PROPRIEDADE = props;
}

function obterCustoEssencia(rank) {
    const r = Number(rank) || 1;
    return Number(ESSENCIAS_RANK[r]) || r;
}

function normalizar(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function obterPropriedadesSkill(skill) {
    const prop = skill?.propriedade;
    if (!prop) return [];
    let valores = [];
    if (Array.isArray(prop)) {
        valores = prop;
    } else if (typeof prop === 'object') {
        valores = Object.values(prop);
    } else if (typeof prop === 'string') {
        valores = [prop];
    }
    return valores.map(v => normalizar(v)).filter(Boolean);
}

function obterPercentualResPorPropriedades(props) {
    if (!props || !props.length) return 0.10;
    let maior = null;
    for (const p of props) {
        if (PERCENTUAL_PROPRIEDADE[p] !== undefined) {
            if (maior === null || PERCENTUAL_PROPRIEDADE[p] > maior) {
                maior = PERCENTUAL_PROPRIEDADE[p];
            }
        }
    }
    return maior !== null ? maior : 0.10;
}

function obterPropriedadesEfetivasSkill(skill, equipRes, bancoHabilidades) {
    const propsSkill = obterPropriedadesSkill(skill);
    if (!propsSkill.includes('equipamento')) {
        return propsSkill;
    }

    const selecionados = Array.isArray(equipRes?.selecionados) ? equipRes.selecionados : [];
    const propsFinais = [];

    for (const p of propsSkill) {
        if (p === 'equipamento') {
            for (const eq of selecionados) {
                let propsEq = obterPropriedadesSkill(eq);
                if (!propsEq.length && bancoHabilidades && eq?.nome) {
                    const encontrado = buscarHabilidadePorNome(bancoHabilidades, eq.nome);
                    if (encontrado?.skill) {
                        propsEq = obterPropriedadesSkill(encontrado.skill);
                    }
                }
                for (const pe of propsEq) {
                    if (!propsFinais.includes(pe)) propsFinais.push(pe);
                }
            }
        } else if (!propsFinais.includes(p)) {
            propsFinais.push(p);
        }
    }

    return propsFinais;
}

function entradasObjeto(obj) {
    if (!obj || typeof obj !== 'object') return [];
    return Object.entries(obj).filter(([, v]) => v && typeof v === 'object');
}

function buscarHabilidadePorNome(banco, nomeBusca) {
    const termo = normalizar(nomeBusca);
    let encontrada = null;
    for (const [, subs] of entradasObjeto(banco)) {
        for (const [, skills] of entradasObjeto(subs)) {
            for (const [id, skill] of entradasObjeto(skills)) {
                if (skill.nome && normalizar(skill.nome) === termo) {
                    return { skill, id };
                }
                if (skill.nome && normalizar(skill.nome).includes(termo) && !encontrada) {
                    encontrada = { skill, id };
                }
            }
        }
    }
    return encontrada;
}

function obterEntradaSkillJogador(jogadorInfo, idSkill, nomeSkill) {
    const skillsObj = jogadorInfo?.skills || jogadorInfo?.player?.skills;
    if (!skillsObj || typeof skillsObj !== 'object') return null;
    if (idSkill && Object.prototype.hasOwnProperty.call(skillsObj, idSkill) && skillsObj[idSkill]) {
        return skillsObj[idSkill];
    }
    const alvo = normalizar(nomeSkill);
    const encontrada = Object.entries(skillsObj).find(([chave, valor]) => {
        if (!valor) return false;
        if (normalizar(chave) === alvo) return true;
        if (typeof valor === 'string' && normalizar(valor) === alvo) return true;
        if (typeof valor === 'object' && valor.nome && normalizar(valor.nome) === alvo) return true;
        return false;
    });
    return encontrada ? encontrada[1] : null;
}

function jogadorPossuiSkill(jogadorInfo, idSkill, nomeSkill) {
    return Boolean(obterEntradaSkillJogador(jogadorInfo, idSkill, nomeSkill));
}

function obterLevelSkillJogador(jogadorInfo, idSkill, nomeSkill) {
    const entrada = obterEntradaSkillJogador(jogadorInfo, idSkill, nomeSkill);
    const rawLevel = typeof entrada === 'object' && entrada !== null ? entrada.level : 1;
    const numLevel = Number(rawLevel);
    if (!Number.isFinite(numLevel) || numLevel < 1) return 1;
    if (numLevel > 3) return 3;
    return Math.floor(numLevel);
}

function obterAtributoBaseSkill(skill, tipo = 'atk', levelSkill = 1) {
    const rank = Number(skill.rank) || 1;
    const rankValido = MAESTRIA_VALORES[rank] ? rank : 1;
    const levelValido = Math.min(3, Math.max(1, Number(levelSkill) || 1));
    if (tipo === 'atk' || tipo === 'def') {
        const tabelaRank = MAESTRIA_VALORES[rankValido] || {};
        return Number(tabelaRank[levelValido]) || 0;
    }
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
    if (attrs[tipo] !== undefined && attrs[tipo] !== null && attrs[tipo] !== '') {
        return Number(attrs[tipo]) || 0;
    }
    return Number(baseRank[tipo]) || 0;
}

function obterAtributoEquipamento(skill, tipo = 'atk') {
    const rank = Number(skill?.rank) || 1;
    const rankValido = ATRIBUTOS_EQUIPAMENTO_RANK[rank] ? rank : 1;
    const baseRank = ATRIBUTOS_EQUIPAMENTO_RANK[rankValido] || {};
    const attrs = skill?.atributos || {};
    const valAttr = Number(attrs[tipo]);

    if (Number.isFinite(valAttr) && valAttr > 0) {
        return valAttr;
    }
    return Number(baseRank[tipo]) || 0;
}

function obterUrlImagemHabilidade(skill) {
    const img = String(skill?.img || '').trim();
    if (!img) return null;
    if (/^https?:\/\//i.test(img)) return img;
    return `${CLOUDINARY_HABILIDADES}/${img}${/\.[a-z0-9]{3,4}$/i.test(img) ? '' : '.jpg'}`;
}

async function baixarImagemHabilidade(skill) {
    const url = obterUrlImagemHabilidade(skill);
    if (!url) return null;
    try {
        const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000 });
        return Buffer.from(res.data);
    } catch (e) {
        console.error(`[combo] Erro ao baixar imagem da habilidade "${skill.nome}":`, e.message);
        return null;
    }
}

function buscarJogadorPorSender(playersData, senderId) {
    if (!playersData || !senderId) return null;
    const senderLimpo = limparId(senderId);
    const uid = Object.keys(playersData).find(u => {
        const p = playersData[u];
        if (!p) return false;
        return (
            u === senderId ||
            u === senderLimpo ||
            limparId(p.number?.LID) === senderLimpo ||
            limparId(p.number?.n) === senderLimpo
        );
    });
    return uid ? { uid, ...playersData[uid] } : null;
}

function registrarGastoStmNoTurno(jogadorArena, nomeSkill, gastoStm) {
    if (!jogadorArena) return;
    if (!Array.isArray(jogadorArena.gastosStmTurno)) {
        jogadorArena.gastosStmTurno = jogadorArena.gastosStmTurno && typeof jogadorArena.gastosStmTurno === 'object'
            ? Object.values(jogadorArena.gastosStmTurno)
            : [];
    }
    jogadorArena.gastosStmTurno.push({
        skill: String(nomeSkill || '').trim(),
        gasto: Number(gastoStm) || 0
    });
}

function garantirListaCardsCombo(jogadorArena) {
    if (!jogadorArena) return [];
    if (!Array.isArray(jogadorArena.cardsComboPendentes)) {
        jogadorArena.cardsComboPendentes = jogadorArena.cardsComboPendentes && typeof jogadorArena.cardsComboPendentes === 'object'
            ? Object.values(jogadorArena.cardsComboPendentes)
            : [];
    }
    return jogadorArena.cardsComboPendentes;
}

function garantirListaEquipamentos(jogadorArena) {
    if (!jogadorArena) return [];
    if (!Array.isArray(jogadorArena.equipamentosAtivos)) {
        jogadorArena.equipamentosAtivos = jogadorArena.equipamentosAtivos && typeof jogadorArena.equipamentosAtivos === 'object'
            ? Object.values(jogadorArena.equipamentosAtivos)
            : [];
    }
    return jogadorArena.equipamentosAtivos;
}

function garantirListaSuportes(jogadorArena) {
    if (!jogadorArena) return [];
    if (!Array.isArray(jogadorArena.suportesAtivos)) {
        jogadorArena.suportesAtivos = jogadorArena.suportesAtivos && typeof jogadorArena.suportesAtivos === 'object'
            ? Object.values(jogadorArena.suportesAtivos)
            : [];
    }
    return jogadorArena.suportesAtivos;
}

function obterRequisitosEquipamento(skill) {
    const eqNode = skill?.equipamento;
    if (!eqNode || typeof eqNode !== 'object') return [];

    const requisitos = [];
    for (const [tipoRaw, qtdRaw] of Object.entries(eqNode)) {
        const tipoNorm = normalizar(tipoRaw);
        const qtd = Number(qtdRaw);
        if (tipoNorm && Number.isFinite(qtd) && qtd > 0) {
            requisitos.push({
                tipoOriginal: String(tipoRaw).trim(),
                tipoNorm,
                quantidade: Math.floor(qtd)
            });
        }
    }
    return requisitos;
}

function resolverEquipamentoSkill(skill, jogadorArena, atributo = 'atk') {
    const requisitos = obterRequisitosEquipamento(skill);
    if (!requisitos.length) {
        return { valido: true, valores: [], soma: 0, selecionados: [] };
    }

    const equipamentosAtivos = garantirListaEquipamentos(jogadorArena);
    const obterValorEq = (eq) => {
        if (atributo === 'def') {
            return Number(eq?.defBase ?? eq?.atkBase) || 0;
        }
        return Number(eq?.atkBase) || 0;
    };

    let melhorOpcao = null;

    for (const req of requisitos) {
        const compativeis = equipamentosAtivos
            .filter(eq => eq && normalizar(eq.tipo) === req.tipoNorm)
            .sort((a, b) => obterValorEq(b) - obterValorEq(a));

        if (compativeis.length >= req.quantidade) {
            const selecionados = compativeis.slice(0, req.quantidade);
            const valores = selecionados.map(obterValorEq);
            const soma = valores.reduce((acc, val) => acc + val, 0);

            if (!melhorOpcao || soma > melhorOpcao.soma) {
                melhorOpcao = { valido: true, valores, soma, selecionados };
            }
        }
    }

    if (melhorOpcao) {
        return melhorOpcao;
    }

    return { valido: false, requisitos };
}

function formatarErroEquipamento(nomeSkill, requisitos) {
    if (requisitos.length === 1) {
        const req = requisitos[0];
        return `❌ A habilidade *${nomeSkill}* exige *${req.quantidade}x ${req.tipoOriginal}* equipado(a)!`;
    }
    const listaTexto = requisitos
        .map(r => `*${r.quantidade}x ${r.tipoOriginal}*`)
        .join(' ou ');
    return `❌ A habilidade *${nomeSkill}* exige um dos seguintes equipamentos empunhados: ${listaTexto}!`;
}

async function checarDerrotaPorStatus(sock, m, from, jogadorPerdedorObj) {
    const hp = Number(jogadorPerdedorObj.hp) ?? 100;
    const stm = Number(jogadorPerdedorObj.sta) ?? 100;
    if (hp <= 0 || stm <= 0) {
        await handleCombatesCommands(sock, m, '!win', from);
        return true;
    }
    return false;
}

function clonarArena(arena) {
    const { sock, timerApresentacao, timerTurno, ...dadosSerializaveis } = arena;
    const clone = JSON.parse(JSON.stringify(dadosSerializaveis));
    clone.sock = sock;
    clone.timerApresentacao = timerApresentacao;
    clone.timerTurno = timerTurno;
    return clone;
}

function parsearLinhaCombo(linha) {
    if (linha === '!prox') return { tipo: 'prox', prefixo: '!prox', nomeHabilidade: '' };
    const match = linha.match(/^!(atk|def|clash|equip|sup)(?:\s+([\s\S]*))?$/);
    if (!match) return null;
    return {
        tipo: match[1],
        prefixo: `!${match[1]}`,
        nomeHabilidade: (match[2] || '').trim()
    };
}

function executarAcaoNaArena(arenaAtiva, bancoHabilidades, playersData, senderId, acao, bancoEfeitos = {}) {
    const { prefixo, nomeHabilidade } = acao;

    if (!nomeHabilidade) {
        const erro = `⚠️ Uso correto: \`${prefixo} <Nome da Habilidade>\``;
        return { ok: false, erro, erros: [erro] };
    }

    const habResult = buscarHabilidadePorNome(bancoHabilidades, nomeHabilidade);
    if (!habResult) {
        const erro = `❌ Habilidade "*${nomeHabilidade}*" não encontrada!`;
        return { ok: false, erro, erros: [erro] };
    }

    const skill = habResult.skill;
    const skillId = habResult.id;
    const categoriaSkill = normalizar(skill.categoria);
    const skillRank = Number(skill.rank) || 1;
    const cooldownBaseSkill = Number(ATRIBUTOS_RANK[skillRank]?.cooldown ?? skillRank);
    const skillNomeFormatado = String(skill.nome).toUpperCase();

    const numVez = arenaAtiva.jogadorVez || 1;
    const jogadorArena = numVez === 1 ? arenaAtiva.p1 : arenaAtiva.p2;
    const oponenteArena = numVez === 1 ? arenaAtiva.p2 : arenaAtiva.p1;

    if (!jogadorArena.uid) jogadorArena.uid = buscarUidPlayer(playersData, jogadorArena.numero || jogadorArena.lid);
    if (!oponenteArena.uid) oponenteArena.uid = buscarUidPlayer(playersData, oponenteArena.numero || oponenteArena.lid);

    const jogadorInfo = playersData[jogadorArena.uid] || buscarJogadorPorSender(playersData, senderId);
    const errosAcao = [];

    if (!jogadorPossuiSkill(jogadorInfo, skillId, skill.nome)) {
        errosAcao.push(`❌ Você não possui a habilidade "*${skill.nome}*"!`);
    }

    const levelSkillJogador = obterLevelSkillJogador(jogadorInfo, skillId, skill.nome);
    const statsBase = jogadorInfo?.player?.stats || jogadorInfo?.stats || {};

    if (jogadorArena.str == null) jogadorArena.str = Number(statsBase.str) || 0;
    if (jogadorArena.agi == null) jogadorArena.agi = Number(statsBase.agi) || 0;
    if (jogadorArena.dex == null) jogadorArena.dex = Number(statsBase.dex) || 0;
    if (jogadorArena.hp == null) jogadorArena.hp = Number(statsBase.hp) || 100;
    if (jogadorArena.sta == null) jogadorArena.sta = Number(statsBase.sta ?? statsBase.stm) || 100;
    if (jogadorArena.res == null) jogadorArena.res = Number(statsBase.res) || 0;
    if (!jogadorArena.cooldowns || typeof jogadorArena.cooldowns !== 'object') jogadorArena.cooldowns = {};

    const opInfo = playersData[oponenteArena.uid] || {};
    const opStats = opInfo?.player?.stats || opInfo?.stats || {};

    if (oponenteArena.str == null) oponenteArena.str = Number(opStats.str) || 0;
    if (oponenteArena.agi == null) oponenteArena.agi = Number(opStats.agi) || 0;
    if (oponenteArena.dex == null) oponenteArena.dex = Number(opStats.dex) || 0;
    if (oponenteArena.hp == null) oponenteArena.hp = Number(opStats.hp) || 100;
    if (oponenteArena.sta == null) oponenteArena.sta = Number(opStats.sta ?? opStats.stm) || 100;
    if (oponenteArena.res == null) oponenteArena.res = Number(opStats.res) || 0;
    if (!oponenteArena.cooldowns || typeof oponenteArena.cooldowns !== 'object') oponenteArena.cooldowns = {};

    const forAtual = Number(jogadorArena.str) || 0;
    const turnoAtual = Number(arenaAtiva.turnoAtual) || 1;
    const chaveTurnoJogador = numVez === 1 ? 'p1' : 'p2';

    const helpers = {
        ATRIBUTOS_RANK,
        normalizar,
        obterCustoEssencia,
        obterAtributoBaseSkill,
        obterAtributoEquipamento,
        obterPercentualResPorPropriedades,
        obterPropriedadesEfetivasSkill,
        registrarGastoStmNoTurno,
        garantirListaEquipamentos,
        garantirListaSuportes,
        resolverEquipamentoSkill,
        formatarErroEquipamento,
        calcularEssencias
    };

    const ctx = {
        arenaAtiva,
        bancoHabilidades,
        bancoEfeitos,
        acao,
        skill,
        skillId,
        categoriaSkill,
        skillRank,
        cooldownBaseSkill,
        skillNomeFormatado,
        chaveTurnoJogador,
        jogadorArena,
        oponenteArena,
        levelSkillJogador,
        forAtual,
        turnoAtual,
        errosAcao,
        helpers
    };

    if (acao.tipo === 'equip' || acao.tipo === 'sup') {
        return executarSupEquip(ctx);
    }

    if (acao.tipo === 'atk') {
        return executarAtk(ctx);
    }

    if (acao.tipo === 'def' || acao.tipo === 'clash') {
        return executarDefClash(ctx);
    }

    return { ok: false, erro: '❌ Comando inválido.', erros: ['❌ Comando inválido.'] };
}

// ─────────────────────────────────────────────
// HANDLER PRINCIPAL DO COMBO (!atk, !def, !clash, !equip, !sup E COMBO MULTI-LINHA)
// ─────────────────────────────────────────────
async function handleComboCommands(sock, m, text, from) {
    const linhas = String(text || '')
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean);

    if (!linhas.length) return false;

    const primeiraAcao = parsearLinhaCombo(linhas[0]);
    if (!primeiraAcao || primeiraAcao.tipo === 'prox') return false;

    const ehMultiLinha = linhas.length > 1;
    const acoes = [];
    const errosAcumulados = [];
    let temProx = false;

    for (let i = 0; i < linhas.length; i++) {
        const parsed = parsearLinhaCombo(linhas[i]);
        if (!parsed) {
            errosAcumulados.push(`❌ Comando inválido na linha ${i + 1}: "${linhas[i]}"`);
            continue;
        }
        if (parsed.tipo === 'prox') {
            if (i !== linhas.length - 1) {
                errosAcumulados.push(`❌ O comando *!prox* só pode ser usado na última linha do combo.`);
            } else {
                temProx = true;
            }
            continue;
        }
        if (!parsed.nomeHabilidade) {
            errosAcumulados.push(`⚠️ Uso correto: \`${parsed.prefixo} <Nome da Habilidade>\``);
            continue;
        }
        acoes.push(parsed);
    }

    try {
        const senderId = obterJidEfetivo(m, from);
        const arenaAtiva = await obterArenaAtiva(from);

        if (!arenaAtiva || arenaAtiva.fase !== 'em_combate') {
            const msgErro = '❌ Não há combate em andamento neste grupo!';
            await sock.sendMessage(from, {
                text: ehMultiLinha ? `❌ *Combo anulado!*\n\n${msgErro}` : msgErro
            }, { quoted: m });
            return true;
        }

        const [habilidadesRes, playersRes, efeitosRes, baseRes] = await Promise.all([
            axios.get(`${FIREBASE_URL}/habilidades.json`),
            axios.get(`${FIREBASE_URL}/players.json`),
            axios.get(`${FIREBASE_URL}/efeitos.json`).catch(() => ({ data: {} })),
            axios.get(`${FIREBASE_URL}/base.json`)
        ]);

        aplicarDadosBase(baseRes.data);

        const bancoHabilidades = habilidadesRes.data || {};
        const playersData = playersRes.data || {};
        const bancoEfeitos = efeitosRes.data || {};

        const arenaClone = clonarArena(arenaAtiva);
        const resultados = [];
        let deveChecarDerrota = false;

        for (const acao of acoes) {
            const res = executarAcaoNaArena(arenaClone, bancoHabilidades, playersData, senderId, acao, bancoEfeitos);
            if (!res.ok) {
                if (Array.isArray(res.erros) && res.erros.length) {
                    errosAcumulados.push(...res.erros);
                } else if (res.erro) {
                    errosAcumulados.push(res.erro);
                }
                continue;
            }
            resultados.push(res);
            if (res.checarDerrota) deveChecarDerrota = true;
        }

        if (errosAcumulados.length > 0) {
            const textoErros = errosAcumulados.join('\n');
            await sock.sendMessage(from, {
                text: ehMultiLinha ? `❌ *Combo anulado!*\n\n${textoErros}` : textoErros
            }, { quoted: m });
            return true;
        }

        const numVez = arenaClone.jogadorVez || 1;
        const jogadorArena = numVez === 1 ? arenaClone.p1 : arenaClone.p2;
        const listaCardsPendentes = garantirListaCardsCombo(jogadorArena);

        for (const item of resultados) {
            if (!item.legenda) continue;
            listaCardsPendentes.push({
                tipo: item.tipo || '',
                nome: String(item.skill?.nome || '').trim(),
                img: String(item.skill?.img || '').trim(),
                legenda: item.legenda
            });
        }

        await salvarArenaAtiva(from, arenaClone);

        if (deveChecarDerrota) {
            const derrotado = await checarDerrotaPorStatus(sock, m, from, jogadorArena);
            if (derrotado) return true;
        }

        if (temProx) {
            await handleCombatesCommands(sock, m, '!prox', from);
        } else {
            await sock.sendMessage(from, {
                text: '✅ Ação válida e salva! Envie *!prox* quando quiser encerrar o turno e enviar o combo.'
            }, { quoted: m });
        }

        return true;
    } catch (e) {
        console.error('Erro ao executar comandos no combo.js:', e);
        await sock.sendMessage(from, { text: '❌ Ocorreu um erro ao processar o comando.' }, { quoted: m });
        return true;
    }
}

module.exports = {
    handleComboCommands,
    baixarImagemHabilidade
};
