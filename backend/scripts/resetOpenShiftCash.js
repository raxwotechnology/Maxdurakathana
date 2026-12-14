// Sets openingCashAmount to 0 on every OPEN POS shift so the cashier re-enters it in the POS popup.
// Run against the live DB: node scripts/resetOpenShiftCash.js
require('dotenv').config();
const mongoose = require('mongoose');
const PosSession = require('../models/PosSession');

mongoose.connect(process.env.MONGO_URI, { dbName: 'mobile_shop' }).then(async () => {
  const r = await PosSession.updateMany({ status: 'open' }, { $set: { openingCashAmount: 0, openingDenoms: [] } });
  console.log('open shifts reset:', r.modifiedCount);
  process.exit(0);
}).catch((e) => { console.error(e.message); process.exit(1); });
