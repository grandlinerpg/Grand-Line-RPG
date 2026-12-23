const {
    obterEfeitosSkill,
    buscarEfeitoNoBanco,
    obterDadosMaestriaEfeito,
    efeitoExigePassarRes,
    obterDuracaoSkillMaestria,
    obterMaiorDuracaoEfeitosSkill,
    aplicarEFormatarEfeitosSkill
} = require('./combo_efeitos');

function executarSupEquip(ctx) {
    const {
        arenaAtiva,
        bancoEfeitos,
        acao,
        skill,
        skillId,
        categoriaSkill,
        skillRank,
        cooldownBaseSkill,
        skillNomeFormatado,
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
        normalizar,
        obterCustoEssencia,
        obterAtributoBaseSkill,
        obterAtributoEquipamento,
        registrarGastoStmNoTurno,
        garantirListaEquipamentos,
        garantirListaSuportes,
        calcularEssencias
    } = helpers;

    const ehEquip = acao.tipo === 'equip';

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

    const ehSuplementar = categoriaSkill === 'suplementar';
    const temEfeitoPassarRes = ehSuplementar && obterEfeitosSkill(skill).some(item => {
        const dadosEfeito = buscarEfeitoNoBanco(bancoEfeitos, item);
        const dadosMaestria = obterDadosMaestriaEfeito(dadosEfeito, levelSkillJogador);
        return efeitoExigePassarRes(dadosEfeito, dadosMaestria);
    });

    const powSkill = temEfeitoPassarRes ? obterAtributoBaseSkill(skill, 'atk', levelSkillJogador) : 0;
    const powTotal = powSkill + forAtual;
    const resAlvoSup = Number(oponenteArena.res) || 0;
    const passouResSup = temEfeitoPassarRes ? (powTotal > resAlvoSup) : true;

    let textoAcertoSup = '';
    let sorteSup = 0;
    let acertouSup = true;

    if (ehSuplementar) {
        const dexAtual = Number(jogadorArena.dex) || 0;
        const agiAlvo = Number(oponenteArena.agi) || 0;
        const acertoBase = Math.max(0, Number(ATRIBUTOS_RANK[skillRank]?.precisao) || 0);
        const diffAcerto = dexAtual - agiAlvo;
        const acertoTotal = Math.min(100, Math.max(0, acertoBase + diffAcerto));
        const sinalAcerto = diffAcerto < 0 ? '-' : '+';
        textoAcertoSup = `${acertoBase} ${sinalAcerto} ${Math.abs(diffAcerto)} = ${acertoTotal}%`;

        sorteSup = Math.floor(Math.random() * 100) + 1;
        acertouSup = sorteSup === 1 ? false : (sorteSup === 100 ? true : sorteSup > (100 - acertoTotal));
    }

    const cabecalhoSup = [];
    if (temEfeitoPassarRes) {
        cabecalhoSup.push(`> Pow: ${powSkill} + ${forAtual} (For) = ${powTotal}`);
    }
    if (ehSuplementar) {
        cabecalhoSup.push(`> Acerto: ${textoAcertoSup}`);
    }

    if (ehSuplementar && !acertouSup) {
        const legendaErroSup = `*${skillNomeFormatado}*\n\n` +
                               `${cabecalhoSup.join('\n')}\n\n` +
                               `A habilidade errou o adversário e não aplicou efeitos.\n\n` +
                               `> Sorte: ${sorteSup}`;
        return { ok: true, tipo: acao.tipo, skill, legenda: legendaErroSup, checarDerrota: true };
    }

    let legendaSup = `*${skillNomeFormatado}*`;
    if (cabecalhoSup.length) {
        legendaSup += `\n\n${cabecalhoSup.join('\n')}`;
    }
    if (descricaoSup) {
        legendaSup += `\n\n${descricaoSup}`;
    }
    if (ehSuplementar) {
        legendaSup += `\n\n> Sorte: ${sorteSup}`;
    }

    const alvoEfeitosSup = categoriaSkill === 'suporte' ? jogadorArena : oponenteArena;
    const blocoEfeitosSup = aplicarEFormatarEfeitosSkill(
        skill,
        bancoEfeitos,
        alvoEfeitosSup,
        turnoAtual,
        ehSuplementar,
        0,
        null,
        levelSkillJogador,
        duracaoSkill,
        passouResSup
    );

    if (duracaoAtivaSup >= 1 && (!temEfeitoPassarRes || passouResSup || blocoEfeitosSup)) {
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

    if (blocoEfeitosSup) {
        legendaSup += `\n\n${blocoEfeitosSup}`;
    } else if (duracaoSkill >= 1 && (!temEfeitoPassarRes || passouResSup)) {
        legendaSup += `\n\n> Turno 1/${duracaoSkill}`;
    }

    return { ok: true, tipo: acao.tipo, skill, legenda: legendaSup, checarDerrota: true };
}

module.exports = {
    executarSupEquip
};
