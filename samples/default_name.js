function f(name, nick) {
  const shown = nick || name || 'anon';
  const initial = name && name[0];
  return [shown, initial];
}
