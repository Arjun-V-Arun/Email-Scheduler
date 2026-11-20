import fs from 'node:fs';
import path from 'node:path';
import selfsigned from 'selfsigned';

/**
 * Self-signed certificate for https://localhost, generated once and cached in
 * backend/.certs so the browser exception survives restarts. Only used for the
 * local Slack OAuth callback (Slack rejects http:// redirect URLs).
 */
export function loadOrCreateDevCert(): { key: string; cert: string } {
  const dir = path.resolve(process.cwd(), '.certs');
  const keyPath = path.join(dir, 'localhost-key.pem');
  const certPath = path.join(dir, 'localhost-cert.pem');
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return { key: fs.readFileSync(keyPath, 'utf8'), cert: fs.readFileSync(certPath, 'utf8') };
  }
  const pems = selfsigned.generate([{ name: 'commonName', value: 'localhost' }], {
    days: 365,
    keySize: 2048,
    algorithm: 'sha256',
    extensions: [
      {
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          { type: 7, ip: '127.0.0.1' },
        ],
      },
    ],
  });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(keyPath, pems.private);
  fs.writeFileSync(certPath, pems.cert);
  return { key: pems.private, cert: pems.cert };
}
