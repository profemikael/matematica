// Tela do aluno: entra na sala, mostra a notícia, a banca do vendedor ou os anúncios do comprador, e o resultado.
// Tudo o que muda passa pelo banco (navegador do professor): aqui só se mandam pedidos e se mostra o que voltou.
(function () {
  'use strict';

  const { $, ler, gravar, el } = Comum;
  const esc = Dinheiro.escrever;
  const MS_RESPOSTA = 10000;
  const MS_PROFESSOR_FORA = 15000;

  let conexao = null, senha = null, sala = null, codigo = null, eu = null, meuNome = '';
  let estado = null, presenca = {}, bancoInfo = {}, respostas = {};
  let pendente = null;                  // { id, botao, texto, erroEm, desde }
  let anunciosAntes = {}, vendasVistas = null;
  let vendidos = [];                    // meus anúncios vendidos nesta rodada (para "Repetir")
  let rodadaVista = 0, ultimoTic = null;
  let campoQtd = null, campoPreco = null, campoExport = null;

  // ---------- identidade (por aba) e ficha da sala (para voltar) ----------
  function meuId() {
    let id = null;
    try { id = sessionStorage.getItem('mer-id'); } catch (e) { /* sem armazenamento */ }
    if (!id) { id = 'a' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); usarId(id); }
    return id;
  }
  function usarId(id) { try { sessionStorage.setItem('mer-id', id); } catch (e) { /* sem armazenamento */ } }
  const normal = function (t) { return String(t || '').trim().toLowerCase().replace(/\s+/g, ' '); };

  function mostrarTela(id) {
    ['tela-abrindo', 'tela-entrar', 'tela-jogo'].forEach(function (t) { $(t).hidden = t !== id; });
  }

  // ================= Entrada =================
  async function iniciar() {
    ligarSom();
    try { conexao = await Comum.rede(); } catch (e) { $('abrindo-texto').textContent = e.message; return; }
    senha = await Comum.entrarComSenha(conexao);
    $('nome').value = ler('mer-nome') || '';
    const ficha = ler('mer-ficha');
    if (ficha && ficha.senha === senha) {
      const s = await conexao.lerSala(senha, ficha.codigo).catch(function () { return null; });
      if (s) {
        // Recarregou a página na mesma aba: volta direto.
        if (ficha.id === meuId()) { meuNome = ficha.nome; return entrar(ficha.codigo, ficha.nome); }
        $('caixa-voltar').hidden = false;
        $('btn-voltar').textContent = 'Voltar para a sala ' + ficha.codigo + ' como ' + ficha.nome;
        $('btn-voltar').onclick = function () { usarId(ficha.id); entrar(ficha.codigo, ficha.nome); };
      }
    }
    preencherNomes();
    $('form-entrar').addEventListener('submit', function (ev) {
      ev.preventDefault();
      const nome = String($('nome').value || '').trim().replace(/\s+/g, ' ');
      const cod = String($('codigo').value || '').trim();
      if (!nome) return void ($('entrar-erro').textContent = 'Escreva seu nome.');
      if (!/^\d{4}$/.test(cod)) return void ($('entrar-erro').textContent = 'O código da sala tem 4 números.');
      entrar(cod, nome);
    });
    mostrarTela('tela-entrar');
  }

  async function preencherNomes() {
    let dados = null;
    try { dados = await conexao.lerNomes(senha); } catch (e) { dados = null; }
    const lista = (Nomes.lista(dados) || []).filter(function (a) { return a.completo !== Nomes.PROFESSOR; });
    if (!lista.length) return;
    const caixa = $('lista-nomes');
    lista.forEach(function (a) {
      const b = el('button', null, Nomes.formatar(a.completo));
      b.type = 'button';
      b.onclick = function () {
        $('nome').value = a.curto;
        caixa.querySelectorAll('button').forEach(function (x) { x.classList.toggle('escolhido', x === b); });
        $('codigo').focus();
      };
      caixa.appendChild(b);
    });
    $('caixa-nomes').hidden = false;
  }

  let entrando = false;
  async function entrar(cod, nome) {
    if (entrando) return;
    entrando = true;
    $('entrar-erro').textContent = 'Entrando…';
    try {
      const s = await conexao.lerSala(senha, cod);
      if (!s) throw new Error('Sala não encontrada. Confira o código com o professor.');
      const pres = s.presenca || {};
      let id = meuId();
      const mesmoNome = Object.keys(pres).find(function (k) { return pres[k] && normal(pres[k].nome) === normal(nome); });
      if (mesmoNome && mesmoNome !== id) {
        if (pres[mesmoNome].conectado) throw new Error('Já tem um(a) ' + nome + ' nesta sala. Confira se escreveu o seu nome.');
        id = mesmoNome;          // trocou de Chromebook: volta para o mesmo lugar
        usarId(id);
      }
      if (!pres[id] && Object.keys(pres).length >= 40) throw new Error('Essa sala já está cheia.');
      eu = id; codigo = cod; meuNome = mesmoNome ? pres[mesmoNome].nome : nome;
      sala = conexao.sala(senha, codigo);
      await marcarPresenca();
      conexao.aoConexao(function (ligado) { if (ligado) marcarPresenca(); });
      gravar('mer-nome', meuNome);
      gravar('mer-ficha', { senha: senha, codigo: codigo, id: eu, nome: meuNome });
      $('barra-nome').textContent = meuNome;
      mostrarTela('tela-jogo');
      sala.ouvir('', aoSala);
      setInterval(tique, 250);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) marcarPresenca(); });
    } catch (e) {
      $('entrar-erro').textContent = e.message;
    } finally {
      entrando = false;
    }
  }

  async function marcarPresenca() {
    if (!sala) return;
    await sala.gravar({ ['presenca/' + eu]: { nome: meuNome, conectado: true } });
    await sala.aoCair({ ['presenca/' + eu + '/conectado']: false });
  }

  // ================= Dados que chegam =================
  function aoSala(s) {
    if (!s) return;
    estado = Regras.normalizar(s);
    presenca = s.presenca || {};
    bancoInfo = s.banco || {};
    respostas = s.respostas || {};
    conferirResposta();
    if (estado.rodada.n !== rodadaVista) { rodadaVista = estado.rodada.n; vendidos = []; anunciosAntes = {}; vendasVistas = null; }
    avisarMudancas();
    desenhar();
  }

  function eh(lado) { const c = estado.carteiras[eu]; return !!c && c.lado === lado; }
  function nome(id) { return (estado.alunos[id] && estado.alunos[id].nome) || (presenca[id] && presenca[id].nome) || 'Alguém'; }
  function produto(qtd) { return Comum.produto(estado.config.produto, qtd); }

  // Anúncios que sumiram desde a última vez: vendidos (para quem?) ou cancelados.
  function avisarMudancas() {
    const vendas = estado.vendas;
    if (vendasVistas === null) { vendasVistas = new Set(Object.keys(vendas)); anunciosAntes = JSON.parse(JSON.stringify(estado.anuncios)); return; }
    Object.keys(vendas).forEach(function (k) {
      if (vendasVistas.has(k)) return;
      vendasVistas.add(k);
      const v = vendas[k];
      if (v.vendedor === eu && v.tipo === 'interna') {
        vendidos.unshift({ qtd: v.qtd, preco: anunciosAntes[v.anuncio] ? anunciosAntes[v.anuncio].preco : v.valor, valor: v.valor, comprador: v.comprador });
        avisar('Vendido para ' + nome(v.comprador) + ' por ' + esc(v.valor) + '!');
        Sons.tocar('par');
      } else if (v.comprador === eu) {
        avisar('Você comprou ' + produto(v.qtd) + ' por ' + esc(v.valor) + '!');
        Sons.tocar('par');
      } else if (v.anuncio && anunciosAntes[v.anuncio] && anunciosAntes[v.anuncio].propostas[eu]) {
        avisar('Vendido para ' + nome(v.comprador) + '. Procure outro anúncio.');
      }
    });
    Object.keys(anunciosAntes).forEach(function (k) {
      const a = anunciosAntes[k];
      if (estado.anuncios[k] || !a.propostas[eu]) return;
      const vendeu = Object.keys(vendas).some(function (x) { return vendas[x].anuncio === k; });
      if (!vendeu && estado.rodada.fase === 'jogando') avisar(nome(a.vendedor) + ' cancelou o anúncio.');
    });
    // Proposta nova nos meus anúncios
    Object.keys(estado.anuncios).forEach(function (k) {
      const a = estado.anuncios[k];
      if (a.vendedor !== eu) return;
      const antes = anunciosAntes[k] ? Object.keys(anunciosAntes[k].propostas).length : 0;
      if (Object.keys(a.propostas).length > antes) Sons.tocar('virar');
    });
    anunciosAntes = JSON.parse(JSON.stringify(estado.anuncios));
  }

  function avisar(texto) {
    const a = $('aviso');
    a.textContent = texto;
    a.hidden = false;
    clearTimeout(avisar.t);
    avisar.t = setTimeout(function () { a.hidden = true; }, 5000);
  }

  // ================= Pedidos =================
  function pedir(tipo, extra, botao, erroEm) {
    if (pendente || !sala || professorFora()) return;
    const id = sala.pedir(Object.assign({ tipo: tipo, aluno: eu, rodada: estado.rodada.n }, extra));
    pendente = { id: id, botao: botao, texto: botao ? botao.textContent : '', erroEm: erroEm, desde: Date.now() };
    $(erroEm).textContent = '';
    if (botao) { botao.disabled = true; botao.textContent = 'enviando…'; }
    desenharBotoes();
  }
  function terminarPendente(erro) {
    const p = pendente;
    pendente = null;
    if (p.botao) { p.botao.textContent = p.texto; }
    if (erro) { $(p.erroEm).textContent = erro; Sons.tocar('erro'); }
    desenharBotoes();
  }
  function conferirResposta() {
    if (pendente && respostas[eu] && respostas[eu].pedido === pendente.id) terminarPendente(respostas[eu].erro || '');
  }

  function professorFora() {
    if (!estado || !estado.rodada.n) return false;
    return bancoInfo.conectado === false || (bancoInfo.batida && conexao.hora() - bancoInfo.batida > MS_PROFESSOR_FORA);
  }

  // ================= Relógio =================
  function tique() {
    if (!estado) return;
    const agora = conexao.hora();
    Comum.relogio($('relogio'), estado.rodada, agora);
    if (pendente && Date.now() - pendente.desde > MS_RESPOSTA) terminarPendente('Sem resposta. Tente de novo.');
    const fora = professorFora();
    if ($('faixa-professor').hidden === fora) { $('faixa-professor').hidden = !fora; desenharBotoes(); }
    const r = estado.rodada;
    if (r.fase === 'jogando') {
      if (agora < r.comecaEm) $('noticia-contagem').textContent = 'A rodada começa em ' + Math.ceil((r.comecaEm - agora) / 1000) + '…';
      const naNoticia = agora < r.comecaEm;
      if (naNoticia !== !$('tela-noticia').hidden) desenhar();
      const s = Math.ceil((r.fimEm - agora) / 1000);
      if (s <= 10 && s > 0 && s !== ultimoTic) { ultimoTic = s; Sons.tocar('tic'); }
    }
  }

  // ================= Desenho =================
  function telaAtual() {
    const r = estado.rodada;
    if (r.n === 0) return 'tela-espera';
    if (r.fase === 'fim' || r.fase === 'fechamento') return estado.resultados[r.n] || r.fase === 'fechamento' ? 'tela-fim' : 'tela-espera';
    if (!estado.carteiras[eu]) return 'tela-assistindo';
    if (r.fase === 'jogando' && conexao.hora() < r.comecaEm) return 'tela-noticia';
    return eh('vendedor') ? 'tela-vendedor' : 'tela-comprador';
  }

  function desenhar() {
    if (!estado) return;
    const tela = telaAtual();
    ['tela-espera', 'tela-noticia', 'tela-vendedor', 'tela-comprador', 'tela-assistindo', 'tela-fim'].forEach(function (t) { $(t).hidden = t !== tela; });
    desenharBarra();
    if (tela === 'tela-noticia') desenharNoticia();
    if (tela === 'tela-vendedor') desenharVendedor();
    if (tela === 'tela-comprador') desenharComprador();
    if (tela === 'tela-fim') desenharFim();
    desenharBotoes();
  }

  function desenharBarra() {
    const c = estado.carteiras[eu];
    const p = Noticias.produto(estado.config.produto);
    $('barra-papel').textContent = c ? (c.lado === 'vendedor' ? 'Vendedor' : 'Comprador') : '';
    $('barra-papel').className = 'papel ' + (c ? c.lado : '');
    $('eu-dinheiro').textContent = c ? esc(c.dinheiro) : '—';
    $('eu-produto-rotulo').textContent = p.icone + ' ' + p.nome;
    $('eu-produto').textContent = c ? String(c.produto) : '—';
  }

  function desenharNoticia() {
    const r = estado.rodada, c = estado.carteiras[eu];
    $('noticia-icone').textContent = r.icone;
    $('noticia-titulo').textContent = r.titulo;
    $('noticia-texto').textContent = r.texto;
    const ul = $('noticia-mudou');
    ul.textContent = '';
    const linha = function (t) { ul.appendChild(el('li', null, t)); };
    if (r.dinheiroAntes !== null && r.dinheiroAntes !== r.dinheiro) linha('Dinheiro de cada comprador: ' + esc(r.dinheiroAntes) + ' → ' + esc(r.dinheiro));
    else linha('Dinheiro de cada comprador: ' + esc(r.dinheiro));
    if (r.estoqueAntes !== null && r.estoqueAntes !== r.estoque) linha('Produto de cada vendedor: ' + r.estoqueAntes + ' → ' + r.estoque);
    else linha('Produto de cada vendedor: ' + produto(r.estoque));
    if (r.exportacao) linha('Lá fora pagam US$ ' + esc(r.exportacao.dolar).replace('R$ ', '') + ' × ' + esc(r.exportacao.cotacao) + ' = ' + esc(r.exportacao.preco) + ' por unidade');
    $('noticia-lado').textContent = c ? 'Você é ' + (c.lado === 'vendedor' ? 'VENDEDOR' : 'COMPRADOR') + ' nesta rodada' : '';
    $('noticia-lado').className = 'seu-lado ' + (c ? c.lado : '');
  }

  // ---------- Vendedor ----------
  function prepararVendedor() {
    if (campoQtd) return;
    campoQtd = Comum.campoQtd($('anuncio-qtd'), 1, function () { const c = estado.carteiras[eu]; return c ? Math.max(1, c.produto) : 1; });
    campoPreco = Comum.campoDinheiro($('anuncio-preco'), 50, 1);
    campoExport = Comum.campoQtd($('export-qtd'), 1, function () { const c = estado.carteiras[eu]; return c ? Math.max(1, c.produto) : 1; });
    $('anuncio-qtd').addEventListener('input', mostrarCada);
    $('anuncio-preco').addEventListener('input', mostrarCada);
    $('export-qtd').addEventListener('input', mostrarExport);
    $('form-anuncio').addEventListener('submit', function (ev) {
      ev.preventDefault();
      const qtd = campoQtd.valor(), preco = campoPreco.valor();
      if (!qtd || qtd < 1) return void ($('vendedor-erro').textContent = 'Escolha a quantidade.');
      if (!preco) return void ($('vendedor-erro').textContent = 'Escreva o preço, como 12,50.');
      pedir('anunciar', { qtd: qtd, preco: preco }, $('btn-anunciar'), 'vendedor-erro');
    });
    $('btn-exportar').addEventListener('click', function () {
      const qtd = campoExport.valor();
      if (!qtd || qtd < 1) return void ($('vendedor-erro').textContent = 'Escolha quanto exportar.');
      pedir('exportar', { qtd: qtd }, $('btn-exportar'), 'vendedor-erro');
    });
    $('meus-anuncios').addEventListener('click', function (ev) {
      const b = ev.target.closest('button');
      if (!b) return;
      const a = b.closest('[data-anuncio]').dataset.anuncio;
      if (b.dataset.aceitar) pedir('aceitar', { anuncio: a, comprador: b.dataset.aceitar }, b, 'vendedor-erro');
      if (b.dataset.cancelar !== undefined) pedir('cancelar', { anuncio: a }, b, 'vendedor-erro');
      if (b.dataset.mudar !== undefined) {
        const preco = Dinheiro.ler(b.parentNode.querySelector('input').value);
        if (!preco) return void ($('vendedor-erro').textContent = 'Escreva o preço novo, como 12,50.');
        pedir('mudarPreco', { anuncio: a, preco: preco }, b, 'vendedor-erro');
      }
    });
    $('vendidos').addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-repetir]');
      if (!b) return;
      const v = vendidos[Number(b.dataset.repetir)];
      pedir('anunciar', { qtd: v.qtd, preco: v.preco }, b, 'vendedor-erro');
    });
  }
  function mostrarCada() {
    const qtd = campoQtd.valor(), preco = campoPreco.valor();
    $('anuncio-cada').textContent = qtd > 0 && preco ? '= ' + esc(preco / qtd) + ' cada ' + Noticias.produto(estado.config.produto).um : '';
  }
  function mostrarExport() {
    const ex = estado.rodada.exportacao, qtd = campoExport.valor() || 0;
    $('export-conta').textContent = ex ? 'US$ ' + esc(ex.dolar).replace('R$ ', '') + ' × ' + esc(ex.cotacao) + ' = ' + esc(ex.preco) + ' por unidade' +
      (qtd > 0 ? ' · ' + qtd + ' = ' + esc(qtd * ex.preco) : '') : '';
  }

  function desenharVendedor() {
    prepararVendedor();
    mostrarCada();
    $('caixa-exportar').hidden = !estado.rodada.exportacao;
    mostrarExport();
    const ul = $('meus-anuncios');
    const meus = Object.keys(estado.anuncios).filter(function (k) { return estado.anuncios[k].vendedor === eu; }).sort();
    // Mantém o campo de preço que está sendo digitado: só refaz se mudou algo além disso.
    const chave = JSON.stringify(meus.map(function (k) { return [k, estado.anuncios[k]]; }));
    if (ul.dataset.chave !== chave) {
      ul.dataset.chave = chave;
      ul.textContent = '';
      if (!meus.length) ul.appendChild(el('li', 'vazio', 'Você ainda não tem anúncios. Monte um ao lado.'));
      meus.forEach(function (k) {
        const a = estado.anuncios[k];
        const li = el('li', 'etiqueta minha');
        li.dataset.anuncio = k;
        li.appendChild(el('p', 'pacote', produto(a.qtd)));
        li.appendChild(el('p', 'preco num', esc(a.preco)));
        const props = Regras.propostasEmOrdem(a);
        if (!props.length) {
          li.appendChild(el('p', 'nota', 'Sem propostas ainda.'));
          const muda = el('div', 'mudar');
          const inp = el('input'); inp.value = esc(a.preco).replace('R$ ', ''); inp.setAttribute('aria-label', 'Preço novo');
          const bm = el('button', 'botao mini', 'Mudar preço'); bm.type = 'button'; bm.dataset.mudar = '';
          muda.appendChild(inp); muda.appendChild(bm);
          li.appendChild(muda);
        }
        const lista = el('ol', 'propostas');
        props.forEach(function (p) {
          const extra = p.valor - a.preco;
          const pi = el('li', 'proposta' + (extra > 0 ? ' com-extra' : extra < 0 ? ' com-menos' : ''));
          pi.appendChild(el('span', 'quem', nome(p.id)));
          pi.appendChild(el('span', 'valor num', esc(p.valor)));
          if (extra > 0) pi.appendChild(el('span', 'extra-tag', '+' + esc(extra)));
          if (extra < 0) pi.appendChild(el('span', 'menos-tag', esc(extra)));   // contraoferta: "−R$ 1,00"
          const b = el('button', 'botao mini principal', 'Aceitar');
          b.type = 'button';
          b.dataset.aceitar = p.id;
          pi.appendChild(b);
          lista.appendChild(pi);
        });
        li.appendChild(lista);
        const bc = el('button', 'botao mini', 'Cancelar anúncio'); bc.type = 'button'; bc.dataset.cancelar = '';
        li.appendChild(bc);
        ul.appendChild(li);
      });
    }
    const vul = $('vendidos');
    const vchave = JSON.stringify(vendidos);
    if (vul.dataset.chave !== vchave) {
      vul.dataset.chave = vchave;
      vul.textContent = '';
      vendidos.slice(0, 4).forEach(function (v, i) {
        const li = el('li', 'vendido');
        li.appendChild(el('span', null, produto(v.qtd) + ' para ' + nome(v.comprador) + ' por ' + esc(v.valor)));
        const b = el('button', 'botao mini', 'Repetir anúncio');
        b.type = 'button';
        b.dataset.repetir = String(i);
        li.appendChild(b);
        vul.appendChild(li);
      });
    }
  }

  // ---------- Comprador ----------
  // Os cartões não mudam de lugar: cada anúncio tem seu cartão, os novos entram no topo, e o campo do extra não é refeito.
  const cartoes = {};
  function desenharComprador() {
    const ex = estado.rodada.exportacao;
    $('comprador-exporta').hidden = !ex;
    if (ex) $('comprador-exporta').textContent = 'Os vendedores podem vender para fora a ' + esc(ex.preco) + ' por ' + Noticias.produto(estado.config.produto).um + '.';
    const ul = $('anuncios');
    Object.keys(cartoes).forEach(function (k) { if (!estado.anuncios[k]) { cartoes[k].remove(); delete cartoes[k]; } });
    Object.keys(estado.anuncios).sort().forEach(function (k) {
      if (!cartoes[k]) { cartoes[k] = novoCartao(k); ul.insertBefore(cartoes[k], ul.firstChild); }
      atualizarCartao(cartoes[k], estado.anuncios[k]);
    });
    if (!Object.keys(estado.anuncios).length && !ul.querySelector('.vazio')) ul.appendChild(el('li', 'vazio', 'Nenhum anúncio agora. Espere os vendedores.'));
    if (Object.keys(estado.anuncios).length) { const v = ul.querySelector('.vazio'); if (v) v.remove(); }
  }
  function novoCartao(k) {
    const li = el('li', 'etiqueta');
    li.dataset.anuncio = k;
    li.innerHTML = '<p class="vendedor"></p><p class="pacote"></p><p class="preco num"></p><p class="maior"></p><p class="minha"></p>' +
      '<div class="extra"><span>A mais:</span><input placeholder="0,00" aria-label="Valor a mais"></div>' +
      '<div class="acoes"><button type="button" class="botao principal" data-quero>Quero!</button><button type="button" class="botao mini" data-retirar>Retirar</button></div>';
    // O − desce abaixo de zero (contraoferta) até a oferta total chegar a R$ 0,01.
    Comum.campoDinheiro(li.querySelector('.extra input'), 50, function () { const a = estado.anuncios[k]; return a ? 1 - a.preco : 0; });
    li.querySelector('[data-quero]').addEventListener('click', function () {
      const a = estado.anuncios[k];
      if (!a) return;
      const extra = Dinheiro.lerComSinal(li.querySelector('.extra input').value) || 0;
      pedir('propor', { anuncio: k, valor: a.preco + extra, precoVisto: a.preco }, this, 'comprador-erro');
    });
    li.querySelector('[data-retirar]').addEventListener('click', function () { pedir('retirar', { anuncio: k }, this, 'comprador-erro'); });
    return li;
  }
  function atualizarCartao(li, a) {
    const fora = !(presenca[a.vendedor] && presenca[a.vendedor].conectado);
    li.classList.toggle('cinza', fora);
    li.querySelector('.vendedor').textContent = nome(a.vendedor) + (fora ? ' (saiu)' : '');
    li.querySelector('.pacote').textContent = produto(a.qtd);
    li.querySelector('.preco').textContent = esc(a.preco);
    const props = Regras.propostasEmOrdem(a);
    const maior = props[0];
    li.querySelector('.maior').textContent = maior ? 'Maior proposta: ' + nome(maior.id) + ' ' + esc(maior.valor) +
      (maior.valor > a.preco ? ' (+' + esc(maior.valor - a.preco) + ')' : '') + ' · ' + props.length + (props.length === 1 ? ' proposta' : ' propostas') : 'Ninguém pediu ainda.';
    const minha = a.propostas[eu];
    li.querySelector('.minha').textContent = minha ? 'Sua proposta: ' + esc(minha.valor) : '';
    li.classList.toggle('pedi', !!minha);
    li.querySelector('[data-retirar]').hidden = !minha;
    li.querySelector('[data-quero]').textContent = minha ? 'Oferecer mais' : 'Quero!';
    li.dataset.fora = fora ? '1' : '';
  }

  // ---------- Botões: desligados sem professor, durante envio ou fora da rodada ----------
  function desenharBotoes() {
    if (!estado) return;
    const r = estado.rodada;
    const aberto = r.fase === 'jogando' && conexao.hora() >= r.comecaEm && !professorFora();
    document.querySelectorAll('#tela-vendedor button, #tela-comprador button').forEach(function (b) {
      const cartao = b.closest('.etiqueta');
      b.disabled = !aberto || !!pendente || (cartao && cartao.dataset.fora === '1' && b.dataset.quero !== undefined);
    });
    if (pendente && pendente.botao) { pendente.botao.disabled = true; }
  }

  // ---------- Fim da rodada ----------
  function desenharFim() {
    const r = estado.rodada;
    const res = estado.resultados[r.n];
    const fech = r.fase === 'fechamento';
    $('fim-titulo').textContent = fech ? 'Fim do jogo!' : 'Rodada ' + r.n + ' terminou';
    const geral = Pontos.geral(estado.resultados);
    const g = geral.find(function (x) { return x.id === eu; });
    let lugar = '', total = '';
    if (res && !fech) {
      const eus = res.vendedores.concat(res.compradores).find(function (x) { return x.id === eu; });
      if (eus) {
        lugar = eus.lugar ? eus.lugar + 'º lugar · ' + eus.pontos + (eus.pontos === 1 ? ' ponto' : ' pontos') : 'Sem pontos nesta rodada';
        total = estado.carteiras[eu] && estado.carteiras[eu].lado === 'vendedor' ? 'Você juntou ' + esc(eus.dinheiro) + '.' : 'Você levou ' + produto(eus.produto) + '.';
      } else lugar = 'Você assistiu esta rodada.';
    }
    if (fech) lugar = g ? g.lugar + 'º lugar no geral' : '';
    $('fim-lugar').textContent = lugar;
    $('fim-total').textContent = total;
    $('fim-geral').textContent = g && (r.mostrar === 'geral' || fech) ? 'Ranking geral: ' + g.lugar + 'º, com ' + g.pontos + (g.pontos === 1 ? ' ponto' : ' pontos') : '';
    const expl = r.mostrar === 'explicacao' && r.explicacao;
    $('fim-explicacao').hidden = !expl;
    $('fim-explicacao').textContent = expl ? r.explicacao : '';
    if (!desenharFim.tocou || desenharFim.tocou !== r.n) { desenharFim.tocou = r.n; Sons.tocar('tempo'); }
  }

  // ---------- Som ----------
  function ligarSom() {
    const b = $('btn-som');
    const mostrar = function () { b.textContent = Sons.ligado() ? '🔊' : '🔇'; b.setAttribute('aria-label', Sons.ligado() ? 'Som ligado' : 'Som desligado'); };
    b.onclick = function () { Sons.alternar(); mostrar(); };
    mostrar();
  }

  iniciar();
})();
