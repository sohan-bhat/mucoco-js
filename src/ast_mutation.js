// JavaScript counterpart of code_mutation/ast_mutation.py (ASTNodeHelper).
// Detectors answer whether an operator has a target. Transformers rewrite the
// tree in place and return counts, so the caller can tell applied from skipped.
import { parse as babelParse } from '@babel/parser';
import traverseMod from '@babel/traverse';
import generateMod from '@babel/generator';
import * as t from '@babel/types';

const traverse = traverseMod.default ?? traverseMod;
const generate = generateMod.default ?? generateMod;

export function parse(code) {
  return babelParse(code, { sourceType: 'script' });
}

// ast.unparse
export function unparse(tree) {
  return generate(tree).code;
}

const LOOPS = ['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'];

function allNames(tree) {
  const names = new Set();
  t.traverseFast(tree, (n) => {
    if (t.isIdentifier(n)) names.add(n.name);
  });
  return names;
}

function namesIn(node) {
  const names = new Set();
  if (node) t.traverseFast(node, (n) => {
    if (t.isIdentifier(n)) names.add(n.name);
  });
  return names;
}

// Names declared with let, const, class or function directly in a block.
function blockLexicalNames(block) {
  const names = new Set();
  if (!t.isBlockStatement(block)) return names;
  for (const s of block.body) {
    if (t.isVariableDeclaration(s) && s.kind !== 'var') {
      for (const n of Object.keys(t.getBindingIdentifiers(s))) names.add(n);
    } else if ((t.isClassDeclaration(s) || t.isFunctionDeclaration(s)) && s.id) {
      names.add(s.id.name);
    }
  }
  return names;
}

function intersects(a, b) {
  for (const x of a) if (b.has(x)) return true;
  return false;
}

function replaceStatement(path, stmts) {
  if (Array.isArray(path.container)) path.replaceWithMultiple(stmts);
  else path.replaceWith(t.blockStatement(stmts));
}

// Continue statements that jump to the loop at loopPath.
function continuesOf(loopPath, label) {
  const found = [];
  loopPath.get('body').traverse({
    Function(p) {
      p.skip();
    },
    Class(p) {
      p.skip();
    },
    ContinueStatement(p) {
      if (p.node.label) {
        if (p.node.label.name === label) found.push(p);
        return;
      }
      const inner = p.findParent((q) => q === loopPath || LOOPS.includes(q.node.type));
      if (inner === loopPath) found.push(p);
    },
  });
  return found;
}

function loopLabel(path) {
  return path.parentPath.isLabeledStatement() ? path.parent.label.name : null;
}

function wrapLabel(label, loop) {
  return label ? t.labeledStatement(t.identifier(label), loop) : loop;
}

