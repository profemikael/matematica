// Dinheiro sempre em centavos inteiros. Lê o que o aluno digita e escreve "R$ 1.234,50".
(function (raiz) {
  'use strict';

  // Texto → centavos. null se vazio, negativo ou sem sentido. Aceita "12,50", "12.50", "1.000", "R$ 3".
  function ler(texto) {
    const t = String(texto === null || texto === undefined ? '' : texto).replace(/R\$/i, '').replace(/\s/g, '');
    let m = /^([1-9]\d{0,2}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(t);
    if (m) return Number(m[1].replace(/\./g, '')) * 100 + Number(((m[2] || '') + '00').slice(0, 2));
    m = /^(\d+)\.(\d{1,2})$/.exec(t);
    if (m) return Number(m[1]) * 100 + Number((m[2] + '00').slice(0, 2));
    return null;
  }

  // Centavos → "R$ 12,50" (arredonda para o centavo). null → "—".
  function escrever(c) {
    if (c === null || c === undefined || !isFinite(c)) return '—';
    const a = Math.abs(Math.round(c));
    const inteiro = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+$)/g, '.');
    return (c < 0 ? '−' : '') + 'R$ ' + inteiro + ',' + ('0' + (a % 100)).slice(-2);
  }

  const Dinheiro = { ler, escrever };
  raiz.Dinheiro = Dinheiro;
  if (typeof module !== 'undefined' && module.exports) module.exports = Dinheiro;
})(typeof window !== 'undefined' ? window : globalThis);
