const { reverterDegradacoesAtaque, recalcularDegradacoesNaDefesa } = require('./combo_efeitos');

function executarDefClash(ctx) {
    const {
        arenaAtiva,
        bancoHabilidades,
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

module.exports = {
    executarDefClash
};
