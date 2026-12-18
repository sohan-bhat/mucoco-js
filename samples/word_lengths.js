function f(words) {
  const lengths = {};
  for (const w of words) lengths[w] = w.length;
  const keys = [];
  for (const k in lengths) keys.push(k + ':' + lengths[k]);
  return keys;
}
