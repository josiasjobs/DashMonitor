// Biblioteca de ícones das categorias de sensores (SVG de traço 24x24, embutidos: funciona sem internet).
// Cada item: [chave, nome exibido, conteúdo do SVG]. A chave é o que fica gravado em categorias.icone.
const LISTA = [
  ['generico', 'Círculo', '<circle cx="12" cy="12" r="4"/>'],
  ['presenca', 'Pessoa em movimento', '<circle cx="12" cy="6" r="2.5"/><path d="M12 9v6M8 21l4-6 4 6M7 12h10"/>'],
  ['sirene', 'Sirene', '<path d="M6 18v-6a6 6 0 0 1 12 0v6M4 18h16v3H4zM12 2v2M3.5 6.5l1.5 1M20.5 6.5 19 7.5"/>'],
  ['motor', 'Motor / engrenagem', '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"/>'],
  ['nivel', 'Gota com nível', '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/><path d="M8 15h8"/>'],
  ['porta', 'Porta', '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18"/><circle cx="14.5" cy="12" r=".8"/>'],
  ['bomba', 'Relógio / bomba', '<circle cx="12" cy="12" r="8"/><path d="M12 4v8l5 3"/>'],
  ['iluminacao', 'Lâmpada', '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>'],
  ['alarme', 'Alerta', '<path d="M12 3 2 20h20L12 3zM12 10v4M12 17h.01"/>'],
  ['temperatura', 'Termômetro', '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>'],
  ['sensor', 'Sensor (ondas)', '<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2"/>'],
  ['camera', 'Câmera', '<path d="M3 8a2 2 0 0 1 2-2h2l1.5-2h7L17 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/>'],
  ['ventilador', 'Ventilador / exaustor', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="1.5"/><path d="M12 10.5V4M13.3 12.75 19 16M10.7 12.75 5 16"/>'],
  ['ar_condicionado', 'Ar-condicionado', '<rect x="3" y="5" width="18" height="8" rx="2"/><path d="M7 17c0 2 2 2 2 4M12 17c0 2 2 2 2 4M17 17c0 2 2 2 2 4"/>'],
  ['extintor', 'Extintor', '<path d="M9 8h6v13H9zM12 8V5M12 5h4l2-1M9 12h6"/>'],
  ['chama', 'Fogo / chama', '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z"/>'],
  ['gas', 'Botijão de gás', '<path d="M9 3h6M10 3v3M14 3v3M7 9a5 5 0 0 1 10 0v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z"/>'],
  ['gota', 'Água', '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>'],
  ['tanque', 'Caixa d\'água / tanque', '<path d="M5 5h14v14H5zM5 11c2 1.5 4-1.5 7 0s5 1.5 7 0"/>'],
  ['valvula', 'Válvula', '<path d="M3 12h4M17 12h4M7 8h10v8H7zM12 8V4M9 4h6"/>'],
  ['raio', 'Energia / raio', '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/>'],
  ['tomada', 'Tomada', '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 9v2M15 9v2M9 15h6"/>'],
  ['bateria', 'Bateria / nobreak', '<rect x="2" y="8" width="17" height="9" rx="2"/><path d="M22 11v3M6 11v3M10 11v3"/>'],
  ['interruptor', 'Interruptor', '<rect x="2" y="8" width="20" height="8" rx="4"/><circle cx="16" cy="12" r="2"/>'],
  ['botao', 'Botão', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>'],
  ['emergencia', 'Emergência', '<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z"/><path d="M12 8v5M12 16h.01"/>'],
  ['sino', 'Sino / campainha', '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>'],
  ['cadeado', 'Cadeado', '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'],
  ['chave', 'Chave', '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>'],
  ['escudo', 'Segurança', '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'],
  ['olho', 'Vigilância', '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'],
  ['pessoa', 'Pessoa', '<circle cx="12" cy="7" r="3"/><path d="M5 21a7 7 0 0 1 14 0"/>'],
  ['portao', 'Portão', '<path d="M3 4v17M21 4v17M3 9h18M3 16h18M8 9v7M12 9v7M16 9v7"/>'],
  ['janela', 'Janela', '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M12 3v18M4 12h16"/>'],
  ['casa', 'Edificação', '<path d="M3 11 12 3l9 8M5 10v10h14V10M10 20v-6h4v6"/>'],
  ['carro', 'Veículo', '<path d="M5 16v-5l2-5h10l2 5v5M3 16h18v3H3zM7 13h.01M17 13h.01"/>'],
  ['microfone', 'Interfone / som', '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'],
  ['wifi', 'Rede / sinal', '<path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19.5h.01"/>'],
  ['sol', 'Sol / luz externa', '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/>'],
  ['lua', 'Noite', '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>'],
  ['atividade', 'Atividade', '<path d="M3 12h4l3-8 4 16 3-8h4"/>'],
  ['ok', 'Normal / OK', '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>'],
];

const envolver = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;

/** chave -> SVG completo */
export const BIBLIOTECA = Object.fromEntries(LISTA.map(([k, , d]) => [k, envolver(d)]));
/** [{ chave, nome, svg }] na ordem de exibição do seletor */
export const LISTA_ICONES = LISTA.map(([chave, nome, d]) => ({ chave, nome, svg: envolver(d) }));
