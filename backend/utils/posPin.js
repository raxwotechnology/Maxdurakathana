const bcrypt = require('bcryptjs');
const PosPinLog = require('../models/PosPinLog');

const POS_ROLES = ['cashier', 'manager', 'admin'];
const MAX_ATTEMPTS = 5;
const LOCK_MS = 5 * 60 * 1000;

const logEvent = (event, fields) =>
  PosPinLog.create({ event, ...fields }).catch((e) => console.error('PosPinLog failed:', e.message));

// Returns an error message, or null when the PIN is acceptable.
const validatePin = (pin, confirm) => {
  if (typeof pin !== 'string' || !/^\d{4,6}$/.test(pin)) return 'POS PIN must be 4 to 6 digits';
  if (pin !== confirm) return 'POS PIN and confirmation do not match';
  const trivial = /^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin);
  if (trivial) return 'That PIN is too easy to guess. Please choose a different PIN';
  return null;
};

// Admin may set any PIN; manager may set PINs for non-admin/non-manager staff only.
const canSetPinFor = (actor, targetRole) =>
  actor.role === 'admin' || (actor.role === 'manager' && !['admin', 'manager'].includes(targetRole));

// Validates + hashes a PIN coming from a create/update request. Throws {status,message} on failure.
const hashPinFromRequest = async (actor, targetRole, body) => {
  if (!canSetPinFor(actor, targetRole)) {
    throw { status: 403, message: 'You are not allowed to set a POS PIN for this employee' };
  }
  const err = validatePin(String(body.posPin ?? ''), String(body.posPinConfirm ?? ''));
  if (err) throw { status: 400, message: err };
  return bcrypt.hash(String(body.posPin), 10);
};

module.exports = { POS_ROLES, MAX_ATTEMPTS, LOCK_MS, logEvent, validatePin, hashPinFromRequest };
