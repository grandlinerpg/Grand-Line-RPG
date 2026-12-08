const {
    default: makeWASocket,
    initAuthCreds,
    BufferJSON,
    proto,
    DisconnectReason,
    fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const express = require('express');
const axios = require('axios');
const cron = require('node-cron');

// CONSTANTES E CONFIGURAÇÕES
const NUMERO_BOT = "5511943566512";
const FIREBASE_URL = "https://grand-line-rpg-dcda9-default-rtdb.firebaseio.com";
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

// IMPORTAÇÃO DO MÓDULO DE LEVEL (Ajuste o caminho se estiver em ./level ou ./commands/level)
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
    if (faccaoLimpa.includes('piratas') || faccaoLimpa.includes('pirata')) return '🏴‍☠️';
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

// CONTROLE DE PAREAMENTO, RECONEXÃO E AUTENTICAÇÃO FIREBASE
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let pairingRequested = false;
let cronsAgendados = false;

function sanitizeFirebaseKey(key) {
    return String(key ?? '').replace(/[.#$[\]/%]/g, '_');
}

function serializeAuthValue(data) {
    return JSON.stringify(data, BufferJSON.replacer);
}

function deserializeAuthValue(raw) {
    if (raw === null || raw === undefined) return null;
    const jsonStr = typeof raw === 'string'
        ? raw
        : (typeof raw === 'object' && typeof raw.data === 'string'
            ? raw.data
            : JSON.stringify(raw, BufferJSON.replacer));
    return JSON.parse(jsonStr, BufferJSON.reviver);
}

async function firebaseGet(path) {
    try {
        const res = await axios.get(`${FIREBASE_URL}/baileys_auth/${path}.json`);
        if (res.data === null || res.data === undefined) return null;
        return deserializeAuthValue(res.data);
    } catch (err) {
        if (err?.response?.status === 404) return null;
        console.error(`[Firebase Auth] Erro ao ler ${path}:`, err.message);
        return null;
    }
}

async function firebasePut(path, value) {
    if (value === null || value === undefined) {
        return firebaseDelete(path);
    }
    try {
        const serialized = serializeAuthValue(value);
        if (!serialized) {
            return firebaseDelete(path);
        }
        await axios.put(`${FIREBASE_URL}/baileys_auth/${path}.json`, { data: serialized });
    } catch (err) {
        if (err?.response?.status === 404) return;
        console.error(`[Firebase Auth] Erro ao salvar ${path}:`, err.message);
    }
}

async function firebaseDelete(path) {
    try {
        await axios.delete(`${FIREBASE_URL}/baileys_auth/${path}.json`);
    } catch (err) {
        if (err?.response?.status === 404) return;
        console.error(`[Firebase Auth] Erro ao remover ${path}:`, err.message);
    }
}

async function clearFirebaseAuth() {
    await firebaseDelete('creds');
    await firebaseDelete('keys');
}

function convertAppStateSyncKey(value) {
    if (!value || typeof value !== 'object') return value;
    const KeyDataClass = proto?.Message?.AppStateSyncKeyData || proto?.Message?.AppSyncKeyData;
    if (KeyDataClass && typeof KeyDataClass.fromObject === 'function') {
        try {
            return KeyDataClass.fromObject(value);
        } catch (err) {
            console.error('[Firebase Auth] Erro ao converter app-state-sync-key:', err.message);
        }
    }
    return value;
}

function isValidSessionRecord(value) {
    if (!value || typeof value !== 'object') return false;
    if (value._sessions && typeof value._sessions === 'object') {
        for (const entry of Object.values(value._sessions)) {
            if (!entry || typeof entry !== 'object' || !entry.chains || typeof entry.chains !== 'object') {
                return false;
            }
        }
    }
    return true;
}

async function useFirebaseAuthState() {
    const loadedCreds = await firebaseGet('creds');
    const hasValidSession = Boolean(loadedCreds?.noiseKey && loadedCreds?.signedIdentityKey);
    let creds = hasValidSession ? loadedCreds : initAuthCreds();

    if (!hasValidSession) {
        await firebasePut('creds', creds);
    }

    const keys = {
        get: async (type, ids) => {
            const safeType = sanitizeFirebaseKey(type);
            const data = {};
            for (const id of ids || []) {
                const safeId = sanitizeFirebaseKey(id);
                const keyPath = `keys/${safeType}/${safeId}`;
                let value = await firebaseGet(keyPath);

                if (value !== null && value !== undefined && type === 'session') {
                    if (!isValidSessionRecord(value)) {
                        await firebaseDelete(keyPath);
                        value = null;
                    }
                }

                if (value !== null && value !== undefined && type === 'app-state-sync-key') {
                    value = convertAppStateSyncKey(value);
                }

                if (value !== null && value !== undefined) {
                    data[id] = value;
                }
            }
            return data;
        },
        set: async (data) => {
            if (!data || typeof data !== 'object') return;
            for (const category of Object.keys(data)) {
                const safeCategory = sanitizeFirebaseKey(category);
                const entries = data[category] || {};
                for (const id of Object.keys(entries)) {
                    const safeId = sanitizeFirebaseKey(id);
                    const value = entries[id];
                    const keyPath = `keys/${safeCategory}/${safeId}`;
                    if (value === null || value === undefined) {
                        await firebaseDelete(keyPath);
                    } else {
                        await firebasePut(keyPath, value);
                    }
                }
            }
        }
    };

    const saveCreds = async () => {
        await firebasePut('creds', creds);
    };

    return {
        state: { creds, keys },
        saveCreds
    };
}

function isSessionConflictDisconnect(lastDisconnect) {
    const statusCode = lastDisconnect?.error?.output?.statusCode;
    if (statusCode === DisconnectReason.connectionReplaced) return true;
    const errorText = [
        lastDisconnect?.error?.message,
        lastDisconnect?.error?.output?.payload?.message,
        lastDisconnect?.error?.data?.content
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
    return errorText.includes('conflict') || errorText.includes('replaced');
}

// INICIALIZAÇÃO DO BOT WHATSAPP
async function connectToWhatsApp() {
    const { state, saveCreds } = await useFirebaseAuthState();
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        auth: state,
        printQRInTerminal: false,
        browser: ['Ubuntu', 'Chrome', '22.04.4']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if ((qr || connection === 'connecting') && !sock.authState.creds.registered && !pairingRequested) {
            pairingRequested = true;
            setTimeout(async () => {
                try {
                    const code = await sock.requestPairingCode(NUMERO_BOT);
                    console.log(`🔑 CÓDIGO DE PAREAMENTO: ${code}`);
                } catch (err) {
                    pairingRequested = false;
                    console.error('[Pareamento] Erro:', err.message);
                }
            }, 3000);
        }

        if (connection === 'close') {
            pairingRequested = false;
            const statusCode = lastDisconnect?.error?.output?.statusCode;

            if (statusCode === DisconnectReason.loggedOut) {
                console.log('[Conexão] Sessão desconectada (loggedOut). Limpando autenticação no Firebase...');
                await clearFirebaseAuth();
                pairingRequested = false;
                await delay(3000);
                connectToWhatsApp();
            } else if (isSessionConflictDisconnect(lastDisconnect)) {
                console.log('[Conexão] Conflito de sessão detectado. Aguardando 25s antes de reconectar...');
                await delay(25000);
                connectToWhatsApp();
            } else {
                await delay(10000);
                connectToWhatsApp();
            }
        } else if (connection === 'open') {
            pairingRequested = false;
            console.log('✅ [WhatsApp] Bot conectado!');

            if (!cronsAgendados) {
                cronsAgendados = true;

                cron.schedule('0 21 * * *', () => {
                    console.log('⏰ [CRON] Iniciando Quiz Automático das 21:00 (Horário de Brasília)...');
                    dispararQuizNoGrupo(GRUPO_QUIZ_JID, sock);
                }, {
                    scheduled: true,
                    timezone: "America/Sao_Paulo"
                });

                cron.schedule('0 2 * * 0', () => {
                    console.log('⏰ [CRON] Executando reset semanal das atividades (Segunda-feira 02:00)...');
                    executarResetAtividades(sock);
                }, {
                    scheduled: true,
                    timezone: "America/Sao_Paulo"
                });
            }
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
