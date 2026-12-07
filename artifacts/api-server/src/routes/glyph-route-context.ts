import { getAuth } from '@clerk/express';
import type { Request } from 'express';

export const userId = (req: Request) => getAuth(req).userId;
