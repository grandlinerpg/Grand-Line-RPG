const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const express = require('express');
const axios = require('axios');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');

// CONSTANTES E CONFIGURAÇÕES
const NUMERO_BOT = "5511918448331";
const FIREBASE_URL = "https://grand-line-rpg-dcda9-default-rtdb.firebaseio.com";
const AUTH_DIR = path.join(__dirname, 'auth_info_baileys');
const AUTH_FIREBASE_URL = `${FIREBASE_URL}/bot_auth_baileys.json`;
const RECOMPENSA_ARENA_SALDO = 5000;
const RECOMPENSA_ARENA_EXP = 500;

const GRUPO_COLISEU = "120363411146386806@g.us";
const GRUPO_QUIZ_JID = "120363409325935641@g.us";
const GRUPOS_ARENA = [
    "120363413442959158@g.us",
    "120363432609327730@g.us",
    "120363427539819874@g.us",
    "120363430639159195@g.us",
    "120363412001808092@g.us",
    "120363429534972500@g.us"
];

const GRUPOS_PERMITIDOS = [
    '120363408918568715@g.us',
    '120363408644122202@g.us',
    '120363411388017464@g.us'
];

// IMPORTAÇÃO DO MÓDULO DE LEVEL
const { processarGanhoExp, handleLevelCommands } = require('./commands/level');

// FUNÇÕES DE SUPORTE COMPARTILHADAS
async function obterTemporadaAtual() {
    try {
        const infoRes = await axios.get(`${FIREBASE_URL}/coliseu/info.json`);
        return infoRes.data?.temporada || 1;
    } catch (e) {
        return 1;
    }
}

function obterEmojiFaccao(faccao) {
    if (!faccao) return '';
    const faccaoLimpa = String(faccao).trim().toLowerCase();
    if (faccaoLimpa.includes('exército revolucionário') || faccaoLimpa.includes('exercito revolucionario')) return '⚔️';
    if (faccaoLimpa.includes('governo mundial')) return '⚓️';
    if (faccaoLimpa.includes('piratas') || faccaoLimpa.includes('pirata')) return '🏴‍‍☠️';
    return '';
}

function formatarJidPv(num) {
    if (!num) return null;
    const cleanNum = String(num).split('@')[0].split(':')[0].replace(/\D/g, '').trim();
    return cleanNum ? `${cleanNum}@s.whatsapp.net` : null;
}

function obterJidEfetivo(m, from) {
    const rawSender = m.key.participant || m.key.remoteJid || from;
    return rawSender.split('@')[0].split(':')[0].trim();
}

// PERSISTÊNCIA DA SESSÃO NO FIREBASE
async function restaurarAuthDoFirebase() {
    try {
        fs.mkdirSync(AUTH_DIR, { recursive: true });
        const res = await axios.get(AUTH_FIREBASE_URL);
        const arquivos = res.data;
        if (!arquivos || typeof arquivos !== 'object') return;

        for (const [nomeCodificado, conteudoBase64] of Object.entries(arquivos)) {
            const nomeArquivo = decodeURIComponent(nomeCodificado);
            if (!conteudoBase64) continue;
            fs.writeFileSync(path.join(AUTH_DIR, nomeArquivo), Buffer.from(conteudoBase64, 'base64'));
        }
        console.log('[Auth] Sessão restaurada do Firebase.');
    } catch (err) {
        console.error('[Auth] Falha ao restaurar sessão do Firebase:', err.message);
    }
}

async function salvarAuthNoFirebase() {
    try {
        if (!fs.existsSync(AUTH_DIR)) return;
        const arquivos = fs.readdirSync(AUTH_DIR);
        const payload = {};

        for (const arquivo of arquivos) {
            const caminho = path.join(AUTH_DIR, arquivo);
            if (fs.statSync(caminho).isFile()) {
                const conteudo = fs.readFileSync(caminho).toString('base64');
                payload[encodeURIComponent(arquivo)] = conteudo;
            }
        }

        await axios.put(AUTH_FIREBASE_URL, payload);
    } catch (err) {
        console.error('[Auth] Falha ao salvar sessão no Firebase:', err.message);
    }
}

// EXPORTAÇÕES PARA OUTROS MÓDULOS PODEREM USAR
module.exports = {
    FIREBASE_URL,
    RECOMPENSA_ARENA_SALDO,
    RECOMPENSA_ARENA_EXP,
    GRUPO_COLISEU,
    GRUPO_QUIZ_JID,
    GRUPOS_ARENA,
    GRUPOS_PERMITIDOS,
    obterTemporadaAtual,
    obterEmojiFaccao,
    formatarJidPv,
    obterJidEfetivo,
    processarGanhoExp
};

// IMPORTAÇÃO DOS MÓDULOS DE COMANDOS
const { handleInfoCommands } = require('./commands/info');
const { handleEfeitosCommands } = require('./commands/efeitos');
const { handleInventarioCommands } = require('./commands/inventario');
const { handleInfohabCommands } = require('./commands/infohab');
const { handleDesafiosCommands } = require('./commands/desafios');
const { handleQuizCommands, dispararQuizNoGrupo } = require('./commands/quiz');
const { handleCombatesCommands } = require('./commands/combates');
const { handleAtividadesCommands } = require('./commands/atividades_lista');
const { handleVincularCommands } = require('./commands/vincular');
const { handleViagemCommands } = require('./commands/viagem');
const { handleMapaCommands } = require('./commands/mapa');
const { handleLocalizacaoCommands } = require('./commands/localizacao');
const { handleAtividadesInfoCommands } = require('./commands/atividades_info');
const { handleResetCommand, executarResetAtividades } = require('./commands/reset');
const { handleComboCommands } = require('./commands/combo');

