const {
    parseValorAtributo,
    obterEfeitosSkill,
    buscarEfeitoNoBanco,
    obterDadosMaestriaEfeito,
    reverterDegradacoesAtaque,
    reverterEfeitosAtaque,
    recalcularDegradacoesNaDefesa
} = require('./combo_efeitos');

function obterMargemEsquivaSkill(skill, bancoEfeitos, levelSkill, ehEsquiva) {
    const listaEfeitos = obterEfeitosSkill(skill);
    let maiorMargem = 0;

    for (const item of listaEfeitos) {
        const dadosEfeito = buscarEfeitoNoBanco(bancoEfeitos, item);
        const dadosMaestria = obterDadosMaestriaEfeito(dadosEfeito, levelSkill);
        const dodgingRaw = (dadosMaestria && dadosMaestria.dodging !== undefined && dadosMaestria.dodging !== null && dadosMaestria.dodging !== '')
            ? dadosMaestria.dodging
            : dadosEfeito?.dodging;
        const valor = parseValorAtributo(dodgingRaw);
        if (Number.isFinite(valor) && valor > 0) {
            const margem = valor < 1 ? Math.round(valor * 100) : valor;
            if (margem > maiorMargem) maiorMargem = margem;
        }
    }

    if (maiorMargem > 0) return maiorMargem;
    return ehEsquiva ? 5 : 0;
}

function prepararContraAcao(arenaAtiva, jogadorArena, percSkill, valorDefesaOuClash, normalizar) {
    let ataqueRecebido = 0;
    let percAtaqueRecebido = percSkill;
    let degradacoesRecebidas = [];
    let efeitosRecebidos = [];
    let resDescontadaSalva = undefined;
    let danoHpSalvo = undefined;

    if (arenaAtiva.ataquePendente && arenaAtiva.ataquePendenteAlvo === jogadorArena.uid) {
        ataqueRecebido = arenaAtiva.ataquePendente;
        percAtaqueRecebido = Number(arenaAtiva.ataquePendentePerc) || percSkill;
        degradacoesRecebidas = Array.isArray(arenaAtiva.ataquePendenteDegradacoes) ? arenaAtiva.ataquePendenteDegradacoes : [];
        efeitosRecebidos = Array.isArray(arenaAtiva.ataquePendenteEfeitos) ? arenaAtiva.ataquePendenteEfeitos : [];
        resDescontadaSalva = arenaAtiva.ataquePendenteResDescontada;
        danoHpSalvo = arenaAtiva.ataquePendenteDanoHp;

        delete arenaAtiva.ataquePendente;
        delete arenaAtiva.ataquePendenteAlvo;
        delete arenaAtiva.ataquePendentePropriedades;
        delete arenaAtiva.ataquePendentePerc;
        delete arenaAtiva.ataquePendenteSorte;
        delete arenaAtiva.ataquePendenteAcerto;
        delete arenaAtiva.ataquePendenteDegradacoes;
        delete arenaAtiva.ataquePendenteEfeitos;
        delete arenaAtiva.ataquePendenteResDescontada;
        delete arenaAtiva.ataquePendenteDanoHp;
    }

    if (degradacoesRecebidas.length) {
        reverterDegradacoesAtaque(jogadorArena, degradacoesRecebidas);
    }

    const danoRestante = (ataqueRecebido > 0 && ataqueRecebido > valorDefesaOuClash)
        ? (ataqueRecebido - valorDefesaOuClash)
        : 0;

    const deltaResEfeitosRecebidos = efeitosRecebidos
        .filter(ef => ef && !ef.eraExistente)
        .reduce((acc, ef) => acc + (Number(ef.deltasAplicados?.res) || 0), 0);

    let resDescontadaGolpe = 0;
    let danoHpAnterior = 0;
    let resBaseAntesGolpe = Number(jogadorArena.res) || 0;

    if (ataqueRecebido > 0) {
        if (resDescontadaSalva !== undefined && resDescontadaSalva !== null) {
            resDescontadaGolpe = Number(resDescontadaSalva) || 0;
            danoHpAnterior = Number(danoHpSalvo) || 0;
            resBaseAntesGolpe = (Number(jogadorArena.res) || 0) + resDescontadaGolpe - deltaResEfeitosRecebidos;
        } else {
            const reducaoAntigaSimulada = Math.floor(ataqueRecebido * percAtaqueRecebido);
            const resSemEfeito = (Number(jogadorArena.res) || 0) - deltaResEfeitosRecebidos;
            resBaseAntesGolpe = Math.min(100, resSemEfeito + reducaoAntigaSimulada);
            resDescontadaGolpe = Math.max(0, resBaseAntesGolpe - resSemEfeito);
            danoHpAnterior = ataqueRecebido > resBaseAntesGolpe ? (ataqueRecebido - resBaseAntesGolpe) : 0;
        }
    }

    const passouResFinal = danoRestante > resBaseAntesGolpe;

    const efeitosParaReverter = efeitosRecebidos.filter(
        ef => ef && (danoRestante <= 0 || (ef.exigePassarRes && !passouResFinal))
    );

    if (efeitosParaReverter.length) {
        reverterEfeitosAtaque(jogadorArena, efeitosParaReverter);
    }

    const chavesRevertidas = new Set(efeitosParaReverter.map(ef => normalizar(ef.chave)));
    const degradacoesRestantes = danoRestante <= 0
        ? []
        : degradacoesRecebidas.filter(deg => !chavesRevertidas.has(normalizar(deg.chave)));

    const resAtual = (Number(jogadorArena.res) || 0) + resDescontadaGolpe;
    const hpAtual = (Number(jogadorArena.hp) || 0) + danoHpAnterior;
    jogadorArena.res = resAtual;
    jogadorArena.hp = hpAtual;

    return {
        ataqueRecebido,
        percAtaqueRecebido,
        danoRestante,
        resAtual,
        hpAtual,
        resBaseAntesGolpe,
        degradacoesRestantes
    };
}

