function f(n) {
  var fns = [];
  for (var i = 0; i < n; i++) fns.push(function () { return i; });
  return fns.map(function (g) { return g(); });
}
