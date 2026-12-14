const User = require('../models/User');
const RegistrationOtp = require('../models/RegistrationOtp');
const PasswordResetOtp = require('../models/PasswordResetOtp');
const generateToken = require('../utils/generateToken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { POS_ROLES, MAX_ATTEMPTS, LOCK_MS, logEvent } = require('../utils/posPin');
const { isValidEmail, isValidSLPhone, formatSLPhone } = require('../utils/validators');
const { isRealEmailAddress } = require('../utils/emailValidationService');
const { sendEmail, passwordResetOtpEmail, registrationOtpEmail } = require('../utils/emailService');

const OTP_EXPIRY_MINUTES = 5;
const AUTH_COOKIE_NAME = 'jwt_token';
const AUTH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

const authCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  path: '/',
  maxAge: AUTH_COOKIE_MAX_AGE,
});

const issueAuthToken = (res, userId) => {
  const token = generateToken(userId);
  res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions());
  return token;
};

const logoutUser = (req, res) => {
  res.clearCookie(AUTH_COOKIE_NAME, authCookieOptions());
  return res.json({ success: true });
};

const hashOtp = (otp) => crypto.createHash('sha256').update(otp).digest('hex');
const generateOtp = () => Math.floor(100000 + Math.random() * 900000).toString();
const fail = (res, status, message) => res.status(status).json({ message });

const registerUser = async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;
    if (!name || !email || !password || !phone) {
      return fail(res, 400, 'Name, email, password and phone are required');
    }

    if (password.length < 6) {
      return fail(res, 400, 'Password must be at least 6 characters');
    }

    if (!isValidEmail(email)) {
      return fail(res, 400, 'Please enter a valid email address');
    }

    // BUG-29 FIX: Ensure email is trimmed and saved in lowercase
    const normalizedEmail = email.trim().toLowerCase();

    if (!isValidSLPhone(phone)) {
      return fail(res, 400, 'Please enter a valid Sri Lankan phone number');
    }

    const normalizedPhone = formatSLPhone(phone);

    const userExists = await User.findOne({ email: normalizedEmail });
    if (userExists) {
      return fail(res, 400, 'User already exists');
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password, // Let pre-save hook in User model handle hashing
      phone: normalizedPhone,
      role: 'customer',
    });

    res.status(201).json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      token: issueAuthToken(res, user._id),
    });
  } catch (error) {
    return fail(res, 500, error.message || 'Registration failed');
  }
};

const requestRegistrationOtp = async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;
    if (!name || !email || !password || !phone) {
      return fail(res, 400, 'Name, email, password and phone are required');
    }

    if (password.length < 6) {
      return fail(res, 400, 'Password must be at least 6 characters');
    }

    if (!isValidEmail(email)) {
      return fail(res, 400, 'Please enter a valid email address');
    }

    const emailValidation = await isRealEmailAddress(email);
    if (!emailValidation.valid) {
      return fail(res, 400, emailValidation.reason);
    }

    if (!isValidSLPhone(phone)) {
      return fail(res, 400, 'Please enter a valid Sri Lankan phone number (e.g., +94771234567 or 0771234567)');
    }

    const normalizedPhone = formatSLPhone(phone);
    // BUG-29 FIX: Ensure normalized email is lowercased
    const normalizedEmail = (emailValidation.normalizedEmail || email).trim().toLowerCase();

    const userExists = await User.findOne({ email: normalizedEmail });
    if (userExists) {
      return fail(res, 400, 'User already exists');
    }

    const otp = generateOtp();
    const passwordHash = await bcrypt.hash(password, 10);
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    await RegistrationOtp.findOneAndUpdate(
      { email: normalizedEmail },
      {
        email: normalizedEmail,
        phone: normalizedPhone,
        name: name.trim(),
        passwordHash,
        role: 'customer',
        otpHash: hashOtp(otp),
        expiresAt,
        attempts: 0,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const { subject, html } = registrationOtpEmail(name.trim(), otp);
    await sendEmail(normalizedEmail, subject, html);

    res.json({
      message: 'OTP sent successfully',
      email: normalizedEmail,
      expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
    });
  } catch (error) {
    return fail(res, 500, error.message || 'Failed to request registration OTP');
  }
};

const verifyRegistrationOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return fail(res, 400, 'Email and OTP are required');
    }

    // BUG-29 FIX: Ensure email is trimmed and lowercased
    const normalizedEmail = email.trim().toLowerCase();
    const pending = await RegistrationOtp.findOne({ email: normalizedEmail });
    if (!pending) {
      return fail(res, 400, 'No pending registration found. Request a new OTP.');
    }

    if (pending.expiresAt < new Date()) {
      await RegistrationOtp.deleteOne({ _id: pending._id });
      return fail(res, 400, 'OTP has expired. Please request a new one.');
    }

    if (pending.attempts >= 5) {
      await RegistrationOtp.deleteOne({ _id: pending._id });
      return fail(res, 429, 'Too many failed OTP attempts. Request a new OTP.');
    }

    if (pending.otpHash !== hashOtp(String(otp).trim())) {
      pending.attempts += 1;
      await pending.save();
      return fail(res, 400, 'Invalid OTP');
    }

    const userExists = await User.findOne({ email: normalizedEmail });
    if (userExists) {
      await RegistrationOtp.deleteOne({ _id: pending._id });
      return fail(res, 400, 'User already exists');
    }

    const user = await User.create({
      name: pending.name,
      email: normalizedEmail,
      password: pending.passwordHash,
      phone: pending.phone,
      role: 'customer',
    });

    await RegistrationOtp.deleteOne({ _id: pending._id });

    res.status(201).json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      token: issueAuthToken(res, user._id),
    });
  } catch (error) {
    return fail(res, 500, error.message || 'Failed to verify registration OTP');
  }
};

const authUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return fail(res, 400, 'Email and password are required');
    }

    // BUG-29 FIX: Normalize email to lowercase and use exact equality matching instead of regex
    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).populate('assignedStore', 'name');

    if (!user) {
      return fail(res, 401, 'Invalid email or password');
    }

    // Check if account is deactivated
    if (user.isActive === false) {
      return fail(res, 403, 'Your account has been deactivated. Please contact the administrator.');
    }

    if (await user.matchPassword(password)) {
      res.json({
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isSuperAdmin: user.isSuperAdmin || user.role === 'admin',
        permissions: user.permissions || {},
        phone: user.phone,
        assignedStore: user.assignedStore?._id || user.assignedStore,
        assignedStoreName: user.assignedStore?.name || '',
        employeeInfo: user.employeeInfo,
        token: issueAuthToken(res, user._id)
      });
    } else {
      return fail(res, 401, 'Invalid email or password');
    }
  } catch (error) {
    return fail(res, 500, error.message || 'Login failed');
  }
};

const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).populate('assignedStore', 'name');
    if (user) {
      res.json({ 
        _id: user._id, 
        name: user.name, 
        email: user.email, 
        role: user.role, 
        isSuperAdmin: user.isSuperAdmin || user.role === 'admin',
        permissions: user.permissions || {},
        phone: user.phone, 
        avatar: user.avatar, 
        addresses: user.addresses,
        assignedStore: user.assignedStore?._id || user.assignedStore,
        assignedStoreName: user.assignedStore?.name || '',
        employeeInfo: user.employeeInfo
      });
    } else {
      return fail(res, 404, 'User not found');
    }
  } catch (error) {
    return fail(res, 500, error.message || 'Failed to load user');
  }
};

