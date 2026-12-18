function f(k) {
  const fns = [];
  for (let i = 0; i < 3; i++) fns.push(() => i * k);
  return fns.map((g) => g());
}
