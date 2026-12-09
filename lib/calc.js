// Ren, delt logikk. Fungerer i browser (global Calc) og Node (module.exports).
(function (root) {
  'use strict';

  // Norsk kontonummer: 11 siffer med mod11-kontrollsiffer
  function validAccount(raw) {
    const d = (raw || '').replace(/\D/g, '');
    if (d.length !== 11) return false;
    const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += parseInt(d[i], 10) * weights[i];
    const rem = sum % 11;
    const control = rem === 0 ? 0 : 11 - rem;
    if (control === 10) return false;
    return control === parseInt(d[10], 10);
  }

  // Parser norske beloep: komma = desimal, punktum/mellomrom = tusenskille.
  function parseNOK(s) {
    if (s == null) return 0;
    let t = String(s).replace(/\s/g, ''); // \s dekker ogsaa nbsp (U+00A0)
    if (!t) return 0;
    if (t.indexOf(',') !== -1) {
      t = t.replace(/\./g, '').replace(',', '.');
    }
    const n = parseFloat(t);
    return isNaN(n) ? 0 : n;
  }

  // Alltid to desimaler, norsk gruppering.
  function formatAmount(n) {
    return (Number(n) || 0).toLocaleString('nb-NO', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  // Beholder dommer-modusens format: standard nb-NO + " kr"
  function formatNOK(n) {
    return (Number(n) || 0).toLocaleString('nb-NO') + ' kr';
  }

  const api = { validAccount, parseNOK, formatAmount, formatNOK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Calc = api;
})(typeof window !== 'undefined' ? window : globalThis);
