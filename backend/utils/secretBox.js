// Encrypts API tokens before they go into MongoDB (AES-256-GCM). A DB dump alone can't reveal them.
const crypto = require('crypto');

const key = () => {
  const secret = process.env.SOCIAL_TOKEN_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('SOCIAL_TOKEN_SECRET (or JWT_SECRET) must be set to store API tokens');
  return crypto.createHash('sha256').update(secret).digest();
};

const encrypt = (plain) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
};

const decrypt = (packed) => {
  const [iv, tag, data] = String(packed).split('.').map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
};

// "EAAM0vOTnU…0cOYoTuYZD" — enough to recognise a key, useless to anyone else
const preview = (token) => {
  const t = String(token);
  return t.length <= 14 ? `${t.slice(0, 3)}…` : `${t.slice(0, 10)}…${t.slice(-10)}`;
};

module.exports = { encrypt, decrypt, preview };