export const ASTNodeHelper = {
  // ForLoopDetectorNodeVisitor
  forLoopExists(tree) {
    let found = false;
    t.traverseFast(tree, (n) => {
      if (t.isForStatement(n) || t.isForOfStatement(n) || t.isForInStatement(n)) found = true;
    });
    return found;
  },

  // BooleanOperationDetectorNodeVisitor
  booleanOperationExists(tree) {
    let found = false;
    t.traverseFast(tree, (n) => {
      if (t.isLogicalExpression(n) && (n.operator === '&&' || n.operator === '||')) found = true;
    });
    return found;
  },

  // ConstantUnfoldDetectorNodeVisitor. Integer literal greater than 1.
  constantUnfoldExists(tree) {
    let found = false;
    traverse(tree, {
      NumericLiteral(p) {
        if (unfoldable(p) && p.node.value > 1) {
          found = true;
          p.stop();
        }
      },
    });
    return found;
  },

  // VariableNameTransformer. Renames bindings, not raw names, so shadowed
  // names and object keys stay correct.
  renameBindings(tree, renameMap) {
    const program = programPath(tree);
    const done = new Set();
    for (const fn of topLevelFunctions(program)) {
      for (const p of functionsWithin(fn)) {
        for (const id of paramIdentifiers(p)) {
          const b = p.scope.getBinding(id.name);
          if (b && b.kind === 'param' && renameMap[id.name] && !done.has(b)) {
            done.add(b);
            p.scope.rename(id.name, renameMap[id.name]);
          }
        }
      }
      renameFunctionDeclarations(fn, renameMap, done);
    }
  },

  // ForToWhileNodeTransformer
  forToWhile(tree, inputMetadata = {}, funcName = null) {
    const used = allNames(tree);
    let counter = 0;
    const fresh = (base) => {
      let n;
      do n = `${base}${counter++}`;
      while (used.has(n));
      used.add(n);
      return n;
    };
    const seen = new WeakSet();
    const result = { converted: 0, skipped: [] };
    const skip = (path, reason) => {
      if (seen.has(path.node)) return;
      seen.add(path.node);
      result.skipped.push(reason);
    };

    traverse(tree, {
      ForStatement: {
        exit(path) {
          const reason = forStatementUnsafe(path);
          if (reason) return skip(path, reason);
          const node = path.node;
          const label = loopLabel(path);
          const update = node.update ? t.expressionStatement(node.update) : null;
          if (update) {
            for (const c of continuesOf(path, label)) {
              c.replaceWith(t.blockStatement([t.cloneNode(update, true), t.continueStatement(c.node.label)]));
            }
          }
          const body = t.isBlockStatement(node.body) ? node.body : t.blockStatement([node.body]);
          let whileBody = body;
          if (update) {
            whileBody = intersects(blockLexicalNames(body), namesIn(node.update))
              ? t.blockStatement([body, update])
              : t.blockStatement([...body.body, update]);
          }
          const loop = wrapLabel(label, t.whileStatement(node.test ?? t.booleanLiteral(true), whileBody));
          const init = node.init == null ? null
            : t.isVariableDeclaration(node.init) ? node.init : t.expressionStatement(node.init);
          const target = label ? path.parentPath : path;
          const stmts = init ? [init, loop] : [loop];
          if (init && t.isVariableDeclaration(init) && init.kind !== 'var') target.replaceWith(t.blockStatement(stmts));
          else replaceStatement(target, stmts);
          result.converted++;
        },
      },

      ForOfStatement: {
        exit(path) {
          const node = path.node;
          if (node.await) return skip(path, 'for_await');
          const kind = iterableKind(path.get('right'), inputMetadata, funcName);
          if (!kind) return skip(path, 'iterable_type_unknown');
          const label = loopLabel(path);
          const stmts = [];
          let seq = node.right;
          if (kind === 'string' || !t.isIdentifier(node.right)) {
            // Python MuCoCo names these temps new_var<n>. A string is spread
            // so the loop walks code points, the same as for...of.
            const tmp = fresh('new_var');
            const value = kind === 'string' ? t.arrayExpression([t.spreadElement(node.right)]) : node.right;
            stmts.push(t.variableDeclaration('const', [t.variableDeclarator(t.identifier(tmp), value)]));
            seq = t.identifier(tmp);
          }
          const idx = fresh('loop_var');
          const incr = t.expressionStatement(t.updateExpression('++', t.identifier(idx)));
          for (const c of continuesOf(path, label)) {
            c.replaceWith(t.blockStatement([t.cloneNode(incr, true), t.continueStatement(c.node.label)]));
          }
          const item = t.memberExpression(t.cloneNode(seq), t.identifier(idx), true);
          const bind = t.isVariableDeclaration(node.left)
            ? t.variableDeclaration(node.left.kind, [t.variableDeclarator(node.left.declarations[0].id, item)])
            : t.expressionStatement(t.assignmentExpression('=', node.left, item));
          const body = t.isBlockStatement(node.body) ? node.body : t.blockStatement([node.body]);
          const outer = new Set([...namesIn(seq), ...namesIn(node.left)]);
          const inner = intersects(blockLexicalNames(body), outer) ? [body] : body.body;
          const test = t.binaryExpression('<', t.identifier(idx),
            t.memberExpression(t.cloneNode(seq), t.identifier('length')));
          stmts.push(t.variableDeclaration('let', [t.variableDeclarator(t.identifier(idx), t.numericLiteral(0))]));
          stmts.push(wrapLabel(label, t.whileStatement(test, t.blockStatement([bind, ...inner, incr]))));
          replaceStatement(label ? path.parentPath : path, stmts);
          result.converted++;
        },
      },

      ForInStatement(path) {
        skip(path, 'for_in');
      },
    });
    return result;
  },

  // DeMorganTransformer. && and || return an operand, not a boolean, so a
  // rewrite is only kept where the result is used as a condition or where
  // every operand is already a boolean.
  deMorgan(tree) {
    const made = new WeakSet();
    const result = { converted: 0, skipped: [] };
    traverse(tree, {
      LogicalExpression: {
        exit(path) {
          const n = path.node;
          if (made.has(n) || (n.operator !== '&&' && n.operator !== '||')) return;
          if (!inBooleanContext(path) && !(isBooleanValued(n.left) && isBooleanValued(n.right))) {
            result.skipped.push('value_context');
            return;
          }
          const flipped = t.logicalExpression(n.operator === '&&' ? '||' : '&&',
            t.unaryExpression('!', n.left), t.unaryExpression('!', n.right));
          made.add(flipped);
          const out = t.unaryExpression('!', flipped);
          made.add(out);
          path.replaceWith(out);
          result.converted++;
        },
      },
      UnaryExpression: {
        exit(path) {
          // !(A && B) becomes !!(!A || !B) above. Python's visit_UnaryOp drops
          // the double not. Here it is dropped only when the inner part was
          // made by this transform, so it is a boolean.
          const n = path.node;
          if (n.operator === '!' && t.isUnaryExpression(n.argument, { operator: '!' })
              && made.has(n.argument) && made.has(n.argument.argument)) {
            path.replaceWith(n.argument.argument);
          }
        },
      },
    });
    return result;
  },

  // ConstantUnfoldAddTransformer
  constantUnfoldAdd(tree) {
    const made = new WeakSet();
    const result = { converted: 0, skipped: [] };
    traverse(tree, {
      NumericLiteral(path) {
        if (made.has(path.node) || !unfoldable(path)) return;
        const v = path.node.value;
        const half = v <= 1 ? 0 : Math.floor(v / 2);
        const left = t.numericLiteral(half);
        const right = t.numericLiteral(v - half);
        made.add(left);
        made.add(right);
        path.replaceWith(t.binaryExpression('+', left, right));
        result.converted++;
      },
    });
    return result;
  },
};

