const { jwtVerify, createRemoteJWKSet } = require('jose');

const jwksUrl =
  process.env.BETTER_AUTH_JWKS_URL || 'http://localhost:3000/api/auth/jwks';
const issuer = process.env.BETTER_AUTH_ISSUER || 'http://localhost:3000';

const JWKS = createRemoteJWKSet(new URL(jwksUrl));

async function verifyToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Unauthorized: Missing token' });
    }

    const token = authHeader.split(' ')[1];
    const { payload } = await jwtVerify(token, JWKS, {
      issuer,
      audience: issuer,
    });

    req.user = payload;
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Unauthorized: Invalid token' });
  }
}

module.exports = verifyToken;
