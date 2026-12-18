function f(n) {
  function fact(m) {
    return m === 0 || m === 1 ? 1 : m * fact(m - 1);
  }
  return fact(n);
}
