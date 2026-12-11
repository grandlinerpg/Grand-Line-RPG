const axios = require('axios');
const { FIREBASE_URL, obterJidEfetivo } = require('../index');
const { obterArenaAtiva, buscarUidPlayer, limparId, salvarArenaAtiva, handleCombatesCommands, calcularEssencias } = require('./combates');

const CLOUDINARY_HABILIDADES = 'https://res.cloudinary.com/djh45admn/image/upload/v1781908673';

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
    1: { 1: 2,  2: 5,  3: 10 },
    2: { 1: 4,  2: 10, 3: 20 },
    3: { 1: 8,  2: 15, 3: 30 },
    4: { 1: 10, 2: 20, 3: 40 },
    5: { 1: 15, 2: 30, 3: 50 }
};

const ESSENCIAS_RANK = {
    1: 1,
    2: 2,
    3: 3,
    4: 5,
    5: 6
};

const PERCENTUAL_PROPRIEDADE = {
    cortante: 0.12,
    perfurante: 0.12,
    sobrenatural: 0.10,
    contundente: 0.10
};

function obterCustoEssencia(rank) {
    const r = Number(rank) || 1;
    return ESSENCIAS_RANK[r] || r;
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
    if (!Array.isArray(props) || !props.length) return 0.10;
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

function obterPercentualResSkill(skill) {
    return obterPercentualResPorPropriedades(obterPropriedadesSkill(skill));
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

function buscarHabilidadePorIdOuNome(banco, idBusca, nomeBusca) {
    const termoNome = normalizar(nomeBusca);
    let porNome = null;
    for (const [, subs] of entradasObjeto(banco)) {
        for (const [, skills] of entradasObjeto(subs)) {
            for (const [id, skill] of entradasObjeto(skills)) {
                if (idBusca && id === idBusca) {
                    return skill;
                }
                if (!porNome && termoNome && skill.nome && normalizar(skill.nome) === termoNome) {
                    porNome = skill;
                }
            }
        }
    }
    return porNome;
}

function obterPropriedadesEquipamento(eq, bancoHabilidades) {
    if (!eq) return [];
    const propsDiretas = obterPropriedadesSkill(eq).filter(p => p !== 'equipamento');
    if (propsDiretas.length) return propsDiretas;
    const eqSkill = buscarHabilidadePorIdOuNome(bancoHabilidades, eq.id, eq.nome);
    if (!eqSkill) return [];
    return obterPropriedadesSkill(eqSkill).filter(p => p !== 'equipamento');
}

function resolverPropriedadesEfetivasSkill(skill, equipRes, jogadorArena, bancoHabilidades) {
    const propsSkill = obterPropriedadesSkill(skill);
    if (!propsSkill.includes('equipamento')) {
        return propsSkill;
    }

    let equipamentosFonte = Array.isArray(equipRes?.selecionados) && equipRes.selecionados.length > 0
        ? equipRes.selecionados
        : [];

    if (!equipamentosFonte.length) {
        const ativos = garantirListaEquipamentos(jogadorArena);
        const ofensivos = ativos.filter(eq => eq && normalizar(eq.modo) === 'ofensivo');
        equipamentosFonte = ofensivos.length ? ofensivos : ativos;
    }

    const propsEquip = [];
    for (const eq of equipamentosFonte) {
        for (const p of obterPropriedadesEquipamento(eq, bancoHabilidades)) {
            if (!propsEquip.includes(p)) {
                propsEquip.push(p);
            }
        }
    }

    const resultado = [];
    for (const p of propsSkill) {
        if (p === 'equipamento') {
            for (const pe of propsEquip) {
                if (!resultado.includes(pe)) resultado.push(pe);
            }
        } else if (!resultado.includes(p)) {
            resultado.push(p);
        }
    }
    return resultado;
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
        const tabelaRank = MAESTRIA_VALORES[rankValido];
        return Number(tabelaRank[levelValido]) || 0;
    }
    const baseRank = ATRIBUTOS_RANK[rankValido] || {};
    const attrs = skill.atributos || {};
    if (attrs[tipo] !== undefined && attrs[tipo] !== null && attrs[tipo] !== '') {
        return Number(attrs[tipo]) || 0;
    }
    return Number(baseRank[tipo]) || 0;
}

function obterAtributoEquipamento(skill, tipo = 'atk') {
    const rank = Number(skill?.rank) || 1;
    const rankValido = ATRIBUTOS_EQUIPAMENTO_RANK[rank] ? rank : 1;
    const baseRank = ATRIBUTOS_EQUIPAMENTO_RANK[rankValido];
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

// ─────────────────────────────────────────────
// HANDLER PRINCIPAL DO COMBO (!atk, !def, !clash, !equip E !sup)
// ─────────────────────────────────────────────
async function handleComboCommands(sock, m, text, from) {
    const ehAtk = text.startsWith('!atk');
    const ehDef = text.startsWith('!def');
    const ehClash = text.startsWith('!clash');
    const ehEquip = text.startsWith('!equip');
    const ehSup = text.startsWith('!sup');

    if (!ehAtk && !ehDef && !ehClash && !ehEquip && !ehSup) return false;

    const prefixo = ehAtk ? '!atk' : (ehDef ? '!def' : (ehClash ? '!clash' : (ehEquip ? '!equip' : '!sup')));
    const nomeHabilidade = text.slice(prefixo.length).trim();

    if (!nomeHabilidade) {
        await sock.sendMessage(from, { text: `⚠️ Uso correto: \`${prefixo} <Nome da Habilidade>\`` }, { quoted: m });
        return true;
    }

    try {
        const senderId = obterJidEfetivo(m, from);
        const arenaAtiva = await obterArenaAtiva(from);

        if (!arenaAtiva || arenaAtiva.fase !== 'em_combate') {
            await sock.sendMessage(from, { text: '❌ Não há combate em andamento neste grupo!' }, { quoted: m });
            return true;
        }

        const [habilidadesRes, playersRes] = await Promise.all([
            axios.get(`${FIREBASE_URL}/habilidades.json`),
            axios.get(`${FIREBASE_URL}/players.json`)
        ]);

        const bancoHabilidades = habilidadesRes.data || {};
        const playersData = playersRes.data || {};

        const habResult = buscarHabilidadePorNome(bancoHabilidades, nomeHabilidade);
        if (!habResult) {
            await sock.sendMessage(from, { text: `❌ Habilidade "*${nomeHabilidade}*" não encontrada!` }, { quoted: m });
            return true;
        }

        const skill = habResult.skill;
        const skillId = habResult.id;
        const categoriaSkill = normalizar(skill.categoria);
        const skillRank = Number(skill.rank) || 1;
        const skillNomeFormatado = String(skill.nome).toUpperCase();

        const numVez = arenaAtiva.jogadorVez || 1;
        const jogadorArena = numVez === 1 ? arenaAtiva.p1 : arenaAtiva.p2;
        const oponenteArena = numVez === 1 ? arenaAtiva.p2 : arenaAtiva.p1;

        if (!jogadorArena.uid) jogadorArena.uid = buscarUidPlayer(playersData, jogadorArena.numero || jogadorArena.lid);
        if (!oponenteArena.uid) oponenteArena.uid = buscarUidPlayer(playersData, oponenteArena.numero || oponenteArena.lid);

        const jogadorInfo = playersData[jogadorArena.uid] || buscarJogadorPorSender(playersData, senderId);
        if (!jogadorPossuiSkill(jogadorInfo, skillId, skill.nome)) {
            await sock.sendMessage(from, { text: `❌ Você não possui a habilidade "*${skill.nome}*"!` }, { quoted: m });
            return true;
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

        const forAtual = Number(jogadorArena.str) || 0;

        // ─────────────────────────────────────────────
        // PROCESSAMENTO DE EQUIPAMENTO (!equip)
        // ─────────────────────────────────────────────
        if (ehEquip) {
            if (categoriaSkill !== 'equipamento') {
                await sock.sendMessage(from, { text: `❌ A habilidade "*${skill.nome}*" não é da categoria *Equipamento*!` }, { quoted: m });
                return true;
            }

            const listaEquip = garantirListaEquipamentos(jogadorArena);
            if (!jogadorArena.equipamentosDesequipadosTurno || typeof jogadorArena.equipamentosDesequipadosTurno !== 'object') {
                jogadorArena.equipamentosDesequipadosTurno = {};
            }

            const chaveEquip = String(skillId || normalizar(skill.nome)).replace(/[.#$\[\]\/]/g, '_');
            const idxEquipado = listaEquip.findIndex(
                eq => eq && (eq.id === skillId || normalizar(eq.nome) === normalizar(skill.nome))
            );
            const turnoAtual = Number(arenaAtiva.turnoAtual) || 1;
            const imagemBuffer = await baixarImagemHabilidade(skill);

            if (idxEquipado !== -1) {
                const equipAtual = listaEquip[idxEquipado];
                if (Number(equipAtual.turnoEquipado) === turnoAtual) {
                    await sock.sendMessage(from, {
                        text: `⚠️ Você não pode desequipar *${skill.nome}* no mesmo turno em que o equipou!`
                    }, { quoted: m });
                    return true;
                }

                listaEquip.splice(idxEquipado, 1);
                jogadorArena.equipamentosDesequipadosTurno[chaveEquip] = turnoAtual;
                await salvarArenaAtiva(from, arenaAtiva);

                const legendaDesequip = `*${skillNomeFormatado}*\n\nDesequipado.`;
                if (imagemBuffer) {
                    await sock.sendMessage(from, { image: imagemBuffer, caption: legendaDesequip }, { quoted: m });
                } else {
                    await sock.sendMessage(from, { text: legendaDesequip }, { quoted: m });
                }
                return true;
            }

            if (Number(jogadorArena.equipamentosDesequipadosTurno[chaveEquip]) === turnoAtual) {
                await sock.sendMessage(from, {
                    text: `⚠️ Você não pode equipar *${skill.nome}* novamente no mesmo turno em que o desequipou!`
                }, { quoted: m });
                return true;
            }

            const modoEquip = normalizar(skill.modo);
            const tipoEquip = normalizar(skill.tipo);
            const atkBase = obterAtributoEquipamento(skill, 'atk');
            const defBase = obterAtributoEquipamento(skill, 'def');
            const stmEquip = obterAtributoEquipamento(skill, 'stm');
            const descricao = String(skill.description || skill.descricao || '').trim();

            if (!['ofensivo', 'defensivo', 'suporte'].includes(modoEquip)) {
                await sock.sendMessage(from, { text: `❌ O equipamento "*${skill.nome}*" possui um modo inválido ou não configurado.` }, { quoted: m });
                return true;
            }

            delete jogadorArena.equipamentosDesequipadosTurno[chaveEquip];
            jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmEquip);
            registrarGastoStmNoTurno(jogadorArena, skill.nome, stmEquip);

            listaEquip.push({
                id: skillId,
                nome: String(skill.nome).trim(),
                modo: modoEquip,
                tipo: tipoEquip,
                propriedade: obterPropriedadesSkill(skill),
                atkBase,
                defBase,
                description: descricao,
                img: skill.img || '',
                turnoEquipado: turnoAtual
            });
            await salvarArenaAtiva(from, arenaAtiva);

            if (modoEquip === 'defensivo') {
                await checarDerrotaPorStatus(sock, m, from, jogadorArena);
                return true;
            }

            let legendaEquip = '';
            if (modoEquip === 'ofensivo') {
                const ataqueTotal = atkBase + forAtual;
                legendaEquip = `*${skillNomeFormatado}*\n\n> Atk: ${atkBase} + ${forAtual} (For) = ${ataqueTotal}`;
            } else {
                legendaEquip = `*${skillNomeFormatado}*\n\n${descricao}`;
            }

            if (imagemBuffer) {
                await sock.sendMessage(from, { image: imagemBuffer, caption: legendaEquip }, { quoted: m });
            } else {
                await sock.sendMessage(from, { text: legendaEquip }, { quoted: m });
            }

            await checarDerrotaPorStatus(sock, m, from, jogadorArena);
            return true;
        }

        if (ehSup && !['suporte', 'suplementar'].includes(categoriaSkill)) {
            await sock.sendMessage(from, { text: `❌ A habilidade "*${skill.nome}*" não é da categoria *Suporte* nem *Suplementar*!` }, { quoted: m });
            return true;
        }

        if (ehAtk && categoriaSkill !== 'ofensivo') {
            await sock.sendMessage(from, { text: `❌ A habilidade "*${skill.nome}*" não é do tipo *Ofensivo*!` }, { quoted: m });
            return true;
        }

        if (ehDef && categoriaSkill !== 'defensivo') {
            await sock.sendMessage(from, { text: `❌ A habilidade "*${skill.nome}*" não é do tipo *Defensivo*!` }, { quoted: m });
            return true;
        }

        if (ehClash && categoriaSkill !== 'ofensivo') {
            await sock.sendMessage(from, { text: `❌ O *!clash* exige obrigatoriamente uma habilidade do tipo *Ofensivo* ("*${skill.nome}*" não é ofensiva)!` }, { quoted: m });
            return true;
        }

        const essenciaNecessaria = obterCustoEssencia(skillRank);
        if (jogadorArena.essencias === undefined) {
            jogadorArena.essencias = calcularEssencias(arenaAtiva.turnoAtual);
        }

        if (jogadorArena.essencias < essenciaNecessaria) {
            await sock.sendMessage(from, {
                text: `⚡ Essências insuficientes! A habilidade *${skill.nome}* custa *${essenciaNecessaria}* essência(s), mas você possui apenas *${jogadorArena.essencias}* neste turno.`
            }, { quoted: m });
            return true;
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
            await sock.sendMessage(from, { text: `⚠️ Você já utilizou um *Ataque* neste turno!` }, { quoted: m });
            return true;
        }

        if (ehDef && arenaAtiva.acoesTurno[chaveTurnoJogador].def) {
            await sock.sendMessage(from, { text: `⚠️ Você já utilizou uma *Defesa* neste turno!` }, { quoted: m });
            return true;
        }

        if (ehClash && arenaAtiva.acoesTurno[chaveTurnoJogador].def) {
            await sock.sendMessage(from, { text: `⚠️ Não é permitido usar Defesa e Clash no mesmo turno!` }, { quoted: m });
            return true;
        }

        if (ehDef && arenaAtiva.acoesTurno[chaveTurnoJogador].clash) {
            await sock.sendMessage(from, { text: `⚠️ Não é permitido usar Defesa e Clash no mesmo turno!` }, { quoted: m });
            return true;
        }

        if (ehClash && arenaAtiva.acoesTurno[chaveTurnoJogador].clash) {
            await sock.sendMessage(from, { text: `⚠️ Você já utilizou um *Clash* neste turno!` }, { quoted: m });
            return true;
        }

        const temAtaqueRecebido = (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid);

        if ((ehDef || ehClash) && !temAtaqueRecebido) {
            const acaoNome = ehDef ? 'Defesa' : 'Clash';
            await sock.sendMessage(from, { text: `⚠️ Você não recebeu nenhum ataque para poder usar o *!${acaoNome.toLowerCase()}*! Não é permitido prepará-lo antecipadamente.` }, { quoted: m });
            return true;
        }

        // Validação de Equipamento Empunhado (para skills que exigem equipamento)
        const atributoEquip = ehDef ? 'def' : 'atk';
        const equipRes = resolverEquipamentoSkill(skill, jogadorArena, atributoEquip);
        if (!equipRes.valido) {
            await sock.sendMessage(from, { text: formatarErroEquipamento(skill.nome, equipRes.requisitos) }, { quoted: m });
            return true;
        }

        const propsEfetivasSkill = resolverPropriedadesEfetivasSkill(skill, equipRes, jogadorArena, bancoHabilidades);

        if (ehClash) {
            const propsAtaque = Array.isArray(arenaAtiva.ataquePendentePropriedades) ? arenaAtiva.ataquePendentePropriedades : [];
            const temPropriedadeIgual = propsEfetivasSkill.some(p => propsAtaque.includes(p));

            if (propsAtaque.length > 0 && !temPropriedadeIgual) {
                await sock.sendMessage(from, {
                    text: `⚠️ A habilidade *${skill.nome}* não possui nenhuma propriedade em comum com o ataque recebido para realizar o *!clash*!`
                }, { quoted: m });
                return true;
            }
        }

        const stmConsumo = Number(obterAtributoBaseSkill(skill, 'stm', levelSkillJogador)) || 2;
        const opInfo = playersData[oponenteArena.uid] || {};
        const opStats = opInfo.player?.stats || opInfo.stats || {};

        if (oponenteArena.hp == null) oponenteArena.hp = Number(opStats.hp) || 100;
        if (oponenteArena.res == null) oponenteArena.res = Number(opStats.res) || 0;
        if (oponenteArena.sta == null) oponenteArena.sta = Number(opStats.sta ?? opStats.stm) || 100;
        if (!oponenteArena.cooldowns || typeof oponenteArena.cooldowns !== 'object') oponenteArena.cooldowns = {};

        const nomeChaveCd = String(skill.nome).trim();
        const cdAtualSkill = Number(jogadorArena.cooldowns[nomeChaveCd] || 0);

        if (cdAtualSkill > 0) {
            await sock.sendMessage(from, { text: `⏳ A habilidade *${skill.nome}* está em cooldown por mais ${cdAtualSkill} turno(s)!` }, { quoted: m });
            return true;
        }

        const cdAtualClash = Number(jogadorArena.cooldowns['Counter-Clash'] || 0);
        if (ehClash && cdAtualClash > 0) {
            await sock.sendMessage(from, { text: `⏳ A ação de *Clash* está em cooldown por mais ${cdAtualClash} turno(s)!` }, { quoted: m });
            return true;
        }

        const imagemBuffer = await baixarImagemHabilidade(skill);
        jogadorArena.essencias -= essenciaNecessaria;

        // ─────────────────────────────────────────────
        // PROCESSAMENTO DE SUPORTE / SUPLEMENTAR (!sup)
        // ─────────────────────────────────────────────
        if (ehSup) {
            const duracaoNum = Number(skill.duration);
            const duracao = Number.isFinite(duracaoNum) && duracaoNum >= 1 ? Math.floor(duracaoNum) : 0;
            const descricao = String(skill.description || skill.descricao || '').trim();
            const turnoAtual = Number(arenaAtiva.turnoAtual) || 1;

            jogadorArena.cooldowns[nomeChaveCd] = skillRank + 1;
            jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
            registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumo);

            if (duracao >= 1) {
                const listaSuportes = garantirListaSuportes(jogadorArena);
                const idxExistente = listaSuportes.findIndex(
                    s => s && (s.id === skillId || normalizar(s.nome) === normalizar(skill.nome))
                );

                const novoSuporte = {
                    id: skillId,
                    nome: String(skill.nome).trim(),
                    img: skill.img || '',
                    duracao,
                    turnoAtivado: turnoAtual
                };

                if (idxExistente !== -1) {
                    listaSuportes[idxExistente] = novoSuporte;
                } else {
                    listaSuportes.push(novoSuporte);
                }
            }

            await salvarArenaAtiva(from, arenaAtiva);

            let legendaSup = `*${skillNomeFormatado}*`;
            if (descricao) {
                legendaSup += `\n\n${descricao}`;
            }
            if (duracao >= 1) {
                legendaSup += `\n\n> Turno 1/${duracao}`;
            }

            if (imagemBuffer) {
                await sock.sendMessage(from, { image: imagemBuffer, caption: legendaSup }, { quoted: m });
            } else {
                await sock.sendMessage(from, { text: legendaSup }, { quoted: m });
            }

            await checarDerrotaPorStatus(sock, m, from, jogadorArena);
            return true;
        }

        const percSkill = obterPercentualResPorPropriedades(propsEfetivasSkill);
        const percLabel = Math.round(percSkill * 100);

        // ─────────────────────────────────────────────
        // PROCESSAMENTO DE ATAQUE (!atk)
        // ─────────────────────────────────────────────
        if (ehAtk) {
            const atkSkill = obterAtributoBaseSkill(skill, 'atk', levelSkillJogador);
            const ataqueTotal = atkSkill + equipRes.soma + forAtual;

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
            arenaAtiva.ataquePendentePerc = percSkill;

            const resAtualOp = Number(oponenteArena.res);
            const hpAtualOp = Number(oponenteArena.hp);

            const reducaoRes = Math.floor(ataqueTotal * percSkill);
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

            arenaAtiva.acoesTurno[chaveTurnoJogador].atk = true;
            jogadorArena.cooldowns[nomeChaveCd] = skillRank + 1;
            jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
            registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumo);

            await salvarArenaAtiva(from, arenaAtiva);

            const textoResumoSimulado = passouRes
                ? `O ataque passou a Res do adversário e atingiu o HP.`
                : `O ataque não superou a Res do adversário e não causou dano ao HP.`;

            const partesAtk = [atkSkill, ...equipRes.valores, `${forAtual} (For)`];

            const legendaAtk = `*${skillNomeFormatado}*\n\n` +
                               `> Atk: ${partesAtk.join(' + ')} = ${ataqueTotal}\n\n` +
                               `${textoResumoSimulado}\n\n` +
                               `> Res: ${resAtualOp} - ${reducaoRes} (${percLabel}%) = ${resRestante}\n` +
                               `> HP: ${hpAtualOp} - ${danoHp} = ${hpRestante}`;

            if (imagemBuffer) {
                await sock.sendMessage(from, { image: imagemBuffer, caption: legendaAtk }, { quoted: m });
            } else {
                await sock.sendMessage(from, { text: legendaAtk }, { quoted: m });
            }

            return true;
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
            if (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid) {
                ataqueRecebido = arenaAtiva.ataquePendente;
                percAtaqueRecebido = Number(arenaAtiva.ataquePendentePerc) || percSkill;
                delete arenaAtiva.ataquePendente;
                delete arenaAtiva.ataquePendenteAlvo;
                delete arenaAtiva.ataquePendentePropriedades;
                delete arenaAtiva.ataquePendentePerc;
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
            let textoResumoDef = `Sua Defesa bloqueou totalmente o ataque!`;

            if (ataqueRecebido > 0) {
                if (ataqueRecebido > defTotal) {
                    const danoRestante = ataqueRecebido - defTotal;
                    reducaoRes = Math.floor(danoRestante * percAtaqueRecebido);
                    resRestante = Math.max(0, resAtual - reducaoRes);

                    if (danoRestante > resAtual) {
                        danoHp = danoRestante - resAtual;
                        hpRestante = Math.max(0, hpAtual - danoHp);
                    }

                    jogadorArena.res = resRestante;
                    jogadorArena.hp = hpRestante;

                    textoResumoDef = danoHp > 0
                        ? `Seu ataque passou a Defesa e me tirou ${danoHp} pontos de HP!`
                        : `Seu ataque superou a Defesa, mas atingiu apenas a Resistência!`;
                } else {
                    textoResumoDef = `Sua Defesa absorveu completamente o ataque recebido!`;
                }
            }

            arenaAtiva.acoesTurno[chaveTurnoJogador].def = true;
            jogadorArena.cooldowns[nomeChaveCd] = skillRank + 1;
            jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
            registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumo);

            await salvarArenaAtiva(from, arenaAtiva);

            const partesDef = [defSkill, ...equipRes.valores, `${metadeFor} (50% For)`];

            const legendaDef = `*${skillNomeFormatado}*\n\n` +
                               `> Def: ${partesDef.join(' + ')} = ${defTotal}\n\n` +
                               `${textoResumoDef}\n\n` +
                               `> Res: ${resAtual} - ${reducaoRes} (${percDefLabel}%) = ${resRestante}\n` +
                               `> HP: ${hpAtual} - ${danoHp} = ${hpRestante}`;

            if (imagemBuffer) {
                await sock.sendMessage(from, { image: imagemBuffer, caption: legendaDef }, { quoted: m });
            } else {
                await sock.sendMessage(from, { text: legendaDef }, { quoted: m });
            }

            await checarDerrotaPorStatus(sock, m, from, jogadorArena);
            return true;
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
            jogadorArena.cooldowns[nomeChaveCd] = skillRank + 1;
            jogadorArena.cooldowns['Counter-Clash'] = 2;
            jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
            registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumo);

            await salvarArenaAtiva(from, arenaAtiva);

            const partesClash = [atkSkill, ...equipRes.valores, `${forAtual} (For)`];

            const legendaClash = `*${skillNomeFormatado}*\n\n` +
                                 `> Atk: ${partesClash.join(' + ')} = ${clashTotal}\n\n` +
                                 `${textoResumoClash}\n\n` +
                                 `> Res: ${resAtual} - ${reducaoRes} (${percClashLabel}%) = ${resRestante}\n` +
                                 `> HP: ${hpAtual} - ${danoHp} = ${hpRestante}`;

            if (imagemBuffer) {
                await sock.sendMessage(from, { image: imagemBuffer, caption: legendaClash }, { quoted: m });
            } else {
                await sock.sendMessage(from, { text: legendaClash }, { quoted: m });
            }

            await checarDerrotaPorStatus(sock, m, from, jogadorArena);
            return true;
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
