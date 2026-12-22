import { getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
    getDatabase,
    ref,
    get
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const app = getApp();
const db = getDatabase(app);

const fichaContainer = document.getElementById("ficha-container");
let skillAtual = null;

// Tabela de valores de ATK/DEF por Rank e Nível (1 a 3) - preenchida a partir do nó base
export const MAESTRIA_VALORES = {};

// Custo por evolução conforme o Rank (1 a 5) - preenchido a partir do nó base
export const MAESTRIA_CUSTO_RANK = {};

let baseCache = null;
let basePromise = null;

export async function carregarBase(){
    if(baseCache) return baseCache;

    if(!basePromise){
        basePromise = get(ref(db, "base"))
            .then((snap) => {
                if(snap.exists()){
                    baseCache = snap.val();

                    const atributosRank = baseCache?.ATRIBUTOS_RANK || {};
                    for(const [rank, dados] of Object.entries(atributosRank)){
                        if(!dados) continue;

                        if(dados.maestria){
                            const niveis = {};
                            for(const [nivel, valor] of Object.entries(dados.maestria)){
                                if(valor !== null && valor !== undefined){
                                    niveis[nivel] = valor;
                                }
                            }
                            MAESTRIA_VALORES[rank] = niveis;
                        }

                        if(dados.custoMaestria !== null && dados.custoMaestria !== undefined){
                            MAESTRIA_CUSTO_RANK[rank] = dados.custoMaestria;
                        }
                    }
                }
                return baseCache;
            })
            .catch((err) => {
                basePromise = null;
                console.log("ERRO ao carregar nó base:", err);
                return null;
            });
    }

    return basePromise;
}

carregarBase();

async function carregarFichaHTML(){
    if(!fichaContainer){
        console.log("ERRO: ficha-container não encontrado");
        return;
    }

    const res = await fetch(
      location.pathname.includes("/guia/")
      ? "../perfil/ficha.html"
      : "perfil/ficha.html"
    );
    const html = await res.text();

    fichaContainer.insertAdjacentHTML(
        "beforeend",
        html
    );

    const closeBtn = document.getElementById("close-ficha");

    closeBtn?.addEventListener("click",()=>{
        const modal = document.getElementById("ficha-modal");
        if(modal){
            modal.style.display = "none";
        }
    });

    const img = document.getElementById("ficha-img");

    img?.addEventListener("click", () => {
        if(window.abrirCard && skillAtual){
            window.abrirCard(skillAtual);
        }
    });
}

async function carregarEfeitos(skill){
    const efeitoBox = document.getElementById("ficha-efeitoss");
    let temPassarRes = false;

    if(!efeitoBox){
        console.log("ERRO: ficha-efeitoss não existe");
        return false;
    }

    efeitoBox.innerHTML = "";

    if(!skill.efeito || skill.efeito.length === 0){
        efeitoBox.style.display = "none";
        return false;
    }

    let listaEfeitos = [];

    // NOVO FORMATO ARRAY
    if(Array.isArray(skill.efeito)){
        listaEfeitos = skill.efeito;
    }
    // COMPATIBILIDADE COM ANTIGO
    else if(typeof skill.efeito === "object"){
        listaEfeitos = Object.keys(skill.efeito);
    }
    else{
        listaEfeitos = [skill.efeito];
    }

    for(const id of listaEfeitos){
        const efeitoRef = ref(db,"efeitos/"+id);
        const snap = await get(efeitoRef);

        if(snap.exists()){
            const efeito = snap.val();

            if(efeito.passarRes === true){
                temPassarRes = true;
            }

            const span = document.createElement("span");

            if(efeito.figure){
                span.innerHTML = `
                    <img 
                    src="https://res.cloudinary.com/djh45admn/image/upload/v1784283109/${efeito.figure}.png"
                    class="efeito-icon">
                `;
            }else{
                span.innerHTML = efeito.emoji || "❔";
            }

            span.title = efeito.nome || "";

            // ABRIR FICHA DO EFEITO AO CLICAR
            span.style.cursor = "pointer";

            span.onclick = ()=>{
                if(window.abrirEfeito){
                    window.abrirEfeito(id);
                }else{
                    console.log("efeito.js não carregou");
                }
            };

            efeitoBox.appendChild(span);
        }
    }

    if(efeitoBox.children.length > 0){
        efeitoBox.style.display = "flex";
    }else{
        efeitoBox.style.display = "none";
    }

    return temPassarRes;
}

function atualizarLinha(idLinha, idTexto, valor){
    const linha = document.getElementById(idLinha);
    const texto = document.getElementById(idTexto);

    if(!linha || !texto) return;

    if(valor !== undefined && valor !== null && valor !== ""){
        texto.innerText = valor;
        linha.style.display = "";
    }else{
        linha.style.display = "none";
    }
}

window.abrirFicha = async function(
    skill,
    mostrarCusto = true,
    mostrarComprar = true,
    mostrarEditar = false,
    skillUid = null,
    bancoCategoria = "",
    sub = "",
    jaPossui = false
){
    if(!document.getElementById("ficha-modal")){
        await carregarFichaHTML();
    }

    skillAtual = skill;
    window.skillAtual = skill;
    window.skillUid = skillUid;
    window.skillCategoria = bancoCategoria;
    window.skillSub = sub;

    const modal = document.getElementById("ficha-modal");

    if(!modal){
        console.log("ERRO: ficha-modal não encontrado");
        return;
    }

    modal.style.display = "flex";

    const base = await carregarBase();

    // Busca nível atual da skill caso o jogador já possua
    let nivelSkill = 1;
    if(jaPossui){
        if(skill?.level !== undefined && skill?.level !== null && skill?.level !== ""){
            nivelSkill = Number(skill.level) || 1;
        }else{
            const uid = window.auth?.currentUser?.uid;
            if(uid && skillUid){
                const snapLevel = await get(ref(db, `players/${uid}/skills/${skillUid}/level`));
                nivelSkill = snapLevel.exists() ? (Number(snapLevel.val()) || 1) : 1;
            }
        }
    }
    nivelSkill = Math.min(Math.max(nivelSkill, 1), 3);

    // reseta linhas escondidas de outra skill
    document
    .querySelectorAll(".ficha-table tr")
    .forEach(linha=>{
        linha.style.display = "";
    });

    document
    .querySelectorAll(".ficha-atributo")
    .forEach(attr=>{
        attr.style.display = "";
    });

    const img = document.getElementById("ficha-img");

    if(img){
        img.src = `https://res.cloudinary.com/djh45admn/image/upload/v1781908673/${skill.img}.jpg`;
    }

    document.getElementById("ficha-nome").innerText = skill.nome || "-";
    document.getElementById("ficha-description").innerText = skill.description || "-";

    // =====================
    // EFEITO DA SKILL
    // =====================
    const temPassarRes = await carregarEfeitos(skill);

    // =====================
    // CUSTO DA SKILL
    // =====================
    const cost = document.getElementById("ficha-cost");

    if(cost){
        cost.innerText = `${skill.custo || 0} PTS`;
    }

    // =====================
    // RANK DA SKILL
    // =====================
    const rankEl = document.getElementById("ficha-rank");
    const rankValor = document.getElementById("ficha-rank-valor");

    if(skill.rank){
        rankValor.innerText = base?.ATRIBUTOS_RANK?.[Number(skill.rank)]?.nome || skill.rank;
        rankEl.style.display = "";
    }else{
        rankEl.style.display = "none";
    }

    // =====================
    // ATRIBUTOS DA SKILL
    // =====================
    function atualizarAtributo(idBloco, idTexto, valor){
        const bloco = document.getElementById(idBloco);
        const texto = document.getElementById(idTexto);

        if(!bloco || !texto) return;

        if(valor !== undefined && valor !== null && valor !== ""){
            texto.innerText = Number(valor).toLocaleString("pt-BR");
            bloco.style.display = "";
        }else{
            texto.innerText = "";
            bloco.style.display = "none";
        }
    }

    // =====================
    // VALORES PADRÃO POR RANK E MAESTRIA
    // =====================
    const rankNum = Number(skill.rank) || 1;
    const atributoRankAtual = base?.ATRIBUTOS_RANK?.[rankNum];
    const valorMaestriaAtual = atributoRankAtual?.maestria?.[nivelSkill] ?? MAESTRIA_VALORES[rankNum]?.[nivelSkill] ?? 2;
    const ehPassiva = skill.categoria === "Passiva";
    const permiteAtributosExtras = ["Passiva", "Suporte", "Suplementar"].includes(skill.categoria);
    const suplementarComPow = skill.categoria === "Suplementar" && temPassarRes;

    // STM: oculto se for Passiva; caso contrário exibe manual ou padrão do rank
    if(ehPassiva){
        atualizarAtributo("atributo-stm", "ficha-stm", null);
    }else{
        atualizarAtributo(
            "atributo-stm",
            "ficha-stm",
            skill.atributos?.stm !== "" && skill.atributos?.stm !== undefined
                ? skill.atributos.stm
                : atributoRankAtual?.stm
        );
    }

    // ATK somente ofensivo
    let atkFinal = null;
    if(skill.categoria === "Ofensivo"){
        const temAtkManual = skill.atributos?.atk !== "" && skill.atributos?.atk !== undefined && skill.atributos?.atk !== null;
        if(temAtkManual && nivelSkill === 1){
            atkFinal = skill.atributos.atk;
        }else{
            atkFinal = valorMaestriaAtual;
        }
    }
    atualizarAtributo("atributo-atk", "ficha-atk", atkFinal);

    // DEF somente defensivo
    let defFinal = null;
    if(skill.categoria === "Defensivo"){
        const temDefManual = skill.atributos?.def !== "" && skill.atributos?.def !== undefined && skill.atributos?.def !== null;
        if(temDefManual && nivelSkill === 1){
            defFinal = skill.atributos.def;
        }else{
            defFinal = valorMaestriaAtual;
        }
    }
    atualizarAtributo("atributo-def", "ficha-def", defFinal);

    // POW manual ou igual ATK/DEF (com maestria) se for Suplementar com efeito passarRes: true
    let powFinal = skill.atributos?.pow;
    if(suplementarComPow){
        const temPowManual = skill.atributos?.pow !== "" && skill.atributos?.pow !== undefined && skill.atributos?.pow !== null;
        if(temPowManual && nivelSkill === 1){
            powFinal = skill.atributos.pow;
        }else{
            powFinal = valorMaestriaAtual;
        }
    }
    atualizarAtributo(
        "atributo-pow",
        "ficha-pow",
        powFinal
    );

    // Atributos extras (Passiva, Suporte, Suplementar): só exibem se existirem em skill.atributos e forem != 0
    const atributosExtras = [
        ["str", "atributo-str", "ficha-str"],
        ["res", "atributo-res", "ficha-res"],
        ["agi", "atributo-agi", "ficha-agi"],
        ["dex", "atributo-dex", "ficha-dex"],
        ["hp",  "atributo-hp",  "ficha-hp"],
        ["sta", "atributo-sta", "ficha-sta"]
    ];

    for(const [chave, idBloco, idTexto] of atributosExtras){
        const rawVal = permiteAtributosExtras ? skill.atributos?.[chave] : null;
        const numVal = Number(rawVal);
        const temValorValido =
            permiteAtributosExtras &&
            rawVal !== undefined &&
            rawVal !== null &&
            rawVal !== "" &&
            !Number.isNaN(numVal) &&
            numVal !== 0;

        atualizarAtributo(idBloco, idTexto, temValorValido ? numVal : null);
    }

    let cooldownValor;

    if(ehPassiva){
        cooldownValor = null;
    }else if(skill.categoria === "Equipamento"){
        cooldownValor = skill.cooldown || "";
    }else{
        const cooldownBase = base?.ATRIBUTOS_RANK?.[Number(skill.rank)]?.cooldown ?? "-";
        cooldownValor =
            skill.cooldown !== ""
                ? (skill.cooldown ?? cooldownBase)
                : cooldownBase;
    }

    atualizarLinha(
        "linha-cooldown",
        "ficha-cooldown",
        cooldownValor
    );

    atualizarLinha(
        "linha-categoria",
        "ficha-categoria",
        skill.categoria
    );

    let propriedadeTexto = "";
    if(Array.isArray(skill.propriedade)){
        propriedadeTexto = skill.propriedade.filter(Boolean).join("\n");
    }else if(typeof skill.propriedade === "object" && skill.propriedade !== null){
        propriedadeTexto = Object.values(skill.propriedade).filter(Boolean).join("\n");
    }else if(skill.propriedade){
        propriedadeTexto = String(skill.propriedade);
    }

    atualizarLinha(
        "linha-propriedade",
        "ficha-propriedade",
        propriedadeTexto
    );

    atualizarLinha(
        "linha-alcance",
        "ficha-alcance",
        skill.alcance
    );

    atualizarLinha(
        "linha-alvos",
        "ficha-alvos",
        skill.alvos
    );

    // Precisão: valor próprio; no padrão, ofensivas e suplementares usam a base do rank
    let precisaoValor =
    (skill.precisao !== undefined && skill.precisao !== null && skill.precisao !== "")
        ? skill.precisao
        : undefined;

    if(precisaoValor === undefined && (skill.categoria === "Ofensivo" || skill.categoria === "Suplementar")){
        precisaoValor = base?.ATRIBUTOS_RANK?.[Number(skill.rank)]?.precisao;
    }

    atualizarLinha(
        "linha-precisao",
        "ficha-precisao",
        precisaoValor !== undefined
            ? `${precisaoValor}%`
            : null
    );

    atualizarLinha(
        "linha-degradation",
        "ficha-degradation",
        skill.degradation
    );

    const costBox = document.getElementById("ficha-cost");
    const nivelInfo = document.getElementById("ficha-nivel-info");
    const fichaBottom = document.querySelector("#ficha-modal .ficha-bottom");
    const buyBtn = document.querySelector("#ficha-modal #ficha-buy-btn");
    const maestriaBtn = document.getElementById("ficha-maestria-btn");
    const editBtn = document.querySelector("#ficha-modal #ficha-edit-btn");

    if(costBox){
        if(mostrarCusto && !jaPossui){
            costBox.style.display = "flex";
        }else{
            costBox.style.display = "none";
        }
    }

    if(nivelInfo){
        if(jaPossui){
            nivelInfo.innerText = `NÍVEL ${nivelSkill}`;
            nivelInfo.style.display = "flex";
        }else{
            nivelInfo.style.display = "none";
        }
    }

    if(buyBtn){
        if(mostrarComprar && !jaPossui){
            buyBtn.style.display = "block";
            buyBtn.onclick = () => {
                document
                    .getElementById("confirm-skill-modal")
                    .style.display = "flex";
            };
        }else{
            buyBtn.style.display = "none";
            buyBtn.onclick = null;
        }
    }

    if(maestriaBtn){
        const temMaestria = jaPossui && (skill.categoria === "Ofensivo" || skill.categoria === "Defensivo" || suplementarComPow);
        if(temMaestria){
            maestriaBtn.style.display = "block";
            maestriaBtn.onclick = () => {
                if(window.abrirMaestria){
                    window.abrirMaestria(skill, skillUid);
                }else{
                    console.log("abrirMaestria não definido");
                }
            };
        }else{
            maestriaBtn.style.display = "none";
            maestriaBtn.onclick = null;
        }
    }

    if(editBtn){
        const podeEditar = await verificarPermissao(3);

        if(mostrarEditar && podeEditar){
            editBtn.style.display = "block";
            editBtn.onclick = () => {
                if(window.abrirFichaEdit){
                    window.abrirFichaEdit();
                }else{
                    console.log("ficha-edit.js não carregou");
                }
            };
        }else{
            editBtn.style.display = "none";
            editBtn.onclick = null;
        }
    }

    if(fichaBottom){
        const temAlgoVisivel =
            (mostrarCusto && !jaPossui) ||
            (mostrarComprar && !jaPossui) ||
            jaPossui ||
            Boolean(editBtn && editBtn.style.display === "block");

        if(!temAlgoVisivel){
            fichaBottom.style.display = "none";
        }else{
            fichaBottom.style.display = "flex";
        }
    }
};
