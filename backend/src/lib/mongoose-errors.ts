import type { ErrorRequestHandler } from 'express';
import mongoose, { Error as MongooseError } from 'mongoose';

/** The MongoDB driver error classes, taken from mongoose so they match its driver version. */
const { MongoServerError, MongoBulkWriteError } = mongoose.mongo;

interface DbErrorBody {
  statusCode: number;
  timestamp: string;
  path: string;
  message: string;
  code: string;
}

/**
 * Turns MongoDB and Mongoose errors into JSON responses.
 * Register it before the generic error handler; anything else passes through.
 * Routes that expect an error (e.g. a duplicate key they treat as "already done")
 * should still catch it themselves.
 */
export const mongooseErrorHandler: ErrorRequestHandler = (
  exception,
  req,
  res,
  next,
) => {
  const isDriverError =
    exception instanceof MongoServerError ||
    exception instanceof MongoBulkWriteError;
  if (!isDriverError && !(exception instanceof MongooseError)) {
    next(exception);
    return;
  }

  let status = 500;
  let code = 'DATABASE_ERROR';
  let message = 'Database error';

  // Duplicate key (also raised by insertMany/bulkWrite)
  const driver = exception as {
    code?: unknown;
    keyValue?: Record<string, unknown>;
  };
  if (driver.code === 11000) {
    status = 409;
    code = 'DUPLICATE_KEY';
    const keyValue = driver.keyValue ?? {};
    const field = Object.keys(keyValue)[0];
    message = field
      ? `'${String(keyValue[field])}' for '${field}' already exists`
      : 'That record already exists';
  }

  // Invalid ObjectId (or any other value that cannot be cast to the schema type)
  if (exception instanceof MongooseError.CastError) {
    status = 400;
    code = 'INVALID_ID';
    message = `Invalid ${exception.path}`;
  }

  // Schema validation
  if (exception instanceof MongooseError.ValidationError) {
    status = 400;
    code = 'VALIDATION';
    message = Object.values(exception.errors)
      .map((err) => err.message)
      .join(', ');
  }

  if (status >= 500)
    req.log?.error({ err: exception }, `MongoDB error: ${message}`);
  else req.log?.warn({ err: exception }, `MongoDB error: ${message}`);

  const body: DbErrorBody = {
    statusCode: status,
    timestamp: new Date().toISOString(),
    path: req.originalUrl,
    message,
    code,
  };
  res.status(status).json(body);
};
