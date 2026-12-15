import { HttpAuthService } from '@backstage/backend-plugin-api';
import type express from 'express';

export const getUserEntityRef = async (
  httpAuth: HttpAuthService,
  req: express.Request
): Promise<string> => {
  const credentials = await httpAuth.credentials(req, { allow: ['user'] });
  return credentials.principal.userEntityRef;
};
