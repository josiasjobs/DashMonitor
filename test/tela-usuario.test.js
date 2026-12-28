const test = require('node:test');
const assert = require('node:assert');
const { autorizarComando, telaDoUsuario } = require('../src/tela-usuario');

/** `cx` falso: responde cada consulta pela tabela do FROM, aplicando os filtros por usuário pelos parâmetros. */
function banco({ usuarios = [], liberados = [], comandos = [], pontos = [], grupos = [], locais = [], salvos = [] }) {
  return {
    async query(sql, params = []) {
      const linhas = () => {
        if (/FROM usuarios/.test(sql)) return usuarios.filter((u) => u.id === params[0]);
        if (/FROM comandos/.test(sql)) {
          if (!/usuario_comandos/.test(sql)) return comandos;
          return comandos.filter((c) => liberados.some(([u, id]) => u === params[0] && id === c.id));
        }
        if (/FROM usuario_comandos/.test(sql)) return liberados.filter(([u, c]) => u === params[0] && c === Number(params[1]));
        if (/FROM pontos/.test(sql)) return pontos;
        if (/FROM grupos_grafico/.test(sql)) return grupos;
        if (/FROM locais/.test(sql)) return locais;
        if (/FROM usuario_layouts/.test(sql)) return salvos.filter((s) => s.usuario_id === params[0]);
        throw new Error(`consulta inesperada: ${sql}`);
      };
      return { rows: linhas() };
    },
  };
}

const admin = { id: 1, nome: 'Ana', papel: 'admin', telas: ['mapa', 'cameras'] };
const monitor = { id: 2, nome: 'Rui', papel: 'visualizador', telas: ['mapa'] };
const semPainel = { id: 3, nome: 'Bia', papel: 'visualizador', telas: ['cameras'] };

test('autorizarComando: admin aciona qualquer comando', async () => {
  const cx = banco({ usuarios: [admin] });
  assert.deepStrictEqual(await autorizarComando(cx, 1, '7'), admin);
});

test('autorizarComando: monitor só aciona o comando liberado a ele', async () => {
  const cx = banco({ usuarios: [monitor], liberados: [[2, 7], [9, 8]] });
  assert.deepStrictEqual(await autorizarComando(cx, 2, '7'), monitor);
  assert.strictEqual(await autorizarComando(cx, 2, '8'), null); // liberado a outro usuário
});

test('autorizarComando: monitor sem a tela Painel não aciona nem o liberado', async () => {
  const cx = banco({ usuarios: [semPainel], liberados: [[3, 7]] });
  assert.strictEqual(await autorizarComando(cx, 3, '7'), null);
});

test('autorizarComando: usuário excluído com a sessão ainda válida não aciona', async () => {
  assert.strictEqual(await autorizarComando(banco({ liberados: [[2, 7]] }), 2, '7'), null);
});

const cadastro = {
  locais: [{ id: 10 }, { id: 20 }],
  comandos: [{ id: 1, local_id: 10 }, { id: 2, local_id: 10 }, { id: 3, local_id: 20 }],
  liberados: [[2, 2]],
  pontos: [{ id: 5, card_posicao: 2, local_id: 10 }, { id: 6, card_posicao: null, local_id: 10 }],
  grupos: [{ id: 4, card_posicao: 0, local_id: 10 }],
};

test('telaDoUsuario: admin vê todos os comandos; itens separados por local e padrão ordenada', async () => {
  const tela = await telaDoUsuario(banco(cadastro), admin);
  assert.deepStrictEqual(tela.meus_comandos, [1, 2, 3]);
  assert.deepStrictEqual(tela.tela_itens, { 10: ['p5', 'p6', 'g4', 'c1', 'c2'], 20: ['c3'] });
  assert.deepStrictEqual(tela.tela_cards, { 10: [{ chave: 'g4', posicao: 0 }, { chave: 'p5', posicao: 2 }], 20: [] });
});

test('telaDoUsuario: monitor só recebe os comandos liberados', async () => {
  const tela = await telaDoUsuario(banco(cadastro), monitor);
  assert.deepStrictEqual(tela.meus_comandos, [2]);
  assert.deepStrictEqual(tela.tela_itens, { 10: ['p5', 'p6', 'g4', 'c2'], 20: [] });
});

test('telaDoUsuario: arrumação própria substitui a padrão e descarta comando sem liberação', async () => {
  const salvos = [{ usuario_id: 2, local_id: 10, cards: [{ chave: 'c1', posicao: 0 }, { chave: 'c2', posicao: 1 }] }];
  const tela = await telaDoUsuario(banco({ ...cadastro, salvos }), monitor);
  assert.deepStrictEqual(tela.tela_cards[10], [{ chave: 'c2', posicao: 1 }]);
});
