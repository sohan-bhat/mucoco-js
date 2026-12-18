// Same names and string values as utility/constants.py in MuCoCo.
export const Mutations = {
  SyntacticMutations: {
    FOR2WHILE: 'for2while',
    FOR2ENUMERATE: 'for2enumerate',
  },
  LexicalMutations: {
    RANDOM: 'random',
    SEQUENTIAL: 'sequential',
    LITERAL_FORMAT: 'literal_format',
  },
  LogicalMutations: {
    DEMORGAN: 'demorgan',
    BOOLEAN_LITERAL: 'boolean_literal',
    COMMUTATIVE_REORDER: 'commutative_reorder',
    CONSTANT_UNFOLD: 'constant_unfold',
    CONSTANT_UNFOLD_ADD: 'constant_unfold_add',
    CONSTANT_UNFOLD_MULT: 'constant_unfold_mult',
  },
};

export const { SyntacticMutations, LexicalMutations, LogicalMutations } = Mutations;

export const CATEGORY = Object.fromEntries([
  ...Object.values(LexicalMutations).map((m) => [m, 'lexical']),
  ...Object.values(SyntacticMutations).map((m) => [m, 'syntactic']),
  ...Object.values(LogicalMutations).map((m) => [m, 'logical']),
]);

// Operators that have a JavaScript port so far.
export const PORTED = [
  LexicalMutations.SEQUENTIAL,
  LexicalMutations.RANDOM,
  SyntacticMutations.FOR2WHILE,
  LogicalMutations.DEMORGAN,
  LogicalMutations.CONSTANT_UNFOLD_ADD,
];

export const Benchmarks = { Samples: { NAME: 'JSSamples' } };

export const Seed = { value: 1234 };