// @desc Update user profile
// @route PUT /api/auth/profile
// @access Private
const updateProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return fail(res, 404, 'User not found');
    }

    user.name = req.body.name || user.name;
    user.phone = req.body.phone || user.phone;

    // Validate phone if being updated
    if (req.body.phone && !isValidSLPhone(req.body.phone)) {
      return fail(res, 400, 'Please enter a valid Sri Lankan phone number');
    }
    if (req.body.phone) {
      user.phone = formatSLPhone(req.body.phone);
    }

    // BUG-29 FIX: Ensure email updates are normalized and saved as lowercase
    if (req.body.email && req.body.email.trim().toLowerCase() !== user.email) {
      if (!isValidEmail(req.body.email)) {
        return fail(res, 400, 'Please enter a valid email address');
      }
      const emailValidation = await isRealEmailAddress(req.body.email);
      if (!emailValidation.valid) {
        return fail(res, 400, emailValidation.reason);
      }
      const normalizedEmail = emailValidation.normalizedEmail ? emailValidation.normalizedEmail.trim().toLowerCase() : req.body.email.trim().toLowerCase();
      
      const exists = await User.findOne({ email: normalizedEmail });
      if (exists) {
        return fail(res, 400, 'Email already in use');
      }
      user.email = normalizedEmail;
    }
    if (req.body.newPassword || req.body.password) {
      const newPwd = req.body.newPassword || req.body.password;

      // Require currentPassword whenever changing the password
      if (!req.body.currentPassword) {
        return fail(res, 400, 'Current password is required to set a new password');
      }

      const isMatch = await user.matchPassword(req.body.currentPassword);
      if (!isMatch) {
        return fail(res, 400, 'Current password is incorrect');
      }

      if (newPwd.length < 6) {
        return fail(res, 400, 'New password must be at least 6 characters');
      }
      user.password = newPwd;
    }
    if (req.body.addresses) { user.addresses = req.body.addresses; }
    if (req.body.avatar !== undefined) { user.avatar = req.body.avatar; }

    const updated = await user.save();
    res.json({ _id: updated._id, name: updated.name, email: updated.email, role: updated.role, phone: updated.phone, avatar: updated.avatar, addresses: updated.addresses, token: issueAuthToken(res, updated._id) });
  } catch (error) {
    return fail(res, 500, error.message || 'Failed to update profile');
  }
};

// Profiles for the POS staff-switch screen. Exposes only what the card needs: no email,
// phone or employee numbers. Active staff assigned to this store or to all stores (Global).
const getCashiersList = async (req, res) => {
  try {
    const { storeId } = req.query;
    const filter = {
      role: { $in: POS_ROLES },
      isActive: { $ne: false },
      'employeeInfo.status': { $ne: 'terminated' },
    };
    if (storeId && mongoose.isValidObjectId(storeId)) {
      filter.$or = [{ assignedStore: { $exists: false } }, { assignedStore: null }, { assignedStore: storeId }];
    }
    const staff = await User.find(filter)
      .select('_id name avatar role assignedStore posPinHash posPinLockedUntil')
      .populate('assignedStore', 'name')
      .lean();
    res.json(
      staff.map(({ posPinHash, posPinLockedUntil, ...u }) => ({
        ...u,
        hasPin: !!posPinHash,
        locked: !!posPinLockedUntil && posPinLockedUntil > new Date(),
      }))
    );
  } catch (error) {
    res.status(500).json({ message: error.message || 'Failed to fetch cashiers list' });
  }
};