function executarDefClash(ctx) {
    const {
        arenaAtiva,
        bancoHabilidades,
        bancoEfeitos,
        acao,
        skill,
        categoriaSkill,
        skillRank,
        cooldownBaseSkill,
        skillNomeFormatado,
        chaveTurnoJogador,
        jogadorArena,
        levelSkillJogador,
        forAtual,
        errosAcao,
        helpers
    } = ctx;

    const {
        normalizar,
        obterCustoEssencia,
        obterAtributoBaseSkill,
        obterPercentualResPorPropriedades,
        obterPropriedadesEfetivasSkill,
        registrarGastoStmNoTurno,
        resolverEquipamentoSkill,
        formatarErroEquipamento,
        calcularEssencias
    } = helpers;

    const ehDef = acao.tipo === 'def';
    const ehClash = acao.tipo === 'clash';
    const ehEsquiva = ehDef && normalizar(skill.nome) === 'esquiva';
    const ehMobilidade = ehDef && categoriaSkill === 'mobilidade';
    const ehEscape = ehEsquiva || ehMobilidade;

    if (ehDef && categoriaSkill !== 'defensivo' && categoriaSkill !== 'mobilidade') {
        errosAcao.push(`❌ A habilidade "*${skill.nome}*" não é do tipo *Defensivo* ou *Mobilidade*!`);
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

    if (!arenaAtiva.acoesTurno || arenaAtiva.turnoAtual !== arenaAtiva.ultimoTurnoRegistrado) {
        arenaAtiva.acoesTurno = { p1: { atk: false, def: false, clash: false }, p2: { atk: false, def: false, clash: false } };
        arenaAtiva.ultimoTurnoRegistrado = arenaAtiva.turnoAtual;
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

    if (!temAtaqueRecebido) {
        const acaoNome = ehDef ? 'Defesa' : 'Clash';
        errosAcao.push(`⚠️ Você não recebeu nenhum ataque para poder usar o *!${acaoNome.toLowerCase()}*! Não é permitido prepará-lo antecipadamente.`);
    }

    if (ehEscape && temAtaqueRecebido) {
        const margemEsquiva = obterMargemEsquivaSkill(skill, bancoEfeitos, levelSkillJogador, ehEsquiva);
        if (margemEsquiva <= 0) {
            errosAcao.push(`❌ A habilidade "*${skill.nome}*" não possui um efeito de esquiva (*dodging*) configurado!`);
        } else {
            const sorteAtaque = Number(arenaAtiva.ataquePendenteSorte);
            const acertoAtaque = Number(arenaAtiva.ataquePendenteAcerto);
            const limiteErroAtaque = Math.min(99, Math.max(1, 100 - acertoAtaque));
            const dentroMargemEsquiva = Number.isFinite(sorteAtaque) &&
                Number.isFinite(acertoAtaque) &&
                (sorteAtaque - limiteErroAtaque) <= margemEsquiva;

            if (!dentroMargemEsquiva) {
                const limiteMaximo = Math.min(100, limiteErroAtaque + margemEsquiva);
                const detalheMargem = Number.isFinite(sorteAtaque) && Number.isFinite(acertoAtaque)
                    ? ` (Sorte: ${sorteAtaque}, máximo para esquivar: ${limiteMaximo})`
                    : '';
                errosAcao.push(`⚠️ Não é possível usar *${skill.nome}* neste ataque! A margem de ${margemEsquiva}% foi ultrapassada${detalheMargem}.`);
            }
        }
    }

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

    // ─────────────────────────────────────────────
    // PROCESSAMENTO DE DEFESA / MOBILIDADE (!def)
    // ─────────────────────────────────────────────
    if (ehDef) {
        if (ehEscape) {
            prepararContraAcao(arenaAtiva, jogadorArena, percSkill, Infinity, normalizar);

            arenaAtiva.acoesTurno[chaveTurnoJogador].def = true;
            jogadorArena.cooldowns[nomeChaveCd] = cooldownBaseSkill + 1;
            jogadorArena.sta = Math.max(0, Number(jogadorArena.sta) - stmConsumo);
            registrarGastoStmNoTurno(jogadorArena, skill.nome, stmConsumo);

            const descricaoEscape = String(skill.description || skill.descricao || '').trim();
            let legendaEscape = `*${skillNomeFormatado}*`;
            if (descricaoEscape) {
                legendaEscape += `\n\n${descricaoEscape}`;
            }
            legendaEscape += `\n\n> Res: Intacto\n> HP: Intacto`;

            return { ok: true, tipo: acao.tipo, skill, legenda: legendaEscape, checarDerrota: true };
        }

        const defSkill = obterAtributoBaseSkill(skill, 'def', levelSkillJogador);
        const metadeFor = Math.floor(forAtual * 0.5);
        const defTotal = defSkill + equipRes.soma + metadeFor;

        const {
            ataqueRecebido,
            percAtaqueRecebido,
            danoRestante,
            resAtual,
            hpAtual,
            resBaseAntesGolpe,
            degradacoesRestantes
        } = prepararContraAcao(arenaAtiva, jogadorArena, percSkill, defTotal, normalizar);

        const percDefLabel = Math.round(percAtaqueRecebido * 100);
        let danoHp = 0;
        let reducaoRes = 0;
        let resRestante = resAtual;
        let hpRestante = hpAtual;
        let textoResumoDef = `A defesa bloqueou totalmente o ataque!`;

        if (ataqueRecebido > 0) {
            if (danoRestante > 0) {
                reducaoRes = Math.floor(danoRestante * percAtaqueRecebido);
                resRestante = Math.max(0, resAtual - reducaoRes);

                if (danoRestante > resBaseAntesGolpe) {
                    danoHp = danoRestante - resBaseAntesGolpe;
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

        if (degradacoesRestantes.length) {
            const blocoDegDef = recalcularDegradacoesNaDefesa(jogadorArena, degradacoesRestantes, danoRestante);
            if (blocoDegDef) {
                legendaDef += `\n\n${blocoDegDef}`;
            }
        }

        return { ok: true, tipo: acao.tipo, skill, legenda: legendaDef, checarDerrota: true };
    }

    // ─────────────────────────────────────────────
    // PROCESSAMENTO DE COUNTER CLASH (!clash)
    // ─────────────────────────────────────────────
    const atkSkill = obterAtributoBaseSkill(skill, 'atk', levelSkillJogador);
    const clashTotal = atkSkill + equipRes.soma + forAtual;

    const {
        ataqueRecebido,
        percAtaqueRecebido,
        danoRestante,
        resAtual,
        hpAtual,
        resBaseAntesGolpe,
        degradacoesRestantes
    } = prepararContraAcao(arenaAtiva, jogadorArena, percSkill, clashTotal, normalizar);

    const percClashLabel = Math.round(percAtaqueRecebido * 100);
    let danoHp = 0;
    let reducaoRes = 0;
    let resRestante = resAtual;
    let hpRestante = hpAtual;
    let textoResumoClash = `Você utilizou uma skill ofensiva para chocar diretamente com o ataque rival!`;

    if (ataqueRecebido > 0) {
        if (danoRestante <= 0) {
            jogadorArena.res = resAtual;
            jogadorArena.hp = hpAtual;
            textoResumoClash = `Sua investida anulou completamente o ataque rival!`;
        } else {
            reducaoRes = Math.floor(danoRestante * percAtaqueRecebido);
            resRestante = Math.max(0, resAtual - reducaoRes);

            if (danoRestante > resBaseAntesGolpe) {
                danoHp = danoRestante - resBaseAntesGolpe;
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

    let legendaClash = `*${skillNomeFormatado}*\n\n` +
                       `> Atk: ${partesClash.join(' + ')} = ${clashTotal}\n\n` +
                       `${textoResumoClash}\n\n` +
                       `${linhaResClash}\n` +
                       `${linhaHpClash}`;

    if (degradacoesRestantes.length) {
        const blocoDegClash = recalcularDegradacoesNaDefesa(jogadorArena, degradacoesRestantes, danoRestante);
        if (blocoDegClash) {
            legendaClash += `\n\n${blocoDegClash}`;
        }
    }

    return { ok: true, tipo: acao.tipo, skill, legenda: legendaClash, checarDerrota: true };
}

module.exports = {
    executarDefClash
};
