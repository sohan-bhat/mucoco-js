function f(n) {
  const names = { 1: 'one', 2: 'two', 3: 'three' };
  class Box {
    2 = 'field';
    get(k) {
      return names[k] ?? 'many';
    }
  }
  const b = new Box();
  return [b.get(n), b[2], names[n + 1] ?? 'none'];
}
