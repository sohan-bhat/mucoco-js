function f(pairs) {
  const m = new Map(pairs);
  let out = '';
  for (const [k, v] of m) out += k + '=' + v + ';';
  return out;
}