export function programPath(tree) {
  let program;
  traverse(tree, {
    Program(p) {
      program = p;
      p.stop();
    },
  });
  return program;
}

// MuCoCo's obtain_key_info_from_code reads functions in prog.body only.
export function topLevelFunctions(program) {
  return program.get('body').filter((p) => p.isFunctionDeclaration());
}

// The function itself and every function inside it, in source order.
export function functionsWithin(fn) {
  const out = [fn];
  fn.traverse({
    Function(p) {
      out.push(p);
    },
  });
  return out;
}

export function paramIdentifiers(fnPath) {
  const ids = [];
  for (const p of fnPath.node.params) {
    if (t.isIdentifier(p)) ids.push(p);
    else if (t.isAssignmentPattern(p) && t.isIdentifier(p.left)) ids.push(p.left);
    else if (t.isRestElement(p) && t.isIdentifier(p.argument)) ids.push(p.argument);
  }
  return ids;
}

function renameFunctionDeclarations(fn, renameMap, done) {
  const decls = [fn];
  fn.traverse({
    FunctionDeclaration(p) {
      decls.push(p);
    },
  });
  for (const p of decls) {
    const name = p.node.id?.name;
    const b = name && p.parentPath.scope.getBinding(name);
    if (b && renameMap[name] && !done.has(b)) {
      done.add(b);
      p.parentPath.scope.rename(name, renameMap[name]);
    }
  }
}

function unfoldable(path) {
  const v = path.node.value;
  if (!Number.isSafeInteger(v)) return false;
  const parent = path.parent;
  const isKey = path.key === 'key' && (t.isObjectProperty(parent) || t.isObjectMethod(parent)
    || t.isClassProperty(parent) || t.isClassMethod(parent)) && !parent.computed;
  return !isKey;
}

function forStatementUnsafe(path) {
  const node = path.node;
  // A let in the loop head gets a new binding each pass. A closure in the
  // loop would see one shared binding after the rewrite.
  if (t.isVariableDeclaration(node.init) && node.init.kind === 'let') {
    for (const name of Object.keys(t.getBindingIdentifiers(node.init))) {
      const b = path.scope.getBinding(name);
      if (!b) continue;
      for (const ref of [...b.referencePaths, ...b.constantViolations]) {
        const fn = ref.findParent((q) => q.isFunction() || q.isClass());
        if (fn && fn.isDescendant(path)) return 'let_captured_by_closure';
      }
    }
  }
  // The update must mean the same names where it gets copied.
  if (node.update) {
    const names = namesIn(node.update);
    for (const c of continuesOf(path, loopLabel(path))) {
      for (const name of names) {
        if (c.scope.getBinding(name) !== path.scope.getBinding(name)) return 'update_shadowed';
      }
    }
  }
  return null;
}

function iterableKind(rightPath, inputMetadata, funcName) {
  const n = rightPath.node;
  if (t.isArrayExpression(n)) return 'array';
  if (t.isStringLiteral(n) || t.isTemplateLiteral(n)) return 'string';
  if (!t.isIdentifier(n)) return null;
  const b = rightPath.scope.getBinding(n.name);
  if (!b || b.constantViolations.length > 0) return null;
  if (b.kind === 'param') {
    // input_metadata maps argument names of the entry function to types.
    const owner = b.scope.block;
    if (funcName && !(t.isFunctionDeclaration(owner) && owner.id?.name === funcName)) return null;
    const ty = inputMetadata[n.name];
    return ty === 'array' || ty === 'string' ? ty : null;
  }
  if ((b.kind === 'const' || b.kind === 'let') && t.isVariableDeclarator(b.path.node)) {
    const init = b.path.node.init;
    if (t.isArrayExpression(init)) return 'array';
    if (t.isStringLiteral(init) || t.isTemplateLiteral(init)) return 'string';
  }
  return null;
}

const COMPARE = new Set(['==', '!=', '===', '!==', '<', '<=', '>', '>=', 'instanceof', 'in']);

function isBooleanValued(n) {
  if (t.isBooleanLiteral(n)) return true;
  if (t.isUnaryExpression(n, { operator: '!' })) return true;
  if (t.isBinaryExpression(n) && COMPARE.has(n.operator)) return true;
  if (t.isLogicalExpression(n) && n.operator !== '??') return isBooleanValued(n.left) && isBooleanValued(n.right);
  return false;
}

function inBooleanContext(path) {
  const p = path.parentPath;
  if (path.key === 'test' && (p.isIfStatement() || p.isWhileStatement() || p.isDoWhileStatement()
      || p.isForStatement() || p.isConditionalExpression())) return true;
  if (p.isUnaryExpression({ operator: '!' })) return true;
  if (p.isLogicalExpression() && p.node.operator !== '??') return inBooleanContext(p);
  return false;
}
