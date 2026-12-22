const axios = require('axios');
const { FIREBASE_URL, obterJidEfetivo } = require('../index');
const { obterArenaAtiva, buscarUidPlayer, limparId, salvarArenaAtiva, handleCombatesCommands, calcularEssencias } = require('./combates');
const {
    obterEfeitosSkill,
    obterDuracaoSkillMaestria,
    obterMaiorDuracaoEfeitosSkill,
    aplicarEFormatarEfeitosSkill,
    reverterDegradacoesAtaque,
    recalcularDegradacoesNaDefesa
} = require('./combo_efeitos');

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
    const ehAtk = acao.tipo === 'atk';
    const ehDef = acao.tipo === 'def';
    const ehClash = acao.tipo === 'clash';
    const ehEquip = acao.tipo === 'equip';
    const ehSup = acao.tipo === 'sup';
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

    // ─────────────────────────────────────────────
    // PROCESSAMENTO DE EQUIPAMENTO (!equip)
    // ─────────────────────────────────────────────
    if (ehEquip) {
        if (categoriaSkill !== 'equipamento') {
            errosAcao.push(`❌ A habilidade "*${skill.nome}*" não é da categoria *Equipamento*!`);
        }

        const listaEquip = garantirListaEquipamentos(jogadorArena);
        if (!jogadorArena.equipamentosDesequipadosTurno || typeof jogadorArena.equipamentosDesequipadosTurno !== 'object') {
            jogadorArena.equipamentosDesequipadosTurno = {};
        }

        const chaveEquip = String(skillId || normalizar(skill.nome)).replace(/[.#$\[\]\/]/g, '_');
        const idxEquipado = listaEquip.findIndex(
            eq => eq && (eq.id === skillId || normalizar(eq.nome) === normalizar(skill.nome))
        );

        if (idxEquipado !== -1) {
            const equipAtual = listaEquip[idxEquipado];
            if (Number(equipAtual.turnoEquipado) === turnoAtual) {
                errosAcao.push(`⚠️ Você não pode desequipar *${skill.nome}* no mesmo turno em que o equipou!`);
            }

            if (errosAcao.length > 0) {
                return { ok: false, erro: errosAcao.join('\n'), erros: errosAcao };
            }

            listaEquip.splice(idxEquipado, 1);
            jogadorArena.equipamentosDesequipadosTurno[chaveEquip] = turnoAtual;

            return {
                ok: true,
                tipo: acao.tipo,
                skill,
                legenda: `*${skillNomeFormatado}*\n\nDesequipado.`,
                checarDerrota: false
            };
        }

        if (Number(jogadorArena.equipamentosDesequipadosTurno[chaveEquip]) === turnoAtual) {
            errosAcao.push(`⚠️ Você não pode equipar *${skill.nome}* novamente no mesmo turno em que o desequipou!`);
        }

        const modoEquip = normalizar(skill.modo);
        const tipoEquip = normalizar(skill.tipo);
        const atkBase = obterAtributoEquipamento(skill, 'atk');
        const defBase = obterAtributoEquipamento(skill, 'def');
        const stmEquip = obterAtributoEquipamento(skill, 'stm');
        const descricao = String(skill.description || skill.descricao || '').trim();

        if (categoriaSkill === 'equipamento' && !['ofensivo', 'defensivo', 'suporte'].includes(modoEquip)) {
            errosAcao.push(`❌ O equipamento "*${skill.nome}*" possui um modo inválido ou não configurado.`);
        }

        if (errosAcao.length > 0) {
            return { ok: false, erro: errosAcao.join('\n'), erros: errosAcao };
        }

        delete jogadorArena.equipamentosDesequipadosTurno[chaveEquip];
        jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmEquip);
        registrarGastoStmNoTurno(jogadorArena, skill.nome, stmEquip);

        listaEquip.push({
            id: skillId,
            nome: String(skill.nome).trim(),
            modo: modoEquip,
            tipo: tipoEquip,
            propriedade: skill.propriedade ?? null,
            atkBase,
            defBase,
            description: descricao,
            img: skill.img || '',
            turnoEquipado: turnoAtual
        });

        let legendaEquip = `*${skillNomeFormatado}*`;
        if (descricao) {
            legendaEquip += `\n\n${descricao}`;
        }
        if (modoEquip === 'ofensivo') {
            legendaEquip += `\n\n> Atk: ${atkBase} + ${forAtual} (For) = ${atkBase + forAtual}`;
        }

        return { ok: true, tipo: acao.tipo, skill, legenda: legendaEquip, checarDerrota: true };
    }

    // ─────────────────────────────────────────────
    // PROCESSAMENTO DE SUPORTE / SUPLEMENTAR (!sup)
    // ─────────────────────────────────────────────
    if (ehSup) {
        if (categoriaSkill !== 'suporte' && categoriaSkill !== 'suplementar') {
            errosAcao.push(`❌ A habilidade "*${skill.nome}*" não é da categoria *Suporte* ou *Suplementar*!`);
        }

        const essenciaNecessariaSup = obterCustoEssencia(skillRank);
        if (jogadorArena.essencias === undefined) {
            jogadorArena.essencias = calcularEssencias(arenaAtiva.turnoAtual);
        }

        if (jogadorArena.essencias < essenciaNecessariaSup) {
            errosAcao.push(`⚡ Essências insuficientes! A habilidade *${skill.nome}* custa *${essenciaNecessariaSup}* essência(s), mas você possui apenas *${jogadorArena.essencias}* neste turno.`);
        }

        const nomeChaveCdSup = String(skill.nome).trim();
        const cdAtualSup = Number(jogadorArena.cooldowns[nomeChaveCdSup] || 0);
        if (cdAtualSup > 0) {
            errosAcao.push(`⏳ A habilidade *${skill.nome}* está em cooldown por mais ${cdAtualSup} turno(s)!`);
        }

        if (errosAcao.length > 0) {
            return { ok: false, erro: errosAcao.join('\n'), erros: errosAcao };
        }

        const stmConsumoSup = Number(obterAtributoBaseSkill(skill, 'stm', levelSkillJogador)) || 2;
        jogadorArena.essencias -= essenciaNecessariaSup;
        jogadorArena.cooldowns[nomeChaveCdSup] = cooldownBaseSkill + 1;
        jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumoSup);
        registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumoSup);

        const descricaoSup = String(skill.description || skill.descricao || '').trim();
        const duracaoSkill = obterDuracaoSkillMaestria(skill, levelSkillJogador);
        const duracaoEfeito = obterMaiorDuracaoEfeitosSkill(skill, bancoEfeitos, levelSkillJogador, duracaoSkill);
        const duracaoAtivaSup = duracaoSkill >= 1 ? duracaoSkill : duracaoEfeito;

        let legendaSup = `*${skillNomeFormatado}*`;
        if (descricaoSup) {
            legendaSup += `\n\n${descricaoSup}`;
        }

        if (duracaoAtivaSup >= 1) {
            const listaSup = garantirListaSuportes(jogadorArena);
            const idxExistente = listaSup.findIndex(
                s => s && (s.id === skillId || normalizar(s.nome) === normalizar(skill.nome))
            );
            const registroSup = {
                id: skillId,
                nome: String(skill.nome).trim(),
                img: skill.img || '',
                duracao: duracaoAtivaSup,
                turnoAtivado: turnoAtual
            };
            if (idxExistente !== -1) {
                listaSup[idxExistente] = registroSup;
            } else {
                listaSup.push(registroSup);
            }
        }

        const alvoEfeitosSup = categoriaSkill === 'suporte' ? jogadorArena : oponenteArena;
        const blocoEfeitosSup = aplicarEFormatarEfeitosSkill(
            skill,
            bancoEfeitos,
            alvoEfeitosSup,
            turnoAtual,
            categoriaSkill === 'suplementar',
            0,
            null,
            levelSkillJogador,
            duracaoSkill
        );

        if (blocoEfeitosSup) {
            legendaSup += `\n\n${blocoEfeitosSup}`;
        } else if (duracaoSkill >= 1) {
            legendaSup += `\n\n> Turno 1/${duracaoSkill}`;
        }

        return { ok: true, tipo: acao.tipo, skill, legenda: legendaSup, checarDerrota: true };
    }

    if (ehAtk && categoriaSkill !== 'ofensivo') {
        errosAcao.push(`❌ A habilidade "*${skill.nome}*" não é do tipo *Ofensivo*!`);
    }

    if (ehDef && categoriaSkill !== 'defensivo') {
        errosAcao.push(`❌ A habilidade "*${skill.nome}*" não é do tipo *Defensivo*!`);
    }

    if (ehClash && categoriaSkill !== 'ofensivo') {
        errosAcao.push(`❌ O *!clash* exige obrigatoriamente uma habilidade do tipo *Ofensivo* ("*${skill.nome}*" não é ofensiva)!`);
    }

    const essenciaNecessaria = obterCustoEssencia(skillRank);
    if (jogadorArena.essencias === undefined) {
        jogadorArena.essencias = calcularEssencias(arenaAtiva.turnoAtual);
    }

    if (jogadorArena.essencias < essenciaNecessaria) {
        errosAcao.push(`⚡ Essências insuficientes! A habilidade *${skill.nome}* custa *${essenciaNecessaria}* essência(s), mas você possui apenas *${jogadorArena.essencias}* neste turno.`);
    }

    // ─────────────────────────────────────────────
    // RESTRIÇÕES DE AÇÕES POR TURNO
    // ─────────────────────────────────────────────
    if (!arenaAtiva.acoesTurno || arenaAtiva.turnoAtual !== arenaAtiva.ultimoTurnoRegistrado) {
        arenaAtiva.acoesTurno = { p1: { atk: false, def: false, clash: false }, p2: { atk: false, def: false, clash: false } };
        arenaAtiva.ultimoTurnoRegistrado = arenaAtiva.turnoAtual;
    }

    const chaveTurnoJogador = numVez === 1 ? 'p1' : 'p2';

    if (ehAtk && arenaAtiva.acoesTurno[chaveTurnoJogador].atk) {
        errosAcao.push(`⚠️ Você já utilizou um *Ataque* neste turno!`);
    }

    if (ehDef && arenaAtiva.acoesTurno[chaveTurnoJogador].def) {
        errosAcao.push(`⚠️ Você já utilizou uma *Defesa* neste turno!`);
    }

    if (ehClash && arenaAtiva.acoesTurno[chaveTurnoJogador].def) {
        errosAcao.push(`⚠️ Não é permitido usar Defesa e Clash no mesmo turno!`);
    }

    if (ehDef && arenaAtiva.acoesTurno[chaveTurnoJogador].clash) {
        errosAcao.push(`⚠️ Não é permitido usar Defesa e Clash no mesmo turno!`);
    }

    if (ehClash && arenaAtiva.acoesTurno[chaveTurnoJogador].clash) {
        errosAcao.push(`⚠️ Você já utilizou um *Clash* neste turno!`);
    }

    const temAtaqueRecebido = (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid);

    if ((ehDef || ehClash) && !temAtaqueRecebido) {
        const acaoNome = ehDef ? 'Defesa' : 'Clash';
        errosAcao.push(`⚠️ Você não recebeu nenhum ataque para poder usar o *!${acaoNome.toLowerCase()}*! Não é permitido prepará-lo antecipadamente.`);
    }

    // Validação de Equipamento Empunhado (para skills Ofensivas/Clash e Defensivas)
    const atributoEquip = ehDef ? 'def' : 'atk';
    const equipRes = resolverEquipamentoSkill(skill, jogadorArena, atributoEquip);
    if (!equipRes.valido) {
        errosAcao.push(formatarErroEquipamento(skill.nome, equipRes.requisitos));
    }

    const propsEfetivasSkill = obterPropriedadesEfetivasSkill(skill, equipRes, bancoHabilidades);

    if (ehClash) {
        const propsAtaque = Array.isArray(arenaAtiva.ataquePendentePropriedades) ? arenaAtiva.ataquePendentePropriedades : [];
        const temPropriedadeIgual = propsEfetivasSkill.some(p => propsAtaque.includes(p));

        if (propsAtaque.length > 0 && !temPropriedadeIgual) {
            errosAcao.push(`⚠️ A habilidade *${skill.nome}* não possui nenhuma propriedade em comum com o ataque recebido para realizar o *!clash*!`);
        }
    }

    const stmConsumo = Number(obterAtributoBaseSkill(skill, 'stm', levelSkillJogador)) || 2;
    const nomeChaveCd = String(skill.nome).trim();
    const cdAtualSkill = Number(jogadorArena.cooldowns[nomeChaveCd] || 0);

    if (cdAtualSkill > 0) {
        errosAcao.push(`⏳ A habilidade *${skill.nome}* está em cooldown por mais ${cdAtualSkill} turno(s)!`);
    }

    const cdAtualClash = Number(jogadorArena.cooldowns['Counter-Clash'] || 0);
    if (ehClash && cdAtualClash > 0) {
        errosAcao.push(`⏳ A ação de *Clash* está em cooldown por mais ${cdAtualClash} turno(s)!`);
    }

    if (errosAcao.length > 0) {
        return { ok: false, erro: errosAcao.join('\n'), erros: errosAcao };
    }

    jogadorArena.essencias -= essenciaNecessaria;

    const percSkill = obterPercentualResPorPropriedades(propsEfetivasSkill);
    const percLabel = Math.round(percSkill * 100);

    // ─────────────────────────────────────────────
    // PROCESSAMENTO DE ATAQUE (!atk)
    // ─────────────────────────────────────────────
    if (ehAtk) {
        const atkSkill = obterAtributoBaseSkill(skill, 'atk', levelSkillJogador);
        const ataqueTotal = atkSkill + equipRes.soma + forAtual;
        const partesAtk = [atkSkill, ...equipRes.valores, `${forAtual} (For)`];

        const dexAtual = Number(jogadorArena.dex) || 0;
        const agiAlvo = Number(oponenteArena.agi) || 0;
        const acertoBase = Math.max(0, Number(ATRIBUTOS_RANK[skillRank]?.precisao) || 0);
        const diffAcerto = dexAtual - agiAlvo;
        const acertoTotal = Math.min(100, Math.max(0, acertoBase + diffAcerto));
        const sinalAcerto = diffAcerto < 0 ? '-' : '+';
        const textoAcerto = `${acertoBase} ${sinalAcerto} ${Math.abs(diffAcerto)} = ${acertoTotal}%`;

        const sorte = Math.floor(Math.random() * 100) + 1;
        const acertou = sorte === 1 ? false : (sorte === 100 ? true : sorte > (100 - acertoTotal));

        arenaAtiva.acoesTurno[chaveTurnoJogador].atk = true;
        jogadorArena.cooldowns[nomeChaveCd] = cooldownBaseSkill + 1;
        jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
        registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumo);

        if (!acertou) {
            const legendaErroAtk = `*${skillNomeFormatado}*\n\n` +
                                   `> Atk: ${partesAtk.join(' + ')} = ${ataqueTotal}\n` +
                                   `> Acerto: ${textoAcerto}\n\n` +
                                   `O ataque errou o adversário e não causou dano.\n\n` +
                                   `> Sorte: ${sorte}`;

            return { ok: true, tipo: acao.tipo, skill, legenda: legendaErroAtk, checarDerrota: false };
        }

        const ehCritico = sorte >= 96;
        const percAtk = ehCritico ? Number((percSkill + 0.05).toFixed(2)) : percSkill;
        const percAtkLabel = Math.round(percAtk * 100);

        if (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === oponenteArena.uid) {
            const atkAntigo = arenaAtiva.ataquePendente;
            const percAntigo = Number(arenaAtiva.ataquePendentePerc) || 0.10;
            const resAntigaOp = Number(oponenteArena.res);
            const hpAntigoOp = Number(oponenteArena.hp);

            let danoHpAntigo = 0;
            if (atkAntigo > resAntigaOp) {
                danoHpAntigo = atkAntigo - resAntigaOp;
            }
            const reducaoResAntiga = Math.floor(atkAntigo * percAntigo);
            oponenteArena.res = Math.max(0, resAntigaOp - reducaoResAntiga);
            oponenteArena.hp = Math.max(0, hpAntigoOp - danoHpAntigo);
        }

        arenaAtiva.ataquePendente = ataqueTotal;
        arenaAtiva.ataquePendenteAlvo = oponenteArena.uid;
        arenaAtiva.ataquePendentePropriedades = propsEfetivasSkill;
        arenaAtiva.ataquePendentePerc = percAtk;
        delete arenaAtiva.ataquePendenteDegradacoes;

        const resAtualOp = Number(oponenteArena.res);
        const hpAtualOp = Number(oponenteArena.hp);

        const reducaoRes = Math.floor(ataqueTotal * percAtk);
        const resRestante = Math.max(0, resAtualOp - reducaoRes);

        let danoHp = 0;
        let passouRes = false;
        if (ataqueTotal > resAtualOp) {
            passouRes = true;
            danoHp = ataqueTotal - resAtualOp;
        }
        const hpRestante = Math.max(0, hpAtualOp - danoHp);

        oponenteArena.res = resRestante;
        oponenteArena.hp = hpRestante;

        const textoResumoSimulado = passouRes
            ? `O ataque superou a Res do adversário e atingiu o HP.`
            : `O ataque não superou a Res do adversário e não atingiu o HP.`;

        const textoSorte = ehCritico ? `${sorte} 💥` : `${sorte}`;
        const linhaResAtk = reducaoRes === 0
            ? `> Res: Intacto`
            : `> Res: ${resAtualOp} - ${reducaoRes} (${percAtkLabel}%) = ${resRestante}`;
        const linhaHpAtk = danoHp === 0
            ? `> HP: Intacto`
            : `> HP: ${hpAtualOp} - ${danoHp} = ${hpRestante}`;

        let legendaAtk = `*${skillNomeFormatado}*\n\n` +
                         `> Atk: ${partesAtk.join(' + ')} = ${ataqueTotal}\n` +
                         `> Acerto: ${textoAcerto}\n\n` +
                         `${textoResumoSimulado}\n\n` +
                         `> Sorte: ${textoSorte}\n` +
                         `${linhaResAtk}\n` +
                         `${linhaHpAtk}`;

        const degradacoesAplicadas = [];
        const blocoEfeitosAtk = aplicarEFormatarEfeitosSkill(skill, bancoEfeitos, oponenteArena, turnoAtual, true, ataqueTotal, degradacoesAplicadas, levelSkillJogador);
        if (degradacoesAplicadas.length) {
            arenaAtiva.ataquePendenteDegradacoes = degradacoesAplicadas;
        }
        if (blocoEfeitosAtk) {
            legendaAtk += `\n\n${blocoEfeitosAtk}`;
        }

        return { ok: true, tipo: acao.tipo, skill, legenda: legendaAtk, checarDerrota: false };
    }

    // ─────────────────────────────────────────────
    // PROCESSAMENTO DE DEFESA (!def)
    // ─────────────────────────────────────────────
    if (ehDef) {
        const defSkill = obterAtributoBaseSkill(skill, 'def', levelSkillJogador);
        const metadeFor = Math.floor(forAtual * 0.5);
        const defTotal = defSkill + equipRes.soma + metadeFor;

        let ataqueRecebido = 0;
        let percAtaqueRecebido = percSkill;
        let degradacoesRecebidas = [];
        if (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid) {
            ataqueRecebido = arenaAtiva.ataquePendente;
            percAtaqueRecebido = Number(arenaAtiva.ataquePendentePerc) || percSkill;
            degradacoesRecebidas = Array.isArray(arenaAtiva.ataquePendenteDegradacoes) ? arenaAtiva.ataquePendenteDegradacoes : [];
            delete arenaAtiva.ataquePendente;
            delete arenaAtiva.ataquePendenteAlvo;
            delete arenaAtiva.ataquePendentePropriedades;
            delete arenaAtiva.ataquePendentePerc;
            delete arenaAtiva.ataquePendenteDegradacoes;
        }

        if (degradacoesRecebidas.length) {
            reverterDegradacoesAtaque(jogadorArena, degradacoesRecebidas);
        }

        const percDefLabel = Math.round(percAtaqueRecebido * 100);

        let resAtual = Number(jogadorArena.res);
        if (ataqueRecebido > 0) {
            const reducaoAntigaSimulada = Math.floor(ataqueRecebido * percAtaqueRecebido);
            resAtual = Math.min(100, resAtual + reducaoAntigaSimulada);
            let danoHpAnterior = 0;
            if (ataqueRecebido > resAtual) {
                danoHpAnterior = ataqueRecebido - resAtual;
            }
            jogadorArena.hp = Math.min(100, Number(jogadorArena.hp) + danoHpAnterior);
        }

        const hpAtual = Number(jogadorArena.hp);
        let danoHp = 0;
        let reducaoRes = 0;
        let resRestante = resAtual;
        let hpRestante = hpAtual;
        let danoRestante = 0;
        let textoResumoDef = `A defesa bloqueou totalmente o ataque!`;

        if (ataqueRecebido > 0) {
            if (ataqueRecebido > defTotal) {
                danoRestante = ataqueRecebido - defTotal;
                reducaoRes = Math.floor(danoRestante * percAtaqueRecebido);
                resRestante = Math.max(0, resAtual - reducaoRes);

                if (danoRestante > resAtual) {
                    danoHp = danoRestante - resAtual;
                    hpRestante = Math.max(0, hpAtual - danoHp);
                }

                jogadorArena.res = resRestante;
                jogadorArena.hp = hpRestante;

                textoResumoDef = danoHp > 0
                    ? `O ataque passou a defesa e me tirou ${danoHp} pontos de HP!`
                    : `O ataque superou a defesa, mas atingiu apenas a Resistência!`;
            } else {
                jogadorArena.res = resAtual;
                jogadorArena.hp = hpAtual;
                textoResumoDef = `Sua Defesa absorveu completamente o ataque recebido!`;
            }
        }

        arenaAtiva.acoesTurno[chaveTurnoJogador].def = true;
        jogadorArena.cooldowns[nomeChaveCd] = cooldownBaseSkill + 1;
        jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
        registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumo);

        const partesDef = [defSkill, ...equipRes.valores, `${metadeFor} (50% For)`];
        const linhaResDef = reducaoRes === 0
            ? `> Res: Intacto`
            : `> Res: ${resAtual} - ${reducaoRes} (${percDefLabel}%) = ${resRestante}`;
        const linhaHpDef = danoHp === 0
            ? `> HP: Intacto`
            : `> HP: ${hpAtual} - ${danoHp} = ${hpRestante}`;

        let legendaDef = `*${skillNomeFormatado}*\n\n` +
                         `> Def: ${partesDef.join(' + ')} = ${defTotal}\n\n` +
                         `${textoResumoDef}\n\n` +
                         `${linhaResDef}\n` +
                         `${linhaHpDef}`;

        if (degradacoesRecebidas.length) {
            const blocoDegDef = recalcularDegradacoesNaDefesa(jogadorArena, degradacoesRecebidas, danoRestante);
            if (blocoDegDef) {
                legendaDef += `\n\n${blocoDegDef}`;
            }
        }

        return { ok: true, tipo: acao.tipo, skill, legenda: legendaDef, checarDerrota: true };
    }

    // ─────────────────────────────────────────────
    // PROCESSAMENTO DE COUNTER CLASH (!clash)
    // ─────────────────────────────────────────────
    if (ehClash) {
        const atkSkill = obterAtributoBaseSkill(skill, 'atk', levelSkillJogador);
        const clashTotal = atkSkill + equipRes.soma + forAtual;

        let ataqueRecebido = 0;
        let percAtaqueRecebido = percSkill;
        if (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid) {
            ataqueRecebido = arenaAtiva.ataquePendente;
            percAtaqueRecebido = Number(arenaAtiva.ataquePendentePerc) || percSkill;
            delete arenaAtiva.ataquePendente;
            delete arenaAtiva.ataquePendenteAlvo;
            delete arenaAtiva.ataquePendentePropriedades;
            delete arenaAtiva.ataquePendentePerc;
            delete arenaAtiva.ataquePendenteDegradacoes;
        }

        const percClashLabel = Math.round(percAtaqueRecebido * 100);

        let resAtual = Number(jogadorArena.res);
        if (ataqueRecebido > 0) {
            const reducaoAntigaSimulada = Math.floor(ataqueRecebido * percAtaqueRecebido);
            resAtual = Math.min(100, resAtual + reducaoAntigaSimulada);
            let danoHpAnterior = 0;
            if (ataqueRecebido > resAtual) {
                danoHpAnterior = ataqueRecebido - resAtual;
            }
            jogadorArena.hp = Math.min(100, Number(jogadorArena.hp) + danoHpAnterior);
        }

        const hpAtual = Number(jogadorArena.hp);
        let danoHp = 0;
        let reducaoRes = 0;
        let resRestante = resAtual;
        let hpRestante = hpAtual;
        let textoResumoClash = `Você utilizou uma skill ofensiva para chocar diretamente com o ataque rival!`;

        if (ataqueRecebido > 0) {
            if (clashTotal >= ataqueRecebido) {
                textoResumoClash = `Sua investida anulou completamente o ataque rival!`;
            } else {
                const diferencaDano = ataqueRecebido - clashTotal;
                reducaoRes = Math.floor(diferencaDano * percAtaqueRecebido);
                resRestante = Math.max(0, resAtual - reducaoRes);

                if (diferencaDano > resAtual) {
                    danoHp = diferencaDano - resAtual;
                    hpRestante = Math.max(0, hpAtual - danoHp);
                }

                jogadorArena.res = resRestante;
                jogadorArena.hp = hpRestante;

                textoResumoClash = danoHp > 0
                    ? `O ataque rival era mais forte, e a sobra passou causando ${danoHp} de dano ao HP!`
                    : `O ataque rival superou o seu clash, atingindo apenas sua Resistência.`;
            }
        }

        arenaAtiva.acoesTurno[chaveTurnoJogador].clash = true;
        jogadorArena.cooldowns[nomeChaveCd] = cooldownBaseSkill + 1;
        jogadorArena.cooldowns['Counter-Clash'] = 2;
        jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
        registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumo);

        const partesClash = [atkSkill, ...equipRes.valores, `${forAtual} (For)`];
        const linhaResClash = reducaoRes === 0
            ? `> Res: Intacto`
            : `> Res: ${resAtual} - ${reducaoRes} (${percClashLabel}%) = ${resRestante}`;
        const linhaHpClash = danoHp === 0
            ? `> HP: Intacto`
            : `> HP: ${hpAtual} - ${danoHp} = ${hpRestante}`;

        const legendaClash = `*${skillNomeFormatado}*\n\n` +
                             `> Atk: ${partesClash.join(' + ')} = ${clashTotal}\n\n` +
                             `${textoResumoClash}\n\n` +
                             `${linhaResClash}\n` +
                             `${linhaHpClash}`;

        return { ok: true, tipo: acao.tipo, skill, legenda: legendaClash, checarDerrota: true };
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
    handleComboCommands
};
