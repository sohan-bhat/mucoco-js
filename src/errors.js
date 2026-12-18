// Same class names as the errors at the end of code_mutation/mutation_functions.py.
export class MutationError extends Error {
  constructor(message) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class InvalidMutationTypeError extends MutationError {
  constructor(mutationType, allowedTypes) {
    super(`'${mutationType}' is not a valid mutation type. Allowed types are: ${allowedTypes.join(', ')}`);
  }
}

export class IdenticalMutationError extends MutationError {
  constructor(mutationType) {
    super(`Mutated solution is identical to the original solution after ${mutationType} mutation`);
  }
}

export class MutationCheckFailedError extends MutationError {
  constructor(error) {
    super(`Mutated solution did not pass the check function due to the following error: ${error.name} > ${error.message}`);
    this.cause = error;
  }
}

export class MutationFailedError extends MutationError {
  constructor(error) {
    super(`Solution could not be mutated due to the following error: ${error.name} > ${error.message}`);
    this.cause = error;
  }
}

export class NoForLoopError extends MutationError {
  constructor() {
    super('No valid for loops in the given program');
  }
}

export class NoBooleanOperationError extends MutationError {
  constructor() {
    super('No valid boolean operations in the given program');
  }
}

export class NoConstantUnfoldError extends MutationError {
  constructor() {
    super('No constants to unfold in the given program');
  }
}

// JavaScript only. The target construct exists, but no instance of it can be
// rewritten without a change in behavior, so nothing was mutated.
export class UnsafeMutationError extends MutationError {
  constructor(mutationType, reasons) {
    super(`No safe ${mutationType} target. ${reasons.join(', ')}`);
    this.reasons = reasons;
  }
}

// Raised by the runner when a program does not finish in time.
export class ProgramTimeoutError extends MutationError {
  constructor(ms) {
    super(`Program did not finish within ${ms} ms`);
  }
}

// Raised when the mutant returns a different value or prints different lines.
export class OutputMismatchError extends MutationError {
  constructor(expected, actual) {
    super(`expected ${expected} got ${actual}`);
  }
}
