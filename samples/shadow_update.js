function f(n) {
  let hits = 0;
  for (let i = 0; i < n; i++) {
    {
      let i = 0;
      if (hits > 2) continue;
      i++;
    }
    hits++;
  }
  return hits;
}