// POS staff switch: profile + that employee's own PIN, verified server-side.
// ponytail: store match is client-asserted (storeId in body); a terminal has no server-side identity.
const posLogin = async (req, res) => {
  const { userId, code, storeId } = req.body;
  const deny = (status, message) => res.status(status).json({ message });
  try {
    if (!mongoose.isValidObjectId(userId) || !code) return deny(400, 'Select your profile and enter your PIN');

    const user = await User.findOne({
      _id: userId,
      role: { $in: POS_ROLES },
      isActive: { $ne: false },
      'employeeInfo.status': { $ne: 'terminated' },
    })
      .select('+posPinHash')
      .populate('assignedStore', 'name');

    const wrongStore = user && storeId && user.assignedStore && String(user.assignedStore._id) !== String(storeId);
    if (!user || wrongStore) {
      logEvent('unlock_blocked', { target: mongoose.isValidObjectId(userId) ? userId : undefined, ip: req.ip });
      return deny(401, 'Invalid PIN');
    }
    if (!user.posPinHash) return deny(403, 'PIN not set. Ask an Admin to set one for you.');

    if (user.posPinLockedUntil && user.posPinLockedUntil > new Date()) {
      const mins = Math.ceil((user.posPinLockedUntil - Date.now()) / 60000);
      return deny(429, `Too many wrong attempts. This profile is locked for ${mins} more minute(s).`);
    }

    if (!(await bcrypt.compare(String(code).trim(), user.posPinHash))) {
      const { posPinFailedAttempts } = await User.findByIdAndUpdate(
        user._id, { $inc: { posPinFailedAttempts: 1 } }, { new: true }
      );
      if (posPinFailedAttempts >= MAX_ATTEMPTS) {
        await User.updateOne({ _id: user._id }, { posPinFailedAttempts: 0, posPinLockedUntil: new Date(Date.now() + LOCK_MS) });
        logEvent('unlock_locked', { target: user._id, ip: req.ip });
        return deny(429, 'Too many wrong attempts. This profile is locked for 5 minutes.');
      }
      logEvent('unlock_failed', { target: user._id, ip: req.ip });
      return deny(401, 'Invalid PIN');
    }

    await User.updateOne({ _id: user._id }, { posPinFailedAttempts: 0, $unset: { posPinLockedUntil: 1 } });
    logEvent('unlock_success', { target: user._id, ip: req.ip });
    return res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      assignedStore: user.assignedStore?._id || user.assignedStore,
      assignedStoreName: user.assignedStore?.name || '',
      employeeInfo: user.employeeInfo,
      token: issueAuthToken(res, user._id),
    });
  } catch (error) {
    res.status(500).json({ message: 'Verification failed' });
  }
};


