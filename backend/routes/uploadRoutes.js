const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { protect } = require('../middleware/authMiddleware');
const { validateMagicBytes } = require('../utils/fileValidation');
const cloudinary = require('../utils/cloudinary');

const router = express.Router();

// Setup Multer Storage (memoryStorage for serverless, diskStorage for server)
const storage = process.env.VERCEL
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination(req, file, cb) {
        cb(null, 'uploads/');
      },
      filename(req, file, cb) {
        cb(null, `${file.fieldname}-${Date.now()}${path.extname(file.originalname)}`);
      },
    });

function checkFileType(file, cb, isDocument = false) {
  const filetypes = isDocument ? /pdf|doc|docx|jpg|jpeg|png/ : /jpg|jpeg|png|webp/;
  const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
  const mimetype = filetypes.test(file.mimetype);

  if (extname && mimetype) {
    return cb(null, true);
  } else {
    cb(new Error(`Invalid file type. Only ${isDocument ? 'PDF, DOC, and Images' : 'Images'} are allowed.`));
  }
}

// Images are always buffered in memory, then sent to Cloudinary (or the legacy fallback below)
const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5000000 }, // 5MB
  fileFilter: function (req, file, cb) {
    checkFileType(file, cb, false);
  },
});

// Turn multer errors (type/size) into a clear 400 instead of a 500
const imageUpload = (req, res, next) =>
  uploadImage.single('image')(req, res, (err) => {
    if (!err) return next();
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Image is too large. Max size is 5MB.' : err.message;
    res.status(400).json({ message });
  });

const uploadDocument = multer({
  storage,
  limits: { fileSize: 10000000 }, // 10MB
  fileFilter: function (req, file, cb) {
    checkFileType(file, cb, true);
  },
});

// Helper function to read file header buffer whether in memory or on disk
function getFileHeaderBuffer(file) {
  if (file.buffer) {
    return file.buffer;
  }
  if (file.path) {
    const fd = fs.openSync(file.path, 'r');
    const buffer = Buffer.alloc(16);
    fs.readSync(fd, buffer, 0, 16, 0);
    fs.closeSync(fd);
    return buffer;
  }
  return null;
}

// @desc    Upload an image (Avatar, Product, etc)
// @route   POST /api/upload/image
router.post('/image', protect, imageUpload, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: 'No file uploaded' });
  }

  // BUG-27 Fix: Validate binary magic bytes on the server
  if (!validateMagicBytes(req.file.buffer, ['jpg', 'png', 'webp'])) {
    return res.status(400).json({
      message: 'Security validation failed: File content does not match image format.',
    });
  }

  try {
    if (cloudinary.enabled) {
      const result = await cloudinary.uploadBuffer(req.file.buffer);
      return res.json({ message: 'Image uploaded successfully', url: result.secure_url, publicId: result.public_id });
    }

    // Fallback when Cloudinary isn't configured: base64 on Vercel, local disk otherwise
    let fileUrl;
    if (process.env.VERCEL) {
      fileUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
    } else {
      const filename = `image-${Date.now()}${path.extname(req.file.originalname)}`;
      fs.mkdirSync('uploads', { recursive: true });
      fs.writeFileSync(path.join('uploads', filename), req.file.buffer);
      fileUrl = `/uploads/${filename}`;
    }
    res.json({ message: 'Image uploaded successfully', url: fileUrl });
  } catch (err) {
    console.error('Image upload failed:', err.message);
    res.status(502).json({ message: 'Image upload failed. Please try again.' });
  }
});

// @desc    Upload a document (Employee Agreement, NIC, etc)
// @route   POST /api/upload/document
router.post('/document', protect, uploadDocument.single('document'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: 'No file uploaded' });
  }

  // BUG-27 Fix: Validate binary magic bytes for documents and images
  const fileBuffer = getFileHeaderBuffer(req.file);
  const isValidMagicBytes = validateMagicBytes(fileBuffer, ['pdf', 'doc', 'docx', 'jpg', 'png']);

  if (!isValidMagicBytes) {
    // If stored on disk, remove spoofed file
    if (req.file.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    return res.status(400).json({
      message: 'Security validation failed: File content does not match allowed document format.',
    });
  }

  res.json({
    message: 'Document uploaded successfully',
    url: `/uploads/${req.file.filename}`,
    name: req.file.originalname,
  });
});

module.exports = router;