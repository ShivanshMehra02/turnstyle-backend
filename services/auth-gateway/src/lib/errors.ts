// Cognito-shaped error envelope. The `__type` field is what real
// Cognito returns; downstream consumers that already know how to read
// Cognito errors will read these the same way. Keeps the vendor
// boundary watertight.

export type CognitoErrorType =
  | 'NotAuthorizedException'
  | 'UserNotFoundException'
  | 'UsernameExistsException'
  | 'InvalidParameterException'
  | 'TooManyRequestsException'
  | 'IdempotencyConflict'
  | 'InternalErrorException';

export class AuthError extends Error {
  constructor(
    public readonly httpStatus: number,
    public readonly type: CognitoErrorType,
    message: string,
  ) {
    super(message);
  }

  toBody(): { __type: CognitoErrorType; message: string } {
    return { __type: this.type, message: this.message };
  }
}

export const NotAuthorized = (msg = 'Incorrect username or password.') =>
  new AuthError(401, 'NotAuthorizedException', msg);
export const InvalidParameter = (msg: string) =>
  new AuthError(400, 'InvalidParameterException', msg);
export const TooManyRequests = (msg = 'Account temporarily locked.') =>
  new AuthError(429, 'TooManyRequestsException', msg);
export const IdempotencyConflict = (msg: string) =>
  new AuthError(409, 'IdempotencyConflict', msg);
