const jwksUrl =
  process.env.BETTER_AUTH_JWKS_URL || 'http://localhost:3000/api/auth/jwks';
const issuer = (
  process.env.BETTER_AUTH_ISSUER || 'http://localhost:3000'
).replace(/\/$/, '');

let jwksInstance;
let joseModule;

async function getVerifier() {
  if (!joseModule) {
    joseModule = await import('jose');
  }
  if (!jwksInstance) {
    jwksInstance = joseModule.createRemoteJWKSet(new URL(jwksUrl));
  }
  return { jwtVerify: joseModule.jwtVerify, JWKS: jwksInstance };
}

async function verifyToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Unauthorized: Missing token' });
    }

    const token = authHeader.split(' ')[1];
    const { jwtVerify, JWKS } = await getVerifier();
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
