// As telas têm endereços de verdade (/painel, /mon/painel/1...): abrir ou recarregar um deles devolve a aplicação, e o
// roteador do navegador (public/js/app.js) escolhe a tela. API, uploads e arquivos que não existem continuam 404.
const path = require('path');

module.exports = function spa(diretorioPublico) {
  const pagina = path.join(diretorioPublico, 'index.html');
  return (req, res, next) => {
    const naoEhTela = !['GET', 'HEAD'].includes(req.method) || /^\/(api|uploads|ws)(\/|$)/.test(req.path) || path.extname(req.path);
    return naoEhTela ? next() : res.sendFile(pagina);
  };
};
