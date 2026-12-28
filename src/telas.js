// Telas de monitoramento liberadas ao perfil "Monitor" (papel 'visualizador'). Os demais perfis acessam todas.
const TELAS = ['mapa', 'cameras'];

const podeTela = (usuario, tela) => usuario.papel !== 'visualizador' || (usuario.telas ?? TELAS).includes(tela);

/** Acionar comando de rede: admin sempre; monitor só com o comando liberado e a tela Painel. */
const podeAcionar = (usuario, liberado) => usuario.papel !== 'visualizador' || (podeTela(usuario, 'mapa') && !!liberado);

/** Telas a gravar no cadastro do usuário; null quando um monitor não tem nenhuma tela válida. */
function telasDoCadastro(papel, telas) {
  if (papel !== 'visualizador') return TELAS;
  const escolhidas = TELAS.filter((t) => Array.isArray(telas) && telas.includes(t));
  return escolhidas.length ? escolhidas : null;
}

module.exports = { TELAS, podeTela, podeAcionar, telasDoCadastro };
