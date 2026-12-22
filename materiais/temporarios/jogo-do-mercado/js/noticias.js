// Produtos, notícias prontas para as rodadas, preço esperado e o aviso de "mudou mais de uma coisa".
(function (raiz) {
  'use strict';

  const PRODUTOS = {
    cafe: { nome: 'Café', icone: '☕', um: 'pacote de café', varios: 'pacotes de café' },
    carne: { nome: 'Carne', icone: '🥩', um: 'kg de carne', varios: 'kg de carne' },
    laranja: { nome: 'Laranja', icone: '🍊', um: 'laranja', varios: 'laranjas' },
    maca: { nome: 'Maçã', icone: '🍎', um: 'maçã', varios: 'maçãs' },
    manga: { nome: 'Manga', icone: '🥭', um: 'manga', varios: 'mangas' },
    bergamota: { nome: 'Bergamota', icone: '🍊', um: 'bergamota', varios: 'bergamotas' },
    ovos: { nome: 'Ovos', icone: '🥚', um: 'dúzia de ovos', varios: 'dúzias de ovos' }
  };

  // dinheiro/estoque: multiplicadores sobre a base da partida (Selic: sobre o dinheiro da rodada anterior).
  const NOTICIAS = [
    { chave: 'normal', icone: '🛒', titulo: 'Dia de mercado', dinheiro: 1, estoque: 1,
      texto: 'Mercado aberto! Vendedores, anunciem. Compradores, aproveitem.',
      explicacao: 'Esta é a rodada de referência: o preço que apareceu aqui nasceu só da negociação. Nas próximas rodadas, compare com ele.' },
    { chave: 'colheita', icone: '☀️', titulo: 'Colheita recorde: o clima ajudou', dinheiro: 1, estoque: 1.5,
      texto: 'O tempo ajudou e a colheita foi recorde! Cada vendedor chegou ao mercado com mais {produto}.',
      explicacao: 'Com mais {produto} à venda e o mesmo dinheiro, os vendedores precisam disputar os compradores, e o preço tende a cair.' },
    { chave: 'geada', icone: '❄️', titulo: 'Geada destruiu parte da safra', dinheiro: 1, estoque: 0.5,
      texto: 'Uma geada forte destruiu parte da safra. Cada vendedor chegou com metade dos {produto}.',
      explicacao: 'Com menos {produto} e o mesmo dinheiro, os compradores disputam o pouco que sobrou, e o preço tende a subir.' },
    { chave: 'impressoras', icone: '💵', titulo: 'O governo ligou as impressoras', dinheiro: 2, estoque: 1,
      texto: 'O governo ligou as impressoras! Agora todo mundo está com o bolso cheio de dinheiro. Mas a produção continua a mesma.',
      explicacao: 'O dinheiro dobrou, mas a quantidade de {produto} continuou igual. Com mais dinheiro disputando os mesmos produtos, o preço tende a subir. Isso é inflação: todos tinham mais no bolso, mas a turma levou para casa a mesma quantidade.' },
    { chave: 'crise', icone: '📉', titulo: 'Crise: as famílias estão com menos dinheiro', dinheiro: 0.5, estoque: 1,
      texto: 'Uma crise atingiu as famílias. Os compradores chegaram ao mercado com metade do dinheiro.',
      explicacao: 'Com menos dinheiro e a mesma quantidade de {produto}, os vendedores precisam baixar para conseguir vender, e o preço tende a cair.' },
    { chave: 'selic', icone: '🏦', titulo: 'O Banco Central aumentou a taxa Selic', selic: true, estoque: 1,
      texto: 'O Banco Central aumentou a taxa Selic. Pegar empréstimo ficou mais caro, e guardar dinheiro passou a render mais. Os compradores chegaram ao mercado com menos dinheiro para gastar.',
      explicacao: 'Com menos dinheiro circulando, o preço tende a subir menos ou até cair; por isso os juros são usados para controlar a inflação. No jogo o efeito é exagerado e imediato, para a turma enxergar; na vida real é mais lento e costuma frear a alta, não derrubar os preços.' },
    { chave: 'produtividade', icone: '🏭', titulo: 'Mais dinheiro e mais produtividade', dinheiro: 2, estoque: 2,
      texto: 'Os salários subiram e as fazendas compraram máquinas novas: tem mais dinheiro no bolso e também mais {produto} para vender.',
      explicacao: 'O dinheiro dobrou, mas a produção também. O preço tende a ficar parecido, e todos levam mais para casa. Isso é crescimento econômico.' },
    { chave: 'compradores', icone: '👥', titulo: 'Chegaram mais compradores', dinheiro: 1, estoque: 1,
      texto: 'A notícia de que o mercado é bom se espalhou: chegaram mais compradores!',
      explicacao: 'Mais gente querendo comprar a mesma quantidade de {produto}: a disputa aumenta e o preço tende a subir. Isso é aumento da demanda.' },
    { chave: 'dolarSobe', icone: '💲', titulo: 'O dólar subiu', dinheiro: 1, estoque: 1, cotacao: 800, soDolar: true,
      texto: 'O dólar subiu! Compradores de outros países querem {produto} e pagam em dólar.',
      explicacao: 'Com o dólar alto, vender para fora rende muitos reais. Ninguém vende aqui por menos do que o exterior paga, e o preço interno tende a subir até perto do preço de fora.' },
    { chave: 'dolarCai', icone: '💲', titulo: 'O dólar caiu', dinheiro: 1, estoque: 1, cotacao: 300, soDolar: true,
      texto: 'O dólar caiu. Os compradores de outros países continuam querendo {produto}, mas o dólar agora vale menos reais.',
      explicacao: 'Com o dólar baixo, vender para fora rende poucos reais. Os vendedores preferem o mercado daqui, e o preço tende a voltar ao que os compradores daqui podem pagar.' },
    { chave: 'branco', icone: '📰', titulo: 'Nova rodada', dinheiro: 1, estoque: 1, texto: '', explicacao: '' }
  ];

  function produto(chave) { return PRODUTOS[chave] || PRODUTOS.cafe; }
  function quantidade(chave, qtd) { const p = produto(chave); return qtd + ' ' + (qtd === 1 ? p.um : p.varios); }
  function preencher(texto, config) { return String(texto || '').replace(/\{produto\}/g, produto(config.produto).varios); }

  // anterior = a rodada anterior do roteiro (ou null). Devolve a rodada no formato de Regras.iniciarRodada, mais chave e explicação.
  function montar(chave, config, anterior) {
    const n = NOTICIAS.find(function (x) { return x.chave === chave; }) || NOTICIAS[NOTICIAS.length - 1];
    const base = config.base;
    const dinheiro = n.selic ? Math.round((anterior ? anterior.dinheiro : base.dinheiro) / 2) : Math.round(base.dinheiro * n.dinheiro);
    return {
      chave: n.chave, icone: n.icone, titulo: n.titulo, texto: preencher(n.texto, config), explicacao: preencher(n.explicacao, config),
      dinheiro: dinheiro, estoque: Math.max(1, Math.round(base.estoque * n.estoque)),
      exportacao: n.cotacao ? { dolar: 100, cotacao: n.cotacao, preco: n.cotacao } : null,
      minutos: base.minutos
    };
  }

  // Centavos por unidade, se todo o dinheiro comprar todo o produto; com exportação, nunca abaixo do preço de fora.
  function precoEsperado(r) {
    if (!r || !r.compradores || !r.vendedores || !r.estoque) return null;
    const interno = (r.dinheiro * r.compradores) / (r.estoque * r.vendedores);
    return r.exportacao ? Math.max(interno, r.exportacao.preco) : interno;
  }

  function mudancas(anterior, proxima) {
    if (!anterior || !proxima) return [];
    const m = [];
    if (anterior.dinheiro !== proxima.dinheiro) m.push('dinheiro');
    if (anterior.estoque !== proxima.estoque) m.push('produção');
    if (JSON.stringify(anterior.exportacao || null) !== JSON.stringify(proxima.exportacao || null)) m.push('dólar');
    if (anterior.compradores !== proxima.compradores || anterior.vendedores !== proxima.vendedores) m.push('grupos');
    return m;
  }

  const Noticias = { PRODUTOS, NOTICIAS, produto, quantidade, montar, precoEsperado, mudancas };
  raiz.Noticias = Noticias;
  if (typeof module !== 'undefined' && module.exports) module.exports = Noticias;
})(typeof window !== 'undefined' ? window : globalThis);
