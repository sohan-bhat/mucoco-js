function f(grid) {
  const sums = [];
  rows: for (let r = 0; r < grid.length; r++) {
    let s = 0;
    for (let c = 0; c < grid[r].length; c++) {
      if (grid[r][c] === 0) continue rows;
      s += grid[r][c];
    }
    sums.push(s);
  }
  return sums;
}
