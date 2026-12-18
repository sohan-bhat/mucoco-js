function f(s) {
  let count = 0;
  const chars = [];
  for (const ch of s) {
    chars.push(ch);
    if (ch === 'a' || ch === 'e' || ch === 'i' || ch === 'o' || ch === 'u') count++;
  }
  return [count, chars];
}