const verifyPassword = async (req, res, next) => {
  try {
    const { password } = req.body;
    if (!password) {
      return res.status(400).json({ message: 'Password is required' });
    }
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    const isMatch = await user.matchPassword(password);
    if (isMatch) {
      res.json({ success: true, message: 'Password verified successfully' });
    } else {
      res.status(401).json({ success: false, message: 'Incorrect login password' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Cashier asks an admin to approve something (e.g. discount over the limit): true if the password belongs to any active admin
const verifyAdminPassword = async (req, res) => {
  try {
    const { password } = req.body;
    if (!password) {
      return res.status(400).json({ message: 'Admin password is required' });
    }
    const admins = await User.find({ role: 'admin', isActive: { $ne: false } });
    for (const admin of admins) {
      if (await admin.matchPassword(password)) {
        return res.json({ success: true, message: 'Admin approved' });
      }
    }
    res.status(401).json({ success: false, message: 'Incorrect admin password' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const requestPasswordReset = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return fail(res, 400, 'Email address is required');
    }

    if (!isValidEmail(email)) {
      return fail(res, 400, 'Please enter a valid email address');
    }

    // BUG-29 FIX: Ensure email is trimmed and lowercased
    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      return fail(res, 404, 'No registered user account found with this email address');
    }

    const otp = generateOtp();
    const otpHash = hashOtp(otp);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 mins

    await PasswordResetOtp.findOneAndUpdate(
      { email: normalizedEmail },
      { email: normalizedEmail, otpHash, expiresAt, attempts: 0, isVerified: false },
      { upsert: true, new: true }
    );

    const emailTemplate = passwordResetOtpEmail(user.name, otp);
    
    console.log(`\n==================================================`);
    console.log(`[PASSWORD RESET OTP] For: ${user.email}`);
    console.log(`VERIFICATION CODE (OTP): ${otp}`);
    console.log(`==================================================\n`);

    try {
      await sendEmail(user.email, emailTemplate.subject, emailTemplate.html);
    } catch (e) {
      console.warn('[Email Warning] SMTP send failed, but OTP is active for testing.');
    }

    res.json({
      success: true,
      message: 'Password reset verification code (OTP) sent to your email address.',
    });
  } catch (error) {
    res.status(500).json({ message: error.message || 'Failed to request password reset' });
  }
};

const verifyResetOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return fail(res, 400, 'Email and OTP verification code are required');
    }

    // BUG-29 FIX: Ensure email is trimmed and lowercased
    const normalizedEmail = email.trim().toLowerCase();
    const record = await PasswordResetOtp.findOne({ email: normalizedEmail });

    if (!record) {
      return fail(res, 400, 'OTP request not found or expired. Please request a new code.');
    }

    if (new Date() > new Date(record.expiresAt)) {
      await PasswordResetOtp.deleteOne({ _id: record._id });
      return fail(res, 400, 'OTP verification code has expired. Please request a new code.');
    }

    if (record.attempts >= 5) {
      await PasswordResetOtp.deleteOne({ _id: record._id });
      return fail(res, 429, 'Too many failed OTP attempts. Please request a new verification code.');
    }

    const inputHash = hashOtp(otp.trim());
    if (inputHash !== record.otpHash) {
      record.attempts += 1;
      await record.save();

      if (record.attempts >= 5) {
        await PasswordResetOtp.deleteOne({ _id: record._id });
        return fail(res, 429, 'Too many failed OTP attempts. Please request a new verification code.');
      }

      return fail(res, 400, 'Invalid OTP code. Please check your email and try again.');
    }

    record.isVerified = true;
    await record.save();

    res.json({ success: true, message: 'OTP verified successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message || 'OTP verification failed' });
  }
};

const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword) {
      return fail(res, 400, 'Email, OTP, and new password are required');
    }

    if (newPassword.length < 6) {
      return fail(res, 400, 'New password must be at least 6 characters');
    }

    // BUG-29 FIX: Ensure email is trimmed and lowercased
    const normalizedEmail = email.trim().toLowerCase();
    const record = await PasswordResetOtp.findOne({ email: normalizedEmail });

    if (!record || !record.isVerified) {
      return fail(res, 400, 'Please verify your OTP code first before resetting password.');
    }

    const inputHash = hashOtp(otp.trim());
    if (inputHash !== record.otpHash) {
      return fail(res, 400, 'Invalid OTP verification state.');
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return fail(res, 404, 'User account not found');
    }

    user.password = newPassword;
    await user.save();

    await PasswordResetOtp.deleteOne({ _id: record._id });

    res.json({ success: true, message: 'Password reset successfully! You can now log in.' });
  } catch (error) {
    res.status(500).json({ message: error.message || 'Password reset failed' });
  }
};

// createStaffUser function
const createStaffUser = async (req, res) => {
  try {
    const { name, email, password, phone, role, assignedStore, employeeInfo } = req.body;

    if (!name || !email || !password || !phone || !role) {
      return res.status(400).json({ success: false, message: 'Name, email, password, phone, and role are required' });
    }

    const validStaffRoles = ['admin', 'manager', 'cashier', 'deliveryGuy', 'stockEmployee'];
    if (!validStaffRoles.includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid staff role specified' });
    }

    // BUG-29 FIX: Ensure staff emails are saved in lowercase
    const normalizedEmail = email.trim().toLowerCase();
    const userExists = await User.findOne({ email: normalizedEmail });
    if (userExists) {
      return res.status(400).json({ success: false, message: 'User already exists with this email' });
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      phone,
      role,
      assignedStore,
      employeeInfo,
    });

    return res.status(201).json({
      success: true,
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      message: `${user.role} account created successfully`,
    });
  } catch (error) {
    console.error('Error in createStaffUser:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to create staff account' });
  }
};

module.exports = {
  registerUser,
  requestRegistrationOtp,
  verifyRegistrationOtp,
  authUser,
  getMe,
  updateProfile,
  getCashiersList,
  posLogin,
  logoutUser,
  verifyPassword,
  verifyAdminPassword,
  requestPasswordReset,
  verifyResetOtp,
  resetPassword,
  createStaffUser,
};