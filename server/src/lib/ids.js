import { customAlphabet } from "nanoid";

// 10 characters, no look-alikes (0/O, 1/l/I)
export const makePublicId = customAlphabet(
  "23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ",
  10
);