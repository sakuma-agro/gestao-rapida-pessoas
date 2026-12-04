/* Temas por data (04/12/2026, pedido do Guilherme).
   Em cada época do ano a logo da LOP ganha um enfeite e depois volta sozinha
   ao normal. Só mexe na abertura, no login e no topo — documentos impressos
   e relatórios continuam com a marca original. A logo da SAKUMA nunca muda.
   Para um tema novo: acrescentar na lista abaixo (mês 1–12, dia inicial e final)
   e colocar as imagens na pasta img/ (e na lista ARQUIVOS do sw.js). */
(function () {
  var TEMAS = [
    { id: 'natal', mes: 12, de: 1, ate: 26,
      gorro: 'img/natal-gorro.v1.png',
      marca: 'img/lop-marca-natal.v1.png' }
  ];

  var hoje = new Date();
  var tema = null;
  for (var i = 0; i < TEMAS.length; i++) {
    var t = TEMAS[i];
    if (hoje.getMonth() + 1 === t.mes && hoje.getDate() >= t.de && hoje.getDate() <= t.ate) { tema = t; break; }
  }
  if (!tema) return;
  document.documentElement.classList.add('tema-' + tema.id);

  function aplicar() {
    var lobo = document.querySelector('#abertura .ab-lobo');
    if (lobo && tema.gorro && !lobo.querySelector('.ab-gorro')) {
      var g = document.createElement('img');
      g.className = 'ab-gorro'; g.src = tema.gorro; g.alt = '';
      lobo.appendChild(g);
    }
    var marcas = document.querySelectorAll('img.login-lop, img.topo-lop-logo');
    for (var j = 0; j < marcas.length; j++) marcas[j].src = tema.marca;
  }
  aplicar();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', aplicar);
})();
