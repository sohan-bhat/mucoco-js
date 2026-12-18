function f(xs, lo, hi) {
  const inRange = (x) => x >= lo && x <= hi;
  return xs.filter(inRange);
}
