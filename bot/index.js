const { 
    default: makeWASocket,
    DisconnectReason,
    fetchLatestBaileysVersion,
    initAuthCreds,
    BufferJSON,
    proto
} = require('@whiskeysockets/baileys');
const express = require('express');
const axios = require('axios');
const cron = require('node-cron');

// CONSTANTES E CONFIGURAÇÕES
const NUMERO_BOT = "5511943566512";
const FIREBASE_URL = "https://grand-line-rpg-dcda9-default-rtdb.firebaseio.com";
const AUTH_FIREBASE_PATH = `${FIREBASE_URL}/baileys_auth`;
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

// ==========================================
// AUTH STATE NO FIREBASE REALTIME DATABASE
// ==========================================
function sanitizeFirebaseKey(key) {
    return String(key).replace(/[.#$[\]/]/g, '_');
}

function serializeData(data) {
    return JSON.parse(JSON.stringify(data, BufferJSON.replacer));
}

function deserializeData(data) {
    if (!data) return null;
    return JSON.parse(JSON.stringify(data), BufferJSON.reviver);
}

async function limparSessaoFirebase() {
    try {
        await axios.delete(`${AUTH_FIREBASE_PATH}.json`);
        console.log('🗑️ [Auth Firebase] Sessão antiga removida do Firebase.');
    } catch (err) {
        console.error('[Auth Firebase] Erro ao limpar sessão:', err.message);
    }
}

async function useFirebaseAuthState() {
    let creds;
    try {
        const res = await axios.get(`${AUTH_FIREBASE_PATH}/creds.json`);
        creds = res.data ? deserializeData(res.data) : initAuthCreds();
    } catch (err) {
        console.error('[Auth Firebase] Erro ao carregar creds, iniciando novas:', err.message);
        creds = initAuthCreds();
    }

    const saveCreds = async (updatedCreds) => {
        try {
            const payload = serializeData(updatedCreds || creds);
            await axios.put(`${AUTH_FIREBASE_PATH}/creds.json`, payload);
        } catch (err) {
            console.error('[Auth Firebase] Erro ao salvar creds:', err.message);
        }
    };

    const keys = {
        get: async (type, ids) => {
            const safeType = sanitizeFirebaseKey(type);
            const result = {};

            await Promise.all(
                ids.map(async (id) => {
                    const safeId = sanitizeFirebaseKey(id);
                    try {
                        const res = await axios.get(`${AUTH_FIREBASE_PATH}/keys/${safeType}/${safeId}.json`);
                        let value = deserializeData(res.data);

                        if (type === 'app-state-sync-key' && value) {
                            value = proto.Message.AppStateSyncKeyData.fromObject(value);
                        }

                        if (value !== null && value !== undefined) {
                            result[id] = value;
                        }
                    } catch (err) {
                        console.error(`[Auth Firebase] Erro ao ler key ${type}/${id}:`, err.message);
                    }
                })
            );

            return result;
        },

        set: async (data) => {
            const tasks = [];

            for (const [type, idsMap] of Object.entries(data || {})) {
                const safeType = sanitizeFirebaseKey(type);

                for (const [id, value] of Object.entries(idsMap || {})) {
                    const safeId = sanitizeFirebaseKey(id);
                    const url = `${AUTH_FIREBASE_PATH}/keys/${safeType}/${safeId}.json`;

                    if (value === null || value === undefined) {
                        tasks.push(
                            axios.delete(url).catch((err) => {
                                console.error(`[Auth Firebase] Erro ao apagar key ${type}/${id}:`, err.message);
                            })
                        );
                    } else {
                        tasks.push(
                            axios.put(url, serializeData(value)).catch((err) => {
                                console.error(`[Auth Firebase] Erro ao salvar key ${type}/${id}:`, err.message);
                            })
                        );
                    }
                }
            }

            await Promise.all(tasks);
        }
    };

    return {
        state: { creds, keys },
        saveCreds
    };
}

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

// CONTROLE DE PAREAMENTO E RECONEXÃO
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let pairingRequested = false;
let cronsAgendados = false;
let isConnecting = false;

// INICIALIZAÇÃO DO BOT WHATSAPP
async function connectToWhatsApp() {
    if (isConnecting) return;
    isConnecting = true;

    try {
        const { state, saveCreds } = await useFirebaseAuthState();
        const { version } = await fetchLatestBaileysVersion();

        const sock = makeWASocket({
            version,
            auth: state,
            printQRInTerminal: false,
            browser: ['Ubuntu', 'Chrome', '22.04.4']
        });

        sock.ev.on('creds.update', async (newCreds) => {
            Object.assign(state.creds, newCreds);
            await saveCreds(state.creds);
        });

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
                isConnecting = false;

                const statusCode = lastDisconnect?.error?.output?.statusCode;
                const isLoggedOut = statusCode === DisconnectReason.loggedOut;

                if (isLoggedOut) {
                    console.log('[Conexão] Sessão desconectada (loggedOut). Limpando Firebase e permitindo novo pareamento...');
                    await limparSessaoFirebase();
                    await delay(3000);
                    connectToWhatsApp();
                } else {
                    console.log(`[Conexão] Queda temporária (status: ${statusCode || 'desconhecido'}). Reconectando...`);
                    await delay(10000);
                    connectToWhatsApp();
                }
            } else if (connection === 'open') {
                pairingRequested = false;
                isConnecting = false;
                console.log('✅ [WhatsApp] Bot conectado usando sessão do Firebase!');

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
    } catch (err) {
        isConnecting = false;
        console.error('❌ [Conexão] Falha crítica ao iniciar socket:', err.message);
        await delay(10000);
        connectToWhatsApp();
    }
}

connectToWhatsApp();
