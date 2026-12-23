const { aplicarEFormatarEfeitosSkill } = require('./combo_efeitos');

function executarAtk(ctx) {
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
        oponenteArena,
        levelSkillJogador,
        forAtual,
        turnoAtual,
        errosAcao,
        helpers
    } = ctx;

    const {
        ATRIBUTOS_RANK,
        obterCustoEssencia,
        obterAtributoBaseSkill,
        obterPercentualResPorPropriedades,
        obterPropriedadesEfetivasSkill,
        registrarGastoStmNoTurno,
        resolverEquipamentoSkill,
        formatarErroEquipamento,
        calcularEssencias
    } = helpers;

    if (categoriaSkill !== 'ofensivo') {
        errosAcao.push(`❌ A habilidade "*${skill.nome}*" não é do tipo *Ofensivo*!`);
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

    if (arenaAtiva.acoesTurno[chaveTurnoJogador].atk) {
        errosAcao.push(`⚠️ Você já utilizou um *Ataque* neste turno!`);
    }

    const equipRes = resolverEquipamentoSkill(skill, jogadorArena, 'atk');
    if (!equipRes.valido) {
        errosAcao.push(formatarErroEquipamento(skill.nome, equipRes.requisitos));
    }

    const propsEfetivasSkill = obterPropriedadesEfetivasSkill(skill, equipRes, bancoHabilidades);

    const stmConsumo = Number(obterAtributoBaseSkill(skill, 'stm', levelSkillJogador)) || 2;
    const nomeChaveCd = String(skill.nome).trim();
    const cdAtualSkill = Number(jogadorArena.cooldowns[nomeChaveCd] || 0);

    if (cdAtualSkill > 0) {
        errosAcao.push(`⏳ A habilidade *${skill.nome}* está em cooldown por mais ${cdAtualSkill} turno(s)!`);
    }

    if (errosAcao.length > 0) {
        return { ok: false, erro: errosAcao.join('\n'), erros: errosAcao };
    }

    jogadorArena.essencias -= essenciaNecessaria;

    const percSkill = obterPercentualResPorPropriedades(propsEfetivasSkill);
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
    arenaAtiva.ataquePendenteSorte = sorte;
    arenaAtiva.ataquePendenteAcerto = acertoTotal;
    delete arenaAtiva.ataquePendenteDegradacoes;
    delete arenaAtiva.ataquePendenteEfeitos;
    delete arenaAtiva.ataquePendenteResDescontada;
    delete arenaAtiva.ataquePendenteDanoHp;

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

    arenaAtiva.ataquePendenteResDescontada = resAtualOp - resRestante;
    arenaAtiva.ataquePendenteDanoHp = hpAtualOp - hpRestante;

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
    const efeitosAplicados = [];
    const blocoEfeitosAtk = aplicarEFormatarEfeitosSkill(
        skill,
        bancoEfeitos,
        oponenteArena,
        turnoAtual,
        true,
        ataqueTotal,
        degradacoesAplicadas,
        levelSkillJogador,
        0,
        passouRes,
        efeitosAplicados
    );
    if (degradacoesAplicadas.length) {
        arenaAtiva.ataquePendenteDegradacoes = degradacoesAplicadas;
    }
    if (efeitosAplicados.length) {
        arenaAtiva.ataquePendenteEfeitos = efeitosAplicados;
    }
    if (blocoEfeitosAtk) {
        legendaAtk += `\n\n${blocoEfeitosAtk}`;
    }

    return { ok: true, tipo: acao.tipo, skill, legenda: legendaAtk, checarDerrota: false };
}

module.exports = {
    executarAtk
};
