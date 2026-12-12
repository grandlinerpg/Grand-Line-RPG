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

const ORDEM_ATRIBUTOS_EFEITO = ['str', 'res', 'dex', 'agi', 'sta', 'hp'];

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

function obterRotuloAtributo(chaveNorm) {
    const mapa = {
        str: 'For',
        res: 'Res',
        dex: 'Dex',
        agi: 'Agi',
        sta: 'Stm',
        hp: 'HP'
    };
    return mapa[chaveNorm] || chaveNorm;
}

function parseValorAtributo(valorRaw) {
    if (valorRaw === undefined || valorRaw === null || valorRaw === '') return NaN;
    if (typeof valorRaw === 'number') return valorRaw;
    const limpo = String(valorRaw).trim().replace('%', '').replace(',', '.');
    return Number(limpo);
}

function extrairModsAtributos(attrsObj) {
    const mods = {};
    if (!attrsObj || typeof attrsObj !== 'object') return mods;

    for (const [chaveRaw, valorRaw] of Object.entries(attrsObj)) {
        const chaveNorm = normalizarChaveAtributo(chaveRaw);
        if (!chaveNorm) continue;

        const mod = parseValorAtributo(valorRaw);
        if (!Number.isFinite(mod) || mod === 0) continue;

        mods[chaveNorm] = (mods[chaveNorm] || 0) + mod;
    }

    return mods;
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

function obterEfeitosSkill(skill) {
    const efeitoNode = skill?.efeito ?? skill?.efeitos;
    if (!efeitoNode) return [];

    let valores = [];
    if (Array.isArray(efeitoNode)) {
        valores = efeitoNode;
    } else if (typeof efeitoNode === 'object') {
        valores = Object.values(efeitoNode);
    } else if (typeof efeitoNode === 'string') {
        valores = [efeitoNode];
    }

    return valores
        .map(v => (typeof v === 'object' && v !== null ? (v.nome || v.tipo || '') : v))
        .map(v => String(v || '').trim())
        .filter(Boolean);
}

function buscarEfeitoNoBanco(bancoEfeitos, nomeOuChave) {
    if (!bancoEfeitos || typeof bancoEfeitos !== 'object') return null;
    const termo = normalizar(nomeOuChave);
    if (!termo) return null;

    for (const [chave, efeito] of entradasObjeto(bancoEfeitos)) {
        if (normalizar(chave) === termo || (efeito.nome && normalizar(efeito.nome) === termo)) {
            return efeito;
        }
    }
    return null;
}

function garantirListaEfeitosAtivos(jogadorArena) {
    if (!jogadorArena) return [];
    if (!Array.isArray(jogadorArena.efeitosAtivos)) {
        jogadorArena.efeitosAtivos = jogadorArena.efeitosAtivos && typeof jogadorArena.efeitosAtivos === 'object'
            ? Object.values(jogadorArena.efeitosAtivos)
            : [];
    }
    return jogadorArena.efeitosAtivos;
}

function aplicarEFormatarEfeitosSkill(skill, bancoEfeitos, alvoArena, turnoAtual = 1, ehDebuff = false, ataqueBaseDegradacao = 0) {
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

        const dadosEfeito = buscarEfeitoNoBanco(bancoEfeitos, item);
        const emoji = String(dadosEfeito?.emoji || '').trim();
        const nome = String(dadosEfeito?.nome || item).trim();
        const nomeNorm = normalizar(nome);

        const duracaoRaw = dadosEfeito?.duration;
        const duracao = (duracaoRaw === undefined || duracaoRaw === null || duracaoRaw === '')
            ? 0
            : Math.floor(Number(duracaoRaw) || 0);

        const degradacaoPercRaw = parseValorAtributo(dadosEfeito?.degradation);
        const degradacaoPerc = (Number.isFinite(degradacaoPercRaw) && degradacaoPercRaw > 0) ? degradacaoPercRaw : 0;
        const temDegradacao = degradacaoPerc > 0 && Number(ataqueBaseDegradacao) > 0;
        const valorDegradacao = temDegradacao
            ? Math.floor(Number(ataqueBaseDegradacao) * (degradacaoPerc / 100))
            : 0;

        const sufixoDuracao = duracao > 0 ? ` (1/${duracao})` : '';
        const linhaTitulo = emoji ? `> ${emoji} ${nome}${sufixoDuracao}` : `> ${nome}${sufixoDuracao}`;
        const linhasBloco = [linhaTitulo];

        let mods = extrairModsAtributos(dadosEfeito?.atributos);
        if (!Object.keys(mods).length && !skillAtributosUsados && Object.keys(modsSkill).length) {
            mods = modsSkill;
            skillAtributosUsados = true;
        }

        const listaAtivos = (alvoArena && duracao > 0) ? garantirListaEfeitosAtivos(alvoArena) : null;
        const efeitoExistente = (ehDebuff && listaAtivos)
            ? listaAtivos.find(ef => {
                if (!ef) return false;
                const durEf = Math.floor(Number(ef.duracao) || 0);
                const turnoEf = Number(ef.turnoEfeito) >= 1 ? Math.floor(Number(ef.turnoEfeito)) : 1;
                if (durEf < 1 || turnoEf > durEf) return false;
                const chaveEf = normalizar(ef.chave);
                const nomeEf = normalizar(ef.nome);
                return chaveEf === norm || nomeEf === nomeNorm || chaveEf === nomeNorm || nomeEf === norm;
            })
            : null;

        if (efeitoExistente) {
            efeitoExistente.duracao = duracao;
            efeitoExistente.turnoAtivado = Number(turnoAtual) || 1;
            efeitoExistente.turnoEfeito = 1;
            efeitoExistente.origemSkill = String(skill?.nome || '').trim();
            if (emoji) efeitoExistente.emoji = emoji;

            if (temDegradacao) {
                const degAnterior = Number(efeitoExistente.degradacaoResPorTurno) || 0;
                const degFinal = Math.max(degAnterior, valorDegradacao);

                efeitoExistente.degradacaoResPorTurno = degFinal;
                if (valorDegradacao >= degAnterior) {
                    efeitoExistente.degradacaoPerc = degradacaoPerc;
                }

                if (alvoArena) {
                    const resAntes = Number(alvoArena.res) || 0;
                    const diferenca = Math.max(0, degFinal - degAnterior);
                    const resDepois = Math.max(0, resAntes - diferenca);
                    alvoArena.res = resDepois;

                    const percExibir = efeitoExistente.degradacaoPerc || degradacaoPerc;
                    const resVisualAntes = resDepois + degFinal;
                    linhasBloco.push(`> Res: ${resVisualAntes} - ${degFinal} (${percExibir}%) = ${resDepois}`);
                    algumComAtributos = true;
                }
            }

            const modsExibir = Object.keys(mods).length ? mods : (efeitoExistente.atributos || {});
            if (alvoArena && Object.keys(modsExibir).length) {
                for (const chaveNorm of ORDEM_ATRIBUTOS_EFEITO) {
                    const mod = modsExibir[chaveNorm];
                    if (!mod) continue;

                    const valorAtual = Number(alvoArena[chaveNorm]) || 0;
                    const deltaAnterior = Number(efeitoExistente.deltasAplicados?.[chaveNorm]) || 0;
                    const valorAntes = Math.max(0, valorAtual - deltaAnterior);
                    const valorDepois = valorAtual;
                    const rotulo = obterRotuloAtributo(chaveNorm);

                    if (mod > 0) {
                        linhasBloco.push(`> ${rotulo}: ${valorAntes} + ${mod} = ${valorDepois}`);
                    } else {
                        const absMod = Math.abs(mod);
                        if (chaveNorm === 'hp') {
                            linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod} = ${valorDepois}`);
                        } else {
                            linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod}% = ${valorDepois}`);
                        }
                    }

                    algumComAtributos = true;
                }
            }

            blocos.push(linhasBloco.join('\n'));
            continue;
        }

        const deltasAplicados = {};

        if (alvoArena && temDegradacao) {
            const resAntes = Number(alvoArena.res) || 0;
            const resDepois = Math.max(0, resAntes - valorDegradacao);
            alvoArena.res = resDepois;
            linhasBloco.push(`> Res: ${resAntes} - ${valorDegradacao} (${degradacaoPerc}%) = ${resDepois}`);
            algumComAtributos = true;
        }

        if (alvoArena && Object.keys(mods).length) {
            for (const chaveNorm of ORDEM_ATRIBUTOS_EFEITO) {
                const mod = mods[chaveNorm];
                if (!mod) continue;

                const valorAntes = Number(alvoArena[chaveNorm]) || 0;
                const rotulo = obterRotuloAtributo(chaveNorm);
                let valorDepois = valorAntes;

                if (mod > 0) {
                    valorDepois = valorAntes + mod;
                    alvoArena[chaveNorm] = valorDepois;
                    linhasBloco.push(`> ${rotulo}: ${valorAntes} + ${mod} = ${valorDepois}`);
                } else {
                    const absMod = Math.abs(mod);
                    if (chaveNorm === 'hp') {
                        valorDepois = Math.max(0, valorAntes - absMod);
                        alvoArena[chaveNorm] = valorDepois;
                        linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod} = ${valorDepois}`);
                    } else {
                        const reducao = Math.floor(valorAntes * (absMod / 100));
                        valorDepois = Math.max(0, valorAntes - reducao);
                        alvoArena[chaveNorm] = valorDepois;
                        linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod}% = ${valorDepois}`);
                    }
                }

                deltasAplicados[chaveNorm] = valorDepois - valorAntes;
                algumComAtributos = true;
            }
        }

        if (listaAtivos) {
            listaAtivos.push({
                chave: norm,
                nome,
                emoji,
                duracao,
                turnoAtivado: Number(turnoAtual) || 1,
                turnoEfeito: 1,
                origemSkill: String(skill?.nome || '').trim(),
                atributos: Object.keys(mods).length ? mods : null,
                deltasAplicados: Object.keys(deltasAplicados).length ? deltasAplicados : null,
                degradacaoResPorTurno: temDegradacao ? valorDegradacao : 0,
                degradacaoPerc: temDegradacao ? degradacaoPerc : 0
            });
        }

        blocos.push(linhasBloco.join('\n'));
    }

    return blocos.join(algumComAtributos ? '\n\n' : '\n');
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
        const tabelaRank = MAESTRIA_VALORES[rankValido];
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
        return { ok: false, erro: `⚠️ Uso correto: \`${prefixo} <Nome da Habilidade>\`` };
    }

    const habResult = buscarHabilidadePorNome(bancoHabilidades, nomeHabilidade);
    if (!habResult) {
        return { ok: false, erro: `❌ Habilidade "*${nomeHabilidade}*" não encontrada!` };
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
        return { ok: false, erro: `❌ Você não possui a habilidade "*${skill.nome}*"!` };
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
            return { ok: false, erro: `❌ A habilidade "*${skill.nome}*" não é da categoria *Equipamento*!` };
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
                return { ok: false, erro: `⚠️ Você não pode desequipar *${skill.nome}* no mesmo turno em que o equipou!` };
            }

            listaEquip.splice(idxEquipado, 1);
            jogadorArena.equipamentosDesequipadosTurno[chaveEquip] = turnoAtual;

            return {
                ok: true,
                skill,
                legenda: `*${skillNomeFormatado}*\n\nDesequipado.`,
                checarDerrota: false
            };
        }

        if (Number(jogadorArena.equipamentosDesequipadosTurno[chaveEquip]) === turnoAtual) {
            return { ok: false, erro: `⚠️ Você não pode equipar *${skill.nome}* novamente no mesmo turno em que o desequipou!` };
        }

        const modoEquip = normalizar(skill.modo);
        const tipoEquip = normalizar(skill.tipo);
        const atkBase = obterAtributoEquipamento(skill, 'atk');
        const defBase = obterAtributoEquipamento(skill, 'def');
        const stmEquip = obterAtributoEquipamento(skill, 'stm');
        const descricao = String(skill.description || skill.descricao || '').trim();

        if (!['ofensivo', 'defensivo', 'suporte'].includes(modoEquip)) {
            return { ok: false, erro: `❌ O equipamento "*${skill.nome}*" possui um modo inválido ou não configurado.` };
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

        if (modoEquip === 'defensivo') {
            return { ok: true, skill, legenda: null, checarDerrota: true };
        }

        const legendaEquip = modoEquip === 'ofensivo'
            ? `*${skillNomeFormatado}*\n\n> Atk: ${atkBase} + ${forAtual} (For) = ${atkBase + forAtual}`
            : `*${skillNomeFormatado}*\n\n${descricao}`;

        return { ok: true, skill, legenda: legendaEquip, checarDerrota: true };
    }

    // ─────────────────────────────────────────────
    // PROCESSAMENTO DE SUPORTE / SUPLEMENTAR (!sup)
    // ─────────────────────────────────────────────
    if (ehSup) {
        if (categoriaSkill !== 'suporte' && categoriaSkill !== 'suplementar') {
            return { ok: false, erro: `❌ A habilidade "*${skill.nome}*" não é da categoria *Suporte* ou *Suplementar*!` };
        }

        const essenciaNecessariaSup = obterCustoEssencia(skillRank);
        if (jogadorArena.essencias === undefined) {
            jogadorArena.essencias = calcularEssencias(arenaAtiva.turnoAtual);
        }

        if (jogadorArena.essencias < essenciaNecessariaSup) {
            return {
                ok: false,
                erro: `⚡ Essências insuficientes! A habilidade *${skill.nome}* custa *${essenciaNecessariaSup}* essência(s), mas você possui apenas *${jogadorArena.essencias}* neste turno.`
            };
        }

        const nomeChaveCdSup = String(skill.nome).trim();
        const cdAtualSup = Number(jogadorArena.cooldowns[nomeChaveCdSup] || 0);
        if (cdAtualSup > 0) {
            return { ok: false, erro: `⏳ A habilidade *${skill.nome}* está em cooldown por mais ${cdAtualSup} turno(s)!` };
        }

        const stmConsumoSup = Number(obterAtributoBaseSkill(skill, 'stm', levelSkillJogador)) || 2;
        jogadorArena.essencias -= essenciaNecessariaSup;
        jogadorArena.cooldowns[nomeChaveCdSup] = skillRank + 1;
        jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumoSup);
        registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumoSup);

        const descricaoSup = String(skill.description || skill.descricao || '').trim();
        const duracaoRaw = skill.duration;
        const duracao = (duracaoRaw === undefined || duracaoRaw === null || duracaoRaw === '')
            ? 0
            : Math.floor(Number(duracaoRaw) || 0);

        let legendaSup = `*${skillNomeFormatado}*`;
        if (descricaoSup) {
            legendaSup += `\n\n${descricaoSup}`;
        }

        if (duracao >= 1) {
            legendaSup += `\n\n> Turno 1/${duracao}`;
            const listaSup = garantirListaSuportes(jogadorArena);
            listaSup.push({
                id: skillId,
                nome: String(skill.nome).trim(),
                img: skill.img || '',
                duracao,
                turnoAtivado: turnoAtual
            });
        }

        const alvoEfeitosSup = categoriaSkill === 'suporte' ? jogadorArena : oponenteArena;
        const blocoEfeitosSup = aplicarEFormatarEfeitosSkill(skill, bancoEfeitos, alvoEfeitosSup, turnoAtual, categoriaSkill === 'suplementar');
        if (blocoEfeitosSup) {
            legendaSup += `\n\n${blocoEfeitosSup}`;
        }

        return { ok: true, skill, legenda: legendaSup, checarDerrota: true };
    }

    if (ehAtk && categoriaSkill !== 'ofensivo') {
        return { ok: false, erro: `❌ A habilidade "*${skill.nome}*" não é do tipo *Ofensivo*!` };
    }

    if (ehDef && categoriaSkill !== 'defensivo') {
        return { ok: false, erro: `❌ A habilidade "*${skill.nome}*" não é do tipo *Defensivo*!` };
    }

    if (ehClash && categoriaSkill !== 'ofensivo') {
        return { ok: false, erro: `❌ O *!clash* exige obrigatoriamente uma habilidade do tipo *Ofensivo* ("*${skill.nome}*" não é ofensiva)!` };
    }

    const essenciaNecessaria = obterCustoEssencia(skillRank);
    if (jogadorArena.essencias === undefined) {
        jogadorArena.essencias = calcularEssencias(arenaAtiva.turnoAtual);
    }

    if (jogadorArena.essencias < essenciaNecessaria) {
        return {
            ok: false,
            erro: `⚡ Essências insuficientes! A habilidade *${skill.nome}* custa *${essenciaNecessaria}* essência(s), mas você possui apenas *${jogadorArena.essencias}* neste turno.`
        };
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
        return { ok: false, erro: `⚠️ Você já utilizou um *Ataque* neste turno!` };
    }

    if (ehDef && arenaAtiva.acoesTurno[chaveTurnoJogador].def) {
        return { ok: false, erro: `⚠️ Você já utilizou uma *Defesa* neste turno!` };
    }

    if (ehClash && arenaAtiva.acoesTurno[chaveTurnoJogador].def) {
        return { ok: false, erro: `⚠️ Não é permitido usar Defesa e Clash no mesmo turno!` };
    }

    if (ehDef && arenaAtiva.acoesTurno[chaveTurnoJogador].clash) {
        return { ok: false, erro: `⚠️ Não é permitido usar Defesa e Clash no mesmo turno!` };
    }

    if (ehClash && arenaAtiva.acoesTurno[chaveTurnoJogador].clash) {
        return { ok: false, erro: `⚠️ Você já utilizou um *Clash* neste turno!` };
    }

    const temAtaqueRecebido = (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid);

    if ((ehDef || ehClash) && !temAtaqueRecebido) {
        const acaoNome = ehDef ? 'Defesa' : 'Clash';
        return { ok: false, erro: `⚠️ Você não recebeu nenhum ataque para poder usar o *!${acaoNome.toLowerCase()}*! Não é permitido prepará-lo antecipadamente.` };
    }

    // Validação de Equipamento Empunhado (para skills Ofensivas/Clash e Defensivas)
    const atributoEquip = ehDef ? 'def' : 'atk';
    const equipRes = resolverEquipamentoSkill(skill, jogadorArena, atributoEquip);
    if (!equipRes.valido) {
        return { ok: false, erro: formatarErroEquipamento(skill.nome, equipRes.requisitos) };
    }

    const propsEfetivasSkill = obterPropriedadesEfetivasSkill(skill, equipRes, bancoHabilidades);

    if (ehClash) {
        const propsAtaque = Array.isArray(arenaAtiva.ataquePendentePropriedades) ? arenaAtiva.ataquePendentePropriedades : [];
        const temPropriedadeIgual = propsEfetivasSkill.some(p => propsAtaque.includes(p));

        if (propsAtaque.length > 0 && !temPropriedadeIgual) {
            return {
                ok: false,
                erro: `⚠️ A habilidade *${skill.nome}* não possui nenhuma propriedade em comum com o ataque recebido para realizar o *!clash*!`
            };
        }
    }

    const stmConsumo = Number(obterAtributoBaseSkill(skill, 'stm', levelSkillJogador)) || 2;
    const nomeChaveCd = String(skill.nome).trim();
    const cdAtualSkill = Number(jogadorArena.cooldowns[nomeChaveCd] || 0);

    if (cdAtualSkill > 0) {
        return { ok: false, erro: `⏳ A habilidade *${skill.nome}* está em cooldown por mais ${cdAtualSkill} turno(s)!` };
    }

    const cdAtualClash = Number(jogadorArena.cooldowns['Counter-Clash'] || 0);
    if (ehClash && cdAtualClash > 0) {
        return { ok: false, erro: `⏳ A ação de *Clash* está em cooldown por mais ${cdAtualClash} turno(s)!` };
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

        const textoResumoSimulado = passouRes
            ? `O ataque passou a Res do adversário e atingiu o HP.`
            : `O ataque não superou a Res do adversário e não causou dano ao HP.`;

        const partesAtk = [atkSkill, ...equipRes.valores, `${forAtual} (For)`];

        let legendaAtk = `*${skillNomeFormatado}*\n\n` +
                         `> Atk: ${partesAtk.join(' + ')} = ${ataqueTotal}\n\n` +
                         `${textoResumoSimulado}\n\n` +
                         `> Res: ${resAtualOp} - ${reducaoRes} (${percLabel}%) = ${resRestante}\n` +
                         `> HP: ${hpAtualOp} - ${danoHp} = ${hpRestante}`;

        const blocoEfeitosAtk = aplicarEFormatarEfeitosSkill(skill, bancoEfeitos, oponenteArena, turnoAtual, true, ataqueTotal);
        if (blocoEfeitosAtk) {
            legendaAtk += `\n\n${blocoEfeitosAtk}`;
        }

        return { ok: true, skill, legenda: legendaAtk, checarDerrota: false };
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

        const partesDef = [defSkill, ...equipRes.valores, `${metadeFor} (50% For)`];

        const legendaDef = `*${skillNomeFormatado}*\n\n` +
                           `> Def: ${partesDef.join(' + ')} = ${defTotal}\n\n` +
                           `${textoResumoDef}\n\n` +
                           `> Res: ${resAtual} - ${reducaoRes} (${percDefLabel}%) = ${resRestante}\n` +
                           `> HP: ${hpAtual} - ${danoHp} = ${hpRestante}`;

        return { ok: true, skill, legenda: legendaDef, checarDerrota: true };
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

        const partesClash = [atkSkill, ...equipRes.valores, `${forAtual} (For)`];

        const legendaClash = `*${skillNomeFormatado}*\n\n` +
                             `> Atk: ${partesClash.join(' + ')} = ${clashTotal}\n\n` +
                             `${textoResumoClash}\n\n` +
                             `> Res: ${resAtual} - ${reducaoRes} (${percClashLabel}%) = ${resRestante}\n` +
                             `> HP: ${hpAtual} - ${danoHp} = ${hpRestante}`;

        return { ok: true, skill, legenda: legendaClash, checarDerrota: true };
    }

    return { ok: false, erro: '❌ Comando inválido.' };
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
    let temProx = false;

    for (let i = 0; i < linhas.length; i++) {
        const parsed = parsearLinhaCombo(linhas[i]);
        if (!parsed) {
            await sock.sendMessage(from, {
                text: `❌ *Combo anulado!*\n\nComando inválido na linha ${i + 1}: "${linhas[i]}"`
            }, { quoted: m });
            return true;
        }
        if (parsed.tipo === 'prox') {
            if (i !== linhas.length - 1) {
                await sock.sendMessage(from, {
                    text: `❌ *Combo anulado!*\n\nO comando *!prox* só pode ser usado na última linha do combo.`
                }, { quoted: m });
                return true;
            }
            temProx = true;
            continue;
        }
        if (!parsed.nomeHabilidade) {
            const msgErro = `⚠️ Uso correto: \`${parsed.prefixo} <Nome da Habilidade>\``;
            await sock.sendMessage(from, {
                text: ehMultiLinha ? `❌ *Combo anulado!*\n\n${msgErro}` : msgErro
            }, { quoted: m });
            return true;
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

        const [habilidadesRes, playersRes, efeitosRes] = await Promise.all([
            axios.get(`${FIREBASE_URL}/habilidades.json`),
            axios.get(`${FIREBASE_URL}/players.json`),
            axios.get(`${FIREBASE_URL}/efeitos.json`).catch(() => ({ data: {} }))
        ]);

        const bancoHabilidades = habilidadesRes.data || {};
        const playersData = playersRes.data || {};
        const bancoEfeitos = efeitosRes.data || {};

        const arenaClone = clonarArena(arenaAtiva);
        const resultados = [];
        let deveChecarDerrota = false;

        for (const acao of acoes) {
            const res = executarAcaoNaArena(arenaClone, bancoHabilidades, playersData, senderId, acao, bancoEfeitos);
            if (!res.ok) {
                await sock.sendMessage(from, {
                    text: ehMultiLinha ? `❌ *Combo anulado!*\n\n${res.erro}` : res.erro
                }, { quoted: m });
                return true;
            }
            resultados.push(res);
            if (res.checarDerrota) deveChecarDerrota = true;
        }

        const imagens = await Promise.all(
            resultados.map(item => item.legenda ? baixarImagemHabilidade(item.skill) : Promise.resolve(null))
        );

        await salvarArenaAtiva(from, arenaClone);

        for (let i = 0; i < resultados.length; i++) {
            const item = resultados[i];
            if (!item.legenda) continue;
            const imagemBuffer = imagens[i];
            if (imagemBuffer) {
                await sock.sendMessage(from, { image: imagemBuffer, caption: item.legenda });
            } else {
                await sock.sendMessage(from, { text: item.legenda });
            }
        }

        if (deveChecarDerrota) {
            const numVez = arenaClone.jogadorVez || 1;
            const jogadorArena = numVez === 1 ? arenaClone.p1 : arenaClone.p2;
            const derrotado = await checarDerrotaPorStatus(sock, m, from, jogadorArena);
            if (derrotado) return true;
        }

        if (temProx) {
            await handleCombatesCommands(sock, m, '!prox', from);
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