// PROTEÇÃO CONTRA ERROS NÃO CAPTURADOS
process.on('uncaughtException', (err) => {
    console.error('❌ [uncaughtException]:', err);
});

process.on('unhandledRejection', (err) => {
    console.error('❌ [unhandledRejection]:', err);
});

// SERVIDOR WEB + AUTO-PING
const app = express();
const PORT = process.env.PORT || 3000;
const RENDER_URL = process.env.RENDER_EXTERNAL_URL;

app.get('/', (req, res) => res.send('⚔️ Bot Grand Line RPG Online na Render!'));
app.listen(PORT, () => {
    console.log(`[Web] Servidor ativo na porta ${PORT}`);
    if (RENDER_URL) {
        setInterval(async () => {
            try {
                await axios.get(RENDER_URL);
            } catch (err) {
                console.error('[Auto-Ping] Erro:', err.message);
            }
        }, 10 * 60 * 1000);
    }
});

// CONTROLE DE SESSÃO E CRONS
let sockAtual = null;
let cronRegistrado = false;
let tentativasReconexao = 0;

function iniciarCrons() {
    if (cronRegistrado) return;
    cronRegistrado = true;

    cron.schedule('0 21 * * *', () => {
        if (!sockAtual) return;
        console.log('⏰ [CRON] Iniciando Quiz Automático das 21:00 (Horário de Brasília)...');
        dispararQuizNoGrupo(GRUPO_QUIZ_JID, sockAtual);
    }, {
        scheduled: true,
        timezone: "America/Sao_Paulo"
    });

    cron.schedule('0 2 * * 0', () => {
        if (!sockAtual) return;
        console.log('⏰ [CRON] Executando reset semanal das atividades...');
        executarResetAtividades(sockAtual);
    }, {
        scheduled: true,
        timezone: "America/Sao_Paulo"
    });
}

// INICIALIZAÇÃO DO BOT WHATSAPP
async function connectToWhatsApp() {
    await restaurarAuthDoFirebase();
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: false
    });

    sockAtual = sock;

    sock.ev.on('creds.update', async () => {
        await saveCreds();
        await salvarAuthNoFirebase();
    });

    if (!sock.authState.creds.registered) {
        setTimeout(async () => {
            try {
                const code = await sock.requestPairingCode(NUMERO_BOT);
                console.log(`🔑 CÓDIGO DE PAREAMENTO: ${code}`);
            } catch (err) {
                console.error('[Pareamento] Erro:', err.message);
            }
        }, 5000);
    }

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
            console.log(`[WhatsApp] Conexão fechada (código: ${statusCode}). Reconectar: ${shouldReconnect}`);

            if (shouldReconnect) {
                tentativasReconexao += 1;
                const delayMs = Math.min(30000, tentativasReconexao * 3000);
                setTimeout(() => connectToWhatsApp(), delayMs);
            } else {
                console.log('[WhatsApp] Sessão encerrada (loggedOut). Limpando credenciais para novo pareamento.');
                await axios.delete(AUTH_FIREBASE_URL).catch(() => {});
                fs.rmSync(AUTH_DIR, { recursive: true, force: true });
            }
        } else if (connection === 'open') {
            tentativasReconexao = 0;
            console.log('✅ [WhatsApp] Bot conectado!');
            await salvarAuthNoFirebase();
            iniciarCrons();
        }
    });

    sock.ev.on('messages.upsert', async (chatUpdate) => {
        try {
            if (!chatUpdate.messages || !chatUpdate.messages[0]) return;
            const m = chatUpdate.messages[0];
            if (m.key.fromMe || !m.message) return;

            const rawText = m.message.conversation ||
                            m.message.extendedTextMessage?.text ||
                            m.message.imageMessage?.caption ||
                            m.message.videoMessage?.caption || '';

            const text = rawText.trim().toLowerCase();
            const from = m.key.remoteJid;

            if (!text) return;

            // ENCAMINHAMENTO PARA MÓDULOS DE COMANDOS
            if (handleLevelCommands && await handleLevelCommands(sock, m, text, from)) return;
            if (await handleQuizCommands(sock, m, text, from)) return;
            if (await handleInfoCommands(sock, m, text, from)) return;
            if (await handleInfohabCommands(sock, m, text, from)) return;
            if (await handleEfeitosCommands(sock, m, text, from)) return;
            if (await handleDesafiosCommands(sock, m, text, from)) return;
            if (await handleAtividadesCommands(sock, m, text, from)) return;
            if (await handleViagemCommands(sock, m, text, from)) return;
            if (await handleMapaCommands(sock, m, text, from)) return;
            if (await handleLocalizacaoCommands(sock, m, text, from)) return;
            if (await handleCombatesCommands(sock, m, text, from)) return;
            if (await handleVincularCommands(sock, m, text, from)) return;
            if (await handleResetCommand(sock, m, text, from)) return;
            if (await handleInventarioCommands(sock, m, text, from)) return;
            if (await handleAtividadesInfoCommands(sock, m, text, from)) return;
            if (await handleComboCommands(sock, m, text, from)) return;

        } catch (err) {
            console.error('❌ Erro no processamento:', err);
        }
    });
}

connectToWhatsApp();
