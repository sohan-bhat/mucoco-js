function f(xs) {
  let s = 0;
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] < 0) continue;
    s += xs[i];
  }
  return s;
}
