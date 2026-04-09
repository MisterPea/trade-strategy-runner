export class RunnerError extends Error {
  constructor(code, message, details = undefined, statusCode = 400) {
    super(message);
    this.name = "RunnerError";
    this.code = code;
    this.details = details;
    this.statusCode = statusCode;
  }
}

export function toErrorResponse(error) {
  if (error instanceof RunnerError) {
    return {
      statusCode: error.statusCode,
      body: {
        error: {
          code: error.code,
          message: error.message,
          details: error.details
        }
      }
    };
  }

  return {
    statusCode: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: error instanceof Error ? error.message : "Unknown server error"
      }
    }
  };
}
