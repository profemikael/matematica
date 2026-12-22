// Peças usadas pelas três páginas: conexão (Firebase ou local), senha da turma, relógio, campos [-]/[+].
(function (raiz) {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };
  function ler(chave) { try { return JSON.parse(localStorage.getItem(chave)); } catch (e) { return null; } }
  function gravar(chave, valor) { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch (e) { /* sem armazenamento */ } }
  function apagar(chave) { try { localStorage.removeItem(chave); } catch (e) { /* sem armazenamento */ } }

  function carregarScript(src) {
    return new Promise(function (ok, falhou) {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = function () { falhou(new Error('não carregou ' + src)); };
      document.head.appendChild(s);
    });
  }

  // ?local=8787 → Firebase de mentira dos testes; senão, o Firebase de verdade.
  function local() { const m = /[?&]local=(\d+)/.exec(location.search); return m ? m[1] : null; }
  async function rede() {
    const porta = local();
    if (porta) {
      await carregarScript('testes/rede-local.js');
      return raiz.RedeLocal.criar(porta);
    }
    if (typeof FIREBASE_CONFIG === 'undefined' || typeof firebase === 'undefined') throw new Error('Sem internet. Confira a conexão e recarregue a página.');
    return raiz.Rede.criar(FIREBASE_CONFIG);
  }
  function sufixoLocal() { const p = local(); return p ? 'local=' + p : ''; }

  // Mostra a caixa da senha (se ainda não há uma que valha) e devolve a senha aceita.
  async function entrarComSenha(conexao, aviso) {
    const guardada = ler('mer-senha');
    if (guardada && await conexao.verificarSenha(guardada)) return guardada;
    return new Promise(function (ok) {
      const caixa = document.createElement('div');
      caixa.className = 'caixa-senha';
      caixa.innerHTML = '<form class="cartao-senha" autocomplete="off"><h1>Jogo do Mercado</h1>' +
        '<label for="senha-turma">Senha da turma</label><input id="senha-turma" autocapitalize="off" spellcheck="false" required>' +
        '<p class="erro" id="senha-erro"></p><button class="botao principal">Entrar</button></form>';
      document.body.appendChild(caixa);
      if (aviso || guardada) $('senha-erro').textContent = guardada ? 'A senha mudou. Peça a nova senha ao professor.' : aviso;
      $('senha-turma').focus();
      caixa.querySelector('form').addEventListener('submit', async function (ev) {
        ev.preventDefault();
        const s = String($('senha-turma').value || '').trim().toLowerCase();
        if (!/^[a-z0-9]{4,30}$/.test(s)) { $('senha-erro').textContent = 'A senha tem só letras e números.'; return; }
        $('senha-erro').textContent = 'Conferindo…';
        let vale = false;
        try { vale = await conexao.verificarSenha(s); } catch (e) { $('senha-erro').textContent = 'Sem internet. Tente de novo.'; return; }
        if (!vale) { $('senha-erro').textContent = 'Essa senha não existe. Confira com o professor.'; return; }
        gravar('mer-senha', s);
        caixa.remove();
        ok(s);
      });
    });
  }

  // Texto do relógio da rodada: "3:12", "A notícia está na tela…", "Pausado", "".
  function textoRelogio(rodada, agora) {
    if (!rodada) return '';
    if (rodada.fase === 'pausada') return 'Pausado ' + minutos(rodada.restante);
    if (rodada.fase !== 'jogando') return '';
    if (agora < rodada.comecaEm) return 'Começa em ' + Math.ceil((rodada.comecaEm - agora) / 1000);
    return minutos(Math.max(0, rodada.fimEm - agora));
  }
  function minutos(ms) {
    const s = Math.ceil(ms / 1000);
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function relogio(el, rodada, agora) {
    const t = textoRelogio(rodada, agora);
    if (el.textContent !== t) el.textContent = t;
    const resta = rodada && rodada.fase === 'jogando' && agora >= rodada.comecaEm ? rodada.fimEm - agora : Infinity;
    el.classList.toggle('acabando', resta <= 30000);
  }

  // Campo de dinheiro com [-] e [+] (passo em centavos) que aceita digitação ("12,50"). valor() → centavos | null.
  function campoDinheiro(input, passo, minimo) {
    const caixa = document.createElement('span');
    caixa.className = 'passo';
    const menos = document.createElement('button'); menos.type = 'button'; menos.textContent = '−'; menos.setAttribute('aria-label', 'Diminuir');
    const mais = document.createElement('button'); mais.type = 'button'; mais.textContent = '+'; mais.setAttribute('aria-label', 'Aumentar');
    input.parentNode.insertBefore(caixa, input);
    caixa.appendChild(menos); caixa.appendChild(input); caixa.appendChild(mais);
    input.inputMode = 'decimal';
    // minimo pode ser uma função (o limite muda com o preço do anúncio); abaixo de zero aceita "−1,00".
    function min() { return typeof minimo === 'function' ? minimo() : minimo; }
    function valor() { return min() < 0 ? raiz.Dinheiro.lerComSinal(input.value) : raiz.Dinheiro.ler(input.value); }
    function por(c) { input.value = raiz.Dinheiro.escrever(Math.max(min(), c)).replace('R$ ', ''); input.dispatchEvent(new Event('input', { bubbles: true })); }
    menos.addEventListener('click', function () { por((valor() || 0) - passo); });
    mais.addEventListener('click', function () { por((valor() || 0) + passo); });
    return { valor: valor, por: por };
  }

  // Campo de quantidade inteira com [-] e [+].
  function campoQtd(input, minimo, maximo) {
    const caixa = document.createElement('span');
    caixa.className = 'passo';
    const menos = document.createElement('button'); menos.type = 'button'; menos.textContent = '−'; menos.setAttribute('aria-label', 'Diminuir');
    const mais = document.createElement('button'); mais.type = 'button'; mais.textContent = '+'; mais.setAttribute('aria-label', 'Aumentar');
    input.parentNode.insertBefore(caixa, input);
    caixa.appendChild(menos); caixa.appendChild(input); caixa.appendChild(mais);
    input.inputMode = 'numeric';
    function valor() { const n = Number(String(input.value).trim()); return Number.isInteger(n) ? n : null; }
    function limite() { return typeof maximo === 'function' ? maximo() : maximo; }
    function por(n) { input.value = String(Math.max(minimo, Math.min(limite(), n))); input.dispatchEvent(new Event('input', { bubbles: true })); }
    menos.addEventListener('click', function () { por((valor() || 0) - 1); });
    mais.addEventListener('click', function () { por((valor() || 0) + 1); });
    return { valor: valor, por: por };
  }

  function el(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined && texto !== null) e.textContent = texto;
    return e;
  }

  const Comum = {
    $, ler, gravar, apagar, carregarScript, rede, local, sufixoLocal, entrarComSenha,
    textoRelogio, minutos, relogio, campoDinheiro, campoQtd, el,
    produto: function (chave, qtd) { return raiz.Noticias.quantidade(chave, qtd); }
  };
  raiz.Comum = Comum;
})(window);
