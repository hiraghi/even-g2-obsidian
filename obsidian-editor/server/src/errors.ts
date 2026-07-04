export class DomainError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) {
    super(message, 400);
  }
}

export class NotFoundError extends DomainError {
  constructor(message = "not found") {
    super(message, 404);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super(message, 409);
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}

export function normalizeFsError(error: unknown): Error {
  if (isNodeFsError(error)) {
    if (error.code === "ENOENT") {
      return new NotFoundError();
    }
    if (error.code === "EEXIST") {
      return new ConflictError("already exists");
    }
  }
  return error instanceof Error ? error : new Error(String(error));
}

export function throwNormalizedFsError(error: unknown): never {
  throw normalizeFsError(error);
}

function isNodeFsError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
