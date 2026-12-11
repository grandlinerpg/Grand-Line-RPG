:root {
  --bg: #090b10;
  --panel: rgba(18, 22, 33, 0.92);
  --panel-2: rgba(25, 31, 46, 0.92);
  --gold: #f6d365;
  --gold-dim: rgba(246, 211, 101, 0.26);
  --gold-strong: rgba(246, 211, 101, 0.55);
  --text: #eef1f7;
  --muted: #9aa4bc;
  --hp: #e64c4c;
  --stm: #38bdf8;
  --res: #f59e0b;
  --emerald: #22c55e;
  --danger: #ef4444;
  --purple: #a855f7;
  --radius: 12px;
}

* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  background: radial-gradient(circle at top, #171d2e 0%, var(--bg) 62%);
  color: var(--text);
  font-family: 'Inter', system-ui, sans-serif;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
}

h1, h2, h3, .cinzel { font-family: 'Cinzel', serif; letter-spacing: 0.04em; }

.hidden { display: none !important; }
.muted { color: var(--muted); font-size: 0.84rem; }

/* Topbar */
.topbar {
  background: var(--panel);
  border: 1px solid var(--gold-dim);
  border-radius: var(--radius);
  padding: 10px 14px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.topbar-left, .topbar-center, .topbar-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.brand-title { font-size: 1.08rem; color: var(--gold); margin-right: 6px; }

.control-group {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8rem;
  color: var(--muted);
}
.control-group select, .search-input, .field input, .field select {
  background: #0e121d;
  color: var(--text);
  border: 1px solid var(--gold-dim);
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 0.84rem;
  outline: none;
}
.control-group select:focus, .search-input:focus, .field input:focus, .field select:focus {
  border-color: var(--gold);
}

.badge {
  padding: 4px 9px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.badge-gold { color: var(--gold); border-color: var(--gold-dim); background: rgba(246, 211, 101, 0.1); }
.badge-live { color: #86efac; border-color: rgba(34, 197, 94, 0.4); background: rgba(34, 197, 94, 0.12); }

.turn-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(246, 211, 101, 0.09);
  border: 1px solid var(--gold-dim);
  font-size: 0.82rem;
}
.turn-pill strong { color: var(--gold); }
.turn-pill .sep { color: var(--gold-dim); }

/* Buttons */
.btn {
  border: none;
  border-radius: 8px;
  padding: 7px 13px;
  font-weight: 600;
  font-size: 0.82rem;
  cursor: pointer;
  transition: transform 0.12s ease, opacity 0.12s ease, border-color 0.12s ease;
}
.btn:hover:not(:disabled) { transform: translateY(-1px); }
.btn:disabled { opacity: 0.42; cursor: not-allowed; }
.btn-sm { padding: 6px 10px; font-size: 0.78rem; }
.btn-xs { padding: 4px 8px; font-size: 0.72rem; border-radius: 6px; }
.btn-gold { background: linear-gradient(135deg, #f6d365, #d4a438); color: #111318; }
.btn-emerald { background: linear-gradient(135deg, #22c55e, #15803d); color: #fff; }
.btn-danger { background: linear-gradient(135deg, #ef4444, #b91c1c); color: #fff; }
.btn-purple { background: linear-gradient(135deg, #a855f7, #7e22ce); color: #fff; }
.btn-sky { background: linear-gradient(135deg, #38bdf8, #0284c7); color: #0b111d; }
.btn-outline {
  background: transparent;
  color: var(--text);
  border: 1px solid var(--gold-dim);
}
.btn-outline:hover:not(:disabled) { border-color: var(--gold); color: var(--gold); }

/* Main 3-Column Arena */
.arena-layout {
  display: grid;
  grid-template-columns: 310px minmax(360px, 1fr) 310px;
  gap: 12px;
  flex: 1;
  min-height: 430px;
}

/* Fighter Panel */
.fighter-panel {
  background: var(--panel);
  border: 1px solid var(--gold-dim);
  border-radius: var(--radius);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.fighter-panel.active-turn {
  border-color: var(--gold);
  box-shadow: 0 0 20px rgba(246, 211, 101, 0.16);
}
.fighter-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  text-align: center;
  font-size: 0.9rem;
}

.fighter-head {
  display: flex;
  gap: 10px;
  align-items: center;
}
.fighter-avatar {
  width: 68px;
  height: 68px;
  border-radius: 10px;
  object-fit: cover;
  border: 1px solid var(--gold-strong);
  background: #0d1018;
  flex-shrink: 0;
}
.fighter-meta { flex: 1; min-width: 0; }
.fighter-name {
  font-family: 'Cinzel', serif;
  font-size: 0.98rem;
  color: var(--gold);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fighter-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 0.76rem;
  color: var(--muted);
}
.essencia-tag {
  background: rgba(246, 211, 101, 0.14);
  color: var(--gold);
  border: 1px solid var(--gold-dim);
  padding: 2px 7px;
  border-radius: 999px;
  font-weight: 700;
}

.bars { display: flex; flex-direction: column; gap: 7px; }
.bar-row { display: flex; flex-direction: column; gap: 3px; }
.bar-label {
  display: flex;
  justify-content: space-between;
  font-size: 0.75rem;
  font-weight: 600;
}
.bar-track {
  height: 9px;
  background: rgba(255, 255, 255, 0.08);
  border-radius: 999px;
  overflow: hidden;
}
.bar-fill { height: 100%; border-radius: 999px; transition: width 0.25s ease; }
.bar-hp { background: linear-gradient(90deg, #dc2626, #f87171); }
.bar-stm { background: linear-gradient(90deg, #0284c7, #38bdf8); }
.bar-res { background: linear-gradient(90deg, #d97706, #fbbf24); }

.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}
.stat-box {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  padding: 6px 4px;
  text-align: center;
}
.stat-box span { display: block; font-size: 0.68rem; color: var(--muted); }
.stat-box strong { font-size: 0.92rem; color: var(--text); }

.fighter-section {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.fighter-section-title {
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--gold);
}
.chip-list { display: flex; flex-wrap: wrap; gap: 5px; }
.chip {
  font-size: 0.73rem;
  padding: 3px 7px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.chip-effect { border-color: rgba(168, 85, 247, 0.45); background: rgba(168, 85, 247, 0.14); }
.chip-equip { border-color: var(--gold-dim); background: rgba(246, 211, 101, 0.1); }
.chip-sup { border-color: rgba(56, 189, 248, 0.45); background: rgba(56, 189, 248, 0.12); }
.chip-cd { border-color: rgba(239, 68, 68, 0.45); background: rgba(239, 68, 68, 0.12); color: #fca5a5; }
.chip-stm { border-color: rgba(56, 189, 248, 0.3); color: #bae6fd; }

/* Center Feed */
.battle-center {
  background: var(--panel);
  border: 1px solid var(--gold-dim);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  max-height: 540px;
}
.turn-banner {
  background: linear-gradient(90deg, rgba(246, 211, 101, 0.16), rgba(246, 211, 101, 0.04));
  border-bottom: 1px solid var(--gold-dim);
  padding: 9px 14px;
  font-family: 'Cinzel', serif;
  font-size: 0.9rem;
  color: var(--gold);
  text-align: center;
}
.pending-alert {
  background: rgba(239, 68, 68, 0.16);
  border-bottom: 1px solid rgba(239, 68, 68, 0.45);
  color: #fecaca;
  padding: 8px 14px;
  font-size: 0.82rem;
  text-align: center;
  font-weight: 600;
}

.battle-log {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.log-card {
  background: var(--panel-2);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-left: 3px solid var(--gold);
  border-radius: 10px;
  padding: 10px 12px;
  display: flex;
  gap: 12px;
  align-items: flex-start;
}
.log-card.log-system { border-left-color: #38bdf8; background: rgba(56, 189, 248, 0.08); }
.log-card.log-turn { border-left-color: var(--gold); background: rgba(246, 211, 101, 0.09); }
.log-card.log-win { border-left-color: var(--emerald); background: rgba(34, 197, 94, 0.12); }
.log-card.log-atk { border-left-color: #ef4444; }
.log-card.log-def { border-left-color: #38bdf8; }
.log-card.log-clash { border-left-color: #f59e0b; }
.log-card.log-sup { border-left-color: #a855f7; }
.log-card.log-equip { border-left-color: var(--gold); }

.log-img {
  width: 96px;
  height: 64px;
  object-fit: cover;
  border-radius: 8px;
  border: 1px solid var(--gold-dim);
  flex-shrink: 0;
}
.log-body { flex: 1; min-width: 0; font-size: 0.84rem; line-height: 1.45; }
.log-meta {
  display: flex;
  justify-content: space-between;
  font-size: 0.72rem;
  color: var(--muted);
  margin-bottom: 4px;
}
.log-title { font-family: 'Cinzel', serif; color: var(--gold); font-size: 0.9rem; margin-bottom: 4px; }
.log-quote {
  border-left: 2px solid var(--gold-dim);
  padding-left: 8px;
  margin: 3px 0;
  color: #dbe3f4;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.79rem;
}

/* Action Deck */
.action-deck {
  background: var(--panel);
  border: 1px solid var(--gold-dim);
  border-radius: var(--radius);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.combo-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(246, 211, 101, 0.06);
  border: 1px solid var(--gold-dim);
}
.combo-queue-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex: 1;
}
.combo-label {
  font-family: 'Cinzel', serif;
  font-size: 0.75rem;
  color: var(--gold);
  font-weight: 700;
}
.combo-queue-list { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.queue-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #141a29;
  border: 1px solid var(--gold-strong);
  border-radius: 999px;
  padding: 4px 9px;
  font-size: 0.76rem;
}
.queue-chip button {
  background: none;
  border: none;
  color: #fca5a5;
  cursor: pointer;
  font-weight: 700;
}
.combo-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.toggle-prox { display: inline-flex; align-items: center; gap: 5px; font-size: 0.78rem; color: var(--muted); cursor: pointer; }

.skills-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.tab {
  background: rgba(255, 255, 255, 0.05);
  color: var(--muted);
  border: 1px solid transparent;
  border-radius: 8px;
  padding: 6px 11px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}
.tab.active {
  color: var(--gold);
  border-color: var(--gold-dim);
  background: rgba(246, 211, 101, 0.12);
}

.skills-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(265px, 1fr));
  gap: 10px;
  max-height: 320px;
  overflow-y: auto;
  padding-right: 4px;
}
.skill-card {
  background: var(--panel-2);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  padding: 9px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  position: relative;
}
.skill-card.on-cd { opacity: 0.62; border-color: rgba(239, 68, 68, 0.35); }
.skill-card.equipped { border-color: var(--gold); }

.skill-top { display: flex; gap: 9px; align-items: center; }
.skill-thumb {
  width: 56px;
  height: 56px;
  border-radius: 8px;
  object-fit: cover;
  border: 1px solid var(--gold-dim);
  background: #0c0f17;
  flex-shrink: 0;
}
.skill-info { flex: 1; min-width: 0; }
.skill-name {
  font-family: 'Cinzel', serif;
  font-size: 0.85rem;
  color: var(--gold);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.skill-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
  font-size: 0.68rem;
}
.skill-tag {
  padding: 2px 5px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.07);
  color: var(--muted);
}
.skill-tag.gold { color: var(--gold); background: rgba(246, 211, 101, 0.12); }
.skill-tag.cd { color: #fca5a5; background: rgba(239, 68, 68, 0.16); }

.skill-desc {
  font-size: 0.76rem;
  color: #cbd5e1;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.skill-actions { display: flex; flex-wrap: wrap; gap: 5px; margin-top: auto; }

/* Modal */
.modal {
  position: fixed;
  inset: 0;
  background: rgba(5, 7, 11, 0.78);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  z-index: 50;
}
.modal-card {
  width: 100%;
  max-width: 480px;
  background: #121723;
  border: 1px solid var(--gold-strong);
  border-radius: 14px;
  overflow: hidden;
}
.modal-head, .modal-foot {
  padding: 12px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--gold-dim);
}
.modal-foot { border-bottom: none; border-top: 1px solid var(--gold-dim); justify-content: flex-end; gap: 8px; }
.modal-head h2 { font-size: 0.96rem; color: var(--gold); }
.icon-btn { background: none; border: none; color: var(--muted); font-size: 1.4rem; cursor: pointer; }
.modal-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 5px; flex: 1; }
.field label { font-size: 0.78rem; color: var(--muted); }
.field-row { display: flex; gap: 10px; }

/* Toasts */
.toast-container {
  position: fixed;
  right: 16px;
  bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 60;
  max-width: 360px;
}
.toast {
  background: #161c2c;
  border: 1px solid var(--gold-dim);
  border-left: 4px solid var(--gold);
  color: var(--text);
  padding: 10px 12px;
  border-radius: 9px;
  font-size: 0.82rem;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.toast.error { border-left-color: var(--danger); }
.toast.success { border-left-color: var(--emerald); }

@media (max-width: 1080px) {
  .arena-layout { grid-template-columns: 1fr; }
  .battle-center { order: 3; max-height: 440px; }
}
