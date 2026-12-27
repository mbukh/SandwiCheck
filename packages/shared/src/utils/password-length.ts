import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../constants/usersConstants.ts';

/** What is wrong with the length of a new password, or undefined. An emoji counts as one character. */
export const getPasswordLengthProblem = (password: string): string | undefined => {
  const { length } = [...password];
  if (length < MIN_PASSWORD_LENGTH) {
    return `A password needs at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (length > MAX_PASSWORD_LENGTH) {
    return `A password can have at most ${MAX_PASSWORD_LENGTH} characters`;
  }
  return undefined;
};
